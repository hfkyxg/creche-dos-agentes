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

  for (const name of forcedNames) {
    const found = allSkills.find(s => s.name === name);
    if (found && !used.has(found.name)) {
      chosen.push(found);
      used.add(found.name);
    }
  }

  if (chosen.length >= 2) return chosen.slice(0, 2);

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
    if (chosen.length >= 2) break;
    chosen.push(item.skill);
    used.add(item.skill.name);
  }

  return chosen;
}

function buildSkillInjection(selectedSkills) {
  if (!selectedSkills || !selectedSkills.length) return '';
  const blocks = selectedSkills.map(s =>
    `### SKILL ATIVA: ${s.name} (${s.scope})\n${s.body}`
  );
  return `\n[SKILLS INJETADAS OBRIGATÓRIAS]\nSiga rigorosamente estas skills nesta etapa:\n\n${blocks.join('\n\n')}\n[/SKILLS]\n`;
}

module.exports = { loadSkills, selectSkillsForTask, buildSkillInjection };
