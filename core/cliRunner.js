const { spawn, exec } = require('child_process'); const path = require('path'); const os = require('os');

function getEnrichedEnv() { const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' }; const extra = []; if (process.platform === 'win32') { const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'); extra.push('E:\\npm-global', path.join(appData, 'npm'), path.join(os.homedir(), '.local', 'bin')); } else { extra.push('/usr/local/bin', path.join(os.homedir(), '.local', 'bin')); } const sep = process.platform === 'win32' ? ';' : ':'; const cur = env.PATH || env.Path || ''; const merged = [...extra.filter(p => !cur.includes(p)), cur].filter(Boolean).join(sep); env.PATH = merged; if (process.platform === 'win32') env.Path = merged; return env; }

function stripAnsi(str) { return String(str || '').replace(/\x1B[[0-?]*[ -/]*[@-\~]/g, '').replace(/\r/g, ''); }

function extractErrorSnippet(rawText) { const clean = stripAnsi(rawText).trim(); if (!clean) return 'sem saída de erro (verifique modelo/login da CLI)'; const lines = clean.split('\n').map(l => l.trim()).filter(Boolean); const errLine = lines.find(l => /(error|erro|failed|tool calling|auth|login|api key|quota|model|not found|unsupported|no longer supported|401|403|404|429|500|enoent|econnrefused)/i.test(l)); return (errLine || lines[lines.length - 1]).slice(0, 170); }

function resolveStdinCommand(cmdTemplate) { let cmd = String(cmdTemplate || '').trim(); cmd = cmd.replace(/\s+"?{prompt}"?/g, '').trim(); cmd = cmd.replace(/\s+-p\s*\$/i, '').trim(); if (/^gemini(\b|$)/i.test(cmd) && !/(--yolo|\s-y(\b|$))/i.test(cmd)) cmd = `${cmd} --yolo`; return cmd; }

function runAgentViaStdin({ agent, prompt, cwd, timeoutMs = 180000, onData, onHeartbeat, runningProcs }) { return new Promise((resolve) => { const cmd = resolveStdinCommand(agent.cmdTemplate); const start = Date.now(); let combined = ''; let settled = false;

const proc = spawn(cmd, { cwd, shell: true, env: getEnrichedEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
if (runningProcs && agent.id) runningProcs.set(agent.id, proc);

const finish = (code, extraMsg = '') => {
  if (settled) return;
  settled = true;
  clearTimeout(idleTimer);
  clearTimeout(maxTimer);
  clearInterval(hb);
  if (runningProcs && agent.id) runningProcs.delete(agent.id);
  if (extraMsg) combined += `\n${extraMsg}`;
  const duration = Math.max(1, Math.round((Date.now() - start) / 1000));
  const cleanOut = stripAnsi(combined).trim();
  const tokens = Math.max(1, Math.ceil((String(prompt || '').length + cleanOut.length) / 4));
  resolve({
    ok: code === 0,
    code,
    cmdUsed: cmd,
    output: cleanOut,
    errorSnippet: code === 0 ? '' : extractErrorSnippet(cleanOut),
    duration,
    tokens
  });
};

const killProc = (reason) => {
  try {
    if (process.platform === 'win32') exec(`taskkill /pid ${proc.pid} /T /F`);
    else proc.kill('SIGTERM');
  } catch {}
  finish(-2, reason);
};

const idleTimeoutMs = 120000;
const maxTimeoutMs = Math.max(timeoutMs, 600000);
const hb = setInterval(() => { if (onHeartbeat) onHeartbeat(Math.round((Date.now() - start) / 1000)); }, 5000);
let idleTimer = setTimeout(() => killProc(`[TIMEOUT] Sem saída por ${Math.round(idleTimeoutMs / 1000)}s.`), idleTimeoutMs);
const maxTimer = setTimeout(() => killProc(`[TIMEOUT] Limite máximo de ${Math.round(maxTimeoutMs / 1000)}s excedido.`), maxTimeoutMs);
const resetIdle = () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => killProc(`[TIMEOUT] Sem saída por ${Math.round(idleTimeoutMs / 1000)}s.`), idleTimeoutMs);
};

proc.stdout.on('data', (c) => { resetIdle(); const t = stripAnsi(c.toString('utf8')); combined += t; if (onData) onData(t, false); });
proc.stderr.on('data', (c) => { resetIdle(); const t = stripAnsi(c.toString('utf8')); combined += t; if (onData) onData(t, true); });
proc.on('error', (err) => finish(-1, `Erro ao iniciar (${cmd}): ${err.message}`));
proc.on('close', (code) => finish(code ?? -1));

try {
  proc.stdin.on('error', () => {});
  proc.stdin.write(String(prompt || '') + '\n', 'utf8');
  proc.stdin.end();
} catch (err) {
  finish(-1, `Erro no stdin: ${err.message}`);
}

}); }

module.exports = { getEnrichedEnv, stripAnsi, extractErrorSnippet, resolveStdinCommand, runAgentViaStdin };
