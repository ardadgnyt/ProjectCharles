'use strict';
// v1.1.8: Automatic project lint / typecheck / test verification gate.
// Auto-detects safe local project verification scripts and compacts output via compactor.cjs.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveRoot } = require('./path-guard.cjs');
const { compactOutput, POWERSHELL, UTF8 } = require('./compactor.cjs');
const { OutputTail, killTree } = require('../cli-output.cjs');

function detectChecks(dir, customCommand = '') {
  const checks = [];
  if (customCommand && customCommand.trim()) {
    checks.push({ kind: 'custom', label: 'Özel doğrulama', command: customCommand.trim() });
    return checks;
  }
  const pkgFile = path.join(dir, 'package.json');
  if (fs.existsSync(pkgFile)) {
    let pkg = null;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    } catch {}
    const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    if (scripts.typecheck) checks.push({ kind: 'typecheck', label: 'npm run typecheck', exe: npm, args: ['run', 'typecheck'] });
    else if (fs.existsSync(path.join(dir, 'tsconfig.json')) && fs.existsSync(path.join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc'))) {
      checks.push({ kind: 'typecheck', label: 'tsc --noEmit', exe: path.join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc'), args: ['--noEmit'] });
    }
    if (scripts.lint) checks.push({ kind: 'lint', label: 'npm run lint', exe: npm, args: ['run', 'lint'] });
    else if (fs.existsSync(path.join(dir, 'biome.json')) && fs.existsSync(path.join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'biome.cmd' : 'biome'))) {
      checks.push({ kind: 'lint', label: 'biome check', exe: path.join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'biome.cmd' : 'biome'), args: ['check', '.'] });
    }
    if (scripts.test && !/no test specified/i.test(String(scripts.test))) {
      checks.push({ kind: 'test', label: 'npm test', exe: npm, args: ['test'] });
    }
  }
  if (fs.existsSync(path.join(dir, 'Cargo.toml'))) {
    checks.push({ kind: 'typecheck', label: 'cargo check', exe: 'cargo', args: ['check'] });
  }
  if (fs.existsSync(path.join(dir, 'pyproject.toml')) || fs.existsSync(path.join(dir, 'pytest.ini'))) {
    checks.push({ kind: 'test', label: 'pytest -q', exe: 'pytest', args: ['-q'] });
  }
  return checks;
}

function runCheck(check, dir, signal) {
  return new Promise((resolve) => {
    const exe = check.command
      ? process.platform === 'win32' ? POWERSHELL : 'sh'
      : check.exe;
    const args = check.command
      ? process.platform === 'win32' ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', UTF8 + check.command] : ['-c', check.command]
      : check.args;
    const out = new OutputTail(300000);
    // The only .cmd launchers here are fixed npm, tsc and biome checks.
    // Keep user-supplied shell commands on their existing separate path.
    const batch = process.platform === 'win32' && !check.command && exe.endsWith('.cmd');
    const launcher = batch ? path.join(process.env.SystemRoot, 'System32', 'cmd.exe') : exe;
    const params = batch ? ['/d', '/c', path.isAbsolute(exe) ? path.relative(dir, exe) : exe, ...args] : args;
    const child = spawn(launcher, params, {
      cwd: dir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
    const timer = setTimeout(() => {
      killTree(child);
      resolve({ ok: false, code: -1, label: check.label, output: 'Zaman aşımı (90 sn).\n' + compactOutput(String(out), { maxLines: 80 }) });
    }, 90000);
    const onAbort = () => {
      killTree(child);
      clearTimeout(timer);
      resolve({ ok: false, code: -2, label: check.label, output: 'Durduruldu.' });
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
    child.stdout?.on('data', (c) => out.add(c, 'out'));
    child.stderr?.on('data', (c) => out.add(c, 'err'));
    child.on('error', (e) => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      resolve({ ok: false, code: -1, label: check.label, output: 'Çalıştırılamadı: ' + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      resolve({ ok: code === 0, code: code ?? 1, label: check.label, output: compactOutput(String(out), { maxLines: 90 }) });
    });
  });
}

function canVerify({ access, reach }) {
  return reach ? reach.commands === true : access === 'full';
}

function toolSpecs(ctx = {}) {
  if (!canVerify(ctx)) return [];
  return [
    {
      name: 'verify_project',
      description:
        'Run the project’s detected lint, typecheck, and/or test checks and return a compacted pass/fail report with only actionable errors.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['all', 'lint', 'typecheck', 'test'],
            description: 'Which check category to run (default "all").',
          },
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        additionalProperties: false,
      },
    },
  ];
}

async function execute(name, args, ctx) {
  if (name !== 'verify_project') return { ok: false, text: 'Bilinmeyen araç.' };
  if (!canVerify(ctx)) return { ok: false, text: 'Doğrulama için komut çalıştırma izni gerekiyor.' };
  const dir = resolveRoot(args.path, ctx, { write: false });
  const all = detectChecks(dir, ctx.config?.customCommand || '');
  const want = String(args.kind || 'all');
  const picked = want === 'all' ? all : all.filter((c) => c.kind === want || c.kind === 'custom');
  if (!picked.length) {
    return {
      ok: true,
      text: `Bu projede otomatik doğrulama komutu algılanmadı (${dir}). İstersen Ayarlar’daki AI Eklentileri bölümünde Otomatik Kod Doğrulama altında özel komut tanımlayabilirsin.`,
    };
  }
  const results = [];
  let allOk = true;
  for (const check of picked) {
    if (ctx.signal?.aborted) return { ok: false, text: 'Doğrulama durduruldu.' };
    const r = await runCheck(check, dir, ctx.signal);
    if (!r.ok) allOk = false;
    results.push(`### ${r.label}: ${r.ok ? 'GEÇTİ' : `BAŞARISIZ (kod ${r.code})`}\n${r.output || '(çıktı yok)'}`);
  }
  return { ok: allOk, text: results.join('\n\n') };
}

module.exports = { toolSpecs, execute, detectChecks };
