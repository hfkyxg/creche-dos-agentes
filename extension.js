const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const https = require('https');
const { spawn, exec } = require('child_process');

const EXT_VERSION = (() => {
  try { return require('./package.json').version || '4.1.0'; } catch { return '4.1.0'; }
})();

let currentPanel = undefined;
let sidebarView = undefined;
let statusBtn = undefined;
let immersionEnabled = true;
let lastAtmosphereKey = '';
const runningProcs = new Map();

function getWorkspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length > 0 ? folders[0].uri.fsPath : process.cwd();
}

function getActiveEditorRelPath() {
  const ed = vscode.window.activeTextEditor;
  if (!ed || !ed.document || ed.document.isUntitled) return '';
  const root = getWorkspaceRoot();
  const rel = path.relative(root, ed.document.uri.fsPath).replace(/\\/g, '/');
  return rel.startsWith('..') ? path.basename(ed.document.uri.fsPath) : rel;
}

// ==============================================================================
// IMERSÃO TOTAL NA IDE (Colore TitleBar, Explorer, Painel Direito e StatusBar)
// ==============================================================================
async function applyIdeAtmosphere(enabled, accentColor = '#38bdf8') {
  immersionEnabled = enabled;
  const key = `${enabled ? 'on' : 'off'}:${String(accentColor || '').toLowerCase()}`;
  if (key === lastAtmosphereKey) return;

  const config = vscode.workspace.getConfiguration();
  const current = Object.assign({}, config.get('workbench.colorCustomizations') || {});

  const managedKeys = [
    'titleBar.activeBackground', 'titleBar.inactiveBackground', 'titleBar.activeForeground', 'titleBar.border',
    'activityBar.background', 'activityBar.foreground', 'activityBar.inactiveForeground', 'activityBar.activeBorder', 'activityBar.border',
    'sideBar.background', 'sideBar.foreground', 'sideBar.border', 'sideBarSectionHeader.background', 'sideBarSectionHeader.border',
    'auxiliaryBar.background', 'auxiliaryBar.border', 'auxiliaryBarTitle.foreground',
    'editor.background', 'editorGroupHeader.tabsBackground', 'editorGroupHeader.tabsBorder',
    'tab.activeBackground', 'tab.inactiveBackground', 'tab.activeBorderTop', 'tab.border',
    'panel.background', 'panel.border',
    'statusBar.background', 'statusBar.foreground', 'statusBar.border', 'statusBar.noFolderBackground'
  ];

  if (!enabled) {
    for (const k of managedKeys) delete current[k];
  } else {
    Object.assign(current, {
      'titleBar.activeBackground': '#0b1120',
      'titleBar.inactiveBackground': '#090e1a',
      'titleBar.activeForeground': '#e2e8f0',
      'titleBar.border': '#1e293b',

      'activityBar.background': '#0b1120',
      'activityBar.foreground': accentColor,
      'activityBar.inactiveForeground': '#64748b',
      'activityBar.activeBorder': accentColor,
      'activityBar.border': '#1e293b',

      'sideBar.background': '#0d1426',
      'sideBar.foreground': '#cbd5e1',
      'sideBar.border': '#1e293b',
      'sideBarSectionHeader.background': '#111b33',
      'sideBarSectionHeader.border': '#1e293b',

      'auxiliaryBar.background': '#0d1426',
      'auxiliaryBar.border': '#1e293b',
      'auxiliaryBarTitle.foreground': '#e2e8f0',

      'editor.background': '#0b1120',
      'editorGroupHeader.tabsBackground': '#0d1426',
      'editorGroupHeader.tabsBorder': '#1e293b',
      'tab.activeBackground': '#131d36',
      'tab.inactiveBackground': '#0d1426',
      'tab.activeBorderTop': accentColor,
      'tab.border': '#1e293b',

      'panel.background': '#0b1120',
      'panel.border': '#1e293b',

      'statusBar.background': '#0f172a',
      'statusBar.noFolderBackground': '#0f172a',
      'statusBar.foreground': '#e2e8f0',
      'statusBar.border': accentColor
    });
  }

  await config.update('workbench.colorCustomizations', current, vscode.ConfigurationTarget.Global);
  lastAtmosphereKey = key;
}

function updateStatusBar(agentName = '', status = 'idle') {
  if (!statusBtn) return;
  if (status === 'working') {
    statusBtn.text = `$(sync~spin) 🌿 ${agentName} trabalhando...`;
  } else if (status === 'alert') {
    statusBtn.text = `$(warning) 🌿 ${agentName} precisa de você!`;
  } else {
    statusBtn.text = '$(sparkle) 🌿 Creche dos Agentes';
  }
}

function getEnhancedEnv() {
  const extra = fs.existsSync('E:\\npm-global') ? 'E:\\npm-global;' : '';
  return { ...process.env, PATH: `${extra}${process.env.PATH || ''}`, FORCE_COLOR: '0' };
}

function runShell(cmd, cwd, timeoutMs = 15000) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: getEnhancedEnv(), windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

function checkPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(500);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => { socket.destroy(); resolve(false); });
    socket.connect(port, host);
  });
}

function fetchJson(url, headers = {}, timeoutMs = 2000) {
  return new Promise((resolve) => {
    try {
      const lib = url.startsWith('https://') ? https : http;
      const req = lib.get(url, { headers, timeout: timeoutMs }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try { resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: JSON.parse(data) }); }
          catch { resolve({ ok: false, status: res.statusCode, data: null }); }
        });
      });
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0, data: null }); });
      req.on('error', () => { resolve({ ok: false, status: 0, data: null }); });
    } catch {
      resolve({ ok: false, status: 0, data: null });
    }
  });
}

async function getProviderTelemetry(omniOnline) {
  let omniModelsCount = 0;
  if (omniOnline) {
    const res = await fetchJson('http://127.0.0.1:20128/v1/models');
    if (res.ok && res.data && Array.isArray(res.data.data)) {
      omniModelsCount = res.data.data.length;
    }
  }

  const orKey = process.env.OPENROUTER_API_KEY || '';
  const openRouter = { configured: Boolean(orKey), usage: null, limit: null, remaining: null, isFreeTier: null };
  if (orKey) {
    const res = await fetchJson('https://openrouter.ai/api/v1/key', { Authorization: `Bearer ${orKey}` });
    if (res.ok && res.data && res.data.data) {
      const d = res.data.data;
      openRouter.usage = typeof d.usage === 'number' ? d.usage : null;
      openRouter.limit = typeof d.limit === 'number' ? d.limit : null;
      openRouter.remaining = typeof d.limit_remaining === 'number' ? d.limit_remaining : null;
      openRouter.isFreeTier = typeof d.is_free_tier === 'boolean' ? d.is_free_tier : null;
    }
  }

  return { omniOnline, omniModelsCount, openRouter };
}

function parseRealTokenUsage(text) {
  const s = String(text || '');
  const totalMatch = s.match(/"total_tokens"\s*:\s*(\d+)/i);
  if (totalMatch) return parseInt(totalMatch[1], 10);

  const inMatch = s.match(/"(?:input_tokens|prompt_tokens)"\s*:\s*(\d+)/i);
  const outMatch = s.match(/"(?:output_tokens|completion_tokens)"\s*:\s*(\d+)/i);
  if (inMatch || outMatch) {
    return (inMatch ? parseInt(inMatch[1], 10) : 0) + (outMatch ? parseInt(outMatch[1], 10) : 0);
  }

  const genericMatch = s.match(/\btokens?\s*[:=]\s*(\d+)\b/i);
  if (genericMatch) return parseInt(genericMatch[1], 10);
  return 0;
}

const PROVIDER_MODEL_POOLS = {
  opencode: [
    'opencode/deepseek-v4.1-flash-free',
    'opencode/nemotron-3.5-lightning-free',
    'opencode/nemotron-3.5-super-vl-free',
    'opencode/mimo-v2.6-flash-free',
    'opencode/crux-alpha-free',
    'opencode/hy4-flash-free'
  ],
  omniroute: [
    'omniroute/auto',
    'opencode/deepseek-v4.1-flash-free',
    'opencode/nemotron-3.5-super-vl-free'
  ],
  openrouter: [
    'openrouter/auto',
    'opencode/deepseek-v4.1-flash-free'
  ]
};

function extractModelFromTemplate(tpl) {
  const m = String(tpl || '').match(/-m\s+([^\s"]+)/);
  return m ? m[1] : '';
}

function getIntraProviderFallbacks(tpl) {
  const model = extractModelFromTemplate(tpl);
  if (!model) return [];
  const provider = model.split('/')[0].toLowerCase();
  const pool = PROVIDER_MODEL_POOLS[provider] || PROVIDER_MODEL_POOLS.opencode;
  return pool.filter(m => m !== model).slice(0, 2);
}

async function listAvailableModels(cwd) {
  const defaults = [
    'opencode/deepseek-v4.1-flash-free',
    'opencode/nemotron-3.5-super-vl-free',
    'opencode/nemotron-3.5-lightning-free',
    'opencode/mimo-v2.6-flash-free',
    'opencode/crux-alpha-free',
    'omniroute/auto',
    'openrouter/auto'
  ];
  const res = await runShell('opencode models', cwd);
  if (!res.ok || !res.stdout) return defaults;
  const parsed = res.stdout.split(/\r?\n/).map(s => s.trim()).filter(s => s && /(free|omniroute|openrouter\/auto|deepseek)/i.test(s));
  const merged = Array.from(new Set([...defaults, ...parsed])).slice(0, 25);
  return merged;
}

async function checkCliAvailability(cwd) {
  const tools = ['opencode', 'omniroute', 'gemini', 'claude', 'codex', 'git'];
  const entries = await Promise.all(tools.map(async (t) => {
    const res = await runShell(process.platform === 'win32' ? `where ${t}` : `which ${t}`, cwd, 5000);
    return [t, res.ok];
  }));
  return Object.fromEntries(entries);
}

function listInstalledSkills(rootDir) {
  const found = new Set();
  const dirs = [
    path.join(os.homedir(), '.gemini', 'config', 'skills'),
    path.join(os.homedir(), '.agents', 'skills'),
    path.join(os.homedir(), '.claude', 'skills'),
    path.join(rootDir, '.agents', 'skills'),
    path.join(rootDir, '.claude', 'skills')
  ];
  for (const base of dirs) {
    if (!fs.existsSync(base)) continue;
    let entries = [];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory() && fs.existsSync(path.join(base, e.name, 'SKILL.md'))) found.add(e.name);
    }
  }
  return Array.from(found).sort();
}

async function getGitInfo(cwd) {
  const branchRes = await runShell('git rev-parse --abbrev-ref HEAD', cwd);
  const diffRes = await runShell('git diff', cwd);
  const diffText = diffRes.ok ? diffRes.stdout : '';
  let add = 0, del = 0, files = 0;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('diff --git')) files++;
    else if (line.startsWith('+') && !line.startsWith('+++')) add++;
    else if (line.startsWith('-') && !line.startsWith('---')) del++;
  }
  return { branch: branchRes.ok ? branchRes.stdout.trim() : '', diffText, diffStats: { add, del, files } };
}

function listProjectFiles(rootDir, maxFiles = 60) {
  const ignore = new Set([
    'node_modules', '.git', '.venv', 'dist', 'build', '.next', '__pycache__', 'out', 'coverage',
    '.env', '.npmrc', '.netrc', '.git-credentials', 'id_rsa', 'id_ed25519'
  ]);
  const binaryExts = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.pdf', '.zip', '.gz', '.7z', '.rar',
    '.exe', '.dll', '.so', '.dylib', '.wasm', '.woff', '.woff2', '.ttf', '.eot', '.otf',
    '.mp3', '.mp4', '.mov', '.avi', '.wav', '.ogg', '.vsix', '.class', '.jar', '.pyc', '.node', '.lnk',
    '.pem', '.key', '.p12', '.pfx'
  ]);
  const maxTotalBytes = 2 * 1024 * 1024;
  const results = {};
  let totalBytes = 0;

  function walk(dir, depth = 0) {
    if (depth > 3 || Object.keys(results).length >= maxFiles || totalBytes >= maxTotalBytes) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (ignore.has(entry.name) || entry.name.startsWith('.env.')) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (!binaryExts.has(path.extname(entry.name).toLowerCase()) && Object.keys(results).length < maxFiles && totalBytes < maxTotalBytes) {
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile() || stat.size > 96 * 1024 || totalBytes + stat.size > maxTotalBytes) continue;
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes('\u0000')) continue;
          results[rel] = content;
          totalBytes += stat.size;
        } catch {}
      }
    }
  }
  walk(rootDir);
  return results;
}

function classifyTask(task, fileCount) {
  const text = String(task || '').trim();
  const lower = text.toLowerCase();
  const words = text ? text.split(/\s+/).length : 0;
  let score = 0;
  const reasons = [];

  const complexRegex = /\b(arquitetura|refator\w*|refactor\w*|migra\w*|seguran\w*|security|vulnerab\w*|performance|otimiz\w*|debug\w*|investiga\w*|engenharia reversa|multi|sistema completo|orquestr\w*|banco de dados|schema|autentic\w*|deploy|ci\/cd|concorr\w*|async|race condition)/i;
  const mediumRegex = /\b(criar|criad\w*|implementa\w*|componente\w*|endpoint\w*|rota\w*|api|teste\w*|unit\w*|integra\w*|integre|hook\w*|modal\w*|crud|formul[aá]rio\w*|validar|valid[aá]\w*|feature\w*|funcionalidade\w*)/i;
  const simpleRegex = /\b(corrigir typo|renome\w*|explica\w*|resum\w*|comentario\w*|css|cor|cores?|padding|margem|texto|titulo\w*|pequeno|simples|rapido|r[aá]pido|format\w*|lint)\b/i;

  if (complexRegex.test(lower)) { score += 3; reasons.push('raciocínio profundo/arquitetura'); }
  if (mediumRegex.test(lower))  { score += 1.5; reasons.push('implementação de código'); }
  if (simpleRegex.test(lower) && !complexRegex.test(lower)) { score -= 1.5; reasons.push('ajuste rápido e direto'); }
  if (words >= 28) { score += 2; reasons.push('prompt extenso'); }
  else if (words >= 12) { score += 1; }
  if (fileCount >= 25 && score >= 1.5) { score += 1; reasons.push(`contexto amplo (${fileCount} arquivos)`); }

  let tier = 'simples';
  if (score >= 3) tier = 'complexa';
  else if (score >= 1.2) tier = 'media';

  return {
    tier,
    reason: reasons.length ? reasons.join(' • ') : (tier === 'simples' ? 'tarefa leve, agente rápido resolve' : 'equilíbrio velocidade/contexto')
  };
}

function buildRouteQueue(agents, tier, cliStatus, omniOnline, busyIds = new Set()) {
  const order = tier === 'complexa' ? ['complexa', 'media', 'simples']
    : tier === 'media' ? ['media', 'simples', 'complexa'] : ['simples', 'media', 'complexa'];

  const scored = agents.map((a) => {
    const tpl = String(a.cmdTemplate || '');
    const bin = String(a.cliBin || tpl.trim().split(/\s+/)[0] || '').toLowerCase();
    const binOk = cliStatus[bin] !== false;
    const needsOmni = /omniroute/i.test(tpl);
    const omniPenalty = needsOmni && !omniOnline ? 50 : 0;
    const busyPenalty = busyIds.has(a.id) ? 200 : 0;
    const tierRank = order.indexOf(a.tier || 'media');
    return { agent: a, priority: (binOk ? 0 : 100) + omniPenalty + busyPenalty + (tierRank === -1 ? 5 : tierRank) };
  });

  scored.sort((x, y) => x.priority - y.priority);
  return scored.map(s => s.agent);
}

function killAgentProc(agentId) {
  const proc = runningProcs.get(agentId);
  if (!proc) return;
  try {
    if (process.platform === 'win32') exec(`taskkill /pid ${proc.pid} /T /F`);
    else proc.kill('SIGTERM');
  } catch {}
  runningProcs.delete(agentId);
}

function killAllProcs() {
  for (const id of Array.from(runningProcs.keys())) killAgentProc(id);
}

function sanitizeForShell(text) {
  let s = String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ');
  if (process.platform === 'win32') {
    s = s.replace(/[%!^&|<>()]/g, ' ');
  } else {
    s = s.replace(/[;|&<>()`]/g, ' ').replace(/([\\$])/g, '\\$1');
  }
  return s;
}

function buildCommandFromTemplate(tpl, task, activeEditorFile, agentSkills = []) {
  const parts = [];
  if (Array.isArray(agentSkills) && agentSkills.length) parts.push(`[Skills ativas: ${agentSkills.join(', ')}]`);
  if (activeEditorFile) parts.push(`[Arquivo ativo no editor: ${activeEditorFile}]`);
  const withContext = parts.length ? `${parts.join(' ')} ${task}` : task;
  const safeTask = sanitizeForShell(withContext);
  const template = String(tpl || '');
  return template.includes('{prompt}') ? template.replace(/\{prompt\}/g, safeTask) : `${template} "${safeTask}"`;
}

function isDangerousCommand(cmd) {
  return /\b(?:rm\s+-rf|git\s+push\s+.*--force|git\s+reset\s+--hard|del\s+\/[sfq]|remove-item\s+.*-recurse|drop\s+table|shutdown|format\s+[a-z]:)/i.test(String(cmd || ''));
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

function spawnStreamed(panel, agentId, commandStr, cwd, source, onCloseCallback, onTokensCallback) {
  killAgentProc(agentId);
  let settled = false;
  const finish = (code) => {
    if (settled) return;
    settled = true;
    if (onCloseCallback) onCloseCallback(code);
  };
  const post = (msg) => {
    try { panel.webview.postMessage(msg); } catch {}
  };

  let proc;
  try {
    proc = spawn(commandStr, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'], env: getEnhancedEnv(), windowsHide: true });
  } catch (err) {
    post({ type: 'processOutput', agentId, source, text: `Erro ao iniciar comando: ${err.message}`, isErr: true });
    finish(-1);
    return;
  }
  runningProcs.set(agentId, proc);

  const onData = (raw, isErr) => {
    post({ type: 'processOutput', agentId, source, text: stripAnsi(raw), isErr });
    const exactTokens = parseRealTokenUsage(raw);
    if (exactTokens > 0) {
      post({ type: 'tokenTelemetry', agentId, exactTokens, source });
      if (onTokensCallback) onTokensCallback(agentId, exactTokens);
    }
  };

  proc.stdout.on('data', (chunk) => onData(chunk.toString('utf8'), false));
  proc.stderr.on('data', (chunk) => onData(chunk.toString('utf8'), true));
  proc.on('error', (err) => {
    if (runningProcs.get(agentId) !== proc) return;
    runningProcs.delete(agentId);
    post({ type: 'processOutput', agentId, source, text: `Erro ao iniciar comando: ${err.message}`, isErr: true });
    finish(-1);
  });
  proc.on('close', (code) => {
    if (runningProcs.get(agentId) !== proc) return;
    runningProcs.delete(agentId);
    finish(code ?? -1);
  });
}

// Mini-Habitat na Sidebar Esquerda (Activity Bar)
function getSidebarHtml() {
  return `<!DOCTYPE html>
  <html lang="pt-BR"><head><meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
  <style>
    body{margin:0;padding:12px;background:#0d1426;color:#e2e8f0;font-family:system-ui,sans-serif;font-size:12px;}
    .card{background:rgba(255,255,255,0.05);border:1px solid rgba(148,163,184,0.16);border-radius:12px;padding:10px;margin-bottom:8px;cursor:pointer;transition:.2s;}
    .card:hover{background:rgba(56,189,248,0.12);border-color:rgba(56,189,248,0.4);}
    .btn{width:100%;padding:8px 10px;border-radius:10px;border:none;font-weight:600;font-size:12px;cursor:pointer;margin-bottom:8px;}
    .btn-primary{background:linear-gradient(90deg,#38bdf8,#a78bfa);color:#0f172a;}
    .btn-ghost{background:rgba(255,255,255,0.06);color:#cbd5e1;border:1px solid rgba(148,163,184,0.18);}
    .muted{color:#94a3b8;font-size:11px;}
    .title{font-weight:700;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;}
  </style></head><body>
    <div class="title"><span>🌿 Habitat dos Agentes</span><span class="muted">v${EXT_VERSION}</span></div>
    <button id="btn-open-main" class="btn btn-primary">Abrir Habitat Completo</button>
    <button id="btn-toggle-immersion" class="btn btn-ghost">✨ Alternar Imersão IDE</button>
    <div id="list" class="muted" style="margin-top:8px;">Sincronizado com o Auto-Router.</div>
    <script>
      const api = acquireVsCodeApi();
      function send(type, extra){ api.postMessage(Object.assign({type: type}, extra || {})); }
      function el(tag, cls, text){ var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
      document.getElementById('btn-open-main').addEventListener('click', function(){ send('openMain'); });
      document.getElementById('btn-toggle-immersion').addEventListener('click', function(){ send('toggleImmersion'); });
      window.addEventListener('message', function(e){
        var m = e.data || {};
        if (m.type === 'sidebarAgents' && Array.isArray(m.agents)) {
          var list = document.getElementById('list');
          list.innerHTML = '';
          var enabled = m.agents.filter(function(a){ return a && a.enabled; });
          if (!enabled.length) { list.textContent = 'Nenhum agente ativo.'; return; }
          enabled.forEach(function(a){
            var card = el('div', 'card');
            var head = el('div');
            head.style.display = 'flex';
            head.style.justifyContent = 'space-between';
            head.style.gap = '6px';
            head.appendChild(el('strong', null, String(a.name || a.id || '')));
            var tier = el('span', null, String(a.tier || 'media'));
            tier.style.color = /^#[0-9a-fA-F]{3,8}$/.test(String(a.color || '')) ? a.color : '#38bdf8';
            head.appendChild(tier);
            card.appendChild(head);
            card.appendChild(el('div', 'muted', String(a.role || '')));
            card.addEventListener('click', function(){ send('focusAgent', { agentId: a.id }); });
            list.appendChild(card);
          });
        }
      });
      send('ready');
    </script>
  </body></html>`;
}

function activate(context) {
  statusBtn = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBtn.text = '$(sparkle) 🌿 Creche dos Agentes';
  statusBtn.tooltip = `Abrir Creche dos Agentes v${EXT_VERSION} (Ctrl+Shift+Alt+C)`;
  statusBtn.command = 'crecheDosBots.open';
  statusBtn.show();
  context.subscriptions.push(statusBtn);

  // Aplica a imersão automaticamente ao abrir a IDE se estava ligada
  immersionEnabled = context.globalState.get('crecheDosAgentes.immersion', true);
  if (immersionEnabled) {
    applyIdeAtmosphere(true, '#38bdf8').catch(() => {});
  }

  // Registra o Mini-Habitat na barra lateral esquerda
  const sidebarProvider = {
    resolveWebviewView(webviewView) {
      sidebarView = webviewView;
      webviewView.webview.options = { enableScripts: true };
      webviewView.webview.html = getSidebarHtml();
      webviewView.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'openMain') vscode.commands.executeCommand('crecheDosBots.open');
        if (msg.type === 'toggleImmersion') vscode.commands.executeCommand('crecheDosBots.toggleImmersion');
        if (msg.type === 'focusAgent') {
          await vscode.commands.executeCommand('crecheDosBots.open');
          setTimeout(() => currentPanel?.webview.postMessage({ type: 'focusAgent', agentId: msg.agentId }), 250);
        }
        if (msg.type === 'ready') {
          const saved = context.globalState.get('crecheDosAgentes.agents.v30', null);
          if (saved) webviewView.webview.postMessage({ type: 'sidebarAgents', agents: saved });
        }
      });
    }
  };
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('crecheAgentesSidebar', sidebarProvider));

  // Escuta trocas de arquivo no Editor e salvamentos em toda a IDE
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => {
      if (currentPanel) currentPanel.webview.postMessage({ type: 'activeEditorChanged', file: getActiveEditorRelPath() });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('crecheDosBots.toggleImmersion', async () => {
      const next = !immersionEnabled;
      await context.globalState.update('crecheDosAgentes.immersion', next);
      await applyIdeAtmosphere(next, '#38bdf8');
      currentPanel?.webview.postMessage({ type: 'immersionChanged', active: next });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('crecheDosBots.startOmniRoute', () => {
      const term = vscode.window.createTerminal({ name: 'OmniRoute Gateway' });
      term.show();
      term.sendText('omniroute');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('crecheDosBots.open', () => {
      if (currentPanel) { currentPanel.reveal(vscode.ViewColumn.One); return; }

      const mediaRoot = vscode.Uri.joinPath(context.extensionUri, 'media');
      currentPanel = vscode.window.createWebviewPanel(
        'crecheDosAgentes',
        '🌿 Creche dos Agentes',
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [mediaRoot] }
      );

      const htmlPath = path.join(context.extensionPath, 'media', 'index.html');
      if (fs.existsSync(htmlPath)) {
        let html = fs.readFileSync(htmlPath, 'utf8');
        const cssUri = currentPanel.webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'tailwind.css'));
        const toneUri = currentPanel.webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'vendor', 'Tone.min.js'));
        html = html
          .replace(/__CSP_SOURCE__/g, currentPanel.webview.cspSource)
          .replace(/\.\/tailwind\.css/g, cssUri.toString())
          .replace(/\.\/vendor\/Tone\.min\.js/g, toneUri.toString());
        currentPanel.webview.html = html;
      } else {
        currentPanel.webview.html = '<html><body style="background:#0b1120;color:#fff;padding:24px;font-family:sans-serif;"><h2>media/index.html ausente no pacote da extensão.</h2></body></html>';
      }

      const tokenStatsKey = 'crecheDosAgentes.tokenStats.v31';
      let pendingExact = { total: 0, byAgent: {} };
      let exactFlushTimer = null;
      const flushExactTokens = async () => {
        if (exactFlushTimer) { clearTimeout(exactFlushTimer); exactFlushTimer = null; }
        if (!pendingExact.total) return;
        const batch = pendingExact;
        pendingExact = { total: 0, byAgent: {} };
        const stats = Object.assign({}, context.globalState.get(tokenStatsKey, { totalExact: 0, byAgent: {} }));
        stats.totalExact = (stats.totalExact || 0) + batch.total;
        stats.byAgent = Object.assign({}, stats.byAgent || {});
        for (const [id, n] of Object.entries(batch.byAgent)) stats.byAgent[id] = (stats.byAgent[id] || 0) + n;
        await context.globalState.update(tokenStatsKey, stats);
      };
      const recordExactTokens = (agentId, exactTokens) => {
        if (!exactTokens || exactTokens <= 0) return;
        pendingExact.total += exactTokens;
        pendingExact.byAgent[agentId] = (pendingExact.byAgent[agentId] || 0) + exactTokens;
        if (exactFlushTimer) return;
        exactFlushTimer = setTimeout(() => { flushExactTokens().catch(() => {}); }, 800);
      };

      const sendWorkspaceSnapshot = async () => {
        if (!currentPanel) return;
        await flushExactTokens();
        const root = getWorkspaceRoot();
        const [git, cliStatus, omniRouteOnline] = await Promise.all([
          getGitInfo(root), checkCliAvailability(root), checkPortOpen(20128)
        ]);
        const providerTelemetry = await getProviderTelemetry(omniRouteOnline);
        const files = listProjectFiles(root);
        const installedSkills = listInstalledSkills(root);
        const tokenStats = context.globalState.get(tokenStatsKey, { totalExact: 0, byAgent: {} });
        currentPanel.webview.postMessage({
          type: 'workspaceUpdate',
          files, branch: git.branch, diffText: git.diffText, diffStats: git.diffStats,
          cliStatus, omniRouteOnline, providerTelemetry, tokenStats, installedSkills
        });
      };

      let saveTimer = null;
      const saveSub = vscode.workspace.onDidSaveTextDocument(() => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { saveTimer = null; sendWorkspaceSnapshot().catch(() => {}); }, 500);
      });

      currentPanel.webview.onDidReceiveMessage(async (msg) => {
        const root = getWorkspaceRoot();

        if (msg.type === 'init') {
          await flushExactTokens();
          const [git, cliStatus, omniRouteOnline, availableModels] = await Promise.all([
            getGitInfo(root), checkCliAvailability(root), checkPortOpen(20128), listAvailableModels(root)
          ]);
          const providerTelemetry = await getProviderTelemetry(omniRouteOnline);
          const files = listProjectFiles(root);
          const installedSkills = listInstalledSkills(root);
          const savedAgents = context.globalState.get('crecheDosAgentes.agents.v30', null);
          const tokenStats = context.globalState.get(tokenStatsKey, { totalExact: 0, byAgent: {} });
          currentPanel.webview.postMessage({
            type: 'initData',
            workspacePath: root, branch: git.branch, activeEditorFile: getActiveEditorRelPath(),
            immersionActive: immersionEnabled, diffText: git.diffText, diffStats: git.diffStats,
            files, cliStatus, omniRouteOnline, providerTelemetry, tokenStats, installedSkills, savedAgents, availableModels
          });
          if (savedAgents && sidebarView) sidebarView.webview.postMessage({ type: 'sidebarAgents', agents: savedAgents });
        }

        if (msg.type === 'toggleImmersion') {
          await context.globalState.update('crecheDosAgentes.immersion', Boolean(msg.active));
          await applyIdeAtmosphere(Boolean(msg.active), '#38bdf8');
        }

        if (msg.type === 'syncAgentAccent') {
          updateStatusBar(msg.name, msg.status);
          if (immersionEnabled && msg.color) {
            const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(msg.color)) ? msg.color : '#38bdf8';
            applyIdeAtmosphere(true, msg.status === 'alert' ? '#fbbf24' : safeColor).catch(() => {});
          }
        }

        if (msg.type === 'openFileInEditor' && msg.relPath) {
          const rootAbs = path.resolve(root);
          const full = path.resolve(rootAbs, String(msg.relPath));
          const rel = path.relative(rootAbs, full);
          if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(full) && fs.statSync(full).isFile()) {
            const doc = await vscode.workspace.openTextDocument(full);
            await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
          }
        }

        if (msg.type === 'refreshWorkspace') await sendWorkspaceSnapshot();
        if (msg.type === 'saveConfig' && Array.isArray(msg.agents)) {
          await context.globalState.update('crecheDosAgentes.agents.v30', msg.agents);
          sidebarView?.webview.postMessage({ type: 'sidebarAgents', agents: msg.agents });
        }
        if (msg.type === 'startOmniRoute') vscode.commands.executeCommand('crecheDosBots.startOmniRoute');
        if (msg.type === 'stopProcess') killAgentProc(msg.agentId);
        if (msg.type === 'stopAll') { killAllProcs(); updateStatusBar('', 'idle'); }

        if (msg.type === 'runTerminalCmd') {
          if (typeof msg.cmd !== 'string' || !msg.cmd.trim()) return;
          if (isDangerousCommand(msg.cmd) && msg.approved !== true) {
            currentPanel?.webview.postMessage({ type: 'processOutput', agentId: msg.agentId, source: 'terminal', text: 'Comando sensível bloqueado pelo host: aprovação explícita obrigatória.', isErr: true });
            return;
          }
          const cmdToRun = msg.cmd;
          spawnStreamed(currentPanel, msg.agentId, cmdToRun, root, 'terminal', async (code) => {
            currentPanel?.webview.postMessage({ type: 'processDone', agentId: msg.agentId, source: 'terminal', ok: code === 0, code, taskSummary: cmdToRun });
            await sendWorkspaceSnapshot();
          });
        }

        if (msg.type === 'runAutoRoutedTask') {
          const agents = Array.isArray(msg.agents) && msg.agents.length ? msg.agents : [];
          if (!agents.length) return;

          const [cliStatus, omniOnline] = await Promise.all([checkCliAvailability(root), checkPortOpen(20128)]);
          const fileCount = Object.keys(listProjectFiles(root)).length;
          const classification = classifyTask(msg.task, fileCount);

          let queue = [];
          const busyIds = new Set(Array.from(runningProcs.keys()));
          if (msg.mode === 'manual') {
            const chosen = agents.find(a => a.id === msg.manualAgentId) || agents[0];
            queue = [chosen];
          } else {
            queue = buildRouteQueue(agents, classification.tier, cliStatus, omniOnline, busyIds);
          }

          const rawOverride = msg.overrideModel && msg.overrideModel !== 'auto' ? String(msg.overrideModel) : '';
          const overrideModel = /^[A-Za-z0-9._\-\/]+$/.test(rawOverride) ? rawOverride : '';

          const runAttempt = (idx, modelAttempt = 0) => {
            const ag = queue[idx];
            if (!ag || !currentPanel) return;
            const isFallback = idx > 0;
            updateStatusBar(ag.name, 'working');
            if (immersionEnabled && ag.color) {
              const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(ag.color)) ? ag.color : '#38bdf8';
              applyIdeAtmosphere(true, safeColor).catch(() => {});
            }

            const baseTpl = overrideModel ? `opencode run -m ${overrideModel} "{prompt}"` : ag.cmdTemplate;
            const intraFallbacks = getIntraProviderFallbacks(baseTpl);
            const activeModel = modelAttempt === 0
              ? extractModelFromTemplate(baseTpl)
              : intraFallbacks[modelAttempt - 1];
            const effectiveTpl = modelAttempt === 0
              ? baseTpl
              : `opencode run -m ${activeModel} "{prompt}"`;

            if (modelAttempt === 0) {
              const reasonBase = isFallback ? 'agente anterior falhou, assumindo automaticamente' : classification.reason;
              currentPanel.webview.postMessage({
                type: 'routeChosen', agentId: ag.id, tier: classification.tier,
                reason: activeModel ? `${reasonBase} • modelo: ${activeModel}` : reasonBase,
                task: msg.task, isFallback
              });
            }

            const cmd = buildCommandFromTemplate(effectiveTpl, msg.task, msg.activeEditorFile, ag.skills);
            spawnStreamed(currentPanel, ag.id, cmd, root, 'orchestrator', async (code) => {
              const ok = code === 0;
              const canRotateModel = !ok && modelAttempt < intraFallbacks.length;
              if (canRotateModel) {
                const nextModel = intraFallbacks[modelAttempt];
                currentPanel?.webview.postMessage({
                  type: 'modelRotated',
                  agentId: ag.id,
                  fromModel: activeModel || 'padrão',
                  toModel: nextModel
                });
                runAttempt(idx, modelAttempt + 1);
                return;
              }
              const willFallback = !ok && msg.mode === 'auto' && idx + 1 < queue.length;
              if (!willFallback) updateStatusBar(ag.name, ok ? 'idle' : 'alert');
              let validationSummary = '';
              if (ok) {
                const stRes = await runShell('git status --short', root);
                const changed = stRes.ok ? stRes.stdout.split(/\r?\n/).filter(Boolean).length : 0;
                validationSummary = changed > 0 ? `Validado • ${changed} arquivo(s) alterado(s) no workspace` : 'Validado • workspace limpo';
              }
              currentPanel?.webview.postMessage({
                type: 'processDone', agentId: ag.id, source: 'orchestrator',
                ok, code, willFallback, taskSummary: msg.task, validationSummary
              });
              if (willFallback) runAttempt(idx + 1, 0);
              else await sendWorkspaceSnapshot();
            }, recordExactTokens);
          };

          runAttempt(0, 0);
        }

        if (msg.type === 'gitAccept') {
          await runShell('git add -A', root);
          vscode.window.showInformationMessage('Creche dos Agentes: git add -A executado.');
          await sendWorkspaceSnapshot();
        }
        if (msg.type === 'gitRevert') {
          const choice = await vscode.window.showWarningMessage(
            'Creche dos Agentes: reverter todas as alterações rastreadas do workspace?',
            { modal: true },
            'Reverter'
          );
          if (choice !== 'Reverter') return;
          await runShell('git checkout -- .', root);
          vscode.window.showWarningMessage('Creche dos Agentes: alterações revertidas.');
          await sendWorkspaceSnapshot();
        }
      }, undefined, context.subscriptions);

      currentPanel.onDidDispose(() => {
        if (saveTimer) clearTimeout(saveTimer);
        if (exactFlushTimer) clearTimeout(exactFlushTimer);
        flushExactTokens().catch(() => {});
        saveSub.dispose();
        killAllProcs();
        updateStatusBar('', 'idle');
        currentPanel = undefined;
      }, null, context.subscriptions);
    })
  );
}

function deactivate() { killAllProcs(); }

module.exports = {
  activate,
  deactivate,
  _internals: {
    classifyTask,
    buildRouteQueue,
    buildCommandFromTemplate,
    sanitizeForShell,
    parseRealTokenUsage,
    extractModelFromTemplate,
    getIntraProviderFallbacks,
    isDangerousCommand,
    stripAnsi,
    listProjectFiles,
    listInstalledSkills
  }
};
