'use strict';
// v1.1.8: ast-grep structural AST search wrapper (optional download -> %APPDATA%\Charles\ai-tools\ast_grep\sg.exe).
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveRoot } = require('./path-guard.cjs');

const ALLOWED_LANGS = new Set([
  'js', 'javascript', 'ts', 'typescript', 'tsx', 'jsx',
  'py', 'python', 'cs', 'csharp', 'go', 'rs', 'rust', 'java', 'kotlin', 'c', 'cpp', 'html', 'css', 'json',
]);

function toolSpecs() {
  return [
    {
      name: 'ast_search',
      description:
        'Run a structural AST pattern search across project files using ast-grep (e.g. pattern "console.log($ARG)" or "fetch($URL, $$$)"). Far safer and cleaner than regex.',
      inputSchema: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'ast-grep structural code pattern with metavariables ($VAR, $$$ARGS).' },
          lang: { type: 'string', description: 'Language (js, ts, tsx, py, cs, go, rs, java, html, css).' },
          path: { type: 'string', description: 'Optional project folder or subfolder.' },
          limit: { type: 'integer', description: 'Max matches (1-50).' },
        },
        required: ['pattern', 'lang'],
        additionalProperties: false,
      },
    },
  ];
}

async function execute(name, args, ctx) {
  if (ctx.signal?.aborted) return { ok: false, text: 'İşlem durduruldu.' };
  if (name !== 'ast_search') return { ok: false, text: 'Bilinmeyen araç.' };
  const bin = ctx.installer?.binaryPath?.('ast_grep') || '';
  if (!bin) {
    return {
      ok: false,
      text: 'ast-grep henüz indirilmedi. Ayarlar’daki AI Eklentileri bölümünden ast-grep aracını indir.',
    };
  }
  const pattern = String(args.pattern || '').trim();
  const lang = String(args.lang || '').trim().toLowerCase();
  if (!pattern || pattern.length > 1000) return { ok: false, text: 'Geçersiz AST deseni.' };
  if (!ALLOWED_LANGS.has(lang)) return { ok: false, text: `Desteklenmeyen dil: ${lang}` };
  const dir = resolveRoot(args.path, ctx, { write: false });
  const limit = Math.max(1, Math.min(50, Number(args.limit) || 25));

  return await new Promise((resolve) => {
    const { LineReader } = require('../cli-output.cjs');
    const reader = new LineReader(4 * 1024 * 1024);
    const rows = [];
    let count = 0, invalid = false;
    function take(line) {
      if (!line.trim()) return;
      try {
        const m = JSON.parse(line);
        if (typeof m?.file !== 'string') throw Error('invalid record');
        count++;
        if (rows.length >= limit) return;
        const rel = path.relative(dir, m.file).replace(/\\/g, '/');
        const snippet = String(m.text || '').slice(0, 2000).replace(/\s+/g, ' ').trim().slice(0, 160);
        rows.push(rel + ':' + ((m.range?.start?.line ?? 0) + 1) + ': ' + snippet);
      } catch { invalid = true; }
    }
    let err = '';
    const child = spawn(bin, ['run', '--pattern', pattern, '--lang', lang, '--json=stream', dir], {
      cwd: dir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      resolve({ ok: false, text: 'ast-grep araması zaman aşımına uğradı.' });
    }, 30000);
    const onAbort = () => {
      try { child.kill(); } catch {}
      clearTimeout(timer);
      resolve({ ok: false, text: 'ast-grep araması durduruldu.' });
    };
    ctx.signal?.addEventListener?.('abort', onAbort, { once: true });
    child.stdout?.setEncoding?.('utf8');
    child.stderr?.setEncoding?.('utf8');
    child.stdout?.on('data', (c) => { for (const line of reader.push(c)) take(line); });
    child.stderr?.on('data', (c) => { if (err.length < 20000) err += c; });
    child.on('error', (e) => {
      clearTimeout(timer);
      ctx.signal?.removeEventListener?.('abort', onAbort);
      resolve({ ok: false, text: 'ast-grep çalıştırılamadı: ' + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      ctx.signal?.removeEventListener?.('abort', onAbort);
      take(reader.rest());
      if (code !== 0 && (code !== 1 || err.trim() || count))
        return resolve({ ok: false, text: 'ast-grep hatası: ' + (err.trim() || 'çıkış kodu ' + code) });
      if (invalid || reader.skipped)
        return resolve({ ok: false, text: 'Bazı AST sonuçları okunamadı. Aramayı daraltın.\n' + rows.join('\n') });
      if (!count) return resolve({ ok: true, text: 'Eşleşen AST düğümü bulunamadı.' });
      const extra = count > rows.length ? '\n… (+' + (count - rows.length) + ' eşleşme daha)' : '';
      resolve({ ok: true, text: count + ' AST eşleşmesi:\n' + rows.join('\n') + extra });
    });
  });
}

module.exports = { toolSpecs, execute, ALLOWED_LANGS };
