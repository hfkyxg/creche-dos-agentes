const vscode = require('vscode'); const path = require('path'); const fs = require('fs'); const net = require('net'); const { spawn, exec } = require('child_process');

const { loadSkills, selectSkillsForTask, buildSkillInjection, discoverProjectSkills, installSkillToProject } = require('./core/skillLoader');
const { ROLE_PROMPTS, loadMission, saveMission, createIsolatedWorktree, getWorktreeSummary, applyWorktreeChanges, cleanupWorktree } = require('./core/missionBridge');
const { getGitSnapshot } = require('./core/verifier'); const { Orchestrator } = require('./core/orchestrator'); const { getEnrichedEnv, runAgentViaStdin } = require('./core/cliRunner');

let currentPanel, sidebarView, statusBtn, activeOrchestrator = null; let immersionEnabled = true; let lastHealthMap = {}; const runningProcs = new Map();

function runExecEnv(cmd, cwd, timeoutMs = 12000) { return new Promise((resolve) => { exec(cmd, { cwd, timeout: timeoutMs, env: getEnrichedEnv(), maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => { resolve({ ok: !err, code: err ? (err.code || 1) : 0, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() }); }); }); }

function getWorkspaceRoot() { const f = vscode.workspace.workspaceFolders; return f && f.length > 0 ? f[0].uri.fsPath : process.cwd(); }

function getActiveEditorRelPath() { const ed = vscode.window.activeTextEditor; if (!ed || !ed.document || ed.document.isUntitled) return ''; const rel = path.relative(getWorkspaceRoot(), ed.document.uri.fsPath).replace(/\\/g, '/'); return rel.startsWith('..') ? path.basename(ed.document.uri.fsPath) : rel; }

async function applyIdeAtmosphere(enabled, accent = '#38bdf8') { immersionEnabled = enabled; const cfg = vscode.workspace.getConfiguration(); const cur = Object.assign({}, cfg.get('workbench.colorCustomizations') || {}); const keys = [ 'titleBar.activeBackground', 'titleBar.inactiveBackground', 'titleBar.activeForeground', 'titleBar.border', 'activityBar.background', 'activityBar.foreground', 'activityBar.inactiveForeground', 'activityBar.activeBorder', 'activityBar.border', 'sideBar.background', 'sideBar.foreground', 'sideBar.border', 'sideBarSectionHeader.background', 'sideBarSectionHeader.border', 'auxiliaryBar.background', 'auxiliaryBar.border', 'auxiliaryBarTitle.foreground', 'editor.background', 'editorGroupHeader.tabsBackground', 'editorGroupHeader.tabsBorder', 'tab.activeBackground', 'tab.inactiveBackground', 'tab.activeBorderTop', 'tab.border', 'panel.background', 'panel.border', 'statusBar.background', 'statusBar.foreground', 'statusBar.border', 'statusBar.noFolderBackground' ]; if (!enabled) { for (const k of keys) delete cur[k]; await cfg.update('workbench.colorCustomizations', cur, vscode.ConfigurationTarget.Global); return; } Object.assign(cur, { 'titleBar.activeBackground': '#0b1120', 'titleBar.inactiveBackground': '#090e1a', 'titleBar.activeForeground': '#e2e8f0', 'titleBar.border': '#1e293b', 'activityBar.background': '#0b1120', 'activityBar.foreground': accent, 'activityBar.inactiveForeground': '#64748b', 'activityBar.activeBorder': accent, 'activityBar.border': '#1e293b', 'sideBar.background': '#0d1426', 'sideBar.foreground': '#cbd5e1', 'sideBar.border': '#1e293b', 'sideBarSectionHeader.background': '#111b33', 'sideBarSectionHeader.border': '#1e293b', 'auxiliaryBar.background': '#0d1426', 'auxiliaryBar.border': '#1e293b', 'auxiliaryBarTitle.foreground': '#e2e8f0', 'editor.background': '#0b1120', 'editorGroupHeader.tabsBackground': '#0d1426', 'editorGroupHeader.tabsBorder': '#1e293b', 'tab.activeBackground': '#131d36', 'tab.inactiveBackground': '#0d1426', 'tab.activeBorderTop': accent, 'tab.border': '#1e293b', 'panel.background': '#0b1120', 'panel.border': '#1e293b', 'statusBar.background': '#0f172a', 'statusBar.noFolderBackground': '#0f172a', 'statusBar.foreground': '#e2e8f0', 'statusBar.border': accent }); await cfg.update('workbench.colorCustomizations', cur, vscode.ConfigurationTarget.Global); }

function checkPortOpen(port, host = '127.0.0.1') { return new Promise((resolve) => { const s = new net.Socket(); s.setTimeout(500); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('timeout', () => { s.destroy(); resolve(false); }); s.once('error', () => { s.destroy(); resolve(false); }); s.connect(port, host); }); }

async function checkCliAvailability(cwd) { const status = {}; for (const t of ['opencode', 'omniroute', 'git']) { status[t] = (await runExecEnv(process.platform === 'win32' ? `where ${t}` : `which ${t}`, cwd, 5000)).ok; } return status; }

async function runRealPreflight(cwd, agents) { const omniOnline = await checkPortOpen(20128); const results = []; const healthMap = {}; for (const a of agents) { const bin = (a.cliBin || a.cmdTemplate.split(' ')[0]).toLowerCase(); const w = await runExecEnv(process.platform === 'win32' ? `where ${bin}` : `which ${bin}`, cwd, 5000); if (!w.ok) { healthMap[a.id] = false; results.push({ id: a.id, name: a.name, ok: false, detail: `CLI "${bin}" ausente` }); continue; } if (/omniroute/i.test(a.cmdTemplate) && !omniOnline) { healthMap[a.id] = false; results.push({ id: a.id, name: a.name, ok: false, detail: 'OmniRoute OFF (20128)' }); continue; } const ping = await runAgentViaStdin({ agent: a, prompt: 'Responda apenas OK', cwd, timeoutMs: 25000 }); healthMap[a.id] = ping.ok; results.push({ id: a.id, name: a.name, ok: ping.ok, detail: ping.ok ? `OK em ${ping.duration}s (stdin)` : `exit ${ping.code}: ${ping.errorSnippet}` }); } lastHealthMap = healthMap; return { omniOnline, results, healthMap }; }

function listProjectFiles(rootDir, maxFiles = 60) { const ignore = new Set(['node_modules', '.git', '.venv', 'dist', 'build', '.next', '**pycache**']); const results = {}; function walk(dir, depth = 0) { if (depth > 3 || Object.keys(results).length >= maxFiles) return; let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of entries) { if (ignore.has(e.name)) continue; const full = path.join(dir, e.name); const rel = path.relative(rootDir, full).replace(/\\/g, '/'); if (e.isDirectory()) walk(full, depth + 1); else if (Object.keys(results).length < maxFiles) { try { if (fs.statSync(full).size <= 96 * 1024) results[rel] = fs.readFileSync(full, 'utf8'); } catch {} } } } walk(rootDir); return results; }

function killAgentProc(id) { const p = runningProcs.get(id); if (!p) return; try { if (process.platform === 'win32') exec(`taskkill /pid ${p.pid} /T /F`); else p.kill('SIGTERM'); } catch {} runningProcs.delete(id); }

function activate(context) { statusBtn = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100); statusBtn.text = '\$(sparkle) 🌿 Creche V6.2'; statusBtn.command = 'crecheDosBots.open'; statusBtn.show(); context.subscriptions.push(statusBtn);

immersionEnabled = context.globalState.get('crecheDosAgentes.immersion', true); if (immersionEnabled) applyIdeAtmosphere(true, '#38bdf8');

context.subscriptions.push(vscode.window.registerWebviewViewProvider('crecheAgentesSidebar', { resolveWebviewView(wv) { sidebarView = wv; wv.webview.options = { enableScripts: true }; wv.webview.html = `<!DOCTYPE html><html><body style="margin:0;padding:12px;background:#0d1426;color:#e2e8f0;font-family:system-ui,sans-serif;font-size:12px;"><div style="font-weight:700;margin-bottom:8px;">🌿 Creche V6.2</div><button style="width:100%;padding:8px;border-radius:10px;border:none;font-weight:700;background:#38bdf8;color:#0f172a;cursor:pointer;" onclick="acquireVsCodeApi().postMessage({type:'openMain'})">Abrir Mission Control</button></body></html>`; wv.webview.onDidReceiveMessage(m => { if (m.type === 'openMain') vscode.commands.executeCommand('crecheDosBots.open'); }); } }));

context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(() => { currentPanel?.webview.postMessage({ type: 'activeEditorChanged', file: getActiveEditorRelPath() }); }));

context.subscriptions.push(vscode.commands.registerCommand('crecheDosBots.toggleImmersion', async () => { const next = !immersionEnabled; await context.globalState.update('crecheDosAgentes.immersion', next); await applyIdeAtmosphere(next, '#38bdf8'); }));

context.subscriptions.push(vscode.commands.registerCommand('crecheDosBots.startOmniRoute', () => { const t = vscode.window.createTerminal({ name: 'OmniRoute Gateway' }); t.show(); t.sendText('omniroute'); }));

context.subscriptions.push(vscode.commands.registerCommand('crecheDosBots.open', () => { if (currentPanel) { currentPanel.reveal(vscode.ViewColumn.One); return; } currentPanel = vscode.window.createWebviewPanel('crecheDosAgentesV62', '🌿 Creche V6.2 • Mission Control', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true }); currentPanel.webview.html = fs.readFileSync(path.join(context.extensionPath, 'media', 'index.html'), 'utf8');

const sendSnapshot = async () => {
  if (!currentPanel) return;
  const root = getWorkspaceRoot();
  const [git, cliStatus, omniRouteOnline] = await Promise.all([getGitSnapshot(root), checkCliAvailability(root), checkPortOpen(20128)]);
  currentPanel.webview.postMessage({
    type: 'workspaceUpdate', files: listProjectFiles(root), branch: git.branch, diffText: git.diffText, diffStats: git.diffStats,
    cliStatus, omniRouteOnline, skills: loadSkills(root).map(s => ({ name: s.name, scope: s.scope, description: s.description }))
  });
};

context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(() => sendSnapshot()));

currentPanel.webview.onDidReceiveMessage(async (msg) => {
  const root = getWorkspaceRoot();
  if (msg.type === 'init') {
    const [git, cliStatus, omniRouteOnline] = await Promise.all([getGitSnapshot(root), checkCliAvailability(root), checkPortOpen(20128)]);
    currentPanel.webview.postMessage({
      type: 'initData', workspacePath: root, branch: git.branch, activeEditorFile: getActiveEditorRelPath(),
      immersionActive: immersionEnabled, diffText: git.diffText, diffStats: git.diffStats, files: listProjectFiles(root),
      cliStatus, omniRouteOnline, skills: loadSkills(root).map(s => ({ name: s.name, scope: s.scope, description: s.description })),
      savedAgents: context.globalState.get('crecheDosAgentes.agents.v62', null),
      savedPromptHistory: context.globalState.get('crecheDosAgentes.promptHistory.v62', []),
      savedTermHistory: context.globalState.get('crecheDosAgentes.termHistory.v62', [])
    });
  }
  if (msg.type === 'refreshWorkspace') await sendSnapshot();
  if (msg.type === 'toggleImmersion') { await context.globalState.update('crecheDosAgentes.immersion', Boolean(msg.active)); await applyIdeAtmosphere(Boolean(msg.active), '#38bdf8'); }
  if (msg.type === 'saveConfig' && Array.isArray(msg.agents)) await context.globalState.update('crecheDosAgentes.agents.v62', msg.agents);
  if (msg.type === 'saveHistory') {
    if (Array.isArray(msg.promptHistory)) await context.globalState.update('crecheDosAgentes.promptHistory.v62', msg.promptHistory.slice(-40));
    if (Array.isArray(msg.termHistory)) await context.globalState.update('crecheDosAgentes.termHistory.v62', msg.termHistory.slice(-40));
  }
  if (msg.type === 'startOmniRoute') vscode.commands.executeCommand('crecheDosBots.startOmniRoute');
  if (msg.type === 'runPreflight') {
    const diag = await runRealPreflight(root, msg.agents || []);
    currentPanel?.webview.postMessage({ type: 'preflightResult', ...diag });
  }
  if (msg.type === 'openFileInEditor' && msg.relPath) {
    const full = path.join(root, msg.relPath);
    if (fs.existsSync(full)) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(full), vscode.ViewColumn.Beside);
  }
  if (msg.type === 'stopAll') {
    if (activeOrchestrator) activeOrchestrator.abort();
    for (const id of Array.from(runningProcs.keys())) killAgentProc(id);
    statusBtn.text = '$(sparkle) 🌿 Creche V6.2';
  }
  if (msg.type === 'runTerminalCmd') {
    killAgentProc(msg.agentId);
    const proc = spawn(msg.cmd, { cwd: root, shell: true, env: getEnrichedEnv() });
    runningProcs.set(msg.agentId, proc);
    proc.stdout.on('data', d => currentPanel?.webview.postMessage({ type: 'termOutput', agentId: msg.agentId, text: d.toString('utf8') }));
    proc.stderr.on('data', d => currentPanel?.webview.postMessage({ type: 'termOutput', agentId: msg.agentId, text: d.toString('utf8'), isErr: true }));
    proc.on('close', async (code) => { runningProcs.delete(msg.agentId); currentPanel?.webview.postMessage({ type: 'termDone', agentId: msg.agentId, ok: code === 0, code: code ?? -1 }); await sendSnapshot(); });
  }
  if (msg.type === 'runPipeline') {
    if (activeOrchestrator) activeOrchestrator.abort();
    const [cliStatus, omniOnline] = await Promise.all([checkCliAvailability(root), checkPortOpen(20128)]);
    statusBtn.text = '$(sync~spin) 🌿 Agente trabalhando...';
    activeOrchestrator = new Orchestrator((ev) => currentPanel?.webview.postMessage(ev), runningProcs);
    await activeOrchestrator.runPipeline({
      task: msg.task, mode: msg.mode, manualAgentId: msg.manualAgentId, agents: msg.agents || [],
      allSkills: loadSkills(root), forcedSkills: msg.forcedSkills || [], activeEditorFile: getActiveEditorRelPath(),
      cliStatus, omniOnline, healthMap: lastHealthMap, cwd: root
    });
    statusBtn.text = '$(sparkle) 🌿 Creche V6.2';
    await sendSnapshot();
  }
  if (msg.type === 'gitAccept') { await runExecEnv('git add -A', root); await sendSnapshot(); }
  if (msg.type === 'gitRevert') {
    const ok = await vscode.window.showWarningMessage('Reverter alterações não commitadas?', { modal: true }, 'Sim');
    if (ok === 'Sim') { await runExecEnv('git checkout -- .', root); await sendSnapshot(); }
  }
}, undefined, context.subscriptions);

currentPanel.onDidDispose(() => { saveSub.dispose(); missionWatcher.dispose(); if (activeOrchestrator) activeOrchestrator.abort(); statusBtn.text = '$(sparkle) 🌿 Creche V6.2'; currentPanel = undefined; });
  }));
}
function deactivate() { if (activeOrchestrator) activeOrchestrator.abort(); }
module.exports = { activate, deactivate };
