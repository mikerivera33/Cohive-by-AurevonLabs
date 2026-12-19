/**
 * End-to-end smoke test — walks every flow in a real browser and fails on any
 * console error. Playwright is not a project dependency; point at an install:
 *
 *   npm run build && npx vite preview --port 4173 &
 *   PLAYWRIGHT=$(npm root -g)/playwright node scripts/smoke.mjs http://127.0.0.1:4173
 *
 * CHROMIUM=/path/to/chrome overrides the browser binary.
 *
 * Note: map tiles come from a CDN. Where that is unreachable the tile images
 * fail to paint, so the map assertions check Leaflet initialisation and the
 * locally-rendered marker pins rather than loaded tiles.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT || 'playwright';
const pw = require(pwPath);
const { chromium } = pw;

const BASE = process.argv[2] || 'http://localhost:4173';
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
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

const has = async (text) => {
  const n = await page.getByText(text, { exact: false }).count();
  if (n === 0) throw new Error(`"${text}" not found`);
};
const tap = async (name) => {
  await page.getByRole('button', { name, exact: false }).first().click();
  await page.waitForTimeout(220);
};

console.log('\nonboarding');
await page.goto(BASE + '/?start=onboarding', { waitUntil: 'networkidle' });
await check('gateway renders', () => has('Your hive'));
await check('gateway offers Google', () => has('Continue with Google'));
await check('gateway offers Apple', () => has('Continue with Apple'));
await check('gateway offers email/phone', () => has('Start with email / phone'));
await check('create session via Apple', async () => {
  await tap('Continue with Apple');
  await has('Every idea,');
});
await check('advance to slide 2', async () => { await tap('Continue'); await has('Decide without'); });
await check('advance to slide 3', async () => { await tap('Continue'); await has('From shortlist'); });
await check('create hive step', async () => { await tap('Continue'); await has('Name your'); });
await check('hive kind chips select', async () => { await tap('Home · Nest'); });
await check('invite step starts empty — no demo invitees', async () => {
  await page.getByPlaceholder('e.g. Tokyo Crew').fill('Tokyo Crew');
  await tap('Create hive');
  await has('Bring your');
  const pills = await page.locator('.memberPill').count();
  if (pills !== 0) throw new Error('expected no invitees, got ' + pills);
});
await check('add an invitee', async () => {
  await page.getByPlaceholder('Add by name or email').fill('Alex');
  await page.getByRole('button', { name: 'Add invitee' }).click();
  await page.waitForTimeout(200);
  await has('Alex');
});
await check('enter the app — For you shows what needs doing', async () => { await tap('Enter your hive'); await has('For you'); await has('Maya owes you'); });

console.log('\nhive home');
await check('three hive cards', async () => {
  await has('Tokyo Crew');
  await has('The Apartment Hunt');
  await has('Date Night');
});
await check('home map initialises with a marker per spot', async () => {
  await page.waitForSelector('#map-home.leaflet-container', { timeout: 8000 });
  await page.waitForSelector('#map-home .leaflet-tile', { state: 'attached', timeout: 8000 });
  const pins = await page.locator('#map-home path.leaflet-interactive').count();
  if (pins !== 15) throw new Error('expected 15 pins, got ' + pins);
});
await check('tap map preview opens fullscreen with all saved places', async () => {
  await page.getByRole('button', { name: 'Open fullscreen map of all saved places' }).first().click();
  await page.waitForSelector('#map-fullscreen.leaflet-container', { timeout: 8000 });
  await page.waitForSelector('#map-fullscreen .leaflet-tile', { state: 'attached', timeout: 8000 });
  await has('All saved places');
  const pins = await page.locator('#map-fullscreen path.leaflet-interactive').count();
  // 15 trip spots + 5 nest listings + 8 table restaurants
  if (pins !== 28) throw new Error('expected 28 fullscreen pins, got ' + pins);
});
await check('Escape closes fullscreen map', async () => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.locator('#map-fullscreen').count()) {
    throw new Error('fullscreen map still present after Escape');
  }
});
await check('activity feed', () => has('Hive activity'));

console.log('\npeople');
await check('For you: at most three cards, each with Not now', async () => {
  const cards = await page.locator('.nudgeCard').count();
  if (cards < 1 || cards > 3) throw new Error('expected 1–3 cards, got ' + cards);
  const nots = await page.getByRole('button', { name: /^Not now/ }).count();
  if (nots !== cards) throw new Error('every card needs Not now');
});
await check('For you: Not now dismisses a card and it stays dismissed', async () => {
  const first = page.locator('.nudgeCard').first();
  const text = await first.innerText();
  await first.getByRole('button', { name: /^Not now/ }).click();
  await page.waitForTimeout(450);
  const line = text.split('\n')[0];
  const again = await page.locator('.nudgeCard').filter({ hasText: line }).count();
  if (again) throw new Error('dismissed card came back: ' + line);
});
await check('People switch: ask "who owes me" lists Maya and Ben', async () => {
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByLabel('Ask who you know').fill('who owes me');
  await page.waitForTimeout(300);
  await has('2 people');
  await has('Owes you $');
});
await check('People chips: Not joined yet is a toggle with aria-pressed', async () => {
  const chip = page.getByRole('button', { name: 'Not joined yet', exact: true });
  await chip.click();
  if ((await chip.getAttribute('aria-pressed')) !== 'true') throw new Error('chip not pressed');
  await chip.click();
});
await check('Person sheet: sourced facts, private note never on the card', async () => {
  await page.getByLabel('Ask who you know').fill('maya');
  await page.waitForTimeout(250);
  await page.locator('ul .listRow').filter({ hasText: 'Maya' }).first().click();
  await page.waitForTimeout(500);
  const sheet = page.getByRole('dialog', { name: 'Maya' });
  if (!(await sheet.count())) throw new Error('person sheet did not open');
  await sheet.getByText('What you share').waitFor();
  if (!(await sheet.getByText('From your hive').count())) throw new Error('no source labels');
  await sheet.getByText('owes you').first().waitFor();
  await sheet.getByLabel('Note').fill('Allergic to shellfish');
  await sheet.getByLabel('How you met').fill('College');
  await sheet.getByLabel('How you met').blur();
  await page.waitForTimeout(200);
  const card = await sheet.getByLabel('Card preview').innerText();
  if (/shellfish|College/.test(card)) throw new Error('private note leaked into the share card');
  if (!card.startsWith('Maya')) throw new Error('card should lead with the name');
  if (!(await sheet.getByText('Only on this phone').count())) throw new Error('note not labelled as device-only');
});
await check('Person sheet: Escape closes and focus returns', async () => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.getByRole('dialog', { name: 'Maya' }).count()) throw new Error('sheet still open');
});
await check('Import: paste a contact — nobody notified, findable by company', async () => {
  await page.getByLabel('Ask who you know').fill('');
  await page.getByRole('button', { name: '+ Add people' }).click();
  await page.waitForTimeout(400);
  await has('Nobody is notified');
  await page.getByLabel('Paste names, a CSV or vCard').fill('Priya Shah, priya@stripe.com, Stripe, Austin');
  await page.getByRole('button', { name: 'Add from paste' }).click();
  await page.waitForTimeout(400);
  await has('1 added');
  await page.getByLabel('Ask who you know').fill('who do I know at Stripe');
  await page.waitForTimeout(300);
  await has('Priya Shah');
  await has('1 person');
});
await check('Hive activity names open the person', async () => {
  await page.getByLabel('Ask who you know').fill('');
  await page.getByRole('button', { name: 'Plans', exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Open Ben' }).first().click();
  await page.waitForTimeout(450);
  if (!(await page.getByRole('dialog', { name: 'Ben' }).count())) throw new Error('Ben sheet did not open');
  // Tap the scrim above the sheet, as a person would.
  await page.getByRole('button', { name: 'Close person' }).click({ position: { x: 200, y: 20 } });
  await page.waitForTimeout(300);
  if (await page.getByRole('dialog', { name: 'Ben' }).count()) throw new Error('scrim tap did not close');
});
await check('home: trips row shows the current trip', async () => {
  await has('Your trips');
  const n = await page.getByRole('button', { name: 'Tokyo Adventure', exact: true }).count();
  if (!n) throw new Error('trip chip missing');
});
await check('home: creating a trip switches to it; Free cap holds at three', async () => {
  await page.getByLabel('New trip name').fill('Kyoto weekend');
  await page.getByLabel('New trip city').fill('Kyoto');
  await tap('Create trip');
  await page.waitForTimeout(400);
  await has('Trip created — Kyoto weekend');
  await has('Kyoto weekend');
  await page.getByLabel('New trip name').fill('Osaka nights');
  await tap('Create trip');
  await page.waitForTimeout(300);
  await page.getByLabel('New trip name').fill('One too many');
  await tap('Create trip');
  await page.waitForTimeout(400);
  await has('Free hives hold 3 trips');
  await page.getByRole('button', { name: 'Close plans' }).click({ position: { x: 215, y: 30 } });
  await page.waitForTimeout(300);
});
await check('home: switching back restores the Tokyo trip and its spots', async () => {
  await page.getByRole('button', { name: 'Tokyo Adventure', exact: true }).click();
  await page.waitForTimeout(400);
  await has('Switched to Tokyo Adventure');
  await has('spots live');
});
await check('plan badge shows Free', () => has('Free'));

console.log('\ntrip');
await check('open trip from a hive card', async () => {
  await page.getByText('Tokyo Crew').first().click();
  await page.waitForTimeout(300);
  await has('Tokyo Adventure');
  await has('Bucketlist');
});
await check('trip map initialises with pins', async () => {
  await page.waitForSelector('#map-trip.leaflet-container', { timeout: 8000 });
  const pins = await page.locator('#map-trip path.leaflet-interactive').count();
  if (pins < 15) throw new Error('expected >=15 pins, got ' + pins);
});
await check('scanner: empty input is rejected with a toast', async () => {
  await tap('Scan & detect');
  await page.waitForTimeout(200);
  await has('Paste a link or caption first');
});
await check('scanner: sample resolves candidates with confidence', async () => {
  await tap('Sample');
  await tap('Scan & detect');
  await page.waitForTimeout(1600);
  await has('Detected via');
  await has('Afuri Ramen Ebisu');
  await has('% match');
});
await check('scanner: add a candidate to the trip', async () => {
  const before = await page.getByText('spots saved').innerText();
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await page.waitForTimeout(400);
  await has('ADDED ✓');
  const after = await page.getByText('spots saved').innerText();
  if (before === after) throw new Error('spot count did not increase: ' + before);
});

await check('spots tab: tier voting works', async () => {
  await tap('Spots');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Must ★' }).first().click();
  await page.waitForTimeout(400);
  await has('Locked in as a must-do');
});
await check('spots tab: category filter narrows the list', async () => {
  const all = await page.locator('.rv').count();
  await page.getByRole('button', { name: 'Food', exact: true }).first().click();
  await page.waitForTimeout(300);
  const food = await page.locator('.rv').count();
  if (food >= all) throw new Error(`filter did not narrow: ${all} -> ${food}`);
  await page.getByRole('button', { name: 'All', exact: true }).first().click();
  await page.waitForTimeout(200);
});

await check('spots tab: When? ranks date options and marks you available', async () => {
  await has('When?');
  await has('2 to answer');
  await page.getByRole('button', { name: /^I can make / }).first().click();
  await page.waitForTimeout(300);
  await has('Everyone can make it');
  await has('1 to answer');
});
await check('spots tab: suggest dates adds an option, removable by its proposer', async () => {
  const y = new Date().getUTCFullYear() + 1;
  await page.getByRole('button', { name: '+ Suggest dates' }).click();
  await page.getByLabel('From', { exact: true }).fill(`${y}-03-10`);
  await page.getByLabel('To', { exact: true }).fill(`${y}-03-14`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForTimeout(300);
  await has('your idea');
  await page.getByRole('button', { name: 'Remove Mar 10 – 14' }).click();
  await page.waitForTimeout(300);
  if (await page.getByText('your idea').count()) throw new Error('proposed dates were not removed');
});
await check('vote-by: set a deadline, see the countdown, clear it', async () => {
  const d = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole('button', { name: /Change the vote-by date/ }).click();
  await page.getByLabel('Vote by', { exact: true }).fill(d);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(300);
  await has('Voting closes in 5 days');
  await page.getByRole('button', { name: /Change the vote-by date/ }).click();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.waitForTimeout(300);
  await has('Set vote-by');
});
await check('budget: a per-person cap flags spots over it and totals the must-dos', async () => {
  await page.getByRole('button', { name: 'Set budget' }).click();
  await page.waitForTimeout(300);
  await page.getByLabel('Budget per person').fill('25');
  await page.getByRole('button', { name: 'Set cap' }).click();
  await page.waitForTimeout(300);
  await has('over the cap');
  await tap('Spots');
  await page.waitForTimeout(300);
  if (!(await page.getByText('Over $25/person').count())) throw new Error('no spot flagged over the cap');
  await has('over budget');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.waitForTimeout(300);
  await has('No cap');
});

await check('plan tab: pace select shows its default', async () => {
  await tap('Plan');
  await page.waitForTimeout(300);
  const v = await page.locator('select').inputValue();
  if (v !== 'balanced') throw new Error('pace default is ' + v);
});
await check('plan tab: generates an itinerary with clock times', async () => {
  await tap('Generate itinerary');
  await page.waitForTimeout(3600);
  await has('DAY 1');
  await has('Directions in Google Maps');
  const times = await page.getByText(/^\d{2}:\d{2}–\d{2}:\d{2}$/).count();
  if (times < 3) throw new Error('only ' + times + ' timed items');
});
await check('plan tab: must-do is starred and honey-coloured', async () => {
  const n = await page.getByText('★', { exact: false }).count();
  if (n === 0) throw new Error('no starred must-dos on the plan');
});
await check('plan tab: regenerate label flips', () => has('Regenerate itinerary'));

await check('budget tab: totals and breakdown render', async () => {
  await tap('Budget');
  await page.waitForTimeout(300);
  await has('of $2200 budget');
  await has('Breakdown');
  await has('lodging');
  await has('activities');
});
await check('budget tab: logging an expense updates the list', async () => {
  await page.getByPlaceholder('What — e.g. izakaya night').fill('izakaya night');
  await page.getByLabel('Expense amount').fill('80');
  await tap('Add expense');
  await page.waitForTimeout(400);
  await has('Expense logged');
  await has('izakaya night');
});
await check('budget tab: split ledger shows who owes whom', async () => {
  await has('Settle up');
  await has('Maya pays You');
  await has('551.67');
  await has('You paid · 3 ways');
});
await check('budget tab: transfers to a member with a payout handle get a one-tap pay link', async () => {
  const link = page.getByRole('link', { name: /Pay You \$551\.67 via Venmo/ });
  if ((await link.count()) === 0) throw new Error('Venmo pay link missing');
  const href = await link.first().getAttribute('href');
  if (!href.startsWith('https://account.venmo.com/pay?') || !href.includes('amount=551.67')) throw new Error('bad pay link ' + href);
});
await check('budget tab: pot shows envelopes and takes a contribution', async () => {
  await has('Group pot');
  await has('yours: $200');
  await page.getByLabel('Pot amount').fill('50');
  await tap('Add to pot');
  await page.waitForTimeout(300);
  await has('Added $50 to the pot');
  await has('yours: $250');
});
await check('budget tab: taking out more than you put in is refused', async () => {
  await page.getByLabel('Pot amount').fill('999');
  await tap('Take out');
  await page.waitForTimeout(300);
  await has('only what you put in');
  await has('yours: $250');
});
await check('budget tab: taking out your own money works', async () => {
  await page.getByLabel('Pot amount').fill('50');
  await tap('Take out');
  await page.waitForTimeout(300);
  await has('Took $50 out of the pot');
  await has('yours: $200');
});
await check('budget tab: pot refuses a bill someone has not funded', async () => {
  await page.getByPlaceholder('What — e.g. izakaya night').fill('group dinner');
  await page.getByLabel('Expense amount').fill('300');
  await page.getByLabel('Paid by').selectOption('pot');
  await tap('Add expense');
  await page.waitForTimeout(300);
  await has('Ben is $100 short');
});
await check('budget tab: pot pays a covered bill and charges the envelopes', async () => {
  await page.getByRole('button', { name: 'Ben', exact: true }).click(); // drop Ben from the split
  await tap('Add expense');
  await page.waitForTimeout(300);
  await has('Expense logged');
  await has('Pot paid · 2 ways');
  await has('yours: $50');
});
await check('budget tab: voiding a pot bill strikes the row and refunds the envelopes', async () => {
  await page.getByRole('button', { name: 'Void group dinner', exact: true }).click();
  await page.waitForTimeout(300);
  await has('Voided');
  await has('· voided');
  await has('yours: $200');
  if (await page.getByRole('button', { name: 'Void group dinner', exact: true }).count()) throw new Error('void button should disappear');
});
await check('budget tab: marking a transfer paid settles it', async () => {
  await page.getByRole('button', { name: /Mark Maya paid You/ }).click();
  await page.waitForTimeout(300);
  await has('Marked as settled');
  await has('Ben pays You');
});
await check('budget tab: booking is locked on Free and opens pricing', async () => {
  await page.getByRole('button', { name: /Flights/ }).click();
  await page.waitForTimeout(500);
  await has('Honest pricing');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  if (await page.getByText('Honest pricing').count()) throw new Error('sheet did not close');
});

await check('crew tab: members and invite', async () => {
  await tap('Crew');
  await page.waitForTimeout(300);
  await has('Maya');
  await page.getByPlaceholder('Invite — e.g. Alex').fill('Dana');
  await page.getByRole('button', { name: 'Add member' }).click();
  await page.waitForTimeout(400);
  await has('Dana invited');
});

console.log('\nnest');
await check('nest tab renders listings + map', async () => {
  await page.getByRole('button', { name: /Nest/ }).last().click();
  await page.waitForTimeout(500);
  await has('The Apartment Hunt');
  await has('Sunny 2BR in Park Slope');
  await page.waitForSelector('#map-nest.leaflet-container', { timeout: 8000 });
  const pins = await page.locator('#map-nest path.leaflet-interactive').count();
  if (pins !== 5) throw new Error('expected 5 nest pins, got ' + pins);
});
await check('nest: reaction toggles on and off', async () => {
  const btn = page.getByRole('button', { name: /React 💍 to Greenpoint/ });
  await btn.click();
  await page.waitForTimeout(350);
  if ((await btn.getAttribute('aria-pressed')) !== 'true') throw new Error('reaction did not set');
  await btn.click();
  await page.waitForTimeout(350);
  if ((await btn.getAttribute('aria-pressed')) !== 'false') throw new Error('reaction did not clear');
});
await check('nest: pin on map', async () => {
  await page.getByRole('button', { name: 'Pin on map' }).first().click();
  await page.waitForTimeout(400);
  await has('Pinned Park Slope');
});

console.log('\ntable');
await check('nest: saving a listing adds it to the hunt', async () => {
  await page.getByLabel('Listing title').fill('Bushwick 1BR');
  await page.getByLabel('Listing rent').fill('2600');
  await page.getByLabel('Listing neighborhood').fill('Bushwick');
  await tap('Save listing');
  await page.waitForTimeout(300);
  await has('Listing saved to the hive');
  await has('Bushwick 1BR');
});
await check('table tab renders restaurants + map', async () => {
  await page.getByRole('button', { name: /Table/ }).last().click();
  await page.waitForTimeout(500);
  await has('Date Night');
  await has('Via Carota');
  await page.waitForSelector('#map-table.leaflet-container', { timeout: 8000 });
  const pins = await page.locator('#map-table path.leaflet-interactive').count();
  if (pins !== 8) throw new Error('expected 8 table pins, got ' + pins);
});
await check('table: every mood filter returns at least one place', async () => {
  for (const mood of ['Cozy', 'Buzzy', 'Occasion', 'Bold', 'Lively', 'Fun', 'Untried']) {
    await page.getByRole('button', { name: mood, exact: true }).click();
    await page.waitForTimeout(250);
    const n = await page.locator('.rv').count();
    if (n === 0) throw new Error(`"${mood}" filter shows nothing`);
  }
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.waitForTimeout(200);
});
await check('table: marking a place tried updates the card and the Untried filter', async () => {
  await page.getByRole('button', { name: 'Mark tried: Lilia' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Untried', exact: true }).click();
  await page.waitForTimeout(300);
  const still = await page.getByText('Lilia', { exact: true }).count();
  if (still) throw new Error('Lilia still listed as untried');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.waitForTimeout(200);
});
await check('table: adding a place appends it to the list', async () => {
  await page.getByLabel('Place name').fill('Kru');
  await page.getByLabel('Place cuisine').fill('Thai');
  await page.getByLabel('Place neighborhood').fill('Greenpoint');
  await tap('Add place');
  await page.waitForTimeout(300);
  await has('Kru added to the list');
  await has('Thai · Cozy · Greenpoint');
});
await check('table: Reserve is gated on Free', async () => {
  await page.getByRole('button', { name: /Reserve/ }).first().click();
  await page.waitForTimeout(500);
  await has('Honest pricing');
});

console.log('\npricing + entitlements');
await check('purchase Cohive+ monthly', async () => {
  await page.getByRole('button', { name: 'Start monthly' }).click();
  await page.waitForTimeout(600);
  await has('Cohive+ active');
});
await check('you tab: plan badge and referral code appear', async () => {
  await page.getByRole('button', { name: /You/ }).last().click();
  await page.waitForTimeout(500);
  await has('Your referral code');
  const code = await page.getByText(/^MIKE-[A-Z0-9]{4}10$/).count();
  if (code === 0) throw new Error('referral code not in MIKE-XXXX10 form');
});
await check('you tab: payout handle validates and saves', async () => {
  await page.getByLabel('Payout handle').fill('zelle:mike');
  await tap('Save');
  await page.waitForTimeout(300);
  await has('Use venmo:@name');
  await page.getByLabel('Payout handle').fill('cashapp:$mike');
  await tap('Save');
  await page.waitForTimeout(300);
  await has('Payout handle saved');
});
await check('you tab: People & privacy counts what is on this phone and deletes it after asking', async () => {
  await has('People & privacy');
  // Alex (typed during onboarding, offline) + Priya (pasted).
  await has('2 contacts');
  await has('1 private note');
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); void d.accept(); });
  await page.getByRole('button', { name: /Delete all people data on this phone/ }).click();
  await page.waitForTimeout(300);
  if (!/Delete 2 contacts and 1 note/.test(asked)) throw new Error('confirm text was: ' + asked);
  await has('People data removed from this phone');
  await has('No people data on this phone');
});
await check('you tab: all 21 accounts are listed', async () => {
  const names = ['Airbnb', 'Hotels.com', 'Expedia', 'Priceline', 'Uber', 'Resy',
    'American — AAdvantage', 'United Airlines', 'Delta Air Lines', 'Southwest Airlines', 'Frontier Airlines',
    'X', 'TikTok', 'Instagram', 'Threads', 'YouTube', 'Pinterest', 'VSCO', 'Snapchat', 'LinkedIn', 'Facebook'];
  for (const n of names) {
    const c = await page.locator('.acctRow').filter({ hasText: n }).count();
    if (c === 0) throw new Error('missing account row: ' + n);
  }
});
await check('you tab: connections unlocked at $4.99 — connect then disconnect', async () => {
  const rows = page.locator('.acctRow');
  const total = await rows.count();
  let connected = 0;
  for (let i = 0; i < total; i++) {
    const btn = rows.nth(i).getByRole('button');
    const label = await btn.innerText();
    if (label.includes('Cohive+')) throw new Error('row still locked on a paid tier');
    await btn.click();
    connected++;
  }
  await page.waitForTimeout(300);
  if (connected !== 21) throw new Error('expected 21 rows, toggled ' + connected);
  const still = await page.getByRole('button', { name: 'Connect', exact: true }).count();
  if (still !== 0) throw new Error(still + ' rows failed to connect');
  const first = rows.first().getByRole('button');
  await first.click();
  await page.waitForTimeout(350);
  await has('disconnected');
  await first.click();
  await page.waitForTimeout(300);
});
await check('you tab: booking unlocks only on Annual', async () => {
  await page.getByRole('button', { name: 'See Cohive+ plans' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Go Annual' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: /Trip/ }).last().click();
  await page.waitForTimeout(400);
  await tap('Budget');
  await page.waitForTimeout(400);
  const locked = await page.getByRole('button', { name: /🔒 Flights/ }).count();
  if (locked !== 0) throw new Error('booking still locked on Annual');
});

console.log('\ntheme + persistence');
await check('light mode toggles', async () => {
  await page.getByLabel('Toggle theme').click();
  await page.waitForTimeout(500);
  const cls = await page.locator('.cv').first().getAttribute('class');
  if (!cls.includes('light')) throw new Error('light class not applied');
});
await check('light mode swaps the map tiles', async () => {
  await tap('Map');
  await page.waitForTimeout(600);
  const src = await page.locator('#map-trip .leaflet-tile').first().getAttribute('src', { timeout: 8000 });
  if (!src.includes('light_all')) throw new Error('tiles still dark: ' + src);
});
await check('theme + plan survive a reload', async () => {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const cls = await page.locator('.cv').first().getAttribute('class');
  if (!cls.includes('light')) throw new Error('theme not persisted');
  await has('Cohive+ Annual');
});
await check('back to dark', async () => {
  await page.getByLabel('Toggle theme').click();
  await page.waitForTimeout(400);
});

console.log('\nreplay tour');
await check('replay welcome tour returns to onboarding', async () => {
  await page.getByRole('button', { name: /You/ }).last().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Replay welcome tour' }).click();
  await page.waitForTimeout(500);
  await has('Your hive');
  await has('Continue with Google');
});
await check('skip returns to the app on the tab you left', async () => {
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.waitForTimeout(500);
  await has('Replay welcome tour');
  await page.getByRole('button', { name: /Hive/ }).last().click();
  await page.waitForTimeout(400);
  await has('For you');
});

console.log('\ndeep flows');
await check('scan results survive switching sub-views', async () => {
  await page.getByRole('button', { name: /Trip/ }).last().click();
  await page.waitForTimeout(300);
  await tap('Map');
  await page.waitForTimeout(400);
  await tap('Sample');
  await tap('Scan & detect');
  await page.waitForTimeout(1600);
  await has('Detected via');
  await tap('Spots');
  await page.waitForTimeout(300);
  await tap('Map');
  await page.waitForTimeout(400);
  await has('Detected via');
  await has('Nezu Museum');
});
await check('tapping the active tier un-votes it', async () => {
  await tap('Spots');
  await page.waitForTimeout(300);
  const btn = page.getByRole('button', { name: 'Maybe', exact: true }).first();
  await btn.click();
  await page.waitForTimeout(250);
  if ((await btn.getAttribute('aria-pressed')) !== 'true') throw new Error('tier did not set');
  await btn.click();
  await page.waitForTimeout(250);
  if ((await btn.getAttribute('aria-pressed')) !== 'false') throw new Error('tier did not clear');
});
await check('category filter survives leaving and re-entering the tab', async () => {
  await page.getByRole('button', { name: 'Food', exact: true }).first().click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: /Nest/ }).last().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Trip/ }).last().click();
  await page.waitForTimeout(400);
  const food = page.getByRole('button', { name: 'Food', exact: true }).first();
  if ((await food.getAttribute('aria-pressed')) !== 'true') throw new Error('filter reset on tab switch');
  await page.getByRole('button', { name: 'All', exact: true }).first().click();
  await page.waitForTimeout(200);
});
await check('table mood filter survives a tab switch', async () => {
  await page.getByRole('button', { name: /Table/ }).last().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Cozy', exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: /Hive/ }).last().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Table/ }).last().click();
  await page.waitForTimeout(400);
  const cozy = page.getByRole('button', { name: 'Cozy', exact: true });
  if ((await cozy.getAttribute('aria-pressed')) !== 'true') throw new Error('mood filter reset');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.waitForTimeout(200);
});
await check('"+ Trip day" links a restaurant', async () => {
  await page.getByRole('button', { name: '+ Trip day' }).first().click();
  await page.waitForTimeout(300);
  await has('linked to your next open trip day');
});
await check('regenerating with fewer days honours the day count', async () => {
  await page.getByRole('button', { name: /Trip/ }).last().click();
  await page.waitForTimeout(300);
  await tap('Plan');
  await page.waitForTimeout(300);
  await page.getByLabel('Days').fill('2');
  // The persistence check reloaded the page, so the in-memory plan is gone
  // and the button reads "Generate" again — match either label.
  await page.getByRole('button', { name: /itinerary$/i }).click();
  await page.waitForTimeout(3600);
  await has('DAY 2');
  if (await page.getByText('DAY 3', { exact: true }).count()) throw new Error('DAY 3 rendered for a 2-day plan');
  await has('Didn’t fit:');
});
await check('.ics export downloads a calendar file', async () => {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.getByRole('button', { name: 'Calendar .ics' }).click(),
  ]);
  if (dl.suggestedFilename() !== 'cohive-tokyo.ics') throw new Error('filename: ' + dl.suggestedFilename());
  await page.waitForTimeout(300);
  await has('Calendar file downloaded');
});
await check('copy-as-text puts the itinerary on the clipboard', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await page.getByRole('button', { name: 'Copy as text' }).click();
  await page.waitForTimeout(400);
  await has('Copied to clipboard');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  if (!clip.includes('Tokyo Adventure — Cohive itinerary')) throw new Error('clipboard: ' + clip.slice(0, 60));
  if (!clip.includes('Day 2')) throw new Error('clipboard missing Day 2');
});
await check('empty expense is rejected with a toast', async () => {
  await tap('Budget');
  await page.waitForTimeout(300);
  await tap('Add expense');
  await page.waitForTimeout(250);
  await has('Add a label and amount');
});
let savedCode = '';
await check('Platinum keeps the referral code generated earlier', async () => {
  await page.getByRole('button', { name: /You/ }).last().click();
  await page.waitForTimeout(400);
  savedCode = await page.getByText(/^MIKE-[A-Z0-9]{4}10$/).innerText();
  await page.getByRole('button', { name: 'See Cohive+ plans' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Own it' }).click();
  await page.waitForTimeout(600);
  await has('Platinum active');
  await has('Lifetime access');
  const code = await page.getByText(/^MIKE-[A-Z0-9]{4}10$/).innerText();
  if (code !== savedCode) throw new Error(`code changed: ${savedCode} -> ${code}`);
});
await check('downgrading to Free re-locks connections and hides the code', async () => {
  await page.getByRole('button', { name: 'See Cohive+ plans' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Current plan' }).click();
  await page.waitForTimeout(600);
  await has('You’re on Free');
  await has('Free plan');
  const locked = await page.getByRole('button', { name: /Cohive\+/ }).count();
  if (locked < 21) throw new Error('expected 21 locked rows, got ' + locked);
  await has('Every paid plan includes a permanent referral code');
});
await check('re-purchasing restores the same permanent code', async () => {
  await page.getByRole('button', { name: 'See Cohive+ plans' }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Start monthly' }).click();
  await page.waitForTimeout(600);
  const code = await page.getByText(/^MIKE-[A-Z0-9]{4}10$/).innerText();
  if (code !== savedCode) throw new Error(`code not permanent: ${savedCode} -> ${code}`);
});
await check('tapping the scrim closes the pricing sheet', async () => {
  await page.getByRole('button', { name: 'See Cohive+ plans' }).click();
  await page.waitForTimeout(500);
  await has('Honest pricing');
  await page.getByRole('button', { name: 'Close plans' }).click({ position: { x: 215, y: 30 } });
  await page.waitForTimeout(500);
  if (await page.getByText('Honest pricing').count()) throw new Error('sheet did not close');
});

console.log('\nshare sheet');
await check('a link shared to Cohive lands in the scanner, sanitised, and leaves the URL clean', async () => {
  const shared = new URLSearchParams({
    share_title: 'Best ramen',
    share_text: 'Best ramen <img src=x onerror=alert(1)> https://www.tiktok.com/@eats/video/123',
    share_url: 'https://www.tiktok.com/@eats/video/123',
  });
  await page.goto(BASE + '/?' + shared.toString(), { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await has('tap Scan to add it');
  const box = await page.locator('textarea').first().inputValue();
  if (!box.includes('https://www.tiktok.com/@eats/video/123')) throw new Error('shared URL missing: ' + box);
  if (/[<>]/.test(box)) throw new Error('markup survived: ' + box);
  if (box.split('tiktok.com').length !== 2) throw new Error('URL duplicated: ' + box);
  if (page.url().includes('share_')) throw new Error('share params left in the URL: ' + page.url());
});

console.log('\ndesktop device frame');
await check('wide viewport renders the iOS bezel', async () => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.waitForTimeout(600);
  await has('9:41');
});

await browser.close();

// Ignore favicon noise, offline CDN tiles, and rare aborted health probes.
const appErrors = errors.filter(
  (e) => !/favicon|ERR_INTERNET_DISCONNECTED|net::ERR|\/api\/health/i.test(e)
);
console.log('\n' + passed + ' passed, ' + fails.length + ' failed');
if (appErrors.length) {
  console.log('\nconsole errors:');
  appErrors.slice(0, 20).forEach((e) => console.log('  ! ' + e));
}
if (fails.length || appErrors.length) process.exit(1);
