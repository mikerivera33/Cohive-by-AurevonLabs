/**
 * Trips-only launch build check — run against a build made with
 * VITE_LAUNCH_SCOPE=trips (see app/README.md "Launch scope"):
 *
 *   VITE_LAUNCH_SCOPE=trips npx vite build --outDir dist-trips
 *   npx vite preview --outDir dist-trips --port 4174 --bypass-lock &
 *   PLAYWRIGHT=$(npm root -g)/playwright node scripts/scope-trips.mjs http://127.0.0.1:4174
 *
 * Asserts Nest and Table are gone from every surface while trip planning,
 * date voting, budgets and People still work. Fails on any console error.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const BASE = process.argv[2] || 'http://localhost:4174';
const errors = [];
const fails = [];
let passed = 0;

const check = async (label, fn) => {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + label);
  } catch (e) {
    fails.push(label + ' — ' + e.message);
    console.log('  ✗ ' + label + ' — ' + e.message);
  }
};

const browser = await chromium.launch({
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

const none = async (text) => {
  const n = await page.getByText(text, { exact: false }).count();
  if (n) throw new Error(`"${text}" should not appear (found ${n})`);
};
const tabButtons = async () => page.locator('nav[aria-label="Primary"] button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));

console.log('\ntrips-only launch build');

await check('onboarding: no home or dinner choices, trip copy only', async () => {
  await page.goto(BASE + '/?start=onboarding', { waitUntil: 'networkidle' });
  await none('homes, or dinners');
  await none('homes, and dinners');
});

await check('tab bar: Hive, Trip, You — no Nest or Table', async () => {
  await page.goto(BASE + '/?start=app', { waitUntil: 'networkidle' });
  const labels = await tabButtons();
  if (JSON.stringify(labels) !== JSON.stringify(['Hive', 'Trip', 'You'])) throw new Error('tabs: ' + labels.join(', '));
});

await check('home: only the trip card', async () => {
  if (!(await page.getByText('Bucketlist · Trip').count())) throw new Error('trip card missing');
  await none('The Apartment Hunt');
  await none('Date Night');
  await none('Three hives are buzzing');
  await none('Park Slope'); // Nest activity row
});

await check('saved-places map: trip pins only, no Nest or Table legend', async () => {
  await page.getByRole('button', { name: 'Open fullscreen map of all saved places' }).first().click();
  await page.waitForTimeout(500);
  const sub = await page.locator('.mapFullscreen__sub').innerText();
  if (!/^15 pins/.test(sub.trim())) throw new Error('expected the 15 trip pins, got: ' + sub);
  await none('Nest 5');
  await none('Table 8');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
});

await check('trip planning still works: When? card, voting, per-person cap', async () => {
  await page.getByRole('button', { name: 'Trip', exact: true }).click();
  await page.getByRole('button', { name: 'Spots', exact: true }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByText('When?').count())) throw new Error('When? card missing');
  await page.getByRole('button', { name: 'Must ★' }).first().click();
  await page.getByRole('button', { name: 'Budget', exact: true }).click();
  if (!(await page.getByLabel('Budget per person').count())) throw new Error('per-person cap missing');
});

await check('People: no Nest or Table facts', async () => {
  await page.getByRole('button', { name: 'Hive', exact: true }).click();
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.waitForTimeout(300);
  await none('💍');
  await none('🪴');
});

await browser.close();
const appErrors = errors.filter((e) => !/favicon|net::ERR|\/api\/health/i.test(e));
console.log('\n' + passed + ' passed, ' + fails.length + ' failed' + (appErrors.length ? ', console errors:\n  ' + appErrors.join('\n  ') : ''));
process.exit(fails.length || appErrors.length ? 1 : 0);
