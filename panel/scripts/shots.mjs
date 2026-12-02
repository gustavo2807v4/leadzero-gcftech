// Prints do painel em 1600x1000 (2x), temas claro e escuro. Uso: npm run dev, depois npm run shots.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? 'shots');
fs.mkdirSync(out, { recursive: true });
const only = process.argv[3];
const pages = [
  ['visao-geral', '#/'],
  ['conversas', '#/conversas/c1'],
  ['agenda', '#/agenda'],
];
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const errors = [];
for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: theme });
  await ctx.addInitScript((t) => localStorage.setItem('lz-theme', t), theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  for (const [name, hash] of pages) {
    if (only && only !== name) continue;
    await page.goto('http://localhost:5199/demo' + hash);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const file = path.join(out, `${name}-${theme === 'light' ? 'claro' : 'escuro'}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  }
  await ctx.close();
}
await browser.close();
console.log('erros:', errors.length ? errors.join('\n') : 'nenhum');
