'use strict';
// v1.1.8: Surgical Symbol Navigator (Serena / LSP style).
// - Built-in fast layer: finds symbol definitions, references, and extracts ONLY the requested
//   function/class/method body with line numbers instead of reading entire files.
// - Optional deep layer: if the user downloaded the TypeScript runtime (`lsp_symbols`),
//   uses the real TypeScript AST parser for exact JS/TS symbol ranges and declarations.
const fs = require('node:fs');
const path = require('node:path');
const { resolveRoot, walkCodeFiles } = require('./path-guard.cjs');

const CODE_EXTS = new Set([
  '.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx',
  '.py', '.cs', '.go', '.rs', '.java', '.kt', '.cpp', '.c', '.h', '.hpp',
]);

let cachedTs = null;
let cachedTsPath = '';
function loadOptionalTs(installer) {
  const tsPath = installer?.binaryPath?.('lsp_symbols') || '';
  if (!tsPath) return null;
  if (cachedTs && cachedTsPath === tsPath) return cachedTs;
  try {
    cachedTs = require(tsPath);
    cachedTsPath = tsPath;
    return cachedTs;
  } catch {
    return null;
  }
}

function findBraceBlockEnd(lines, startIdx) {
  let depth = 0;
  let started = false;
  for (let i = startIdx; i < Math.min(lines.length, startIdx + 260); i++) {
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '{') {
        depth++;
        started = true;
      } else if (ch === '}') {
        depth--;
        if (started && depth <= 0) return i;
      }
    }
  }
  return Math.min(lines.length - 1, startIdx + 60);
}

function findPythonBlockEnd(lines, startIdx) {
  const indent = (lines[startIdx].match(/^(\s*)/)?.[1] || '').length;
  for (let i = startIdx + 1; i < Math.min(lines.length, startIdx + 260); i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const curIndent = (lines[i].match(/^(\s*)/)?.[1] || '').length;
    if (curIndent <= indent) return i - 1;
  }
  return Math.min(lines.length - 1, startIdx + 60);
}

function scanSymbolsInFile(absPath, relPath, ext, tsMod = null) {
  let text;
  try {
    const st = fs.statSync(absPath);
    if (!st.isFile() || st.size > 512 * 1024) return [];
    text = fs.readFileSync(absPath, 'utf8');
  } catch {
    return [];
  }

  // Deep TypeScript AST parser when optional runtime is installed
  if (tsMod && ['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx'].includes(ext)) {
    try {
      const sf = tsMod.createSourceFile(absPath, text, tsMod.ScriptTarget.Latest, true);
      const out = [];
      const visit = (node) => {
        let name = '';
        let kind = '';
        if (tsMod.isFunctionDeclaration(node) && node.name) {
          name = node.name.text;
          kind = 'function';
        } else if (tsMod.isClassDeclaration(node) && node.name) {
          name = node.name.text;
          kind = 'class';
        } else if (tsMod.isMethodDeclaration(node) && node.name) {
          name = node.name.getText(sf);
          kind = 'method';
        } else if (tsMod.isInterfaceDeclaration(node) && node.name) {
          name = node.name.text;
          kind = 'interface';
        } else if (tsMod.isTypeAliasDeclaration(node) && node.name) {
          name = node.name.text;
          kind = 'type';
        } else if (tsMod.isVariableDeclaration(node) && tsMod.isIdentifier(node.name) && node.initializer && (tsMod.isArrowFunction(node.initializer) || tsMod.isFunctionExpression(node.initializer))) {
          name = node.name.text;
          kind = 'function';
        }
        if (name) {
          const startLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
          out.push({ name, kind, file: relPath, absPath, startLine, endLine });
        }
        tsMod.forEachChild(node, visit);
      };
      visit(sf);
      return out;
    } catch {}
  }

  const lines = text.split(/\r?\n/);
  const out = [];
  const patterns =
    ext === '.py'
      ? [
          { kind: 'class', re: /^(\s*)class\s+([A-Za-z_]\w*)/ },
          { kind: 'function', re: /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/ },
        ]
      : [
          { kind: 'class', re: /^\s*(?:export\s+)?(?:default\s+)?(?:public\s+|internal\s+|private\s+|protected\s+)?(?:abstract\s+|static\s+|sealed\s+|partial\s+)?(?:class|struct|interface|enum|record)\s+([A-Za-z_$][\w$]*)/ },
          { kind: 'function', re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/ },
          { kind: 'function', re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
          { kind: 'method', re: /^\s{2,8}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/ },
          { kind: 'type', re: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/ },
          { kind: 'function', re: /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*\(/ },
          { kind: 'function', re: /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(/ },
        ];
  const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'try']);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 280) continue;
    for (const p of patterns) {
      const m = p.re.exec(line);
      if (!m) continue;
      const name = ext === '.py' ? m[2] : m[1];
      if (!name || KEYWORDS.has(name)) continue;
      const endIdx = ext === '.py' ? findPythonBlockEnd(lines, i) : findBraceBlockEnd(lines, i);
      out.push({ name, kind: p.kind, file: relPath, absPath, startLine: i + 1, endLine: endIdx + 1 });
      break;
    }
  }
  return out;
}

function toolSpecs() {
  return [
    {
      name: 'find_symbol',
      description:
        'Find function, class, method, interface, or type definitions across the project with exact file paths and line ranges.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Symbol name or substring to find.' },
          path: { type: 'string', description: 'Optional project folder or subfolder.' },
          limit: { type: 'integer', description: 'Max matches (1-40).' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
    {
      name: 'find_references',
      description:
        'Find references to a symbol across project code files with file paths, line numbers, and compact line previews.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Exact identifier/symbol name to search references for.' },
          path: { type: 'string', description: 'Optional project folder or subfolder.' },
          limit: { type: 'integer', description: 'Max reference lines (1-60).' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
    {
      name: 'read_symbol',
      description:
        'Read ONLY the exact implementation body (with line numbers) of a specific function, class, or method without loading the entire file.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Symbol name to read.' },
          file: { type: 'string', description: 'Optional relative or full file path to disambiguate.' },
          path: { type: 'string', description: 'Optional project folder.' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
  ];
}

async function execute(name, args, ctx) {
  const dir = resolveRoot(args.path, ctx, { write: false });
  const tsMod = loadOptionalTs(ctx.installer);

  if (name === 'find_symbol') {
    const q = String(args.name || '').trim().toLowerCase();
    if (!q) return { ok: false, text: 'Sembol adı (`name`) gerekli.' };
    const limit = Math.max(1, Math.min(40, Number(args.limit) || 20));
    const files = walkCodeFiles(dir, { maxFiles: 500, extensions: CODE_EXTS });
    const exact = [];
    const partial = [];
    for (const f of files) {
      for (const s of scanSymbolsInFile(f.full, f.rel, f.ext, tsMod)) {
        const low = s.name.toLowerCase();
        if (low === q) exact.push(s);
        else if (low.includes(q)) partial.push(s);
      }
    }
    const hits = [...exact, ...partial].slice(0, limit);
    if (!hits.length) return { ok: true, text: `"${args.name}" sembolü bulunamadı.` };
    const lines = hits.map((s) => `${s.kind} ${s.name} — ${s.file}:${s.startLine}-${s.endLine}`);
    return {
      ok: true,
      text: `${tsMod ? '[Derin TS-AST] ' : ''}${hits.length} sembol bulundu:\n` + lines.join('\n'),
    };
  }

  if (name === 'find_references') {
    const sym = String(args.name || '').trim();
    if (!/^[A-Za-z_$][\w$]{0,100}$/.test(sym)) {
      return { ok: false, text: 'Referans araması için geçerli bir tanımlayıcı (sembol adı) ver.' };
    }
    const limit = Math.max(1, Math.min(60, Number(args.limit) || 35));
    const re = new RegExp(`\\b${sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    const files = walkCodeFiles(dir, { maxFiles: 500, extensions: CODE_EXTS });
    const hits = [];
    for (const f of files) {
      if (hits.length >= limit) break;
      let text;
      try {
        const st = fs.statSync(f.full);
        if (!st.isFile() || st.size > 512 * 1024) continue;
        text = fs.readFileSync(f.full, 'utf8');
      } catch {
        continue;
      }
      if (!text.includes(sym)) continue;
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length && hits.length < limit; i++) {
        if (re.test(lines[i])) {
          hits.push(`${f.rel}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
        }
      }
    }
    return {
      ok: true,
      text: hits.length ? `${hits.length} referans (${sym}):\n${hits.join('\n')}` : `"${sym}" için referans bulunamadı.`,
    };
  }

  if (name === 'read_symbol') {
    const sym = String(args.name || '').trim();
    if (!sym) return { ok: false, text: 'Okunacak sembol adı (`name`) gerekli.' };
    let targetFiles;
    if (typeof args.file === 'string' && args.file.trim()) {
      const abs = resolveRoot(path.isAbsolute(args.file) ? args.file : path.join(dir, args.file), ctx, { write: false });
      targetFiles = [{ full: abs, rel: path.relative(dir, abs).replace(/\\/g, '/'), ext: path.extname(abs).toLowerCase() }];
    } else {
      targetFiles = walkCodeFiles(dir, { maxFiles: 400, extensions: CODE_EXTS });
    }
    const low = sym.toLowerCase();
    let best = null;
    for (const f of targetFiles) {
      for (const s of scanSymbolsInFile(f.full, f.rel, f.ext, tsMod)) {
        if (s.name.toLowerCase() === low) {
          best = s;
          break;
        }
        if (!best && s.name.toLowerCase().includes(low)) best = s;
      }
      if (best && best.name.toLowerCase() === low) break;
    }
    if (!best) return { ok: false, text: `"${sym}" sembolü bulunamadı.` };
    const lines = fs.readFileSync(best.absPath, 'utf8').split(/\r?\n/);
    const slice = lines
      .slice(best.startLine - 1, Math.min(best.endLine, best.startLine + 240))
      .map((l, idx) => `${best.startLine + idx}: ${l}`)
      .join('\n');
    return {
      ok: true,
      text: `${best.kind} ${best.name} (${best.file}:${best.startLine}-${best.endLine})\n${slice.slice(0, 18000)}`,
    };
  }

  return { ok: false, text: 'Bilinmeyen sembol aracı.' };
}

module.exports = { toolSpecs, execute, scanSymbolsInFile };
