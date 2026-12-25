'use strict';
// v1.1.8: RTK-style command output compactor (pure Node.js, optional external `rtk` CLI passthrough).
// Strips ANSI escapes, collapses passing test bursts and repeated noise lines, and trims huge logs
// while keeping errors, stack traces, file paths, and summary lines intact.
const { spawn } = require('node:child_process');
const { resolveRoot } = require('./path-guard.cjs');
const { OutputTail, killTree } = require('../cli-output.cjs');

const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;

function compactOutput(raw, { maxLines = 120, maxChars = 10000 } = {}) {
  const text = String(raw || '').replace(ANSI_RE, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n');
  if (lines.length <= maxLines && text.length <= maxChars) return text.trim();

  const out = [];
  let passedCount = 0;
  let blankStreak = 0;
  let lastLine = '';
  let repeatCount = 0;

  const flushRepeats = () => {
    if (repeatCount > 0) {
      out.push(`  … (önceki satır ${repeatCount} kez daha tekrarlandı)`);
    }
    repeatCount = 0;
  };
  const flushPassed = () => {
    if (passedCount > 0) {
      out.push(`  [✓ ${passedCount} başarılı test / adım sıkıştırıldı]`);
      passedCount = 0;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushRepeats();
      flushPassed();
      lastLine = '';
      blankStreak++;
      if (blankStreak <= 1) out.push('');
      continue;
    }
    blankStreak = 0;

    // Collapse verbose passing test boilerplate (TAP, Jest, Vitest, Pytest, Cargo)
    if (
      /^(?:ok \d+ - |# Subtest:|  ---$|  duration_ms:|  type: 'test'$|  \.\.\.$|PASS |✓ |✔ |test .* \.\.\. ok$)/.test(line) &&
      !/fail|error|not ok/i.test(line)
    ) {
      flushRepeats();
      lastLine = '';
      passedCount++;
      continue;
    }
    flushPassed();

    // Collapse identical consecutive noise lines
    if (line === lastLine) {
      repeatCount++;
      continue;
    }
    flushRepeats();
    lastLine = line;

    // Trim repetitive node_modules internal stack frames
    if (/^\s+at .*\((?:node:internal|.*node_modules)/.test(line) && out.length && /^\s+at /.test(out[out.length - 1])) {
      continue;
    }
    out.push(line.length > 320 ? line.slice(0, 159) + '…' + line.slice(-160) : line);
  }
  flushPassed();
  flushRepeats();

  let result = out;
  if (result.length > maxLines) {
    const head = Math.floor(maxLines * 0.45);
    const tail = maxLines - head - 1;
    result = [
      ...result.slice(0, head),
      `… (${result.length - maxLines + 1} satır sıkıştırılarak atlandı; toplam ham satır: ${lines.length}) …`,
      ...result.slice(-tail),
    ];
  }
  let joined = result.join('\n').trim();
  if (joined.length > maxChars) {
    const half = Math.floor(maxChars / 2) - 40;
    joined =
      joined.slice(0, half) +
      `\n… (${joined.length - maxChars} karakter daha sıkıştırıldı) …\n` +
      joined.slice(-half);
  }
  const savedPct = text.length > 0 ? Math.max(0, Math.round((1 - joined.length / text.length) * 100)) : 0;
  return `${joined}\n[Sıkıştırma: ${lines.length} satır → ${result.length} satır, ~%${savedPct} daha az metin]`;
}

function toolSpecs({ access, reach } = {}) {
  if (!(reach ? reach.commands : access === 'full')) return [];
  return [
    {
      name: 'run_compact_command',
      description:
        'Run a PowerShell command and return RTK-style compacted output (stripping ANSI noise, collapsing passing test bursts and repeated lines) to save context tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to execute.' },
          cwd: { type: 'string', description: 'Optional working directory.' },
          maxLines: { type: 'integer', description: 'Max output lines to keep (30-400).' },
        },
        required: ['command'],
        additionalProperties: false,
      },
    },
  ];
}

const POWERSHELL = require('node:path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const UTF8 = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8; ';

async function execute(name, args, ctx) {
  if (ctx.signal?.aborted) return { ok: false, text: 'İşlem durduruldu.' };
  if (name !== 'run_compact_command') return { ok: false, text: 'Bilinmeyen araç.' };
  if (!(ctx.reach ? ctx.reach.commands : ctx.access === 'full')) {
    return { ok: false, text: 'Komut çalıştırmak için Erişim ayarının “Tam erişim” olması gerekir.' };
  }
  const command = String(args.command || '').trim();
  if (!command || command.length > 10000) return { ok: false, text: 'Geçersiz komut.' };
  const dir = resolveRoot(args.cwd, ctx, { write: false });
  const maxLines = Math.max(30, Math.min(400, Number(args.maxLines || ctx.config?.maxLines || 120)));

  return await new Promise((resolve) => {
    // a full path: Windows would look for powershell.exe in the project folder first
    const ps = process.platform === 'win32' ? POWERSHELL : 'sh';
    const psArgs =
      process.platform === 'win32'
        ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', UTF8 + command]
        : ['-c', command];
    const out = new OutputTail(400000);
    const child = spawn(ps, psArgs, {
      cwd: dir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
    const timer = setTimeout(() => {
      killTree(child);
      resolve({ ok: false, text: 'Komut zaman aşımına uğradı (120 sn).\n' + compactOutput(String(out), { maxLines }) });
    }, 120000);
    const onAbort = () => {
      killTree(child);
      clearTimeout(timer);
      resolve({ ok: false, text: 'Komut durduruldu.' });
    };
    ctx.signal?.addEventListener?.('abort', onAbort, { once: true });
    child.stdout?.on('data', (c) => out.add(c, 'out'));
    child.stderr?.on('data', (c) => out.add(c, 'err'));
    child.on('error', (e) => {
      clearTimeout(timer);
      ctx.signal?.removeEventListener?.('abort', onAbort);
      resolve({ ok: false, text: 'Komut başlatılamadı: ' + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      ctx.signal?.removeEventListener?.('abort', onAbort);
      const compacted = compactOutput(String(out), { maxLines });
      resolve({ ok: code === 0, text: `Çıkış kodu: ${code}\n${compacted || '(çıktı yok)'}` });
    });
  });
}

module.exports = { toolSpecs, execute, compactOutput, POWERSHELL, UTF8 };
