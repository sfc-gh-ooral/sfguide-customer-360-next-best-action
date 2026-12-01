// Captures the Sample-mode bundle (public/sample/*.json) from the app running in Live mode, so the
// no-account example shows real query results, measured latencies and AI text.
//   npm run dev   (Live mode, .env.local configured, sql/setup.sql run)
//   node scripts/capture-sample.mjs [--base http://localhost:3000] [--resume]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const BASE = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://localhost:3000';
const RESUME = args.includes('--resume');
const OUT = 'public/sample';
mkdirSync(OUT, { recursive: true });
const ROLES = ['banker', 'marketing'];
const STORIES = ['H00417', 'H01208', 'H02031', 'H03150'];
const QUESTIONS = [
  'Which households with falling balances should get a CD offer?',
  'Which segment has the lowest response rate to the premium card email?',
  'How many households show a home-purchase life event and no mortgage campaign touch?',
];

const file = (key) => `${OUT}/${key}.json`;
const save = (key, body) => writeFileSync(file(key), JSON.stringify(body));
async function get(op, role, params = {}) {
  const r = await fetch(`${BASE}/api/data?${new URLSearchParams({ op, role, ...params })}`);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`${op} ${JSON.stringify(params)}: ${j.error}`);
  return j;
}
async function post(path, body) {
  const r = await fetch(`${BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`${path} ${JSON.stringify(body)}: ${j.error}`);
  return j;
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

const ids = new Set(STORIES);
const featured = new Set(STORIES);
const pf = await get('portfolio', 'banker');
save('portfolio', pf);
for (const s of pf.data.spotlights) if (s.householdId) { ids.add(s.householdId); featured.add(s.householdId); }
for (const f of ['all', 'atrisk', 'falling', 'hidden', 'lifeevent']) {
  const r = await get('households', 'banker', { filter: f });
  save(`households-${f}`, r);
  r.data.rows.forEach((h, i) => { ids.add(h.id); if (i < 8) featured.add(h.id); });
}
const q = await get('queue', 'banker');
save('queue', q);
q.data.rows.forEach((r, i) => { ids.add(r.id); if (i < 30) featured.add(r.id); });
save('campaigns', await get('campaigns', 'banker'));
console.log(`households to capture: ${ids.size}, featured for AI summaries: ${featured.size}`);

const jobs = [...ids].flatMap((id) => ROLES.map((role) => ({ id, role })));
let done = 0;
await pool(jobs, 6, async ({ id, role }) => {
  const key = `household-${id}-${role}`;
  if (!(RESUME && existsSync(file(key)))) save(key, await get('household', role, { id }));
  if (++done % 50 === 0) console.log(`details ${done}/${jobs.length}`);
});

const aiJobs = [...featured].flatMap((id) => ROLES.map((role) => ({ id, role })));
done = 0;
await pool(aiJobs, 4, async ({ id, role }) => {
  const key = `ai-${id}-${role}`;
  if (RESUME && existsSync(file(key))) return;
  const r = await post('ai', { role, id });
  save(key, { text: r.text, latencyMs: r.latencyMs });
  if (++done % 20 === 0) console.log(`summaries ${done}/${aiJobs.length}`);
});

for (const id of STORIES) {
  if (RESUME && existsSync(file(`rescore-${id}`))) continue;
  const r = await post('score', { role: 'banker', id });
  save(`rescore-${id}`, { churn: r.churn, propensity: r.propensity, drivers: r.drivers, notes: r.notes, latencyMs: r.latencyMs });
  if (id === 'H00417') save('rescore-timing', { latencyMs: r.latencyMs, churn: r.churn });
}
for (const [i, question] of QUESTIONS.entries()) {
  const key = `agent-${i + 1}`;
  if (RESUME && existsSync(file(key))) continue;
  const r = await post('agent', { role: 'banker', question });
  save(key, { text: r.text, table: r.table, sql: r.sql, latencyMs: r.latencyMs });
}
save('featured', { ids: [...featured].sort() });
console.log('Sample bundle written to public/sample/');
