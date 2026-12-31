// Turns every .mmd file in this folder into ../images/<name>.png, with one browser.
// Usage: npm install --no-save @mermaid-js/mermaid-cli
//        BROWSER_PATH=/path/to/chrome node render.mjs [only names containing this]
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const from = createRequire(path.join(process.env.MODULES_FROM ?? here, 'x.js'));
const { renderMermaid } = await import(pathToFileURL(from.resolve('@mermaid-js/mermaid-cli')));
const { default: puppeteer } = await import(pathToFileURL(from.resolve('puppeteer')));

const mermaidConfig = JSON.parse(await readFile(path.join(here, 'theme.json'), 'utf8'));
const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH });
for (const file of (await readdir(here)).filter((name) => name.endsWith('.mmd') && name.includes(process.argv[2] ?? '')).sort()) {
  const source = await readFile(path.join(here, file), 'utf8');
  const { data } = await renderMermaid(browser, source, 'png', {
    mermaidConfig, backgroundColor: 'white', viewport: { width: 1200, height: 900, deviceScaleFactor: 2 },
  });
  await writeFile(path.join(here, '../images', file.replace('.mmd', '.png')), data);
  console.log(file);
}
await browser.close();
process.exit(0);
