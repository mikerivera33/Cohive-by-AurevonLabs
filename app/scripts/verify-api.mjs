/**
 * API property checks — auth, ACL (trips/members/votes), ingest sanitization,
 * and scan rate limiting. Run via `npm run verify:api`.
 */
import assert from 'node:assert/strict';

// The suite exercises development paths (register/login, devLink); they need an explicit opt-in.
process.env.COHIVE_DEV = '1';

import { createApi } from '../server/api.mjs';
import { createStore } from '../server/store.mjs';
import { seed } from '../server/seed.mjs';
import { sanitizeImportText } from '../server/sanitize.mjs';
import { resetRateLimits } from '../server/rateLimit.mjs';
import { scanImport } from '../server/engine-bundle.mjs';

let passed = 0;
function ok(label, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + label);
  } catch (e) {
    console.error('  ✗ ' + label);
    throw e;
  }
}

async function aok(label, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + label);
  } catch (e) {
    console.error('  ✗ ' + label);
    throw e;
  }
}

console.log('\nsanitize on ingest');
ok('strips HTML tags', () => {
  assert.equal(sanitizeImportText('<script>alert(1)</script>Tokyo sushi'), 'alert(1) Tokyo sushi');
});
ok('neutralizes javascript: schemes', () => {
  const out = sanitizeImportText('click javascript:alert(1) for sushi');
  assert.ok(!/javascript\s*:/i.test(out));
  assert.ok(out.includes('sushi'));
});
ok('caps length', () => {
  assert.equal(sanitizeImportText('x'.repeat(20_000)).length, 8_000);
});
ok('scanImport never sees raw markup', () => {
  const r = scanImport('<b onclick=x>teamLab Planets</b>', {
    city: 'Tokyo',
    lat: 35.67,
    lng: 139.75,
  });
  assert.ok(r.candidates.length >= 1);
  assert.ok(r.candidates.some((c) => /teamLab/i.test(c.name)));
});

console.log('\nauth + ACL');
resetRateLimits();
const store = createStore(seed);
const api = createApi({ store, scanImport });

async function req(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await api.handle(
    new Request('http://test' + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

await aok('register creates a session', async () => {
  const { status, data } = await req('POST', '/api/auth/register', {
    email: 'maya@cohive.test',
    name: 'Maya',
    password: 'password1',
  });
  assert.equal(status, 201);
  assert.ok(data.token);
  assert.equal(data.user.name, 'Maya');
});

let tokenA;
let tokenB;
let tripId;

await aok('demo auth + trip membership', async () => {
  const a = await req('POST', '/api/auth/demo', { provider: 'apple', name: 'Alex' });
  assert.equal(a.status, 201);
  tokenA = a.data.token;
  const trips = await req('GET', '/api/trips', undefined, tokenA);
  assert.equal(trips.status, 200);
  assert.ok(trips.data.trips.length >= 1);
  tripId = trips.data.trips[0].id;
});

await aok('auth providers advertise demo mode without OAuth keys', async () => {
  const res = await req('GET', '/api/auth/providers');
  assert.equal(res.status, 200);
  assert.equal(res.data.mode, 'demo');
  assert.equal(res.data.google, false);
  assert.equal(res.data.apple, false);
});

await aok('demo auth accepts phone contact', async () => {
  const res = await req('POST', '/api/auth/demo', {
    provider: 'phone',
    name: 'Pat',
    contact: '+1 555 010 9988',
  });
  assert.equal(res.status, 201);
  assert.ok(res.data.token);
  assert.equal(res.data.mode, 'demo');
});

await aok('oauth start without keys returns demo hint', async () => {
  const res = await req('GET', '/api/auth/oauth/google');
  assert.equal(res.status, 501);
  assert.equal(res.data.demo, true);
});

console.log('\nidentity hardening');
{
  resetRateLimits();
  const { createSign, generateKeyPairSync, verify } = await import('node:crypto');
  const { appleClientSecret, appleProfileFromIdToken, decodeJwt } = await import('../server/oauth.mjs');
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sign = (payload, kid = 'k1') => {
    const input = `${b64({ alg: 'RS256', kid })}.${b64(payload)}`;
    return input + '.' + createSign('sha256').update(input).sign(rsa.privateKey).toString('base64url');
  };
  const CLIENT = 'com.aurevonlabs.cohive.web';
  const claims = { iss: 'https://appleid.apple.com', aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 600, sub: '001234.abc.9' };

  await aok('Apple id_token: signature, iss, aud, exp and email_verified are all enforced', async () => {
    const good = appleProfileFromIdToken(sign({ ...claims, email: 'Maya@iCloud.com', email_verified: 'true' }), CLIENT, [jwk]);
    assert.deepEqual(good, { provider: 'apple', sub: '001234.abc.9', email: 'maya@icloud.com', name: '', verified: true });
    assert.equal(appleProfileFromIdToken(sign(claims), CLIENT, [jwk]).email, '', 'no email → keyed by sub');
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const forged = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}.` + createSign('sha256').update('x').sign(other.privateKey).toString('base64url');
    const bad = [
      forged,
      sign({ ...claims, aud: 'other.app' }),
      sign({ ...claims, iss: 'https://evil.example' }),
      sign({ ...claims, exp: 1 }),
      sign({ ...claims, email: 'x@y.z', email_verified: false }),
      sign(claims, 'k2'),
      `${b64({ alg: 'none', kid: 'k1' })}.${b64(claims)}.`,
      'not-a-jwt',
    ];
    for (const t of bad) assert.equal(appleProfileFromIdToken(t, CLIENT, [jwk]), null);
    assert.equal(appleProfileFromIdToken(sign(claims), '', [jwk]), null, 'no client id → nothing verifies');
  });

  await aok('Apple client secret is minted from the .p8 key (ES256, ≤ 6 months) and cached', async () => {
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    Object.assign(process.env, {
      APPLE_CLIENT_ID: CLIENT,
      APPLE_TEAM_ID: 'TEAM123456',
      APPLE_KEY_ID: 'KEY1234567',
      APPLE_PRIVATE_KEY: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n'),
    });
    try {
      const jwt = appleClientSecret();
      const t = decodeJwt(jwt);
      assert.deepEqual([t.header.alg, t.header.kid, t.payload.iss, t.payload.sub, t.payload.aud], ['ES256', 'KEY1234567', 'TEAM123456', CLIENT, 'https://appleid.apple.com']);
      assert.ok(t.payload.exp - t.payload.iat <= 180 * 86_400);
      assert.ok(verify('sha256', Buffer.from(t.signingInput), { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, t.signature));
      assert.equal(appleClientSecret(), jwt, 'cached until renewal');
    } finally {
      for (const k of ['APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY']) delete process.env[k];
    }
  });

  const state = 'a'.repeat(32);
  const fakeApi = (profile) => createApi({ store: createStore(seed), scanImport, exchangeCode: async () => profile });
  const cookies = (res) => res.headers.getSetCookie();
  const liveCookie = (res, name) => cookies(res).find((c) => c.startsWith(name + '=') && !/Max-Age=0/.test(c)) || '';
  const cleared = (res, name) => cookies(res).some((c) => c.startsWith(name + '=') && /Max-Age=0/.test(c));
  const callback = (a, provider, init) => a.handle(new Request(`http://test/api/auth/oauth/${provider}/callback${init.qs || ''}`, { method: init.method || 'GET', headers: { Cookie: `cohive_oauth_state=${init.state ?? state}`, ...(init.headers || {}) }, body: init.body }));

  await aok('oauth start sets a browser-bound state cookie and echoes it to the provider', async () => {
    process.env.GOOGLE_CLIENT_ID = 'gid.apps.googleusercontent.com';
    try {
      const r = await req('GET', '/api/auth/oauth/google');
      assert.equal(r.status, 302);
      const st = new URL(r.headers.get('location')).searchParams.get('state');
      assert.match(st, /^[a-f0-9]{32}$/);
      const c = liveCookie(r, 'cohive_oauth_state');
      assert.ok(c.includes('=' + st + ';'));
      assert.match(c, /HttpOnly/);
      assert.match(c, /Path=\/api\/auth\/oauth;/);
    } finally {
      delete process.env.GOOGLE_CLIENT_ID;
    }
  });

  await aok('oauth callback fails closed: no state, wrong state, no code or an unverified profile mint nothing', async () => {
    const a = fakeApi({ provider: 'google', sub: 's1', email: 'v@x.io', name: 'V', verified: true });
    const runs = [
      [await a.handle(new Request('http://test/api/auth/oauth/google/callback?code=c&state=' + state)), 'oauth_denied'],
      [await callback(a, 'google', { qs: '?code=c&state=' + 'b'.repeat(32) }), 'oauth_denied'],
      [await callback(a, 'google', { qs: '?state=' + state }), 'oauth_failed'],
      [await callback(fakeApi({ provider: 'google', sub: 's1', email: 'v@x.io', verified: false }), 'google', { qs: '?code=c&state=' + state }), 'oauth_failed'],
      [await callback(fakeApi(null), 'google', { qs: '?code=c&state=' + state }), 'oauth_failed'],
    ];
    for (const [r, reason] of runs) {
      assert.equal(r.status, 302);
      const loc = r.headers.get('location');
      assert.ok(loc.includes('auth_error=' + reason), loc);
      assert.equal(/[?&]token=/.test(loc), false);
      assert.equal(liveCookie(r, 'cohive_session'), '');
      assert.equal(liveCookie(r, 'cohive_handoff'), '');
    }
    assert.equal(a.store._snapshot().users.length, 0, 'no account was created');
  });

  await aok('oauth success hands the session over in HttpOnly cookies, never the URL', async () => {
    const a = fakeApi({ provider: 'google', sub: 's1', email: 'v@x.io', name: 'Vee', verified: true });
    const r = await callback(a, 'google', { qs: '?code=c&state=' + state });
    assert.equal(r.status, 302);
    const loc = r.headers.get('location');
    assert.match(loc, /authed=1&mode=oauth$/);
    const handoff = liveCookie(r, 'cohive_handoff');
    assert.match(handoff, /HttpOnly/);
    assert.match(handoff, /Path=\/api\/auth\/oauth\/complete;/);
    assert.match(handoff, /Max-Age=120;/);
    assert.ok(liveCookie(r, 'cohive_session'));
    assert.ok(cleared(r, 'cohive_oauth_state'), 'state cookie is spent');
    const token = handoff.match(/=([a-f0-9]{48});/)[1];
    assert.equal(loc.includes(token), false);
    const done = await a.handle(new Request('http://test/api/auth/oauth/complete', { method: 'POST', headers: { Cookie: 'cohive_handoff=' + token } }));
    const data = await done.json();
    assert.equal(done.status, 200);
    assert.equal(data.token, token);
    assert.equal(data.user.name, 'Vee');
    assert.ok(cleared(done, 'cohive_handoff'));
    assert.equal((await a.handle(new Request('http://test/api/auth/oauth/complete', { method: 'POST' }))).status, 401);
    assert.equal(a.store.listTripsForUser(data.user.id).length, 1, 'starts with its own trip');
    assert.equal(a.store.getTrip('1', data.user.id).status, 403, 'never the shared seed hive');
  });

  await aok('Apple form_post callback: cross-site POST carries state + code; first-login name kept; sub reopens the account', async () => {
    const a = fakeApi({ provider: 'apple', sub: '001.zz', email: '', name: '', verified: true });
    const post = (fields) => callback(a, 'apple', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
    const r = await post({ state, code: 'c', user: JSON.stringify({ name: { firstName: 'Maya', lastName: 'Chen' } }) });
    assert.match(r.headers.get('location'), /authed=1&mode=oauth$/);
    const u = a.store.getSessionUser(liveCookie(r, 'cohive_handoff').match(/=([a-f0-9]{48});/)[1]);
    assert.equal(u.name, 'Maya Chen');
    assert.equal(u.providerSub, '001.zz');
    assert.match(u.email, /^apple-[a-f0-9]{16}@cohive\.local$/);
    const r2 = await post({ state, code: 'c2' });
    assert.equal(a.store.getSessionUser(liveCookie(r2, 'cohive_handoff').match(/=([a-f0-9]{48});/)[1]).id, u.id);
  });

  await aok('a verified proof claims an email that was only registered or demo-squatted: the squatter is evicted', async () => {
    const s2 = createStore(seed);
    const squat = s2.register({ email: 'victim@gmail.com', name: 'Squatter', password: 'password1' });
    const claimed = s2.oauthUpsert({ provider: 'google', sub: 'g-victim', email: 'victim@gmail.com', name: 'Victim', verified: true });
    assert.equal(claimed.user.id, squat.user.id);
    assert.equal(s2.getSessionUser(squat.token), null, 'squatter session revoked');
    assert.equal(s2.login({ email: 'victim@gmail.com', password: 'password1' }).error, 'invalid_credentials', 'provisional password retired');
    assert.ok(s2.getSessionUser(claimed.token));
    s2.oauthUpsert({ provider: 'google', sub: 'g-victim', email: 'victim@gmail.com', verified: true });
    assert.ok(s2.getSessionUser(claimed.token), 'proven accounts keep their sessions on re-login');
    const demo = s2.demoAuth({ provider: 'email', name: 'Squat2', contact: 'v2@x.io' });
    const viaMagic = s2.consumeMagicLink(s2.requestMagicLink({ email: 'v2@x.io' }).token);
    assert.equal(viaMagic.user.id, demo.user.id);
    assert.equal(s2.getSessionUser(demo.token), null, 'magic link claims the same way');
    assert.equal(s2.oauthUpsert({ provider: 'google', sub: 'x', email: 'a@b.co', verified: false }).error, 'unverified_identity');
  });

  await aok('claiming a squat wipes the unproven payout handle and referral, not a later proven handle', async () => {
    const s2 = createStore(seed);
    const attacker = s2.register({ email: 'attacker@x.io', name: 'Attacker', password: 'password1' });
    s2.applyEntitlement({ userId: attacker.user.id, tier: 'Platinum', source: 'demo', eventId: 'evt_squat_ref' });
    const code = s2.meProfile(s2.getSessionUser(attacker.token)).referralCode;
    assert.match(code, /10$/);
    const squat = s2.register({ email: 'victim2@gmail.com', name: 'Squatter', password: 'password1', ref: code });
    assert.equal(s2.meProfile(s2.getSessionUser(squat.token)).referredBy, attacker.user.id);
    s2.updateProfile(squat.user.id, { payHandle: 'venmo:@attacker' });
    const claimed = s2.oauthUpsert({ provider: 'google', sub: 'g-victim2', email: 'victim2@gmail.com', name: 'Victim', verified: true });
    const afterClaim = s2.meProfile(s2.getSessionUser(claimed.token));
    assert.equal(afterClaim.payHandle, null, 'squatter Venmo must not survive the claim');
    assert.equal(afterClaim.referredBy, null, 'squatter referral must not survive the claim');
    s2.updateProfile(claimed.user.id, { payHandle: 'venmo:@victim' });
    s2.oauthUpsert({ provider: 'google', sub: 'g-victim2', email: 'victim2@gmail.com', verified: true });
    assert.equal(s2.meProfile(s2.getSessionUser(claimed.token)).payHandle, 'venmo:@victim', 'a proven handle survives re-login');
    const demo = s2.demoAuth({ provider: 'email', name: 'Squat3', contact: 'v3@x.io', ref: code });
    s2.updateProfile(demo.user.id, { payHandle: 'cashapp:$attacker' });
    const viaMagic = s2.consumeMagicLink(s2.requestMagicLink({ email: 'v3@x.io' }).token);
    const afterMagic = s2.meProfile(s2.getSessionUser(viaMagic.token));
    assert.equal(afterMagic.payHandle, null, 'demo squat handle cleared on magic claim');
    assert.equal(afterMagic.referredBy, null, 'demo squat referral cleared on magic claim');
  });

  await aok('demo sign-in re-enters only demo accounts; a provider sub survives an email change', async () => {
    const s2 = createStore(seed);
    s2.register({ email: 'reg@x.io', name: 'R', password: 'password1' });
    assert.equal(s2.demoAuth({ provider: 'email', name: 'A', contact: 'reg@x.io' }).error, 'use_registered_login');
    s2.oauthUpsert({ provider: 'google', sub: 'g1', email: 'oauth@x.io', verified: true });
    assert.equal(s2.demoAuth({ provider: 'email', name: 'A', contact: 'oauth@x.io' }).error, 'use_registered_login');
    const d1 = s2.demoAuth({ provider: 'email', name: 'D', contact: 'demo@x.io' });
    assert.equal(s2.demoAuth({ provider: 'email', name: 'D', contact: 'demo@x.io' }).user.id, d1.user.id);
    const first = s2.oauthUpsert({ provider: 'google', sub: 'g-stable', email: 'old@x.io', verified: true });
    assert.equal(s2.oauthUpsert({ provider: 'google', sub: 'g-stable', email: 'new@x.io', verified: true }).user.id, first.user.id);
  });

  await aok('linking Google to an Apple account keeps the Apple sub so a later email-less Apple sign-in reopens the same user', async () => {
    const s2 = createStore(seed);
    const apple1 = s2.oauthUpsert({ provider: 'apple', sub: 'ap-alice', email: 'alice@icloud.com', name: 'Alice', verified: true });
    const google = s2.oauthUpsert({ provider: 'google', sub: 'gg-alice', email: 'alice@icloud.com', name: 'Alice G', verified: true });
    assert.equal(google.user.id, apple1.user.id, 'same email merges onto the existing account');
    assert.equal(google.created, false);
    const apple2 = s2.oauthUpsert({ provider: 'apple', sub: 'ap-alice', email: '', verified: true });
    assert.equal(apple2.user.id, apple1.user.id, 'Apple sub still finds the account after Google linked');
    assert.equal(apple2.created, false, 'must not mint a second account');
    const trips = s2.listTripsForUser(apple1.user.id);
    assert.equal(s2.listTripsForUser(apple2.user.id).length, trips.length);
  });

  await aok('Apple after Google (email present, then omitted) stays on the original user', async () => {
    const s2 = createStore(seed);
    const google = s2.oauthUpsert({ provider: 'google', sub: 'gg-bob', email: 'bob@gmail.com', name: 'Bob', verified: true });
    const apple1 = s2.oauthUpsert({ provider: 'apple', sub: 'ap-bob', email: 'bob@gmail.com', verified: true });
    assert.equal(apple1.user.id, google.user.id);
    const apple2 = s2.oauthUpsert({ provider: 'apple', sub: 'ap-bob', email: '', verified: true });
    assert.equal(apple2.user.id, google.user.id);
  });

  await aok('demo sign-in is refused in production unless COHIVE_ALLOW_DEMO=1', async () => {
    process.env.NODE_ENV = 'production';
    try {
      const r = await req('POST', '/api/auth/demo', { provider: 'apple', name: 'P' });
      assert.equal(r.status, 403);
      assert.equal(r.data.error, 'demo_disabled');
      assert.equal((await req('GET', '/api/auth/oauth/google')).data.demo, false);
      process.env.COHIVE_ALLOW_DEMO = '1';
      assert.equal((await req('POST', '/api/auth/demo', { provider: 'apple', name: 'P' })).status, 201);
    } finally {
      delete process.env.NODE_ENV;
      delete process.env.COHIVE_ALLOW_DEMO;
    }
  });
}

await aok('outsider cannot read trip', async () => {
  const b = await req('POST', '/api/auth/register', {
    email: 'outsider@cohive.test',
    name: 'Out',
    password: 'password1',
  });
  assert.equal(b.status, 201);
  tokenB = b.data.token;
  // Register must NOT auto-join the demo seed trip — ACL boundary.
  const seedDenied = await req('GET', `/api/trips/${tripId}`, undefined, tokenB);
  assert.equal(seedDenied.status, 403);
  const denied = await req('GET', '/api/trips/does-not-exist', undefined, tokenB);
  assert.equal(denied.status, 404);
});

await aok('member can vote; non-member forbidden on foreign trip', async () => {
  const vote = await req(
    'POST',
    `/api/trips/${tripId}/votes`,
    { spotId: 1, tier: 'must' },
    tokenA
  );
  assert.equal(vote.status, 200);
  assert.equal(vote.data.spot.tier, 'must');

  // Create a private trip for A, then B must not access it.
  const created = await req('POST', '/api/trips', { name: 'Private', city: 'Osaka' }, tokenA);
  assert.equal(created.status, 201);
  const privateId = created.data.trip.id;
  const forbidden = await req('GET', `/api/trips/${privateId}`, undefined, tokenB);
  assert.equal(forbidden.status, 403);
  const forbiddenVote = await req(
    'POST',
    `/api/trips/${privateId}/votes`,
    { spotId: 1, tier: 'maybe' },
    tokenB
  );
  assert.equal(forbiddenVote.status, 403);
});

await aok('member invite is server-gated', async () => {
  const privateTrips = await req('GET', '/api/trips', undefined, tokenA);
  const privateId = privateTrips.data.trips.find((t) => t.name === 'Private')?.id;
  assert.ok(privateId);
  const add = await req('POST', `/api/trips/${privateId}/members`, { name: 'Ben' }, tokenA);
  assert.equal(add.status, 201);
  const blocked = await req('POST', `/api/trips/${privateId}/members`, { name: 'Eve' }, tokenB);
  assert.equal(blocked.status, 403);
});

console.log('\nscan rate limit + sanitize');
await aok('scan sanitizes and returns candidates', async () => {
  const res = await req(
    'POST',
    `/api/trips/${tripId}/scan`,
    { text: '<img src=x onerror=alert(1)> teamLab Planets https://tiktok.com/x' },
    tokenA
  );
  assert.equal(res.status, 200);
  assert.ok(res.data.candidates.length >= 1);
  assert.equal(res.data.source, 'tiktok');
});

await aok('scan is rate-limited per account', async () => {
  resetRateLimits();
  let limited = false;
  for (let i = 0; i < 35; i++) {
    const res = await req(
      'POST',
      `/api/trips/${tripId}/scan`,
      { text: 'Sushi bar in Shibuya #' + i },
      tokenA
    );
    if (res.status === 429) {
      limited = true;
      assert.equal(res.data.error, 'rate_limited');
      assert.ok(Number(res.headers.get('Retry-After')) >= 1);
      break;
    }
  }
  assert.ok(limited, 'expected 429 within 35 scans');
});

await aok('unauthenticated scan rejected', async () => {
  const res = await req('POST', `/api/trips/${tripId}/scan`, { text: 'hello' });
  assert.equal(res.status, 401);
});


console.log('\nabuse-surface guards');
await aok('rejects prototype-pollution keys in JSON body', async () => {
  const res = await api.handle(
    new Request('http://test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":"x@y.z","password":"password1","__proto__":{"admin":true}}',
    })
  );
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.equal(data.error, 'dangerous_keys');
});

await aok('rejects oversized JSON bodies', async () => {
  const res = await api.handle(
    new Request('http://test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"x":"' + 'a'.repeat(70_000) + '"}',
    })
  );
  assert.equal(res.status, 413);
});

await aok('auth endpoints are IP rate-limited', async () => {
  resetRateLimits();
  let limited = false;
  for (let i = 0; i < 25; i++) {
    const res = await req('POST', '/api/auth/login', {
      email: 'nobody@cohive.test',
      password: 'wrong-password',
    });
    if (res.status === 429) {
      limited = true;
      assert.equal(res.data.error, 'rate_limited');
      break;
    }
  }
  assert.ok(limited, 'expected auth 429 within 25 attempts');
});

await aok('addSpot clamps poisoned coordinates', async () => {
  resetRateLimits();
  const res = await req(
    'POST',
    `/api/trips/${tripId}/spots`,
    {
      candidate: {
        name: 'Poison Pier',
        lat: Number.POSITIVE_INFINITY,
        lng: Number.NaN,
        duration: Number.POSITIVE_INFINITY,
        cost: Number.NaN,
        category: '__proto__',
      },
      source: 'fuzz',
    },
    tokenA
  );
  assert.equal(res.status, 201);
  assert.equal(res.data.spot.lat, 0);
  assert.equal(res.data.spot.lng, 0);
  assert.equal(res.data.spot.category, 'sight');
  assert.ok(Number.isFinite(res.data.spot.duration));
  assert.ok(Number.isFinite(res.data.spot.cost));
});

await aok('register does not auto-join seed trip (ACL)', async () => {
  resetRateLimits();
  const reg = await req('POST', '/api/auth/register', {
    email: 'solo@cohive.test',
    name: 'Solo',
    password: 'password1',
  });
  assert.equal(reg.status, 201);
  const trips = await req('GET', '/api/trips', undefined, reg.data.token);
  assert.equal(trips.status, 200);
  assert.equal(trips.data.trips.length, 0);
});

await aok('file-backed store survives reload', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { loadSnapshot } = await import('../server/persist.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'cohive-store-'));
  const path = join(dir, 'store.json');
  try {
    const s1 = createStore(seed, { persistPath: path });
    const demo = s1.demoAuth({ provider: 'email', name: 'Persist' });
    assert.ok(demo.token);
    s1.castVote('1', demo.user.id, 1, 'maybe');
    await s1.flush();
    const s2 = createStore(seed, { persistPath: path });
    const snap = await loadSnapshot(path);
    s2.hydrate(snap);
    const user = s2.getSessionUser(demo.token);
    assert.ok(user);
    assert.equal(user.name, 'Persist');
    const trip = s2.getTrip('1', user.id);
    assert.ok(!trip.error);
    const spot = trip.spots.find((x) => x.id === 1);
    assert.equal(spot.tier, 'maybe');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

console.log('\nmoney — pot + splitting');
{
  const s = createStore(seed);
  const m = createApi({ store: s, scanImport });
  const call = async (method, path, body, token) => {
    const res = await m.handle(
      new Request('http://x' + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined,
      })
    );
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const a = s.demoAuth({ provider: 'email', name: 'Ada' });
  const b = s.demoAuth({ provider: 'email', name: 'Bo' });

  await aok('non-members cannot touch the pot', async () => {
    assert.equal(s.contribute('1', 'nobody', 10).error, 'forbidden');
    assert.equal(s.withdraw('1', 'nobody', 10).error, 'forbidden');
    assert.equal(s.addExpense('1', 'nobody', { label: 'x', amount: 1 }).error, 'forbidden');
    const r = await call('POST', '/api/trips/1/fund/contributions', { amount: 10 }, 'deadbeef'.repeat(6));
    assert.equal(r.status, 401);
  });

  await aok('contribution is credited to the session user only', async () => {
    const r = await call('POST', '/api/trips/1/fund/contributions', { amount: 100, memberId: b.user.id }, a.token);
    assert.equal(r.status, 201);
    assert.equal(r.data.fund.length, 1);
    assert.equal(r.data.fund[0].memberId, a.user.id);
    assert.equal(r.data.fund[0].amount, 100);
  });

  await aok('amounts are validated (junk, negative, sub-cent, huge)', async () => {
    for (const amount of [0, -5, 'abc', 1.005, 1e12, null]) {
      const r = await call('POST', '/api/trips/1/fund/contributions', { amount }, a.token);
      assert.equal(r.status, 400, String(amount));
      assert.equal(r.data.error, 'invalid_amount');
    }
  });

  await aok('you can only take out what you put in', async () => {
    const steal = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 50 }, b.token);
    assert.equal(steal.status, 400);
    assert.equal(steal.data.error, 'exceeds_envelope');
    assert.equal(steal.data.withdrawable, 0);
    const over = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 100.01 }, a.token);
    assert.equal(over.data.error, 'exceeds_envelope');
    assert.equal(over.data.withdrawable, 100);
    const ok1 = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 40 }, a.token);
    assert.equal(ok1.status, 201);
    assert.equal(ok1.data.fund.length, 2);
  });

  await aok('pot refuses a bill a participant has not funded', async () => {
    const r = await call('POST', '/api/trips/1/expenses', { label: 'Dinner', amount: 60, paidBy: 'pot' }, a.token);
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'pot_shortfall');
    assert.deepEqual(r.data.shortfalls, [{ memberId: b.user.id, short: 30 }]);
  });

  await aok('pot pays a covered bill and charges only the participants', async () => {
    const r = await call('POST', '/api/trips/1/expenses', { label: 'Taxi', amount: 60, paidBy: 'pot', splitWith: [a.user.id] }, a.token);
    assert.equal(r.status, 201);
    assert.equal(r.data.expense.paidBy, 'pot');
    assert.deepEqual(r.data.expense.splitWith, [a.user.id]);
    const left = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 0.01 }, a.token);
    assert.equal(left.data.error, 'exceeds_envelope');
    assert.equal(left.data.withdrawable, 0);
  });

  await aok('split expenses sanitize payer/participants and cap label length', async () => {
    const r = await call('POST', '/api/trips/1/expenses', { label: 'x'.repeat(500), amount: 30, paidBy: 'ghost', splitWith: ['ghost', b.user.id, b.user.id], category: '<b>food</b>' }, a.token);
    assert.equal(r.status, 201);
    assert.equal(r.data.expense.label.length, 80);
    assert.equal(r.data.expense.paidBy, a.user.id);
    assert.deepEqual(r.data.expense.splitWith, [b.user.id]);
    assert.equal(r.data.expense.category, 'food');
    const bad = await call('POST', '/api/trips/1/expenses', { label: '   ', amount: 30 }, a.token);
    assert.equal(bad.data.error, 'invalid_label');
  });

  await aok('GET /fund returns the books with legacy rows pinned to the owner', async () => {
    const r = await call('GET', '/api/trips/1/fund', undefined, b.token);
    assert.equal(r.status, 200);
    assert.equal(r.data.fund.length, 2);
    const legacy = r.data.expenses.find((e) => e.id === 1);
    assert.equal(legacy.paidBy, a.user.id);
    const trip = await call('GET', '/api/trips/1', undefined, b.token);
    assert.equal(trip.data.fund.length, 2);
  });

  await aok('the pot survives a snapshot round-trip', async () => {
    const snap = JSON.parse(JSON.stringify(s._snapshot()));
    const s2 = createStore(seed);
    s2.hydrate(snap);
    assert.equal(s2.getFund('1', a.user.id).fund.length, 2);
    assert.equal(s2.withdraw('1', a.user.id, 1).error, 'exceeds_envelope');
    const c = s2.contribute('1', b.user.id, 5);
    assert.ok(c.fund.every((f, i, arr) => arr.findIndex((x) => x.id === f.id) === i), 'ledger ids stay unique after hydrate');
  });

  await aok('voiding an expense reverses it, keeps the audit row and cannot repeat', async () => {
    const books = await call('GET', '/api/trips/1/fund', undefined, a.token);
    const taxi = books.data.expenses.find((e) => e.label === 'Taxi');
    assert.equal(s.voidExpense('1', 'nobody', taxi.id).error, 'forbidden');
    const missing = await call('POST', '/api/trips/1/expenses/999999/void', {}, a.token);
    assert.equal(missing.status, 404);
    const r = await call('POST', `/api/trips/1/expenses/${taxi.id}/void`, {}, a.token);
    assert.equal(r.status, 200);
    assert.ok(r.data.expense.voidedAt, 'void is stamped');
    assert.equal(r.data.expense.voidedBy, a.user.id);
    assert.ok(r.data.expenses.some((e) => e.id === taxi.id && e.voidedAt), 'row stays in the books');
    const again = await call('POST', `/api/trips/1/expenses/${taxi.id}/void`, {}, a.token);
    assert.equal(again.status, 409);
    assert.equal(again.data.error, 'already_voided');
    const back = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 60 }, a.token);
    assert.equal(back.status, 201, 'the pot share comes back to the envelope it was charged to');
    const empty = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 0.01 }, a.token);
    assert.equal(empty.data.error, 'exceeds_envelope');
  });

  await aok('payout handles are validated, saved on the profile and shown on members', async () => {
    const anon = await call('POST', '/api/auth/me/profile', { payHandle: 'venmo:@ada' }, 'deadbeef'.repeat(6));
    assert.equal(anon.status, 401);
    const bad = await call('POST', '/api/auth/me/profile', { payHandle: 'zelle:ada' }, a.token);
    assert.equal(bad.status, 400);
    assert.equal(bad.data.error, 'invalid_pay_handle');
    const r = await call('POST', '/api/auth/me/profile', { payHandle: ' venmo:@ada ' }, a.token);
    assert.equal(r.status, 200);
    assert.equal(r.data.payHandle, 'venmo:@ada');
    const trip = await call('GET', '/api/trips/1', undefined, b.token);
    assert.equal(trip.data.members.find((m) => m.id === a.user.id).payHandle, 'venmo:@ada');
    const me = await call('GET', '/api/auth/me', undefined, a.token);
    assert.equal(me.data.payHandle, 'venmo:@ada');
    const clear = await call('POST', '/api/auth/me/profile', { payHandle: '' }, a.token);
    assert.equal(clear.data.payHandle, null);
  });

  await aok('live updates: hive/trip responses carry sync, mutations bump it, non-members cannot read it', async () => {
    const trip = await call('GET', '/api/trips/1', undefined, a.token);
    assert.ok(trip.data.sync && typeof trip.data.sync.version === 'number', 'GET is stamped with sync');
    const { hiveId, version } = trip.data.sync;
    const v0 = await call('GET', `/api/hives/${hiveId}/version`, undefined, a.token);
    assert.equal(v0.status, 200);
    assert.equal(v0.data.version, version);
    const c = await call('POST', '/api/trips/1/fund/contributions', { amount: 1 }, b.token);
    assert.equal(c.status, 201);
    assert.equal(c.data.sync.version, version + 1, 'a write bumps the counter and returns it');
    const bad = await call('POST', '/api/trips/1/fund/contributions', { amount: -1 }, b.token);
    assert.equal(bad.status, 400);
    const v1 = await call('GET', `/api/hives/${hiveId}/version`, undefined, a.token);
    assert.equal(v1.data.version, version + 1, 'a refused write does not bump');
    assert.equal(s.hiveVersion(hiveId, 'nobody').error, 'forbidden');
    const snap = JSON.parse(JSON.stringify(s._snapshot()));
    const s2 = createStore(seed);
    s2.hydrate(snap);
    assert.equal(s2.peekHiveVersion(hiveId).version, version + 1, 'the counter survives a snapshot');
  });
}

console.log('\nidentity + invites (memory store)');
{
  const s = createStore(seed);
  const m = createApi({ store: s, scanImport });
  const call = async (method, path, body, token) => {
    const res = await m.handle(
      new Request('http://x' + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      })
    );
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => ({})) };
  };
  await aok('magic link creates an account with its own starter trip; link is single-use', async () => {
    const req = await call('POST', '/api/auth/magic', { email: 'Eve@Example.com', name: 'Eve' });
    assert.equal(req.status, 200);
    const token = new URL(req.data.devLink).searchParams.get('token');
    const ok = await call('POST', '/api/auth/magic/verify', { token });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.created, true);
    assert.match(ok.headers.get('set-cookie') || '', /cohive_session=.*HttpOnly/);
    const again = await call('POST', '/api/auth/magic/verify', { token });
    assert.equal(again.status, 400);
    const trips = await call('GET', '/api/trips', undefined, ok.data.token);
    assert.equal(trips.data.trips.length, 1);
    assert.notEqual(trips.data.trips[0].id, '1', 'not the shared demo trip');
    const bad = await call('POST', '/api/auth/magic', { email: 'nope' });
    assert.equal(bad.status, 400);
  });
  await aok('invite placeholder → accept binds the user; the member id stays the ledger key', async () => {
    const owner = s.demoAuth({ provider: 'email', name: 'Owner' });
    const added = await call('POST', '/api/trips/1/members', { name: 'Fay' }, owner.token);
    assert.equal(added.status, 201);
    const code = added.data.invite.code;
    const slot = added.data.member.id;
    assert.match(code, /^[A-HJ-NP-Z2-9]{10}$/);
    const preview = await call('GET', '/api/invites/' + code);
    assert.equal(preview.data.invite.memberName, 'Fay');
    const fay = s.register({ email: 'fay@example.com', name: 'Fay', password: 'hunter2hunter2' });
    const joined = await call('POST', '/api/invites/' + code + '/accept', {}, fay.token);
    assert.equal(joined.data.joined, true);
    assert.equal(joined.data.member.id, slot);
    const trip = await call('GET', '/api/trips/1', undefined, fay.token);
    assert.equal(trip.status, 200);
    assert.equal(trip.data.me, slot);
    const c = await call('POST', '/api/trips/1/fund/contributions', { amount: 25 }, fay.token);
    assert.equal(c.data.fund.at(-1).memberId, slot);
    const other = s.register({ email: 'gus@example.com', name: 'Gus', password: 'hunter2hunter2' });
    const spent = await call('POST', '/api/invites/' + code + '/accept', {}, other.token);
    assert.equal(spent.status, 410);
  });
  await aok('voters: members see who voted what, by member id — never a user id; deleted accounts drop out', async () => {
    const owner = s.demoAuth({ provider: 'email', name: 'VoteOwner' });
    const added = await call('POST', '/api/trips/1/members', { name: 'Vee' }, owner.token);
    const slot = added.data.member.id;
    const vee = s.register({ email: 'vee-votes@example.com', name: 'Vee', password: 'hunter2hunter2' });
    assert.equal((await call('POST', '/api/invites/' + added.data.invite.code + '/accept', {}, vee.token)).data.joined, true);
    const cast = await call('POST', '/api/trips/1/votes', { spotId: 2, tier: 'maybe' }, vee.token);
    assert.equal(cast.status, 200);
    const mine = cast.data.spot.voters.find((v) => v.memberId === slot);
    assert.deepEqual(mine, { memberId: slot, tier: 'maybe' }, 'the vote response carries voters');
    const seen = await call('GET', '/api/trips/1', undefined, owner.token);
    const spot = seen.data.spots.find((x) => x.id === 2);
    assert.ok(spot.voters.some((v) => v.memberId === slot && v.tier === 'maybe'), 'another member sees it');
    for (const sp of seen.data.spots) {
      for (const v of sp.voters) {
        assert.ok(seen.data.members.some((m) => String(m.id) === String(v.memberId)), 'every voter is a current member id');
        assert.notEqual(v.memberId, vee.user.id, 'an invited member is listed by slot, not user id');
      }
    }
    const outsider = s.register({ email: 'vote-peek@example.com', name: 'Peek', password: 'hunter2hunter2' });
    assert.equal((await call('GET', '/api/trips/1', undefined, outsider.token)).status, 403, 'non-members see nothing');
    assert.equal((await call('DELETE', '/api/auth/me', undefined, vee.token)).status, 200);
    const after = await call('GET', '/api/trips/1', undefined, owner.token);
    assert.ok(!after.data.spots.find((x) => x.id === 2).voters.some((v) => v.memberId === slot), 'deleted account no longer listed');
    assert.equal(after.data.spots.find((x) => x.id === 2).votes >= 1, true, 'the vote count still stands');
    const stored = s._snapshot().spotsByTrip['1'].find((x) => x.id === 2);
    assert.equal('voters' in stored, false, 'voters are computed on read, never stored in the spot row');

  });
  await aok('decide: dates, per-person budget and vote-by — members only, keyed by member id, persisted, hive version bumps', async () => {
    const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const owner = s.demoAuth({ provider: 'email', name: 'DecideOwner' });
    const added = await call('POST', '/api/trips/1/members', { name: 'Dee' }, owner.token);
    const slot = added.data.member.id;
    const dee = s.register({ email: 'dee-decide@example.com', name: 'Dee', password: 'hunter2hunter2' });
    assert.equal((await call('POST', '/api/invites/' + added.data.invite.code + '/accept', {}, dee.token)).data.joined, true);
    const before = await call('GET', '/api/trips/1', undefined, owner.token);
    assert.deepEqual(before.data.trip.decide, { dates: [], dateVotes: {}, budgetPerPerson: null, voteBy: null }, 'a trip starts with an empty decide');
    const v0 = before.data.sync.version;
    const proposed = await call('POST', '/api/trips/1/decide', { type: 'propose_dates', start: day(30), end: day(34) }, dee.token);
    assert.equal(proposed.status, 200);
    const opt = proposed.data.decide.dates[0];
    assert.equal(opt.by, String(slot), 'the proposer is recorded by member id, not user id');
    assert.deepEqual(proposed.data.decide.dateVotes[opt.id], [String(slot)], 'proposing marks you available');
    assert.ok(proposed.data.sync.version > v0, 'a decide change bumps the hive version');
    const toggled = await call('POST', '/api/trips/1/decide', { type: 'toggle_date', id: opt.id }, owner.token);
    assert.equal(toggled.data.decide.dateVotes[opt.id].length, 2);
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'withdraw_dates', id: opt.id }, owner.token)).status, 403, 'only the proposer withdraws');
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'propose_dates', start: day(30), end: day(34) }, owner.token)).status, 409, 'duplicate range refused');
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'propose_dates', start: day(-3), end: day(1) }, owner.token)).status, 400, 'past dates refused');
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'propose_dates', start: '2026-02-30', end: '2026-03-02' }, owner.token)).status, 400, 'impossible dates refused');
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'set_budget', amount: 450 }, owner.token)).data.decide.budgetPerPerson, 450);
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'set_budget', amount: -5 }, owner.token)).status, 400);
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'set_vote_by', date: day(5) }, owner.token)).data.decide.voteBy, day(5));
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'set_vote_by', date: day(-2) }, owner.token)).status, 400, 'a deadline two days back is refused (one day of time-zone slack)');
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'drop_table' }, owner.token)).status, 400, 'unknown actions refused');
    assert.equal((await call('POST', '/api/trips/1/decide', [1, 2], owner.token)).status, 400, 'non-object body refused');
    const outsider = s.register({ email: 'decide-peek@example.com', name: 'Peek', password: 'hunter2hunter2' });
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'set_budget', amount: 1 }, outsider.token)).status, 403, 'non-members cannot change it');
    assert.equal((await call('POST', '/api/trips/1/decide', { type: 'set_budget', amount: 1 })).status, 401, 'signed-out callers cannot change it');
    const seen = await call('GET', '/api/trips/1', undefined, dee.token);
    assert.equal(seen.data.trip.decide.budgetPerPerson, 450, 'another member sees the cap');
    assert.equal(s._snapshot().trips.find((t) => String(t.id) === '1').decide.dates.length, 1, 'decide is persisted with the trip');
    const withdrawn = await call('POST', '/api/trips/1/decide', { type: 'withdraw_dates', id: opt.id }, dee.token);
    assert.equal(withdrawn.data.decide.dates.length, 0);
    assert.equal(opt.id in withdrawn.data.decide.dateVotes, false, 'withdrawing drops its availability');
  });
  await aok('account deletion revokes sessions and anonymises memberships', async () => {
    const zed = s.register({ email: 'zed@example.com', name: 'Zed', password: 'hunter2hunter2' });
    const del = await call('DELETE', '/api/auth/me', undefined, zed.token);
    assert.equal(del.status, 200);
    assert.equal((await call('GET', '/api/auth/me', undefined, zed.token)).status, 401);
    assert.equal(s.login({ email: 'zed@example.com', password: 'hunter2hunter2' }).error, 'invalid_credentials');
  });
  await aok('a deleted member\'s slot cannot be re-bound — leftover invite cannot steal their pot', async () => {
    const owner = s.demoAuth({ provider: 'email', name: 'PotOwner' });
    const added = await call('POST', '/api/trips/1/members', { name: 'Maya' }, owner.token);
    assert.equal(added.status, 201);
    const slot = added.data.member.id;
    const leftover = await call('POST', '/api/trips/1/invites', { memberId: slot }, owner.token);
    assert.equal(leftover.status, 201, 'a second invite is allowed while the slot is still a placeholder');
    const maya = s.register({ email: 'maya-pot@example.com', name: 'Maya', password: 'hunter2hunter2' });
    assert.equal((await call('POST', '/api/invites/' + added.data.invite.code + '/accept', {}, maya.token)).data.joined, true);
    const put = await call('POST', '/api/trips/1/fund/contributions', { amount: 100 }, maya.token);
    assert.equal(put.status, 201);
    assert.equal((await call('DELETE', '/api/auth/me', undefined, maya.token)).status, 200);
    const reserved = await call('POST', '/api/trips/1/members', { name: 'Deleted member' }, owner.token);
    assert.equal(reserved.status, 400);
    const mint = await call('POST', '/api/trips/1/invites', { memberId: slot }, owner.token);
    assert.equal(mint.status, 409);
    assert.equal(mint.data.error, 'slot_retired');
    const fay = s.register({ email: 'fay-thief@example.com', name: 'Fay', password: 'hunter2hunter2' });
    const hijack = await call('POST', '/api/invites/' + leftover.data.invite.code + '/accept', {}, fay.token);
    assert.equal(hijack.status, 409);
    assert.equal(hijack.data.error, 'slot_retired');
    const steal = await call('POST', '/api/trips/1/fund/withdrawals', { amount: 100 }, fay.token);
    assert.equal(steal.status, 403, 'Fay never joined; she cannot withdraw Maya\'s envelope');
    const trip = await call('GET', '/api/trips/1', undefined, owner.token);
    assert.equal(trip.data.members.find((m) => m.id === slot).name, 'Deleted member');
    assert.ok(trip.data.fund.some((f) => f.memberId === slot && f.kind === 'contribution' && f.amount === 100));
  });
  await aok('invites and magic links survive a snapshot round-trip', async () => {
    const snap = JSON.parse(JSON.stringify(s._snapshot()));
    const s2 = createStore(seed);
    s2.hydrate(snap);
    const preview = s2.getInvite([...s2._invites.keys()][0]);
    assert.ok(!preview.error);
    assert.ok(s2._memberships.get('1').every((mm) => mm.memberId));
  });
}

console.log('\nhives — trips, Nest and Table inside one membership unit (memory store)');
{
  const s = createStore(seed);
  const m = createApi({ store: s, scanImport });
  const call = async (method, path, body, token) => {
    const res = await m.handle(
      new Request('http://x' + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
    );
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const owner = s.demoAuth({ provider: 'email', name: 'Hal' });
  const stranger = s.register({ email: 'ivy@example.com', name: 'Ivy', password: 'hunter2hunter2' });

  await aok('the seed hive lists its trip, members, Nest and Table; strangers get 403', async () => {
    const hives = await call('GET', '/api/hives', undefined, owner.token);
    assert.equal(hives.data.hives.length, 1);
    assert.equal(hives.data.hives[0].trips[0].id, '1');
    const h = await call('GET', '/api/hives/1', undefined, owner.token);
    assert.equal(h.status, 200);
    assert.equal(h.data.me, owner.user.id);
    assert.ok(h.data.nest.length >= 3 && h.data.table.length >= 3);
    assert.equal((await call('GET', '/api/hives/1', undefined, stranger.token)).status, 403);
    assert.equal((await call('POST', '/api/hives/1/nest', { title: 'x' }, stranger.token)).status, 403);
  });

  await aok('trips are capped per hive on Free; a new hive starts its own count', async () => {
    assert.equal((await call('POST', '/api/hives/1/trips', { name: 'Kyoto', lat: 35, lng: 135 }, owner.token)).status, 201);
    assert.equal((await call('POST', '/api/hives/1/trips', { name: 'Osaka' }, owner.token)).status, 201);
    const over = await call('POST', '/api/hives/1/trips', { name: 'Nara' }, owner.token);
    assert.equal(over.status, 402);
    assert.equal(over.data.error, 'trip_limit');
    const hive = await call('POST', '/api/hives', { name: '<b>Ski</b> crew' }, owner.token);
    assert.equal(hive.status, 201);
    assert.equal(hive.data.hive.name, 'Ski crew');
    assert.equal(hive.data.hive.role, 'owner');
    assert.equal((await call('POST', '/api/hives/' + hive.data.hive.id + '/trips', { name: 'Niseko' }, owner.token)).status, 201);
  });

  await aok('Nest: save a listing and toggle a reaction keyed by member id', async () => {
    const add = await call('POST', '/api/hives/1/nest', { title: 'Bushwick 1BR', price: 2600.7, beds: 1, baths: 1, hood: 'Bushwick', lat: 40.69, lng: -73.92 }, owner.token);
    assert.equal(add.status, 201);
    assert.equal(add.data.listing.price, 2601);
    const on = await call('POST', '/api/hives/1/nest/' + add.data.listing.id + '/react', { emoji: '💍' }, owner.token);
    assert.deepEqual(on.data.listing.reactions['💍'], [owner.user.id]);
    const off = await call('POST', '/api/hives/1/nest/' + add.data.listing.id + '/react', { emoji: '💍' }, owner.token);
    assert.deepEqual(off.data.listing.reactions['💍'], []);
    assert.equal((await call('POST', '/api/hives/1/nest/' + add.data.listing.id + '/react', { emoji: '🔥' }, owner.token)).status, 400);
    assert.equal((await call('POST', '/api/hives/1/nest', { title: '' }, owner.token)).status, 400);
  });

  await aok('Table: add a place, mark it tried, move its tier; bad tiers are refused', async () => {
    const add = await call('POST', '/api/hives/1/table', { name: 'Kru', cuisine: 'Thai', hood: 'Greenpoint', price: '$$$' }, owner.token);
    assert.equal(add.status, 201);
    assert.equal(add.data.restaurant.tier, 'maybe');
    const id = add.data.restaurant.id;
    const upd = await call('POST', '/api/hives/1/table/' + id, { tried: true, tier: 'must' }, owner.token);
    assert.equal(upd.data.restaurant.tried, true);
    assert.equal(upd.data.restaurant.tier, 'must');
    assert.equal((await call('POST', '/api/hives/1/table/' + id, { tier: 'never' }, owner.token)).status, 400);
    const hive = await call('GET', '/api/hives/1', undefined, owner.token);
    assert.ok(hive.data.table.some((r) => r.id === id && r.tried));
  });

  await aok('a hive invite admits the member to every trip in the hive', async () => {
    const inv = await call('POST', '/api/hives/1/invites', { maxUses: 2 }, owner.token);
    assert.equal(inv.status, 201);
    const joined = await call('POST', '/api/invites/' + inv.data.invite.code + '/accept', {}, stranger.token);
    assert.equal(joined.data.joined, true);
    assert.equal(joined.data.hive.id, '1');
    const trips = await call('GET', '/api/trips', undefined, stranger.token);
    assert.equal(trips.data.trips.length, 3, 'all three trips of the hive');
    assert.equal((await call('GET', '/api/hives/1', undefined, stranger.token)).status, 200);
  });

  await aok('pre-hive snapshots hydrate into hives', async () => {
    const snap = JSON.parse(JSON.stringify(s._snapshot()));
    delete snap.hives;
    for (const t of snap.trips) delete t.hiveId;
    for (const i of snap.invites) { i.tripId = i.hiveId; delete i.hiveId; }
    const s2 = createStore(seed);
    s2.hydrate(snap);
    assert.ok(s2._hives.has('1'));
    assert.equal(s2.getTrip('1', owner.user.id).trip.hiveId, '1');
    assert.ok(!s2.getHive('1', stranger.user.id).error, 'invited member survives the migration');
  });
}

console.log('\nentitlements — the server decides what is paid for (memory store)');
{
  const { createHmac } = await import('node:crypto');
  process.env.COHIVE_BILLING_SECRET = 'test-secret';
  const s = createStore(seed);
  const m = createApi({ store: s, scanImport });
  const call = async (method, path, body, token, headers = {}) => {
    const raw = body ? JSON.stringify(body) : undefined;
    const res = await m.handle(
      new Request('http://x' + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
        body: raw,
      })
    );
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const sign = (body) => ({ 'X-Cohive-Signature': createHmac('sha256', 'test-secret').update(JSON.stringify(body)).digest('hex') });
  const mike = s.register({ email: 'mike@example.com', name: 'Mike', password: 'hunter2hunter2' });

  await aok('/me reports Free with Free caps and no referral code', async () => {
    const me = await call('GET', '/api/auth/me', undefined, mike.token);
    assert.equal(me.data.entitlement.tier, 'Free');
    assert.deepEqual(me.data.caps, { hives: 3, tripsPerHive: 3 });
    assert.deepEqual(me.data.features, { connections: false, booking: false });
    assert.equal(me.data.referralCode, null);
  });

  await aok('billing webhook demands a valid HMAC signature', async () => {
    const evt = { userId: mike.user.id, tier: 'Platinum', source: 'stripe', eventId: 'evt_1' };
    assert.equal((await call('POST', '/api/billing/webhook', evt)).status, 401);
    assert.equal((await call('POST', '/api/billing/webhook', evt, undefined, { 'X-Cohive-Signature': 'deadbeef' })).status, 401);
    const ok = await call('POST', '/api/billing/webhook', evt, undefined, sign(evt));
    assert.equal(ok.status, 200);
    assert.equal(ok.data.entitlement.tier, 'Platinum');
    assert.match(ok.data.referralCode, /^MIKE-[A-Z0-9]{4}10$/);
  });

  await aok('events are idempotent; the referral code never changes; caps lift with a paid tier', async () => {
    const first = (await call('GET', '/api/auth/me', undefined, mike.token)).data.referralCode;
    const evt = { userId: mike.user.id, tier: 'Cohive+', source: 'stripe', eventId: 'evt_1' };
    const dup = await call('POST', '/api/billing/webhook', evt, undefined, sign(evt));
    assert.equal(dup.data.duplicate, true);
    assert.equal(dup.data.entitlement.tier, 'Platinum', 'a replayed event does not overwrite');
    const evt2 = { userId: mike.user.id, tier: 'Cohive+', source: 'stripe', eventId: 'evt_2' };
    const next = await call('POST', '/api/billing/webhook', evt2, undefined, sign(evt2));
    assert.equal(next.data.entitlement.tier, 'Cohive+');
    assert.equal(next.data.referralCode, first);
    assert.deepEqual(next.data.features, { connections: true, booking: false });
    for (let i = 0; i < 4; i++) assert.equal((await call('POST', '/api/hives', { name: 'H' + i }, mike.token)).status, 201, 'paid: more than 3 hives');
  });

  await aok('an expired entitlement reads as Free and Free caps return', async () => {
    const evt = { userId: mike.user.id, tier: 'Cohive+', source: 'stripe', eventId: 'evt_3', expiresAt: new Date(Date.now() - 1000).toISOString() };
    const r = await call('POST', '/api/billing/webhook', evt, undefined, sign(evt));
    assert.equal(r.data.entitlement.tier, 'Free');
    assert.equal(r.data.entitlement.source, 'expired');
    assert.equal((await call('POST', '/api/hives', { name: 'one more' }, mike.token)).status, 402);
    const bad = { userId: 'nobody', tier: 'Platinum', eventId: 'evt_4' };
    assert.equal((await call('POST', '/api/billing/webhook', bad, undefined, sign(bad))).status, 404);
    const junk = { userId: mike.user.id, tier: 'Gold', eventId: 'evt_5' };
    assert.equal((await call('POST', '/api/billing/webhook', junk, undefined, sign(junk))).status, 400);
  });

  await aok('sign-ups carry referral attribution; demo purchase mirrors the sheet outside production', async () => {
    const code = (await call('GET', '/api/auth/me', undefined, mike.token)).data.referralCode;
    const nia = await call('POST', '/api/auth/register', { email: 'nia@example.com', name: 'Nia', password: 'hunter2hunter2', ref: code.toLowerCase() });
    assert.equal(nia.status, 201);
    assert.equal((await call('GET', '/api/auth/me', undefined, nia.data.token)).data.referredBy, mike.user.id);
    const buy = await call('POST', '/api/billing/demo-purchase', { tier: 'Cohive+ Annual' }, nia.data.token);
    assert.equal(buy.status, 200);
    assert.equal(buy.data.features.booking, true);
    assert.match(buy.data.referralCode, /^NIA-[A-Z0-9]{4}10$/);
    assert.equal((await call('POST', '/api/billing/demo-purchase', { tier: 'Gold' }, nia.data.token)).status, 400);
  });
  delete process.env.COHIVE_BILLING_SECRET;
}

{
  // Fail closed: without an explicit COHIVE_DEV=1 (or with NODE_ENV=production) the
  // unproven-email paths are gone, magic links never come back in the response, and
  // demo purchases are refused.
  const gated = createApi({ store: createStore(seed), scanImport });
  const call = async (method, path, body) => {
    const res = await gated.handle(new Request('http://test' + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  for (const mode of [{ dev: undefined, node: undefined }, { dev: '1', node: 'production' }]) {
    await aok(`dev-only auth is off (COHIVE_DEV=${mode.dev ?? 'unset'}, NODE_ENV=${mode.node ?? 'unset'})`, async () => {
      const keep = { dev: process.env.COHIVE_DEV, node: process.env.NODE_ENV };
      if (mode.dev === undefined) delete process.env.COHIVE_DEV; else process.env.COHIVE_DEV = mode.dev;
      if (mode.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = mode.node;
      resetRateLimits();
      try {
        assert.equal((await call('POST', '/api/auth/register', { email: 'squat@x.io', name: 'S', password: 'password1' })).status, 404);
        assert.equal((await call('POST', '/api/auth/login', { email: 'squat@x.io', password: 'password1' })).status, 404);
        const magic = await call('POST', '/api/auth/magic', { email: 'victim@x.io' });
        assert.equal(magic.data.devLink, undefined, 'no devLink outside dev mode');
      } finally {
        if (keep.dev === undefined) delete process.env.COHIVE_DEV; else process.env.COHIVE_DEV = keep.dev;
        if (keep.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = keep.node;
        resetRateLimits();
      }
    });
  }
}

console.log(`\nverify:api — ${passed} checks passed`);
