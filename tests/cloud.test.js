// The real supabase-js client in front of a fake network. Seconds last 10 ms.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, load, memoryStorage, session } = require('./helpers.js');

const API = 'https://pjehjrqlgyozxeatxkjc.supabase.co', ME = 'aaaaaaaa-0000-4000-8000-000000000000', ALEX = 'bbbbbbbb-0000-4000-8000-000000000000';
const seconds = s => Math.floor(Date.now() / 1000) + s;
const fast = (f, ms, ...a) => setTimeout(f, ms / 100, ...a);
const FastAbort = Object.create(AbortSignal, { timeout: { value: ms => { const c = new AbortController(); fast(() => c.abort(new DOMException('too long', 'TimeoutError')), ms); return c.signal; } } });

const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const loginUntil = expires => ({ access_token: `${part({ alg: 'HS256' })}.${part({ sub: ME, exp: expires })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expires, user: { id: ME, email: 'sam@example.com' } });

// answer({ method, path, query, body }) -> [status, json], or 'silent', or 'cut'
async function device(answer, { login = true, expires = seconds(3600), ...env } = {}) {
  const storage = memoryStorage(), calls = [], errors = [];
  if (login) storage.setItem('muscle-timer-login', JSON.stringify(loginUntil(expires)));
  const fetch = (url, options = {}) => {
    const u = new URL(url), call = { method: options.method || 'GET', origin: u.origin, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: new Headers(options.headers), body: options.body ? JSON.parse(options.body) : null };
    calls.push(call);
    const reply = answer(call);
    if (reply === 'cut') return Promise.reject(new TypeError('Failed to fetch'));
    if (reply === 'silent') return new Promise((_, no) => options.signal?.addEventListener('abort', () => no(options.signal.reason)));
    return Promise.resolve(new Response(reply[1] === undefined ? null : JSON.stringify(reply[1]), { status: reply[0], headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } }));
  };
  const app = load(['vendor/supabase.js', 'store.js', 'cloud.js'], { storage, fetch, setTimeout: fast, AbortSignal: FastAbort, console: { ...console, error: (...a) => errors.push(a), warn() { } }, ...env });
  await app.Store.ready();
  return Object.assign(app, { calls, errors, storage });
}
const code = c => ({ code: c });

test('lists my own account only, page by page, in the muscletimer schema', async () => {
  const rows = Array.from({ length: 2345 }, (_, i) => ({ kind: 'weight', key: String(i), at: 1 }));
  const { Cloud, calls } = await device(({ query }) => [200, rows.slice(+query.offset, +query.offset + +query.limit)]);
  assert.deepEqual(await Cloud.list(ME), rows);
  assert.equal(calls.length, 3);
  for (const c of calls) assert.deepEqual([c.origin, c.path, c.query.user_id, c.query.order, c.headers.get('accept-profile')], [API, '/rest/v1/documents', `eq.${ME}`, 'kind.asc,key.asc', 'muscletimer']);
  assert.match(read('_headers'), new RegExp(`connect-src 'self' ${API};`));
});

test('one refused row does not hold back the others', async () => {
  const saved = [];
  const { Cloud } = await device(({ body }) => { if (body.some(r => r.key === 'big')) return [400, { code: '23514', message: 'too big' }]; saved.push(...body); return [201]; });
  const docs = ['a', 'big', 'c'].map(key => ({ kind: 'session', key, at: 1, data: {} }));
  assert.deepEqual(await Cloud.push(ME, docs), [docs[1]]);
  assert.deepEqual(saved.map(r => [r.user_id, r.key]), [[ME, 'a'], [ME, 'c']]);
});

test('a silent server gives up after one try; no network and server errors are "offline"', async () => {
  for (const reply of ['silent', 'cut', [503, {}]]) {
    const { Cloud, calls, errors } = await device(() => reply);
    await assert.rejects(Cloud.list(ME), code('offline'));
    assert.equal(errors.length, Array.isArray(reply) ? 1 : 0, 'an unexpected answer is logged: a wrong setting would look like a lost network');
    if (reply === 'silent') assert.equal(calls.length, 1);
    await assert.rejects(Cloud.signIn('sam@example.com', 'x'), code('offline'));
  }
});

test('an expired login: kept while the server is unreachable, "reconnect" once it is revoked', async () => {
  const away = await device(() => 'cut', { expires: seconds(-60) });
  await assert.rejects(away.Cloud.currentUser(), code('offline'));
  assert.equal(away.Cloud.hasLogin(), true);
  const revoked = await device(() => [400, { code: 'refresh_token_not_found', message: 'x' }], { expires: seconds(-60) });
  await assert.rejects(revoked.Cloud.currentUser(), code('reconnect'));
  await assert.rejects((await device(() => [401, { code: 'PGRST301' }])).Cloud.list(ME), code('reconnect'));
  await assert.rejects((await device(() => 'cut', { login: false })).Cloud.currentUser(), code('reconnect'));
});

test('the login expired while there was no network: the first request goes through once it is back', async () => {
  let time = Date.now(), up = true;
  const navigator = { onLine: true }, ticks = []; // what the client would do by itself every 30 seconds
  const { Cloud } = await device(({ path }) => !up ? 'cut' : path.endsWith('/token') ? [200, loginUntil(Math.floor(time / 1000) + 3600)] : [200, []],
    { now: () => time, navigator, setInterval: f => { ticks.push(f); return 0; } });
  await Cloud.list(ME);
  up = navigator.onLine = false; time += 7200000;
  for (const tick of ticks) await tick();
  await assert.rejects(Cloud.currentUser(), code('offline'));
  up = navigator.onLine = true;
  assert.equal((await Cloud.currentUser()).id, ME);
});

test('the login expired and the server was unreachable: the next try asks it again', async () => {
  let up = false;
  const { Cloud } = await device(() => up ? [200, loginUntil(seconds(3600))] : 'cut', { expires: seconds(-60) });
  await Promise.all([1, 2].map(() => assert.rejects(Cloud.currentUser(), code('offline'))));
  up = true;
  assert.equal((await Cloud.currentUser()).id, ME);
});

test('a paused or restricted project, or too many requests: the login is kept, and the password is not called wrong', async () => {
  await Promise.all([402, 429, 540, 544].map(async status => {
    const { Cloud } = await device(() => [status, { message: 'x' }], { expires: seconds(-60) });
    await assert.rejects(Cloud.currentUser(), code('offline'));
    assert.equal(Cloud.hasLogin(), true, String(status));
    await assert.rejects(Cloud.signIn('sam@example.com', 'x'), code('offline'));
  }));
  const { Cloud, calls } = await device(() => [540, { message: 'x' }]);
  await assert.rejects(Cloud.list(ME), code('offline'));
  assert.equal(calls.length, 1); // not asked again and again
});

test('iOS 15 has no AbortSignal.timeout: logging in works all the same', async () => {
  const { Cloud } = await device(() => [200, loginUntil(seconds(3600))], { login: false, AbortSignal: {} });
  assert.equal((await Cloud.signIn('sam@example.com', 'x')).id, ME);
});

test('a wrong password, at login or when changing it, is "refused"', async () => {
  const { Cloud } = await device(() => [400, { code: 'invalid_credentials', message: 'x' }]);
  await assert.rejects(Cloud.signIn('sam@example.com', 'x'), code('refused'));
  await assert.rejects(Cloud.changePassword('old', 'new'), code('refused'));
});

test('signing out only concerns this phone, and works without network', async () => {
  for (const [reply, expires] of [[[204], 3600], ['cut', 3600], ['cut', -60]]) {
    const { Cloud, calls } = await device(() => reply, { expires: seconds(expires) });
    await Cloud.signOut();
    assert.equal(Cloud.hasLogin(), false);
    for (const c of calls) if (c.path.endsWith('/logout')) assert.equal(c.query.scope, 'local');
  }
});

test('reading a person: unreadable rows are skipped, null once sharing has stopped', async () => {
  const A = '2026-01-01T10:00:00.000Z', B = '2026-01-02T10:00:00.000Z', C = '2026-01-03T10:00:00.000Z';
  const rows = [
    { kind: 'session', key: A, data: session(A) }, { kind: 'session', key: 'x', data: { exercises: 'x' } }, { kind: 'session', key: B, data: session(B) },
    { kind: 'session', key: C, data: session(C, { exercises: [{ id: 'x', name: 'x', sets: { length: '<img src=x>' } }] }) }, // its "length" would be written in the page
    { kind: 'weight', key: '2026-01-01', data: { kg: 82.4 } }, { kind: 'weight', key: '2026-01-02', data: { kg: '<b>' } }];
  let links = [{ athlete_id: ALEX }];
  const { Cloud, Store } = await device(({ path }) => [200, path.endsWith('/links') ? links : rows]);
  const person = await Cloud.readPerson(ALEX);
  assert.deepEqual([person.sessions.map(s => s.date), person.weights], [[B, A], [{ day: '2026-01-01', kg: 82.4 }]]);
  assert.deepEqual(Store.listDocs(), [], 'nothing stays on the phone of the coach');
  links = [];
  assert.equal(await Cloud.readPerson(ALEX), null);
});

test('names, links and codes: my own rows, or the two people concerned, and nothing else', async () => {
  const LOU = 'cccccccc-0000-4000-8000-000000000000';
  const { Cloud, calls } = await device(({ method, path }) => [200, method !== 'GET' ? null : path.endsWith('/links')
    ? [{ coach_id: ME, athlete_id: ALEX }, { coach_id: LOU, athlete_id: ME }]
    : [{ user_id: ME, name: 'Sam' }, { user_id: ALEX, name: 'Alex' }, { user_id: LOU, name: 'Lou' }]]);
  assert.deepEqual(await Cloud.people(), { following: [{ id: ALEX, name: 'Alex' }], followers: [{ id: LOU, name: 'Lou' }] });
  calls.length = 0;
  await Cloud.getName(); await Cloud.setName('Sam'); await Cloud.stopLink(ME, ALEX); await Cloud.acceptCode('K7QM-2XPA');
  assert.deepEqual(calls.map(c => [c.method, c.path.split('/v1/')[1], c.query.user_id || c.query.coach_id, c.query.athlete_id, c.body]), [
    ['GET', 'profiles', `eq.${ME}`, undefined, null],
    ['POST', 'profiles', undefined, undefined, { user_id: ME, name: 'Sam' }],
    ['DELETE', 'links', `eq.${ME}`, `eq.${ALEX}`, null],
    ['POST', 'rpc/accept_code', undefined, undefined, { code: 'K7QM-2XPA' }]]);
  assert.equal(await (await device(() => [200, []])).Cloud.getName(), null);
  await assert.rejects((await device(() => [400, { code: '22023', message: 'invalid code' }])).Cloud.acceptCode('x'), code('refused'));
});
