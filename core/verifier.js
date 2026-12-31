const { exec } = require('child_process');
const path = require('path');

function runExec(cmd, cwd, timeoutMs = 45000) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err ? (err.code || 1) : 0,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim()
      });
    });
  });
}

async function getGitSnapshot(cwd) {
  const [branchRes, statusRes, diffRes] = await Promise.all([
    runExec('git rev-parse --abbrev-ref HEAD', cwd, 8000),
    runExec('git status --porcelain', cwd, 8000),
    runExec('git diff', cwd, 12000)
  ]);

  const isGitRepo = branchRes.ok;
  const changedFiles = statusRes.ok && statusRes.stdout
    ? statusRes.stdout.split(/\r?\n/).filter(Boolean).map(l => ({
        code: l.slice(0, 2).trim(),
        file: l.slice(3).trim()
      }))
    : [];

  const diffText = diffRes.ok ? diffRes.stdout : '';
  let add = 0, del = 0, files = 0;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('diff --git')) files++;
    else if (line.startsWith('+') && !line.startsWith('+++')) add++;
    else if (line.startsWith('-') && !line.startsWith('---')) del++;
  }
  if (files === 0 && changedFiles.length > 0) files = changedFiles.length;

  return {
    isGitRepo,
    branch: branchRes.ok ? branchRes.stdout : '',
    changedFiles,
    diffText,
    diffStats: { add, del, files }
  };
}

async function verifyWorkspace(cwd, customVerifyCmd = '') {
  const git = await getGitSnapshot(cwd);
  let checkCmd = String(customVerifyCmd || '').trim();
  let checkRan = false;
  let checkOk = true;
  let checkOutput = '';

  if (!checkCmd && git.changedFiles.length > 0) {
    const jsFiles = git.changedFiles
      .map(c => c.file)
      .filter(f => /\.(js|cjs|mjs)$/.test(f) && !f.includes('node_modules'));
    if (jsFiles.length > 0) {
      checkCmd = jsFiles.slice(0, 5).map(f => `node --check "${f}"`).join(' && ');
    }
  }

  if (checkCmd) {
    checkRan = true;
    const res = await runExec(checkCmd, cwd, 60000);
    checkOk = res.ok;
    checkOutput = (res.stdout || res.stderr || (res.ok ? 'OK' : `exit ${res.code}`)).slice(0, 1200);
  }

  const hasChanges = git.changedFiles.length > 0;
  let verdict = 'VERIFICADO';
  let verdictDetail = '';

  if (checkRan && !checkOk) {
    verdict = 'FALHA_CHECK';
    verdictDetail = `Verificação falhou (${checkCmd})`;
  } else if (!hasChanges) {
    verdict = 'SEM_ALTERACOES';
    verdictDetail = 'Nenhum arquivo foi alterado no repositório';
  } else {
    verdict = 'VERIFICADO';
    verdictDetail = `${git.changedFiles.length} arquivo(s) alterado(s) (+${git.diffStats.add}/-${git.diffStats.del})${checkRan ? ' • check OK' : ''}`;
  }

  return {
    ...git,
    hasChanges,
    checkRan,
    checkCmd,
    checkOk,
    checkOutput,
    verdict,
    verdictDetail
  };
}

module.exports = { runExec, getGitSnapshot, verifyWorkspace };
