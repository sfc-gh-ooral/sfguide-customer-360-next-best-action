// Captures the landing-page screenshots (docs/images/*.png) and the catalog cards
// (docs/catalog/<id>-N.jpg, 960x600) from the hosted example served locally:
//   npm run build:example && python3 -m http.server 8765 --directory docs   (in another shell)
//   node scripts/capture-screenshots.mjs [--base http://localhost:8765/try]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const BASE = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://localhost:8765/try';
const ID = 'customer-360-next-best-action';
mkdirSync('docs/images', { recursive: true });
mkdirSync('docs/catalog', { recursive: true });

const shots = [
  { name: '01-portfolio', path: '/', card: 1 },
  { name: '02-household-whitfield', path: '/household/?id=H00417', card: 2, action: async (p) => {
      await p.getByRole('button', { name: 'Write summary' }).click(); await p.waitForTimeout(9500); await scrollTo(p, 'Churn and propensity'); } },
  { name: '03-household-raman', path: '/household/?id=H01208', card: 3 },
  { name: '04-queue', path: '/queue/', card: 4 },
  { name: '05-campaigns', path: '/campaigns/', card: 5 },
  { name: '06-ask-agent', path: '/campaigns/', card: 6, action: async (p) => {
      await p.getByRole('button', { name: 'Which households with falling balances should get a CD offer?' }).click(); await p.waitForTimeout(9500);
      await scrollTo(p, 'Ask about campaigns'); } },
  { name: '07-household-marketing-masked', path: '/household/?id=H03150', role: 'marketing', card: 7 },
  { name: '08-portfolio-dark', path: '/', dark: true },
];

// Scrolls so the card with this heading sits just under the sticky header.
async function scrollTo(p, heading) {
  await p.evaluate((h) => {
    const el = [...document.querySelectorAll('h2')].find((e) => e.textContent?.trim() === h)?.closest('section');
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76);
  }, heading);
  await p.waitForTimeout(600);
}

const browser = await chromium.launch();
for (const s of shots) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: s.dark ? 'dark' : 'light' });
  await ctx.addInitScript(([role, dark]) => {
    localStorage.setItem('c360-role', role); localStorage.setItem('c360-theme', dark ? 'dark' : 'light');
  }, [s.role ?? 'banker', !!s.dark]);
  const p = await ctx.newPage();
  await p.goto(BASE + s.path);
  await p.waitForTimeout(2500);
  if (s.action) await s.action(p);
  await p.screenshot({ path: `docs/images/${s.name}.png` });
  if (s.card) {
    await p.setViewportSize({ width: 1440, height: 900 });
    const buf = await p.screenshot({ type: 'jpeg', quality: 80 });
    const card = await ctx.newPage();
    await card.setViewportSize({ width: 960, height: 600 });
    await card.setContent(`<img src="data:image/jpeg;base64,${buf.toString('base64')}" style="width:960px;height:600px;display:block">`);
    await card.screenshot({ path: `docs/catalog/${ID}-${s.card}.jpg`, type: 'jpeg', quality: 72 });
  }
  console.log('captured', s.name);
  await ctx.close();
}
await browser.close();
