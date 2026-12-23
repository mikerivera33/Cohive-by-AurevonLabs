/**
 * Trips edition (v1) walkthrough — the focused trip-planning build App Genie
 * proposed: simple votes, date voting, per-person limit, deadline, link
 * previews, AI plan from the votes. Fails on any console error.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   PLAYWRIGHT=$(npm root -g)/playwright node scripts/v1-e2e.mjs http://127.0.0.1:4173
 *
 * SHOTS=/some/dir saves a screenshot after each section.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const BASE = process.argv[2] || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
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
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

const has = async (text) => {
  if ((await page.getByText(text, { exact: false }).count()) === 0) throw new Error(`"${text}" not found`);
};
const hasNot = async (text) => {
  if ((await page.getByText(text, { exact: false }).count()) > 0) throw new Error(`"${text}" should not show`);
};
const tap = async (name) => {
  await page.getByRole('button', { name, exact: false }).first().click();
  await page.waitForTimeout(220);
};
const shot = async (name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

console.log('\nonboarding (trips edition)');
await page.goto(BASE + '/?edition=trips&start=onboarding', { waitUntil: 'networkidle' });
await check('gateway renders', () => has('Your hive'));
await check('Apple session → slides use trip-only copy', async () => {
  await tap('Continue with Apple');
  await has('lands in your trip with a preview');
});
await check('slide 2 explains simple voting', async () => {
  await tap('Continue');
  await has('Like, pass or must-have');
});
await check('slide 3 then hive step offers trip kinds only', async () => {
  await tap('Continue');
  await tap('Continue');
  await has('Trip · Friends');
  await hasNot('Home · Nest');
});
await check('create hive and enter', async () => {
  await page.getByPlaceholder('e.g. Tokyo Crew').fill('Tokyo Crew');
  await tap('Create hive');
  await tap('Enter your hive');
  await has('Your crew is deciding Tokyo');
});
await shot('01-home');

console.log('\nscope');
await check('tab bar is Hive · Trip · You only', async () => {
  const labels = await page.locator('nav.tabBar button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')));
  if (labels.join(',') !== 'Hive,Trip,You') throw new Error('tabs: ' + labels.join(','));
});
await check('home shows only the trip hive card', async () => {
  await hasNot('The Apartment Hunt');
  await hasNot('Date Night');
});

console.log('\nvote');
await check('Trip opens on Vote with a live deadline', async () => {
  await page.getByRole('button', { name: 'Trip', exact: true }).click();
  await page.waitForTimeout(300);
  await has('Voting closes');
  const t = await page.getByTestId('countdown').textContent();
  if (!/\d+d \d+h left|\d+h \d+m left/.test(t || '')) throw new Error('countdown: ' + t);
});
await check('trip views: Vote, Plan, Map, Crew (no pot/splitting in v1)', async () => {
  for (const v of ['Vote', 'Plan', 'Map', 'Crew']) {
    if (!(await page.getByRole('button', { name: v, exact: true }).count())) throw new Error('missing ' + v);
  }
  if (await page.getByRole('button', { name: 'Budget', exact: true }).count()) throw new Error('Budget should be hidden');
});
await check('waiting-on line names you', () => has('Still waiting on You'));
await check('nudge the crew shows a toast', async () => {
  await tap('Nudge the crew');
  await has('Reminder sent to Maya and Ben');
  await has('Nudged ✓');
});
await shot('02-vote-top');

await check('date voting: tap Sep 17 adds you', async () => {
  const btn = page.getByRole('button', { name: /Sep 17/ });
  await btn.click();
  await page.waitForTimeout(150);
  if ((await btn.getAttribute('aria-pressed')) !== 'true') throw new Error('not pressed');
  await has('2/3');
});
await check('lock dates locks the leader', async () => {
  await page.getByRole('button', { name: /^Lock Sep/ }).click();
  await page.waitForTimeout(200);
  await has('Reopen dates');
});

await check('per-person limit flags over-limit stays', async () => {
  await has('Over limit'); // ryokan $118 > $90 default
  await page.getByLabel('Per-person nightly stay limit').fill('150');
  await page.waitForTimeout(150);
  await hasNot('Over limit');
  await page.getByLabel('Per-person nightly stay limit').fill('60');
  await page.waitForTimeout(150);
  const n = await page.getByText('Over limit').count();
  if (n !== 2) throw new Error('expected 2 over-limit stays at $60, got ' + n);
  await page.getByLabel('Per-person nightly stay limit').fill('90');
});
await shot('03-dates-budget');

await check('paste an Airbnb link → preview card added', async () => {
  await page.getByLabel('Paste a stay link').fill('https://www.airbnb.com/rooms/cozy-harajuku-house');
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await page.waitForTimeout(250);
  await has('Cozy harajuku house');
  await has('Added from Airbnb');
});
await check('a bad link is refused politely', async () => {
  await page.getByLabel('Paste a stay link').fill('not a link');
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await page.waitForTimeout(200);
  await has('Paste an Airbnb, Booking.com or Instagram link');
});
await shot('04-stays');

await check('like / pass / must-have votes toggle', async () => {
  const like = page.getByRole('button', { name: 'Like Senso-ji Temple' });
  await like.click();
  await page.waitForTimeout(120);
  if ((await like.getAttribute('aria-pressed')) !== 'true') throw new Error('like not set');
  await like.click();
  await page.waitForTimeout(120);
  if ((await like.getAttribute('aria-pressed')) !== 'false') throw new Error('like not cleared');
  await page.getByRole('button', { name: 'Must-have Shibuya Crossing' }).click();
  await page.waitForTimeout(150);
  await has('Must-have locked in');
  await page.getByRole('button', { name: 'Pass Golden Gai' }).click();
});
await check('vote counter moves', async () => {
  await has('2/19');
});
await shot('05-activities');

await check('Vote view: no serious or critical axe violations', async () => {
  await page.getByRole('button', { name: 'Vote', exact: true }).click();
  await page.waitForTimeout(400);
  await page.evaluate(readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));
  const res = await page.evaluate(async () => {
    const r = await window.axe.run(document.body, { exclude: [['.leaflet-container']], resultTypes: ['violations'] });
    return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.length);
  });
  if (res.length) throw new Error(res.join(', '));
});
await check('header shows the locked dates', () => has('🔒'));

console.log('\nplan');
await check('Turn top votes into a plan → itinerary with times', async () => {
  await tap('Turn top votes into a plan');
  await page.waitForSelector('text=Itinerary ready', { timeout: 15000 });
  await has('Day 1');
});
await check('passed spots are not scheduled', async () => {
  // Golden Gai: Maya passed, You passed, Ben no vote → score −2 → left out.
  const plan = await page.locator('#cv-scroll').innerText();
  if (/Golden Gai/.test(plan.split('Unplaced')[0] || plan)) throw new Error('Golden Gai was scheduled');
});
await shot('06-plan');

console.log('\nnew trip');
await check('a new trip starts with a clean vote board', async () => {
  await page.getByRole('button', { name: 'Hive', exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByLabel('New trip name').fill('Kyoto weekend');
  await page.getByLabel('New trip city').fill('Kyoto');
  await page.getByRole('button', { name: 'Create trip' }).click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Trip', exact: true }).click();
  await page.waitForTimeout(300);
  await has('Kyoto weekend');
  await hasNot('Shibuya loft');
  const votes = await page.getByText(/^\d+\/\d+$/).first().textContent();
  if (!/^0\//.test(votes || '')) throw new Error('vote counter: ' + votes);
});
await shot('08-new-trip');

console.log('\nedition switch');
await check('You tab shows the edition switch', async () => {
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByTestId('edition-switch').waitFor();
  await has('Trips · v1');
});
await shot('07-you');
await check('switching to Full reloads with Nest and Table', async () => {
  await page.getByRole('button', { name: 'Demo edition: full' }).click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  const labels = await page.locator('nav.tabBar button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')));
  if (!labels.includes('Nest') || !labels.includes('Table')) throw new Error('tabs: ' + labels.join(','));
});

await check('no console errors', async () => {
  if (errors.length) throw new Error(errors.slice(0, 3).join(' | '));
});

await browser.close();
console.log(`\n${passed} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
