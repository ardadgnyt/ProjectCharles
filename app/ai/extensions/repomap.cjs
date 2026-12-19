'use strict';
// v1.1.8: Built-in lightweight RepoMap (Aider-style structural symbol outline) with mtime caching.
// Zero external dependencies; extracts file/class/function/export signatures across common languages.
const fs = require('node:fs');
const path = require('node:path');
const { resolveRoot, walkCodeFiles } = require('./path-guard.cjs');

const CODE_EXTS = new Set([
  '.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx',
  '.py', '.cs', '.go', '.rs', '.java', '.kt', '.cpp', '.c', '.h', '.hpp',
  '.css', '.html', '.sql', '.vue', '.svelte',
]);

const MAX_FILE_BYTES = 256 * 1024;
const fileCache = new Map(); // absPath -> { mtimeMs, size, symbols }

function extractSymbols(text, ext) {
  const out = [];
  const seen = new Set();
  const add = (sym) => {
    const clean = String(sym || '').trim();
    if (!clean || clean.length > 80 || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length && out.length < 24; i++) {
    const line = lines[i];
    if (line.length > 260) continue;
    let m;
    if (['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx'].includes(ext)) {
      if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(line))) add('class ' + m[1]);
      else if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(([^)]{0,50})\)/.exec(line)))
        add(`fn ${m[1]}(${m[2].replace(/\s+/g, ' ').trim()})`);
      else if ((m = /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/.exec(line))) add(`${m[0].trim().split(/\s+/)[0] === 'export' ? m[0].trim().split(/\s+/)[1] : m[0].trim().split(/\s+/)[0]} ${m[1]}`);
      else if ((m = /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.exec(line)))
        add('fn ' + m[1]);
      else if ((m = /^\s*module\.exports\s*=\s*\{([^}]{1,120})\}/.exec(line))) {
        const names = m[1].split(',').map((s) => s.split(':')[0].trim()).filter((s) => /^[A-Za-z_$][\w$]*$/.test(s)).slice(0, 8);
        if (names.length) add('exports: ' + names.join(', '));
      }
    } else if (ext === '.py') {
      if ((m = /^class\s+([A-Za-z_]\w*)/.exec(line))) add('class ' + m[1]);
      else if ((m = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]{0,50})\)/.exec(line))) add(`def ${m[1]}(${m[2].trim()})`);
    } else if (ext === '.cs' || ext === '.java' || ext === '.kt') {
      if ((m = /^\s*(?:public|internal|private|protected)?\s*(?:static|abstract|sealed|partial|final)?\s*(?:class|struct|interface|record|enum)\s+([A-Za-z_]\w*)/.exec(line)))
        add('type ' + m[1]);
      else if ((m = /^\s*(?:public|internal|protected)\s+(?:static\s+)?(?:async\s+)?[\w<>[\]?,\s]{1,40}\s+([A-Za-z_]\w*)\s*\(([^)]{0,45})\)/.exec(line)))
        add(`${m[1]}(${m[2].trim()})`);
    } else if (ext === '.go') {
      if ((m = /^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/.exec(line))) add('type ' + m[1]);
      else if ((m = /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(([^)]{0,45})\)/.exec(line))) add(`func ${m[1]}(${m[2].trim()})`);
    } else if (ext === '.rs') {
      if ((m = /^\s*(?:pub\s+)?(?:struct|enum|trait|impl)\s+([A-Za-z_]\w*)/.exec(line))) add(m[0].trim().replace(/\s*\{.*$/, '').slice(0, 50));
      else if ((m = /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*\(([^)]{0,45})\)/.exec(line))) add(`fn ${m[1]}(${m[2].trim()})`);
    }
  }
  return out;
}

function getFileSymbols(absPath, ext) {
  let st;
  try {
    st = fs.statSync(absPath);
  } catch {
    return [];
  }
  if (!st.isFile() || st.size > MAX_FILE_BYTES) return [];
  const cached = fileCache.get(absPath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.symbols;
  let text = '';
  try {
    text = fs.readFileSync(absPath, 'utf8');
  } catch {
    return [];
  }
  const symbols = extractSymbols(text, ext);
  if (fileCache.size > 4000) fileCache.clear();
  fileCache.set(absPath, { mtimeMs: st.mtimeMs, size: st.size, symbols });
  return symbols;
}

function buildRepoMap(rootDir, { maxChars = 4000, subpath = '', maxFiles = 350 } = {}) {
  const target = subpath ? path.resolve(rootDir, subpath) : rootDir;
  const files = walkCodeFiles(target, { maxFiles, extensions: CODE_EXTS });
  if (!files.length) return '(Kod dosyası bulunamadı)';
  const lines = [];
  let chars = 0;
  let omitted = 0;
  for (const f of files) {
    const syms = getFileSymbols(f.full, f.ext);
    const entry = syms.length ? `${f.rel}: ${syms.slice(0, 10).join(' | ')}` : f.rel;
    if (chars + entry.length + 1 > maxChars) {
      omitted++;
      continue;
    }
    lines.push(entry);
    chars += entry.length + 1;
  }
  if (omitted > 0) lines.push(`… (+${omitted} dosya daha; alt klasör belirterek daraltabilirsin)`);
  return lines.join('\n');
}

function toolSpecs() {
  return [
    {
      name: 'get_repo_map',
      description:
        'Return a compact structural map of files, classes, functions, and exports in the project or a subfolder without reading full file bodies.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Optional project folder or subfolder path.' },
          maxChars: { type: 'integer', description: 'Maximum output size in characters (1000-12000).' },
        },
        additionalProperties: false,
      },
    },
  ];
}

async function execute(name, args, ctx) {
  if (name !== 'get_repo_map') return { ok: false, text: 'Bilinmeyen araç.' };
  const dir = resolveRoot(args.path, ctx, { write: false });
  const maxChars = Math.max(1000, Math.min(12000, Number(args.maxChars || ctx.config?.maxChars || 4000)));
  const map = buildRepoMap(dir, { maxChars });
  return { ok: true, text: `RepoMap (${dir}):\n${map}` };
}

module.exports = { toolSpecs, execute, buildRepoMap, extractSymbols };
