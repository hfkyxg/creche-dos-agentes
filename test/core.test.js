const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'vscode') {
    return {
      workspace: {
        workspaceFolders: [],
        getConfiguration: () => ({ get: () => ({}), update: async () => {} }),
        onDidSaveTextDocument: () => ({ dispose() {} }),
        onDidChangeConfiguration: () => ({ dispose() {} })
      },
      window: {
        activeTextEditor: undefined,
        createStatusBarItem: () => ({ show() {}, dispose() {} }),
        registerWebviewViewProvider: () => ({ dispose() {} }),
        onDidChangeActiveTextEditor: () => ({ dispose() {} }),
        createWebviewPanel: () => ({ webview: { postMessage() {} }, onDidDispose: () => ({ dispose() {} }) }),
        showWarningMessage: async () => undefined,
        showInformationMessage: async () => undefined
      },
      commands: {
        registerCommand: () => ({ dispose() {} }),
        executeCommand: async () => undefined
      },
      ConfigurationTarget: { Global: 1 },
      StatusBarAlignment: { Left: 1 },
      ViewColumn: { One: 1, Beside: -2 },
      Uri: { joinPath: (...parts) => ({ fsPath: path.join(...parts) }) }
    };
  }
  return originalLoad.apply(this, arguments);
};

let internals;
try {
  internals = require('../extension.js')._internals;
} finally {
  Module._load = originalLoad;
}

const {
  classifyTask, buildRouteQueue, buildCommandFromTemplate, sanitizeForShell,
  parseRealTokenUsage, extractModelFromTemplate, getIntraProviderFallbacks,
  isDangerousCommand, stripAnsi, listProjectFiles, listInstalledSkills
} = internals;

test('classifyTask classifica simples, media e complexa com acentos', () => {
  assert.equal(classifyTask('corrigir typo no README', 3).tier, 'simples');
  assert.equal(classifyTask('Implementar endpoint de login', 3).tier, 'media');
  assert.equal(classifyTask('Refatoração completa da arquitetura com segurança', 3).tier, 'complexa');
  assert.equal(classifyTask('otimização de performance', 3).tier, 'complexa');
  assert.ok(classifyTask('Refatoração completa da arquitetura com segurança', 3).reason.length > 0);
});

test('sanitizeForShell remove quebras de linha e aspas duplas', () => {
  const out = sanitizeForShell('linha1\nlinha2\r\n"aspas"');
  assert.ok(!/[\r\n"]/.test(out));
  assert.match(out, /linha1 linha2/);
});

test('sanitizeForShell neutraliza metacaracteres do shell por plataforma', () => {
  const out = sanitizeForShell('a & b | c > d; echo $HOME `id`');
  if (process.platform === 'win32') {
    assert.ok(!/[&|>%!^()]/.test(out));
  } else {
    assert.ok(!/[;|&<>()`]/.test(out));
    assert.match(out, /\\\$HOME/);
  }
});

test('buildCommandFromTemplate injeta skills, arquivo ativo e tarefa segura', () => {
  const cmd = buildCommandFromTemplate('opencode run -m x "{prompt}"', 'fazer "isso"\nrm -rf /', 'src/a.js', ['skill-a', 'skill-b']);
  assert.ok(!cmd.includes('{prompt}'));
  assert.ok(cmd.includes('[Skills ativas: skill-a, skill-b]'));
  assert.ok(cmd.includes('[Arquivo ativo no editor: src/a.js]'));
  assert.ok(!/[\r\n]/.test(cmd));
  assert.ok(cmd.includes("fazer 'isso' rm -rf /"));
});

test('buildCommandFromTemplate anexa prompt quando template nao tem placeholder', () => {
  const cmd = buildCommandFromTemplate('minha-cli', 'tarefa simples');
  assert.equal(cmd, 'minha-cli "tarefa simples"');
});

test('isDangerousCommand bloqueia comandos sensiveis e libera comandos normais', () => {
  for (const cmd of ['rm -rf /tmp', 'git push origin main --force', 'git reset --hard', 'del /s /q pasta', 'remove-item . -Recurse', 'drop table users', 'shutdown /s', 'format c:']) {
    assert.equal(isDangerousCommand(cmd), true, `deveria bloquear: ${cmd}`);
  }
  for (const cmd of ['git status', 'npm test', 'format code', 'echo seguro']) {
    assert.equal(isDangerousCommand(cmd), false, `deveria liberar: ${cmd}`);
  }
});

test('parseRealTokenUsage extrai total, soma input/output e formato generico', () => {
  assert.equal(parseRealTokenUsage('{"usage":{"total_tokens":123}}'), 123);
  assert.equal(parseRealTokenUsage('{"input_tokens":10,"output_tokens":20}'), 30);
  assert.equal(parseRealTokenUsage('tokens: 42'), 42);
  assert.equal(parseRealTokenUsage('sem telemetria'), 0);
});

test('extractModelFromTemplate e fallbacks intra-provedor', () => {
  const tpl = 'opencode run -m opencode/deepseek-v4.1-flash-free "{prompt}"';
  assert.equal(extractModelFromTemplate(tpl), 'opencode/deepseek-v4.1-flash-free');
  const fallbacks = getIntraProviderFallbacks(tpl);
  assert.equal(fallbacks.length, 2);
  assert.ok(fallbacks.every(m => !m.endsWith('deepseek-v4.1-flash-free')));
  assert.deepEqual(getIntraProviderFallbacks('echo oi'), []);
});

test('stripAnsi remove sequencias de cor', () => {
  assert.equal(stripAnsi('\x1B[31merro\x1B[0m ok'), 'erro ok');
});

test('buildRouteQueue prioriza tier, CLI disponivel, OmniRoute e agentes livres', () => {
  const agents = [
    { id: 'simple', tier: 'simples', cmdTemplate: 'opencode run -m opencode/deepseek-v4.1-flash-free "{prompt}"', cliBin: 'opencode' },
    { id: 'complex', tier: 'complexa', cmdTemplate: 'opencode run -m opencode/nemotron-3.5-super-vl-free "{prompt}"', cliBin: 'opencode' },
    { id: 'omni', tier: 'media', cmdTemplate: 'opencode run -m omniroute/auto "{prompt}"', cliBin: 'opencode' }
  ];
  const order = buildRouteQueue(agents, 'complexa', { opencode: true }, false).map(a => a.id);
  assert.equal(order[0], 'complex');
  const busy = buildRouteQueue(agents, 'complexa', { opencode: true }, false, new Set(['complex'])).map(a => a.id);
  assert.equal(busy[0], 'simple');
});

test('listProjectFiles ignora node_modules, binarios e segredos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creche-files-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'conteudo');
    fs.writeFileSync(path.join(dir, '.env'), 'SECRET=1');
    fs.writeFileSync(path.join(dir, '.env.local'), 'SECRET=2');
    fs.writeFileSync(path.join(dir, 'image.png'), 'fakepng');
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'x.js'), 'modulo');
    const files = listProjectFiles(dir);
    assert.deepEqual(Object.keys(files).sort(), ['a.txt']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('webview usa assets locais, CSP e nao tem handlers inline', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'media', 'index.html'), 'utf8');
  assert.ok(html.includes('__CSP_SOURCE__'));
  const withoutSvgNs = html.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
  assert.equal(/https?:\/\//.test(withoutSvgNs), false, 'nao deve depender de URLs externas');
  assert.equal(/\son[a-z]+\s*=\s*["']/.test(html), false, 'nao deve usar handlers inline');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'media', 'tailwind.css')));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'media', 'vendor', 'Tone.min.js')));
  assert.ok(html.includes('approved: approved === true'));
  assert.ok(html.includes('skills: Array.isArray(a.skills) ? a.skills : []'));
  assert.ok(html.includes('exactTokens: a.exactTokens || 0'));
  const script = html.match(/<script>\s*(const vscodeApi[\s\S]*?)<\/script>/);
  assert.ok(script, 'script inline deve existir');
  assert.doesNotThrow(() => new Function(script[1]));
});

test('listInstalledSkills encontra skills em .claude e .agents do projeto', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creche-skills-'));
  const nameA = `skill-agents-${Date.now()}`;
  const nameB = `skill-claude-${Date.now()}`;
  try {
    fs.mkdirSync(path.join(dir, '.agents', 'skills', nameA), { recursive: true });
    fs.writeFileSync(path.join(dir, '.agents', 'skills', nameA, 'SKILL.md'), '# skill');
    fs.mkdirSync(path.join(dir, '.claude', 'skills', nameB), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'skills', nameB, 'SKILL.md'), '# skill');
    const skills = listInstalledSkills(dir);
    assert.ok(skills.includes(nameA));
    assert.ok(skills.includes(nameB));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
