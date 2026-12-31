const fs = require('fs');
const path = require('path');
const os = require('os');

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw.trim() };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      meta[k] = v;
    }
  }
  return { meta, body: match[2].trim() };
}

function loadSkills(rootDir) {
  const map = new Map();
  const dirs = [
    { dir: path.join(os.homedir(), '.gemini', 'config', 'skills'), scope: 'global' },
    { dir: path.join(rootDir, '.agents', 'skills'), scope: 'project' }
  ];

  for (const { dir, scope } of dirs) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const skillFile = path.join(dir, e.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      try {
        const raw = fs.readFileSync(skillFile, 'utf8');
        const { meta, body } = parseFrontmatter(raw);
        const name = meta.name || e.name;
        map.set(name, {
          name,
          scope,
          filePath: skillFile,
          description: meta.description || '',
          body: body.slice(0, 2200)
        });
      } catch {}
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function selectSkillsForTask(allSkills, task, forcedNames = []) {
  const chosen = [];
  const used = new Set();

  // 1. Skills forçadas pelo usuário + skills específicas do projeto (.agents/skills)
  for (const name of forcedNames) {
    const found = allSkills.find(s => s.name === name);
    if (found && !used.has(found.name)) { chosen.push(found); used.add(found.name); }
  }
  for (const s of allSkills) {
    if (s.scope === 'project' && !used.has(s.name) && chosen.length < 4) {
      chosen.push(s); used.add(s.name);
    }
  }
  // 2. Baseline automática: ponytail + token-optimizer sempre ativas em tarefas
  for (const baseName of ['ponytail', 'token-optimizer']) {
    const found = allSkills.find(s => s.name === baseName);
    if (found && !used.has(found.name) && chosen.length < 4) {
      chosen.push(found); used.add(found.name);
    }
  }

  if (chosen.length >= 4) return chosen.slice(0, 4);

  const taskTokens = String(task || '')
    .toLowerCase()
    .replace(/[^a-z0-9áéíóúâêôãõç\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3);

  const scored = allSkills
    .filter(s => !used.has(s.name))
    .map(s => {
      const hay = `${s.name} ${s.description}`.toLowerCase();
      let score = 0;
      for (const tok of taskTokens) {
        if (hay.includes(tok)) score += 2;
      }
      if (s.name === 'ponytail' && /\b(cri|corrig|refator|implement|edita|fix|bug|code)\b/i.test(task)) score += 3;
      if (s.name === 'reverse-engineering' && /\b(analis|mape|entend|arquitetura|reversa|fluxo|valid)\b/i.test(task)) score += 4;
      if (s.name === 'caveman') score += 1;
      return { skill: s, score };
    })
    .filter(x => x.score >= 2)
    .sort((a, b) => b.score - a.score);

  for (const item of scored) {
    if (chosen.length >= 4) break;
    chosen.push(item.skill);
    used.add(item.skill.name);
  }

  return chosen;
}

function detectProjectStack(rootDir) {
  const stack = new Set();
  try {
    const pkgPath = path.join(rootDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      stack.add('node');
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (deps.react) stack.add('react');
      if (deps.vite) stack.add('vite');
      if (deps.tailwindcss) stack.add('tailwind');
      if (deps.vitest) stack.add('vitest');
      if (deps.playwright) stack.add('playwright');
      if (deps.firebase || deps['firebase-admin']) stack.add('firebase');
      if (deps.express || deps.fastify) stack.add('api');
    }
    if (fs.existsSync(path.join(rootDir, 'firebase.json'))) stack.add('firebase');
    if (fs.existsSync(path.join(rootDir, 'Dockerfile'))) stack.add('docker');
    if (fs.existsSync(path.join(rootDir, 'requirements.txt')) || fs.existsSync(path.join(rootDir, 'pyproject.toml'))) stack.add('python');
  } catch {}
  return Array.from(stack);
}

function discoverProjectSkills(rootDir, activeSkills = [], query = '') {
  const stack = detectProjectStack(rootDir);
  const activeNames = new Set(activeSkills.map(s => s.name));
  const poolDirs = [
    path.join(os.homedir(), '.gemini', 'config', 'skills-archive'),
    path.join(os.homedir(), '.agents', 'skills')
  ];
  const q = String(query || '').trim().toLowerCase();
  const seen = new Map();

  for (const dir of poolDirs) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const skillFile = path.join(dir, e.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      try {
        const { meta } = parseFrontmatter(fs.readFileSync(skillFile, 'utf8'));
        const name = meta.name || e.name;
        if (activeNames.has(name) || seen.has(name)) continue;
        const desc = meta.description || '';
        const hay = `${name} ${desc}`.toLowerCase();
        let score = 0;
        const matched = [];
        for (const st of stack) {
          if (hay.includes(st)) { score += 3; matched.push(st); }
        }
        if (q) {
          if (hay.includes(q)) score += 6;
          else continue;
        }
        if (score > 0 || !q) {
          seen.set(name, {
            name,
            description: desc.slice(0, 140),
            filePath: skillFile,
            score,
            reason: matched.length ? `Stack: ${matched.join(', ')}` : 'Catálogo global'
          });
        }
      } catch {}
    }
  }
  const list = Array.from(seen.values()).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 12);
  return { stack, results: list };
}

function installSkillToProject(rootDir, skillName, sourceFilePath) {
  if (!rootDir || !skillName || !sourceFilePath || !fs.existsSync(sourceFilePath)) return false;
  const safeName = String(skillName).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeName) return false;
  const destDir = path.join(rootDir, '.agents', 'skills', safeName);
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(sourceFilePath, path.join(destDir, 'SKILL.md'));
  return true;
}

function buildSkillInjection(selectedSkills) {
  if (!selectedSkills || !selectedSkills.length) return '';
  const blocks = selectedSkills.map(s =>
    `### SKILL ATIVA: ${s.name} (${s.scope})\n${s.body}`
  );
  return `\n[SKILLS INJETADAS OBRIGATÓRIAS]\nSiga rigorosamente estas skills nesta etapa:\n\n${blocks.join('\n\n')}\n[/SKILLS]\n`;
}

module.exports = { loadSkills, selectSkillsForTask, buildSkillInjection, detectProjectStack, discoverProjectSkills, installSkillToProject };
