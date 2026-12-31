const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { stripAnsi, extractErrorSnippet, resolveStdinCommand, getEnrichedEnv } = require('../core/cliRunner');
const { selectSkillsForTask, buildSkillInjection, detectProjectStack } = require('../core/skillLoader');
const { ROLE_PROMPTS, loadMission, saveMission } = require('../core/missionBridge');
const { getGitSnapshot } = require('../core/verifier');
const { Orchestrator } = require('../core/orchestrator');

test('cliRunner: stripAnsi removes ANSI escape codes', () => {
  assert.equal(stripAnsi('\x1b[32mOK\x1b[0m\r\n'), 'OK\n');
});

test('cliRunner: resolveStdinCommand strips {prompt} placeholder', () => {
  assert.equal(resolveStdinCommand('opencode run -m opencode/deepseek-v4.1-flash-free "{prompt}"'), 'opencode run -m opencode/deepseek-v4.1-flash-free');
});

test('cliRunner: extractErrorSnippet prioritizes error lines', () => {
  const snippet = extractErrorSnippet('info line\nError: model quota exceeded\ndone');
  assert.match(snippet, /quota exceeded/i);
});

test('cliRunner: getEnrichedEnv preserves PATH', () => {
  const env = getEnrichedEnv();
  assert.ok(env.PATH && env.PATH.length > 0);
});

test('skillLoader: selectSkillsForTask auto-applies project & baseline skills', () => {
  const skills = [
    { name: 'ponytail', scope: 'global', description: 'surgical edits', body: 'be surgical' },
    { name: 'token-optimizer', scope: 'global', description: 'save tokens', body: 'be concise' },
    { name: 'custom-proj', scope: 'project', description: 'project rule', body: 'follow repo' }
  ];
  const chosen = selectSkillsForTask(skills, 'atualizar código', []);
  const names = chosen.map(s => s.name);
  assert.ok(names.includes('custom-proj'));
  assert.ok(names.includes('ponytail'));
  assert.ok(names.includes('token-optimizer'));
  assert.match(buildSkillInjection(chosen), /SKILLS INJETADAS/);
});

test('skillLoader: detectProjectStack detects node in current repo', () => {
  const stack = detectProjectStack(path.resolve(__dirname, '..'));
  assert.ok(stack.includes('node'));
});

test('missionBridge: ROLE_PROMPTS and load/saveMission round-trip', () => {
  assert.ok(ROLE_PROMPTS.developer && ROLE_PROMPTS.qa && ROLE_PROMPTS.security);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'creche-test-'));
  try {
    const empty = loadMission(tmp);
    assert.deepEqual(empty.tasks, []);
    saveMission(tmp, { title: 'Test Mission', tasks: [{ id: 't1', title: 'Task 1', role: 'qa', status: 'pending' }] });
    const loaded = loadMission(tmp);
    assert.equal(loaded.title, 'Test Mission');
    assert.equal(loaded.tasks.length, 1);
    assert.equal(loaded.tasks[0].role, 'qa');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('verifier & orchestrator: exports are valid', async () => {
  assert.equal(typeof Orchestrator, 'function');
  const snap = await getGitSnapshot(path.resolve(__dirname, '..'));
  assert.equal(typeof snap.branch, 'string');
});
