const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { getEnrichedEnv } = require('./cliRunner');

const ROLE_PROMPTS = {
  developer: 'Papel: Developer. Implemente a solução com código limpo, cirúrgico e funcional.',
  qa: 'Papel: QA. Escreva/execute testes, valide casos de borda e reporte falhas reais.',
  security: 'Papel: Security. Audite vulnerabilidades, segredos hardcoded, validações e permissões.',
  architect: 'Papel: Architect. Projete a estrutura modular, contratos e fluxos sem duplicação.',
  docs: 'Papel: Docs. Documente arquitetura, uso e decisões de forma clara e objetiva.'
};

function runGit(cmd, cwd) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, env: getEnrichedEnv(), maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
    });
  });
}

function getMissionPath(rootDir) {
  return path.join(rootDir, '.creche', 'mission.json');
}

function loadMission(rootDir) {
  const p = getMissionPath(rootDir);
  if (!fs.existsSync(p)) return { title: 'Missão Atual', tasks: [] };
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    return {
      title: data.title || 'Missão Atual',
      tasks: Array.isArray(data.tasks) ? data.tasks : []
    };
  } catch {
    return { title: 'Missão Atual', tasks: [] };
  }
}

function saveMission(rootDir, mission) {
  const p = getMissionPath(rootDir);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(mission, null, 2) + '\n', 'utf8');
  return mission;
}

async function createIsolatedWorktree(rootDir, taskId) {
  const isGit = fs.existsSync(path.join(rootDir, '.git'));
  if (!isGit) return { isolated: false, cwd: rootDir };
  const safeId = String(taskId || 'task').replace(/[^a-zA-Z0-9_-]/g, '_');
  const wtPath = path.join(rootDir, '.creche', 'worktrees', safeId);
  if (fs.existsSync(wtPath)) {
    await runGit(`git worktree remove --force "${wtPath}"`, rootDir);
  }
  fs.mkdirSync(path.dirname(wtPath), { recursive: true });
  const res = await runGit(`git worktree add --detach "${wtPath}"`, rootDir);
  if (!res.ok) return { isolated: false, cwd: rootDir };
  return { isolated: true, cwd: wtPath };
}

async function getWorktreeSummary(wtPath) {
  const res = await runGit('git status --porcelain', wtPath);
  if (!res.ok || !res.stdout) return { filesChanged: 0, files: [] };
  const files = res.stdout.split(/\r?\n/).filter(Boolean).map(l => l.slice(3).trim().replace(/^"|"$/g, ''));
  return { filesChanged: files.length, files };
}

async function applyWorktreeChanges(rootDir, wtPath) {
  if (!wtPath || wtPath === rootDir || !fs.existsSync(wtPath)) return { ok: false, count: 0 };
  const summary = await getWorktreeSummary(wtPath);
  let count = 0;
  for (const rel of summary.files) {
    const src = path.join(wtPath, rel);
    const dst = path.join(rootDir, rel);
    if (fs.existsSync(src) && fs.statSync(src).isFile()) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      count++;
    }
  }
  return { ok: true, count };
}

async function cleanupWorktree(rootDir, wtPath) {
  if (!wtPath || wtPath === rootDir) return;
  await runGit(`git worktree remove --force "${wtPath}"`, rootDir);
}

module.exports = {
  ROLE_PROMPTS,
  getMissionPath,
  loadMission,
  saveMission,
  createIsolatedWorktree,
  getWorktreeSummary,
  applyWorktreeChanges,
  cleanupWorktree
};
