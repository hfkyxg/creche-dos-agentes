const fs = require('fs'); const path = require('path'); const { exec } = require('child_process'); const { getEnrichedEnv } = require('./cliRunner');

function runExec(cmd, cwd, timeoutMs = 45000) { return new Promise((resolve) => { exec(cmd, { cwd, timeout: timeoutMs, env: getEnrichedEnv(), maxBuffer: 6 * 1024 * 1024 }, (err, stdout, stderr) => { resolve({ ok: !err, code: err ? (err.code || 1) : 0, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() }); }); }); }

async function getGitSnapshot(cwd) { const [branchRes, statusRes, diffRes] = await Promise.all([ runExec('git rev-parse --abbrev-ref HEAD', cwd, 8000), runExec('git status --porcelain', cwd, 8000), runExec('git diff', cwd, 12000) ]);

const changedFiles = statusRes.ok && statusRes.stdout ? statusRes.stdout.split(/\r?\n/).filter(Boolean).map(line => ({ status: line.slice(0, 2).trim(), file: line.slice(3).trim().replace(/^"|"\$/g, '') })) : [];

const diffText = diffRes.ok ? diffRes.stdout : ''; let add = 0, del = 0; for (const line of diffText.split(/\r?\n/)) { if (line.startsWith('+') && !line.startsWith('+++')) add++; else if (line.startsWith('-') && !line.startsWith('---')) del++; }

return { isGit: branchRes.ok, branch: branchRes.ok ? branchRes.stdout : '', changedFiles, diffText, diffStats: { add, del, files: changedFiles.length } }; }

async function verifyWorkspace(cwd, customVerifyCmd = '') { const snap = await getGitSnapshot(cwd); const checks = [];

for (const f of snap.changedFiles.map(c => c.file).filter(f => /.(js|cjs|mjs)\$/i.test(f) && fs.existsSync(path.join(cwd, f))).slice(0, 8)) { const r = await runExec(`node --check "${f}"`, cwd, 10000); checks.push({ label: `node --check ${f}`, ok: r.ok, detail: r.ok ? 'OK' : (r.stderr || r.stdout).slice(0, 120) }); }

for (const f of snap.changedFiles.map(c => c.file).filter(f => /.(bat|cmd)\$/i.test(f)).slice(0, 5)) { const full = path.join(cwd, f); if (fs.existsSync(full)) { const content = fs.readFileSync(full, 'utf8').trim(); checks.push({ label: `arquivo ${f}`, ok: content.length > 20, detail: content.length > 20 ? `${content.split(/\r?\n/).length} linhas` : 'vazio' }); } else { checks.push({ label: `arquivo ${f}`, ok: false, detail: 'não encontrado' }); } }

if (customVerifyCmd && customVerifyCmd.trim()) { const r = await runExec(customVerifyCmd.trim(), cwd, 45000); checks.push({ label: customVerifyCmd.trim(), ok: r.ok, detail: r.ok ? 'PASS' : (r.stderr || r.stdout || `exit ${r.code}`).slice(0, 140) }); }

const hasChanges = snap.changedFiles.length > 0; const failedChecks = checks.filter(c => !c.ok);

let verdict = 'SEM_ALTERACOES'; let verdictDetail = 'Nenhuma alteração detectada no workspace (git status limpo).'; if (failedChecks.length > 0) { verdict = 'FALHOU_VALIDACAO'; verdictDetail = `Falha em: ${failedChecks.map(c => `${c.label} (${c.detail})`).join(' | ')}`; } else if (hasChanges) { verdict = 'VERIFICADO'; verdictDetail = `${snap.changedFiles.length} arquivo(s) gravado(s)${checks.length ? ` • \${checks.length} check(s) OK` : ''}`; }

return { ...snap, hasChanges, checks, verdict, verdictDetail }; }

module.exports = { getGitSnapshot, verifyWorkspace };
