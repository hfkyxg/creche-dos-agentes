const { exec } = require('child_process'); const { selectSkillsForTask, buildSkillInjection } = require('./skillLoader'); const { verifyWorkspace } = require('./verifier'); const { runAgentViaStdin, stripAnsi } = require('./cliRunner');

function extractSummary(rawText) { const clean = stripAnsi(rawText).trim(); const m = clean.match(/[[SUMMARY]]([\s\S]*?)[[END_SUMMARY]]/i); if (m && m[1].trim()) return m[1].trim().replace(/\s+/g, ' ').slice(0, 170); const lines = clean.split('\n').map(l => l.trim()).filter(l => l.length > 4 && !/^[-=*#`]+\$/.test(l)); return lines.length ? lines[lines.length - 1].slice(0, 170) : 'Execução finalizada.'; }

function extractPlanJson(rawText) { const clean = stripAnsi(rawText); const tagged = clean.match(/[[PLAN]]([\s\S]*?)[[END_PLAN]]/i); const candidate = tagged ? tagged[1] : (clean.match(/{[\s\S]*"steps"[\s\S]*}/) || [])[0]; if (!candidate) return null; try { const parsed = JSON.parse(candidate.trim()); if (Array.isArray(parsed.steps) && parsed.steps.length > 0) return parsed; } catch {} return null; }

function pickQueue(agents, tier, cliStatus, omniOnline, healthMap = {}) { const order = tier === 'complexa' ? ['complexa', 'media', 'simples'] : tier === 'media' ? ['media', 'simples', 'complexa'] : ['simples', 'media', 'complexa'];

return [...agents] .map(a => { const bin = (a.cliBin || a.cmdTemplate.split(' ')[0]).toLowerCase(); const binOk = cliStatus[bin] !== false; const healthPenalty = healthMap[a.id] === false ? 80 : 0; const omniPenalty = /omniroute/i.test(a.cmdTemplate) && !omniOnline ? 50 : 0; const rank = order.indexOf(a.tier || 'media'); return { agent: a, score: (binOk ? 0 : 100) + healthPenalty + omniPenalty + (rank === -1 ? 5 : rank) }; }) .sort((x, y) => x.score - y.score) .map(x => x.agent); }

class Orchestrator { constructor(emit, runningProcs) { this.emit = emit; this.runningProcs = runningProcs; this.aborted = false; }

abort() { this.aborted = true; for (const [id, proc] of this.runningProcs.entries()) { try { if (process.platform === 'win32') exec(`taskkill /pid ${proc.pid} /T /F`); else proc.kill('SIGTERM'); } catch {} this.runningProcs.delete(id); } }

async runWithFallback(queue, prompt, cwd, stepId, roleLabel = 'Execução') { for (let i = 0; i < queue.length; i++) { if (this.aborted) break; const ag = queue[i]; if (i > 0) { this.emit({ type: 'orchActivity', agent: 'Auto-Router', color: '#fbbf24', text: `↪ Fallback: ${ag.name} assumiu após falha de ${queue[i - 1].name}` }); } this.emit({ type: 'orchAgentFocus', agentId: ag.id, status: 'working', stepId }); this.emit({ type: 'orchAgentTokens', agentId: ag.id, deltaTokens: Math.max(1, Math.ceil(prompt.length / 4)) });

  const res = await runAgentViaStdin({
    agent: ag,
    prompt,
    cwd,
    timeoutMs: 210000,
    runningProcs: this.runningProcs,
    onData: (txt, isErr) => {
      this.emit({ type: 'orchAgentTokens', agentId: ag.id, deltaTokens: Math.max(1, Math.ceil(txt.length / 4)) });
      this.emit({ type: 'orchRawChunk', stepId, agentId: ag.id, text: txt, isErr });
    },
    onHeartbeat: (elapsed) => this.emit({ type: 'orchHeartbeat', stepId, agentId: ag.id, elapsed })
  });

  if (this.aborted) return { ok: false, code: -1, output: 'Interrompido.', duration: 0, tokens: 0, agent: ag };
  if (res.ok) return { ...res, agent: ag };

  this.emit({ type: 'orchActivity', agent: ag.name, color: '#f87171', text: `✕ falhou (exit ${res.code}) em ${res.duration}s — ${res.errorSnippet}` });
  this.emit({
    type: 'orchFailedAttempt',
    delivery: {
      id: `${stepId}-fail-${ag.id}-${Date.now()}`,
      agentName: ag.name,
      color: '#f87171',
      role: `${roleLabel} (erro exit ${res.code})`,
      duration: res.duration,
      tokens: res.tokens,
      summary: res.errorSnippet,
      fullOutput: `Comando (stdin UTF-8):\n${res.cmdUsed}\n\nSaída:\n${res.output || '(vazia)'}`,
      ok: false
    }
  });
  this.emit({ type: 'orchAgentFocus', agentId: ag.id, status: 'alert', stepId, duration: res.duration, ok: false });
}

return {
  ok: false, code: 1, output: 'Todos os agentes falharam.',
  errorSnippet: 'Todos os agentes falharam. Clique em "Testar Agentes" ou aperte ↑ para recuperar sua instrução.',
  duration: 1, tokens: 0, agent: queue[0]
};

}

async runPipeline({ task, mode, manualAgentId, agents, allSkills, forcedSkills, activeEditorFile, cliStatus, omniOnline, healthMap, cwd }) { this.aborted = false; const selectedSkills = selectSkillsForTask(allSkills, task, forcedSkills || []); const skillNames = selectedSkills.map(s => s.name); const skillBlock = buildSkillInjection(selectedSkills); const editorCtx = activeEditorFile ? `Arquivo aberto no editor: ${activeEditorFile}` : '';

this.emit({ type: 'orchPipelineStart', task, skills: skillNames });
this.emit({ type: 'orchActivity', agent: 'Motor V6.2', color: '#38bdf8', text: skillNames.length ? `stdin UTF-8 • Skills: ${skillNames.join(', ')}` : 'Transporte stdin UTF-8 ativo' });

const getQueueFor = (tier) => mode === 'manual'
  ? [agents.find(a => a.id === manualAgentId) || agents[0]]
  : pickQueue(agents, tier, cliStatus, omniOnline, healthMap);

if (mode === 'direct' || mode === 'manual') {
  const queue = getQueueFor('simples');
  const lead = queue[0];
  const step = { id: 'step-1', index: 1, title: task.slice(0, 72), tier: lead.tier || 'simples', status: 'running', agentName: lead.name, duration: 0, summary: '', fullOutput: '' };

  this.emit({ type: 'orchPlanReady', complexity: 'direto', verifyCmd: '', steps: [step], plannerDelivery: null });
  this.emit({ type: 'orchStage', stage: 1, label: 'Executar', activeAgentId: lead.id, objective: `Executando com ${lead.name}` });
  this.emit({ type: 'orchActivity', agent: lead.name, color: lead.color, text: '▸ executando diretamente nos arquivos do projeto...' });

  const directPrompt = [
    'Você está operando diretamente dentro do repositório local do usuário.',
    'Leia os arquivos relevantes e crie/edite os arquivos solicitados diretamente no disco.',
    'NÃO peça permissão nem apenas explique — implemente de fato.',
    'Finalize com uma linha de resumo entre [[SUMMARY]] e [[END_SUMMARY]].',
    editorCtx,
    skillBlock,
    `Tarefa do usuário:\n${task}`
  ].filter(Boolean).join('\n\n');

  const res = await this.runWithFallback(queue, directPrompt, cwd, 'step-1', 'Execução Direta');
  if (this.aborted) return;

  step.status = res.ok ? 'done' : 'error';
  step.agentName = res.agent.name;
  step.duration = res.duration;
  step.summary = res.ok ? extractSummary(res.output) : res.errorSnippet;
  step.fullOutput = res.output;

  this.emit({
    type: 'orchStepUpdate',
    step: { ...step },
    delivery: { id: 'step-1', agentName: res.agent.name, color: res.agent.color, role: 'Execução Direta', duration: res.duration, tokens: res.tokens, summary: step.summary, fullOutput: res.output, ok: res.ok }
  });
  this.emit({ type: 'orchAgentFocus', agentId: res.agent.id, status: res.ok ? 'done' : 'alert', stepId: 'step-1', duration: res.duration, ok: res.ok });

  this.emit({ type: 'orchStage', stage: 2, label: 'Validar', activeAgentId: res.agent.id, objective: 'Auditando arquivos no disco e Git' });
  const proof = await verifyWorkspace(cwd, '');
  if (this.aborted) return;

  this.emit({ type: 'orchProofReady', proof });
  this.emit({ type: 'orchActivity', agent: 'Motor V6.2', color: proof.verdict === 'VERIFICADO' ? '#34d399' : '#fbbf24', text: `${proof.verdict === 'VERIFICADO' ? '✓' : '⚠'} ${proof.verdictDetail}` });
  this.emit({ type: 'orchPipelineDone', ok: res.ok && proof.verdict === 'VERIFICADO', failedAll: !res.ok, lastTask: task, verdict: proof.verdict, verdictDetail: proof.verdictDetail, reviewSummary: step.summary, skillsUsed: skillNames });
  return;
}

const pq = getQueueFor('complexa');
const planner = pq[0];
this.emit({ type: 'orchStage', stage: 0, label: 'Planejar', activeAgentId: planner.id, objective: 'Quebrando tarefa em etapas' });
this.emit({ type: 'orchActivity', agent: planner.name, color: planner.color, text: '▸ planejando etapas...' });

const planPrompt = [
  'Responda APENAS com JSON válido entre [[PLAN]] e [[END_PLAN]]:',
  '{"complexity":"media","verify_cmd":"","steps":[{"title":"titulo curto","tier":"simples","prompt":"instrucao cirurgica"}]}',
  'Máximo 3 etapas. Não edite arquivos ainda.',
  editorCtx, skillBlock, `Pedido:\n${task}`
].filter(Boolean).join('\n\n');

const planRes = await this.runWithFallback(pq, planPrompt, cwd, 'plan', 'Planejar');
if (this.aborted) return;

const parsedPlan = planRes.ok ? extractPlanJson(planRes.output) : null;
const steps = (parsedPlan?.steps ? parsedPlan.steps.slice(0, 3) : [{ title: 'Executar tarefa', tier: 'simples', prompt: task }])
  .map((s, i) => ({ id: `step-${i + 1}`, index: i + 1, title: String(s.title || `Etapa ${i + 1}`).slice(0, 72), tier: ['simples', 'media', 'complexa'].includes(s.tier) ? s.tier : 'simples', prompt: String(s.prompt || task), status: 'pending', agentName: '', duration: 0, summary: '', fullOutput: '' }));

this.emit({
  type: 'orchPlanReady', complexity: parsedPlan?.complexity || 'media', verifyCmd: parsedPlan?.verify_cmd || '', steps,
  plannerDelivery: { id: 'plan', agentName: planRes.agent.name, color: planRes.agent.color, role: 'Planejar', duration: planRes.duration, tokens: planRes.tokens, summary: `Plano com ${steps.length} etapa(s)`, fullOutput: planRes.output, ok: planRes.ok }
});
this.emit({ type: 'orchAgentFocus', agentId: planRes.agent.id, status: planRes.ok ? 'done' : 'alert', stepId: 'plan', duration: planRes.duration, ok: planRes.ok });

let anyOk = false;
for (const st of steps) {
  if (this.aborted) return;
  const q = getQueueFor(st.tier);
  const lead = q[0];
  st.status = 'running'; st.agentName = lead.name;
  this.emit({ type: 'orchStepUpdate', step: { ...st } });
  this.emit({ type: 'orchStage', stage: 1, label: 'Executar', activeAgentId: lead.id, objective: `${st.index}/${steps.length}: ${st.title}` });
  this.emit({ type: 'orchActivity', agent: lead.name, color: lead.color, text: `▸ etapa ${st.index}/${steps.length}: ${st.title}` });

  const sp = ['Implemente diretamente no disco. Finalize com [[SUMMARY]]resumo[[END_SUMMARY]].', editorCtx, skillBlock, `Tarefa: ${task}`, `Etapa: ${st.prompt}`].filter(Boolean).join('\n\n');
  const res = await this.runWithFallback(q, sp, cwd, st.id, st.title);
  if (this.aborted) return;
  if (res.ok) anyOk = true;

  st.status = res.ok ? 'done' : 'error'; st.agentName = res.agent.name; st.duration = res.duration;
  st.summary = res.ok ? extractSummary(res.output) : res.errorSnippet; st.fullOutput = res.output;
  this.emit({ type: 'orchStepUpdate', step: { ...st }, delivery: { id: st.id, agentName: res.agent.name, color: res.agent.color, role: st.title, duration: res.duration, tokens: res.tokens, summary: st.summary, fullOutput: res.output, ok: res.ok } });
  this.emit({ type: 'orchAgentFocus', agentId: res.agent.id, status: res.ok ? 'done' : 'alert', stepId: st.id, duration: res.duration, ok: res.ok });
}

const proof = await verifyWorkspace(cwd, parsedPlan?.verify_cmd || '');
if (this.aborted) return;
this.emit({ type: 'orchProofReady', proof });
this.emit({ type: 'orchPipelineDone', ok: anyOk && proof.verdict === 'VERIFICADO', failedAll: !anyOk, lastTask: task, verdict: proof.verdict, verdictDetail: proof.verdictDetail, reviewSummary: proof.verdictDetail, skillsUsed: skillNames });

} }

module.exports = { Orchestrator };
