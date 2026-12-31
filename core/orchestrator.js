const { spawn, exec } = require('child_process');
const path = require('path');
const os = require('os');
const { selectSkillsForTask, buildSkillInjection } = require('./skillLoader');
const { verifyWorkspace } = require('./verifier');

function getEnrichedEnv() {
  const env = { ...process.env, FORCE_COLOR: '0' };
  const extra = [];
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    extra.push(path.join(appData, 'npm'));
    extra.push(path.join(os.homedir(), '.local', 'bin'));
  } else {
    extra.push('/usr/local/bin', path.join(os.homedir(), '.local', 'bin'));
  }
  const sep = process.platform === 'win32' ? ';' : ':';
  const currentPath = env.PATH || env.Path || '';
  const merged = [...extra.filter(p => !currentPath.includes(p)), currentPath].filter(Boolean).join(sep);
  env.PATH = merged;
  if (process.platform === 'win32') env.Path = merged;
  return env;
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
}

function extractSummary(rawText) {
  const clean = stripAnsi(rawText).trim();
  const match = clean.match(/<<<SUMMARY>>>([\s\S]*?)<<<END_SUMMARY>>>/i);
  if (match && match[1].trim()) return match[1].trim().replace(/\s+/g, ' ').slice(0, 160);
  const lines = clean.split('\n').map(l => l.trim()).filter(l => l.length > 4 && !/^[-=*#`]+$/.test(l));
  return lines.length ? lines[lines.length - 1].slice(0, 160) : 'Etapa finalizada sem resumo textual.';
}

function extractPlanJson(rawText) {
  const clean = stripAnsi(rawText);
  const tagged = clean.match(/<<<PLAN>>>([\s\S]*?)<<<END_PLAN>>>/i);
  const candidate = tagged ? tagged[1] : (clean.match(/\{[\s\S]*"steps"[\s\S]*\}/) || [])[0];
  if (!candidate) return null;
  try {
    const parsed = JSON.parse(candidate.trim());
    if (Array.isArray(parsed.steps) && parsed.steps.length > 0) return parsed;
  } catch {}
  return null;
}

function buildCommand(tpl, fullPrompt) {
  const safe = String(fullPrompt || '').replace(/"/g, "'").replace(/\r?\n/g, ' ').trim();
  return tpl.includes('{prompt}') ? tpl.replace(/\{prompt\}/g, safe) : `${tpl} "${safe}"`;
}

function pickQueue(agents, tier, cliStatus, omniOnline) {
  const order = tier === 'complexa' ? ['complexa', 'media', 'simples']
    : tier === 'media' ? ['media', 'simples', 'complexa'] : ['simples', 'media', 'complexa'];

  return [...agents]
    .map(a => {
      const bin = (a.cliBin || a.cmdTemplate.split(' ')[0]).toLowerCase();
      const binOk = cliStatus[bin] !== false;
      const needsOmni = /omniroute/i.test(a.cmdTemplate);
      const omniPenalty = needsOmni && !omniOnline ? 50 : 0;
      const rank = order.indexOf(a.tier || 'media');
      return { agent: a, score: (binOk ? 0 : 100) + omniPenalty + (rank === -1 ? 5 : rank) };
    })
    .sort((x, y) => x.score - y.score)
    .map(x => x.agent);
}

class Orchestrator {
  constructor(emit, runningProcs) {
    this.emit = emit;
    this.runningProcs = runningProcs;
    this.aborted = false;
  }

  abort() {
    this.aborted = true;
    for (const [id, proc] of this.runningProcs.entries()) {
      try {
        if (process.platform === 'win32') exec(`taskkill /pid ${proc.pid} /T /F`);
        else proc.kill('SIGTERM');
      } catch {}
      this.runningProcs.delete(id);
    }
  }

  runCliOnce(agent, prompt, cwd, stepId, timeoutMs = 180000) {
    return new Promise((resolve) => {
      if (this.aborted) return resolve({ ok: false, code: -1, output: 'Interrompido pelo usuário.', duration: 0, tokens: 0 });

      const cmd = buildCommand(agent.cmdTemplate, prompt);
      const start = Date.now();
      let combined = '';
      let settled = false;
      const promptTokens = Math.max(1, Math.ceil(prompt.length / 4));

      const proc = spawn(cmd, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'], env: getEnrichedEnv() });
      this.runningProcs.set(agent.id, proc);

      this.emit({ type: 'orchAgentTokens', agentId: agent.id, deltaTokens: promptTokens });

      const finish = (code, extraMsg = '') => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(heartbeat);
        this.runningProcs.delete(agent.id);
        if (extraMsg) combined += `\n${extraMsg}`;
        const duration = Math.max(1, Math.round((Date.now() - start) / 1000));
        const tokens = Math.max(1, Math.ceil((prompt.length + combined.length) / 4));
        resolve({ ok: code === 0, code, output: stripAnsi(combined).trim(), duration, tokens });
      };

      const heartbeat = setInterval(() => {
        const sec = Math.round((Date.now() - start) / 1000);
        this.emit({ type: 'orchHeartbeat', stepId, agentId: agent.id, elapsed: sec });
      }, 5000);

      const timer = setTimeout(() => {
        try {
          if (process.platform === 'win32') exec(`taskkill /pid ${proc.pid} /T /F`);
          else proc.kill('SIGTERM');
        } catch {}
        finish(-2, `[TIMEOUT] Limite de ${Math.round(timeoutMs / 1000)}s excedido.`);
      }, timeoutMs);

      const onData = (chunk, isErr) => {
        const txt = stripAnsi(chunk.toString('utf8'));
        combined += txt;
        const delta = Math.max(1, Math.ceil(txt.length / 4));
        this.emit({ type: 'orchAgentTokens', agentId: agent.id, deltaTokens: delta });
        this.emit({ type: 'orchRawChunk', stepId, agentId: agent.id, text: txt, isErr });
      };

      proc.stdout.on('data', (c) => onData(c, false));
      proc.stderr.on('data', (c) => onData(c, true));
      proc.on('error', (err) => finish(-1, `Erro ao iniciar CLI: ${err.message}`));
      proc.on('close', (code) => finish(code ?? -1));
    });
  }

  async runWithFallback(queue, prompt, cwd, stepId) {
    for (let i = 0; i < queue.length; i++) {
      if (this.aborted) break;
      const ag = queue[i];
      if (i > 0) {
        this.emit({
          type: 'orchActivity',
          agent: 'Auto-Router',
          color: '#fbbf24',
          text: `↪ Fallback: ${ag.name} assumiu após falha do agente anterior`
        });
      }
      this.emit({ type: 'orchAgentFocus', agentId: ag.id, status: 'working', stepId });
      const res = await this.runCliOnce(ag, prompt, cwd, stepId);
      if (res.ok) return { ...res, agent: ag };
      this.emit({
        type: 'orchActivity',
        agent: ag.name,
        color: '#f87171',
        text: `✕ falhou (exit ${res.code}) em ${res.duration}s`
      });
      this.emit({ type: 'orchAgentFocus', agentId: ag.id, status: 'alert', stepId, duration: res.duration, ok: false });
    }
    return { ok: false, code: 1, output: 'Todos os agentes da fila falharam.', duration: 1, tokens: 0, agent: queue[0] };
  }

  async runPipeline({ task, mode, manualAgentId, agents, allSkills, forcedSkills, activeEditorFile, cliStatus, omniOnline, cwd }) {
    this.aborted = false;
    const selectedSkills = selectSkillsForTask(allSkills, task, forcedSkills || []);
    const skillNames = selectedSkills.map(s => s.name);
    const skillBlock = buildSkillInjection(selectedSkills);
    const editorCtx = activeEditorFile ? `Arquivo aberto no editor: ${activeEditorFile}.` : '';

    this.emit({ type: 'orchPipelineStart', task, skills: skillNames });
    this.emit({
      type: 'orchActivity',
      agent: 'Motor',
      color: '#38bdf8',
      text: skillNames.length ? `Skills injetadas de verdade: ${skillNames.join(', ')}` : 'Nenhuma skill adicional injetada'
    });

    const getQueueFor = (tier) => {
      if (mode === 'manual') {
        const m = agents.find(a => a.id === manualAgentId) || agents[0];
        return [m];
      }
      return pickQueue(agents, tier, cliStatus, omniOnline);
    };

    // FASE 1: PLANEJAR
    const plannerQueue = getQueueFor('complexa');
    const planner = plannerQueue[0];
    this.emit({ type: 'orchStage', stage: 0, label: 'Planejar', activeAgentId: planner.id, objective: 'Quebrar a tarefa em etapas verificáveis' });
    this.emit({ type: 'orchActivity', agent: planner.name, color: planner.color, text: '▸ entrou em ação (Planejar)' });

    const planPrompt = [
      'Você é o Planejador do orquestrador. Responda APENAS com um JSON válido envolvido entre <<<PLAN>>> e <<<END_PLAN>>>.',
      'Formato: {"complexity":"simples|media|complexa","verify_cmd":"comando curto de teste ou vazio","steps":[{"title":"titulo curto","tier":"simples|media|complexa","prompt":"instrucao cirurgica"}]}',
      'Regras: máximo 3 etapas objetivas. Não faça alterações ainda.',
      editorCtx,
      skillBlock,
      `Pedido do usuário: ${task}`
    ].join('\n');

    const planRes = await this.runWithFallback(plannerQueue, planPrompt, cwd, 'plan');
    if (this.aborted) return;

    const parsedPlan = planRes.ok ? extractPlanJson(planRes.output) : null;
    const steps = (parsedPlan && parsedPlan.steps ? parsedPlan.steps.slice(0, 3) : [
      { title: 'Executar tarefa solicitada', tier: 'media', prompt: task }
    ]).map((s, i) => ({
      id: `step-${i + 1}`,
      index: i + 1,
      title: String(s.title || `Etapa ${i + 1}`).slice(0, 72),
      tier: ['simples', 'media', 'complexa'].includes(s.tier) ? s.tier : 'media',
      prompt: String(s.prompt || task),
      status: 'pending',
      agentName: '',
      duration: 0,
      summary: '',
      fullOutput: ''
    }));

    const verifyCmd = parsedPlan && parsedPlan.verify_cmd ? String(parsedPlan.verify_cmd) : '';

    this.emit({
      type: 'orchPlanReady',
      complexity: parsedPlan?.complexity || 'media',
      verifyCmd,
      steps,
      plannerDelivery: {
        id: 'plan',
        agentName: planRes.agent.name,
        color: planRes.agent.color,
        role: 'Planejar',
        duration: planRes.duration,
        tokens: planRes.tokens,
        summary: parsedPlan ? `Plano criado com ${steps.length} etapa(s) [${parsedPlan.complexity || 'media'}]` : 'Plano direto (1 etapa)',
        fullOutput: planRes.output
      }
    });

    this.emit({ type: 'orchActivity', agent: planRes.agent.name, color: planRes.agent.color, text: `◂ entregou plano (${steps.length} etapa${steps.length > 1 ? 's' : ''}) em ${planRes.duration}s` });
    this.emit({ type: 'orchAgentFocus', agentId: planRes.agent.id, status: 'done', stepId: 'plan', duration: planRes.duration, ok: true });

    // FASE 2: EXECUTAR
    this.emit({ type: 'orchStage', stage: 1, label: 'Executar', activeAgentId: planner.id, objective: 'Executando etapas do plano' });

    for (const step of steps) {
      if (this.aborted) return;
      const q = getQueueFor(step.tier);
      const lead = q[0];
      step.status = 'running';
      step.agentName = lead.name;
      this.emit({ type: 'orchStepUpdate', step: { ...step } });
      this.emit({ type: 'orchStage', stage: 1, label: 'Executar', activeAgentId: lead.id, objective: `${step.index}/${steps.length}: ${step.title}` });
      this.emit({ type: 'orchActivity', agent: lead.name, color: lead.color, text: `▸ executando etapa ${step.index}/${steps.length}: ${step.title}` });

      const stepPrompt = [
        'Execute esta etapa diretamente nos arquivos do workspace. Seja cirúrgico.',
        'Ao final da resposta, inclua obrigatoriamente um resumo de 1 linha entre <<<SUMMARY>>> e <<<END_SUMMARY>>>.',
        editorCtx,
        skillBlock,
        `Tarefa geral: ${task}`,
        `Etapa atual (${step.index}/${steps.length}): ${step.prompt}`
      ].join('\n');

      const res = await this.runWithFallback(q, stepPrompt, cwd, step.id);
      if (this.aborted) return;

      step.status = res.ok ? 'done' : 'error';
      step.agentName = res.agent.name;
      step.duration = res.duration;
      step.summary = extractSummary(res.output);
      step.fullOutput = res.output;

      this.emit({
        type: 'orchStepUpdate',
        step: { ...step },
        delivery: {
          id: step.id,
          agentName: res.agent.name,
          color: res.agent.color,
          role: step.title,
          duration: res.duration,
          tokens: res.tokens,
          summary: step.summary,
          fullOutput: res.output,
          ok: res.ok
        }
      });

      this.emit({
        type: 'orchActivity',
        agent: res.agent.name,
        color: res.ok ? '#34d399' : '#f87171',
        text: res.ok ? `◂ concluiu etapa ${step.index}/${steps.length} em ${res.duration}s` : `✕ falhou na etapa ${step.index}/${steps.length}`
      });
      this.emit({ type: 'orchAgentFocus', agentId: res.agent.id, status: res.ok ? 'done' : 'alert', stepId: step.id, duration: res.duration, ok: res.ok });
    }

    // FASE 3: VALIDAR
    this.emit({ type: 'orchStage', stage: 2, label: 'Validar', activeAgentId: planner.id, objective: 'Auditando git status, diff e verificação técnica' });
    this.emit({ type: 'orchActivity', agent: 'Motor', color: '#38bdf8', text: '▸ validando arquivos alterados e testes reais...' });

    const proof = await verifyWorkspace(cwd, verifyCmd);
    if (this.aborted) return;

    this.emit({ type: 'orchProofReady', proof });
    this.emit({
      type: 'orchActivity',
      agent: 'Motor',
      color: proof.verdict === 'VERIFICADO' ? '#34d399' : '#fbbf24',
      text: `${proof.verdict === 'VERIFICADO' ? '✓' : '⚠'} ${proof.verdictDetail}`
    });

    // FASE 4: REVISAR
    let reviewSummary = 'Revisão dispensada (sem diff no workspace).';
    let reviewOk = proof.verdict === 'VERIFICADO';

    if (proof.hasChanges && proof.diffText) {
      const revQueue = getQueueFor('complexa');
      const reviewer = revQueue[0];
      this.emit({ type: 'orchStage', stage: 3, label: 'Revisar', activeAgentId: reviewer.id, objective: 'Revisando git diff real contra o pedido' });
      this.emit({ type: 'orchActivity', agent: reviewer.name, color: reviewer.color, text: '▸ revisando git diff real...' });

      const revPrompt = [
        'Você é o Revisor Independente. Compare o pedido original com o git diff REAL abaixo.',
        'Responda começando com APROVADO ou REPROVADO e finalize com <<<SUMMARY>>>resumo em 1 linha<<<END_SUMMARY>>>.',
        `Pedido original: ${task}`,
        `Resultado da validação local: ${proof.verdictDetail}`,
        `Git Diff (recorte):\n${proof.diffText.slice(0, 6000)}`
      ].join('\n');

      const revRes = await this.runWithFallback(revQueue, revPrompt, cwd, 'review');
      if (this.aborted) return;

      reviewSummary = extractSummary(revRes.output);
      reviewOk = revRes.ok && !/\bREPROVADO\b/i.test(revRes.output);

      this.emit({
        type: 'orchReviewReady',
        delivery: {
          id: 'review',
          agentName: revRes.agent.name,
          color: revRes.agent.color,
          role: 'Revisão de Diff',
          duration: revRes.duration,
          tokens: revRes.tokens,
          summary: reviewSummary,
          fullOutput: revRes.output,
          ok: reviewOk
        }
      });

      this.emit({ type: 'orchActivity', agent: revRes.agent.name, color: reviewOk ? '#34d399' : '#fbbf24', text: `${reviewOk ? '✓' : '⚠'} revisão: ${reviewSummary}` });
      this.emit({ type: 'orchAgentFocus', agentId: revRes.agent.id, status: reviewOk ? 'done' : 'alert', stepId: 'review', duration: revRes.duration, ok: reviewOk });
    }

    // FASE 5: ENTREGAR
    const finalOk = proof.verdict === 'VERIFICADO' && reviewOk;
    this.emit({
      type: 'orchPipelineDone',
      ok: finalOk,
      verdict: proof.verdict,
      verdictDetail: proof.verdictDetail,
      reviewSummary,
      skillsUsed: skillNames
    });
  }
}

module.exports = { Orchestrator, getEnrichedEnv };
