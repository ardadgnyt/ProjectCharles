'use strict';
// v1.1.8: Persistent project Design System contract (`DESIGN.md`) reader/writer.
const fs = require('node:fs');
const path = require('node:path');
const { resolveRoot } = require('./path-guard.cjs');

const STARTER_TEMPLATE = `# DESIGN.md

## 1. Visual Direction
- Aesthetic: Clean, intentional, high-contrast, zero generic gradients.
- Density: Balanced whitespace with strict 4px / 8px spacing rhythm.

## 2. Color Tokens
- Background:
- Surface:
- Text primary / secondary:
- Accent (used sparingly for primary actions):
- Semantic (success / warning / error):

## 3. Typography
- Heading font & scale:
- Body font & line-height:
- Monospace (code/numbers):

## 4. Component Rules
- Border radius scale:
- Interactive states (hover, focus-visible, active, disabled):
- Empty, loading, and error states required for every data view.
`;

function toolSpecs({ access, reach } = {}) {
  const specs = [
    {
      name: 'read_design_doc',
      description:
        'Read the project’s persistent DESIGN.md design system contract (or return a starter structure if none exists yet).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        additionalProperties: false,
      },
    },
  ];
  if (reach ? reach.write : access === 'auto' || access === 'full') {
    specs.push({
      name: 'write_design_doc',
      description:
        'Create or update DESIGN.md in the project root to persist colors, typography, spacing, and UI component rules across sessions.',
      inputSchema: {
        type: 'object',
        properties: {
          content: { type: 'string', description: 'Full Markdown content for DESIGN.md.' },
          path: { type: 'string', description: 'Optional project folder path.' },
        },
        required: ['content'],
        additionalProperties: false,
      },
    });
  }
  return specs;
}

async function execute(name, args, ctx) {
  if (name === 'read_design_doc') {
    const dir = resolveRoot(args.path, ctx, { write: false });
    const file = resolveRoot(path.join(dir, 'DESIGN.md'), ctx);
    if (!fs.existsSync(file)) {
      return {
        ok: true,
        text: `Bu projede henüz DESIGN.md yok (${file}). Yeni tasarım sözleşmesi için örnek taslak:\n\n${STARTER_TEMPLATE}`,
      };
    }
    const text = fs.readFileSync(file, 'utf8').slice(0, 24000);
    return { ok: true, text: `DESIGN.md (${file}):\n\n${text}` };
  }
  if (name === 'write_design_doc') {
    const dir = resolveRoot(args.path, ctx, { write: true });
    const file = resolveRoot(path.join(dir, 'DESIGN.md'), ctx, { write: true });
    const content = String(args.content || '').trim();
    if (!content || content.length > 64000) return { ok: false, text: 'DESIGN.md içeriği boş veya çok büyük.' };
    fs.writeFileSync(file, content + '\n', 'utf8');
    return { ok: true, text: `DESIGN.md kaydedildi: ${file}` };
  }
  return { ok: false, text: 'Bilinmeyen tasarım belgesi aracı.' };
}

module.exports = { toolSpecs, execute, STARTER_TEMPLATE };
