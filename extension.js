const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn, exec } = require('child_process');

const { loadSkills } = require('./core/skillLoader');
const { getGitSnapshot } = require('./core/verifier');
const { Orchestrator, getEnrichedEnv } = require('./core/orchestrator');

let currentPanel = undefined;
let sidebarView = undefined;
let statusBtn = undefined;
let immersionEnabled = true;
let activeOrchestrator = null;
const runningProcs = new Map();

function runExecEnv(cmd, cwd, timeoutMs = 15000) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, timeout: timeoutMs, env: getEnrichedEnv(), maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err ? (err.code || 1) : 0,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim()
      });
    });
  });
}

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

async function applyIdeAtmosphere(enabled, accentColor = '#38bdf8') {
  immersionEnabled = enabled;
  const config = vscode.workspace.getConfiguration();
  const current = Object.assign({}, config.get('workbench.colorCustomizations') || {});
  const managedKeys = [
    'titleBar.activeBackground', 'titleBar.inactiveBackground', 'titleBar.activeForeground', 'titleBar.border',
    'activityBar.background', 'activityBar.foreground', 'activityBar.inactiveForeground', 'activityBar.activeBorder', 'activityBar.border',
    'sideBar.background', 'sideBar.foreground', 'sideBar.border', 'sideBarSectionHeader.background', 'sideBarSectionHeader.border',
    'auxiliaryBar.background', 'auxiliaryBar.border', 'auxiliaryBarTitle.foreground',
    'editor.background', 'editorGroupHeader.tabsBackground', 'editorGroupHeader.tabsBorder',
    'tab.activeBackground', 'tab.inactiveBackground', 'tab.activeBorderTop', 'tab.border',
    'panel.background', 'panel.border', 'statusBar.background', 'statusBar.foreground', 'statusBar.border', 'statusBar.noFolderBackground'
  ];

  if (!enabled) {
    for (const k of managedKeys) delete current[k];
    await config.update('workbench.colorCustomizations', current, vscode.ConfigurationTarget.Global);
    return;
  }

  Object.assign(current, {
    'titleBar.activeBackground': '#0b1120', 'titleBar.inactiveBackground': '#090e1a', 'titleBar.activeForeground': '#e2e8f0', 'titleBar.border': '#1e293b',
    'activityBar.background': '#0b1120', 'activityBar.foreground': accentColor, 'activityBar.inactiveForeground': '#64748b', 'activityBar.activeBorder': accentColor, 'activityBar.border': '#1e293b',
    'sideBar.background': '#0d1426', 'sideBar.foreground': '#cbd5e1', 'sideBar.border': '#1e293b', 'sideBarSectionHeader.background': '#111b33', 'sideBarSectionHeader.border': '#1e293b',
    'auxiliaryBar.background': '#0d1426', 'auxiliaryBar.border': '#1e293b', 'auxiliaryBarTitle.foreground': '#e2e8f0',
    'editor.background': '#0b1120', 'editorGroupHeader.tabsBackground': '#0d1426', 'editorGroupHeader.tabsBorder': '#1e293b',
    'tab.activeBackground': '#131d36', 'tab.inactiveBackground': '#0d1426', 'tab.activeBorderTop': accentColor, 'tab.border': '#1e293b',
    'panel.background': '#0b1120', 'panel.border': '#1e293b',
    'statusBar.background': '#0f172a', 'statusBar.noFolderBackground': '#0f172a', 'statusBar.foreground': '#e2e8f0', 'statusBar.border': accentColor
  });
  await config.update('workbench.colorCustomizations', current, vscode.ConfigurationTarget.Global);
}

function updateStatusBar(text = '$(sparkle) 🌿 Creche V5.1') {
  if (statusBtn) statusBtn.text = text;
}

function checkPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = new net.Socket();
    s.setTimeout(500);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => { s.destroy(); resolve(false); });
    s.connect(port, host);
  });
}

async function checkCliAvailability(cwd) {
  const tools = ['opencode', 'omniroute', 'gemini', 'claude', 'codex', 'git'];
  const status = {};
  for (const t of tools) {
    const res = await runExecEnv(process.platform === 'win32' ? `where ${t}` : `which ${t}`, cwd, 5000);
    status[t] = res.ok;
  }
  return status;
}

async function runPreflightCheck(cwd, agents) {
  const omniOnline = await checkPortOpen(20128);
  const results = [];
  for (const a of agents) {
    const bin = (a.cliBin || a.cmdTemplate.split(' ')[0]).toLowerCase();
    const whereRes = await runExecEnv(process.platform === 'win32' ? `where ${bin}` : `which ${bin}`, cwd, 5000);
    if (!whereRes.ok) {
      results.push({
        id: a.id,
        name: a.name,
        ok: false,
        detail: bin === 'gemini'
          ? 'CLI "gemini" ausente — rode npm i -g @google/gemini-cli ou troque para opencode run -m omniroute/auto "{prompt}"'
          : `CLI "${bin}" não encontrada no PATH`
      });
      continue;
    }
    if (/omniroute/i.test(a.cmdTemplate) && !omniOnline) {
      results.push({ id: a.id, name: a.name, ok: false, detail: 'OmniRoute offline na porta 20128 (clique em OmniRoute no topo)' });
      continue;
    }
    const verRes = await runExecEnv(`${bin} --version`, cwd, 8000);
    if (verRes.ok) {
      results.push({ id: a.id, name: a.name, ok: true, detail: (verRes.stdout || 'CLI OK').split(/\r?\n/)[0].slice(0, 60) });
    } else {
      results.push({ id: a.id, name: a.name, ok: false, detail: (verRes.stderr || `exit ${verRes.code}`).slice(0, 90) });
    }
  }
  return { omniOnline, results };
}

function listProjectFiles(rootDir, maxFiles = 60) {
  const ignore = new Set(['node_modules', '.git', '.venv', 'dist', 'build', '.next', '__pycache__']);
  const results = {};
  function walk(dir, depth = 0) {
    if (depth > 3 || Object.keys(results).length >= maxFiles) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (ignore.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (Object.keys(results).length < maxFiles) {
        try {
          if (fs.statSync(full).size <= 96 * 1024) results[rel] = fs.readFileSync(full, 'utf8');
        } catch {}
      }
    }
  }
  walk(rootDir);
  return results;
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

function getSidebarHtml() {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><style>
    body{margin:0;padding:12px;background:#0d1426;color:#e2e8f0;font-family:system-ui,sans-serif;font-size:12px;}
    .btn{width:100%;padding:8px 10px;border-radius:10px;border:none;font-weight:600;font-size:12px;cursor:pointer;margin-bottom:8px;}
    .btn-primary{background:linear-gradient(90deg,#38bdf8,#a78bfa);color:#0f172a;}
    .btn-ghost{background:rgba(255,255,255,0.06);color:#cbd5e1;border:1px solid rgba(148,163,184,0.18);}
    .card{background:rgba(255,255,255,0.05);border:1px solid rgba(148,163,184,0.16);border-radius:10px;padding:8px;margin-bottom:6px;cursor:pointer;}
    .muted{color:#94a3b8;font-size:11px;}
  </style></head><body>
    <div style="font-weight:700;margin-bottom:8px;">🌿 Creche V5.1 • Mission Control</div>
    <button class="btn btn-primary" onclick="send('openMain')">Abrir Mission Control</button>
    <button class="btn btn-ghost" onclick="send('toggleImmersion')">✨ Alternar Imersão IDE</button>
    <div id="list" class="muted">Sincronizado com o motor V5.1.</div>
    <script>
      const api = acquireVsCodeApi();
      function send(type, extra){ api.postMessage(Object.assign({type}, extra||{})); }
      window.addEventListener('message', e => {
        if (e.data.type === 'sidebarAgents' && Array.isArray(e.data.agents)) {
          document.getElementById('list').innerHTML = e.data.agents.filter(a=>a.enabled).map(a =>
            '<div class="card" onclick="send(\\'focusAgent\\',{agentId:\\''+a.id+'\\'})"><strong>'+a.name+'</strong> <span class="muted">('+a.tier+')</span></div>'
          ).join('');
        }
      });
      send('ready');
    </script></body></html>`;
}

function activate(context) {
  statusBtn = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBtn.text = '$(sparkle) 🌿 Creche V5.1';
  statusBtn.tooltip = 'Abrir Creche dos Agentes V5.1 (Ctrl+Shift+Alt+C)';
  statusBtn.command = 'crecheDosBots.open';
  statusBtn.show();
  context.subscriptions.push(statusBtn);

  immersionEnabled = context.globalState.get('crecheDosAgentes.immersion', true);
  if (immersionEnabled) applyIdeAtmosphere(true, '#38bdf8');

  context.subscriptions.push(vscode.window.registerWebviewViewProvider('crecheAgentesSidebar', {
    resolveWebviewView(wv) {
      sidebarView = wv;
      wv.webview.options = { enableScripts: true };
      wv.webview.html = getSidebarHtml();
      wv.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'openMain') vscode.commands.executeCommand('crecheDosBots.open');
        if (msg.type === 'toggleImmersion') vscode.commands.executeCommand('crecheDosBots.toggleImmersion');
        if (msg.type === 'focusAgent') {
          await vscode.commands.executeCommand('crecheDosBots.open');
          setTimeout(() => currentPanel?.webview.postMessage({ type: 'focusAgent', agentId: msg.agentId }), 250);
        }
        if (msg.type === 'ready') {
          const saved = context.globalState.get('crecheDosAgentes.agents.v51', null);
          if (saved) wv.webview.postMessage({ type: 'sidebarAgents', agents: saved });
        }
      });
    }
  }));

  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(() => {
    currentPanel?.webview.postMessage({ type: 'activeEditorChanged', file: getActiveEditorRelPath() });
  }));

  context.subscriptions.push(vscode.commands.registerCommand('crecheDosBots.toggleImmersion', async () => {
    const next = !immersionEnabled;
    await context.globalState.update('crecheDosAgentes.immersion', next);
    await applyIdeAtmosphere(next, '#38bdf8');
    currentPanel?.webview.postMessage({ type: 'immersionChanged', active: next });
  }));

  context.subscriptions.push(vscode.commands.registerCommand('crecheDosBots.startOmniRoute', () => {
    const term = vscode.window.createTerminal({ name: 'OmniRoute Gateway' });
    term.show();
    term.sendText('omniroute');
  }));

  context.subscriptions.push(vscode.commands.registerCommand('crecheDosBots.open', () => {
    if (currentPanel) { currentPanel.reveal(vscode.ViewColumn.One); return; }

    currentPanel = vscode.window.createWebviewPanel(
      'crecheDosAgentesV5',
      '🌿 Creche V5.1 • Mission Control',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true }
    );

    const htmlPath = path.join(context.extensionPath, 'media', 'index.html');
    currentPanel.webview.html = fs.readFileSync(htmlPath, 'utf8');

    const sendSnapshot = async () => {
      if (!currentPanel) return;
      const root = getWorkspaceRoot();
      const [git, cliStatus, omniRouteOnline] = await Promise.all([
        getGitSnapshot(root), checkCliAvailability(root), checkPortOpen(20128)
      ]);
      const skills = loadSkills(root).map(s => ({ name: s.name, scope: s.scope, description: s.description }));
      currentPanel.webview.postMessage({
        type: 'workspaceUpdate',
        files: listProjectFiles(root),
        branch: git.branch,
        diffText: git.diffText,
        diffStats: git.diffStats,
        cliStatus,
        omniRouteOnline,
        skills
      });
    };

    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(() => sendSnapshot()));

    currentPanel.webview.onDidReceiveMessage(async (msg) => {
      const root = getWorkspaceRoot();

      if (msg.type === 'init') {
        const [git, cliStatus, omniRouteOnline] = await Promise.all([
          getGitSnapshot(root), checkCliAvailability(root), checkPortOpen(20128)
        ]);
        const skills = loadSkills(root).map(s => ({ name: s.name, scope: s.scope, description: s.description }));
        const savedAgents = context.globalState.get('crecheDosAgentes.agents.v51', null);
        currentPanel.webview.postMessage({
          type: 'initData',
          workspacePath: root,
          branch: git.branch,
          activeEditorFile: getActiveEditorRelPath(),
          immersionActive: immersionEnabled,
          diffText: git.diffText,
          diffStats: git.diffStats,
          files: listProjectFiles(root),
          cliStatus,
          omniRouteOnline,
          skills,
          savedAgents
        });
        if (savedAgents && sidebarView) sidebarView.webview.postMessage({ type: 'sidebarAgents', agents: savedAgents });
      }

      if (msg.type === 'refreshWorkspace') await sendSnapshot();
      if (msg.type === 'toggleImmersion') {
        await context.globalState.update('crecheDosAgentes.immersion', Boolean(msg.active));
        await applyIdeAtmosphere(Boolean(msg.active), '#38bdf8');
      }
      if (msg.type === 'saveConfig' && Array.isArray(msg.agents)) {
        await context.globalState.update('crecheDosAgentes.agents.v51', msg.agents);
        sidebarView?.webview.postMessage({ type: 'sidebarAgents', agents: msg.agents });
      }
      if (msg.type === 'startOmniRoute') vscode.commands.executeCommand('crecheDosBots.startOmniRoute');

      if (msg.type === 'runPreflight') {
        const diag = await runPreflightCheck(root, msg.agents || []);
        currentPanel?.webview.postMessage({ type: 'preflightResult', ...diag });
      }

      if (msg.type === 'openFileInEditor' && msg.relPath) {
        const full = path.join(root, msg.relPath);
        if (fs.existsSync(full)) {
          const doc = await vscode.workspace.openTextDocument(full);
          await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
        }
      }

      if (msg.type === 'stopAll') {
        if (activeOrchestrator) activeOrchestrator.abort();
        for (const id of Array.from(runningProcs.keys())) killAgentProc(id);
        updateStatusBar('$(sparkle) 🌿 Creche V5.1');
      }

      if (msg.type === 'runTerminalCmd') {
        killAgentProc(msg.agentId);
        const proc = spawn(msg.cmd, { cwd: root, shell: true, env: getEnrichedEnv() });
        runningProcs.set(msg.agentId, proc);
        proc.stdout.on('data', d => currentPanel?.webview.postMessage({ type: 'termOutput', agentId: msg.agentId, text: d.toString('utf8') }));
        proc.stderr.on('data', d => currentPanel?.webview.postMessage({ type: 'termOutput', agentId: msg.agentId, text: d.toString('utf8'), isErr: true }));
        proc.on('close', async (code) => {
          runningProcs.delete(msg.agentId);
          currentPanel?.webview.postMessage({ type: 'termDone', agentId: msg.agentId, ok: code === 0, code: code ?? -1 });
          await sendSnapshot();
        });
      }

      if (msg.type === 'runPipeline') {
        if (activeOrchestrator) activeOrchestrator.abort();
        const [cliStatus, omniOnline] = await Promise.all([checkCliAvailability(root), checkPortOpen(20128)]);
        const allSkills = loadSkills(root);
        updateStatusBar('$(sync~spin) 🌿 Pipeline em execução...');

        activeOrchestrator = new Orchestrator((ev) => {
          currentPanel?.webview.postMessage(ev);
        }, runningProcs);

        await activeOrchestrator.runPipeline({
          task: msg.task,
          mode: msg.mode,
          manualAgentId: msg.manualAgentId,
          agents: msg.agents || [],
          allSkills,
          forcedSkills: msg.forcedSkills || [],
          activeEditorFile: getActiveEditorRelPath(),
          cliStatus,
          omniOnline,
          cwd: root
        });

        updateStatusBar('$(sparkle) 🌿 Creche V5.1');
        await sendSnapshot();
      }

      if (msg.type === 'gitAccept') {
        await runExecEnv('git add -A', root);
        vscode.window.showInformationMessage('Creche V5.1: git add -A executado.');
        await sendSnapshot();
      }
      if (msg.type === 'gitRevert') {
        const ok = await vscode.window.showWarningMessage('Reverter TODAS as alterações não commitadas?', { modal: true }, 'Sim, reverter');
        if (ok === 'Sim, reverter') {
          await runExecEnv('git checkout -- .', root);
          await sendSnapshot();
        }
      }
    }, undefined, context.subscriptions);

    currentPanel.onDidDispose(() => {
      if (activeOrchestrator) activeOrchestrator.abort();
      updateStatusBar('$(sparkle) 🌿 Creche V5.1');
      currentPanel = undefined;
    });
  }));
}

function deactivate() {
  if (activeOrchestrator) activeOrchestrator.abort();
}

module.exports = { activate, deactivate };
