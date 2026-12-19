// Run PDF parsing in a child so the Electron process can continue handling input.
const fs = require('node:fs');
const file = process.argv[2];
const details = process.argv[3] === '--details';
async function extract() {
  const bytes = fs.readFileSync(file);
  if (file.toLowerCase().endsWith('.docx')) return require('./docx.cjs').docxText(bytes);
  const parse = require('pdf-parse/lib/pdf-parse.js');
  if (!details) return (await parse(bytes)).text.slice(0, 900000);
  // Preserve page numbers even when PDF.js cannot decode a single page.
  // Empty entries are rendered by Windows, including scans inside a text PDF.
  const pages = [];
  console.log = console.warn = (...args) => console.error(...args);
  const result = await parse(bytes, {
    max: 0,
    async pagerender(page) {
      try {
        const { items } = await page.getTextContent({ normalizeWhitespace: true });
        let text = '', line;
        for (const item of items) {
          if (line !== undefined && line !== item.transform[5]) text += '\n';
          text += item.str;
          line = item.transform[5];
        }
        pages[page.pageNumber - 1] = text.trim();
        return '';
      } finally {
        page.cleanup();
      }
    },
  });
  pages.length = result.numpages;
  return JSON.stringify(pages);
}
extract().then((s) => process.stdout.write(s)).catch(() => (process.exitCode = 1));
