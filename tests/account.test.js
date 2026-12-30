const test = require('node:test');
const assert = require('node:assert/strict');
const { load, fakePage, fakeServer, session } = require('./helpers.js');

const A = '2026-01-01T10:00:00.000Z', B = '2026-01-02T10:00:00.000Z';
const never = () => { throw new Error('should not ask'); };
async function phone(server) {
  const app = load(['store.js', 'sync.js', 'account.js'], { Cloud: server });
  await app.Store.ready();
  return Object.assign(app, { owner: () => app.Store.get(app.Sync.OWNER_KEY), dates: () => app.Store.getSessions().map(s => s.date) });
}

test('the history of the phone joins the account only if the person agrees', async () => {
  const server = fakeServer(), user = server.user, one = await phone(server);
  one.Store.addSession(session(A)); one.Store.addSession(session(B)); one.Store.setWeight('2026-01-01', 82.4);
  const before = JSON.stringify(one.Store.listDocs()), asked = [];
  const ask = answer => ({ name: never, attach: (contents, name) => { asked.push(`${contents} / ${name}`); return answer; } });
  assert.equal(await one.Account.claim(ask(false)), 'refused');
  assert.deepEqual([server.user, one.owner(), JSON.stringify(one.Store.listDocs())], [null, null, before]);
  server.user = user;
  assert.equal(await one.Account.claim(ask(true)), 'ready');
  assert.deepEqual(asked, ['2 séances et 1 pesée / Sam', '2 séances et 1 pesée / Sam']);
  assert.deepEqual(one.owner(), { id: 'me', email: 'sam@example.com', name: 'Sam' });
  await one.Sync.request();
  assert.equal(server.rows.size, 3);
});

test('an empty phone asks nothing and receives everything', async () => {
  const server = fakeServer(), one = await phone(server), two = await phone(server);
  one.Store.addSession(session(A)); await one.Account.claim({ name: never, attach: () => true }); await one.Sync.request();
  assert.equal(await two.Account.claim({ name: never, attach: never }), 'ready');
  await two.Sync.request();
  assert.deepEqual(two.dates(), [A]);
});

test('history cleared before having an account deletes nothing in the account', async () => {
  const server = fakeServer(), one = await phone(server), two = await phone(server);
  one.Store.addSession(session(A)); await one.Account.claim({ name: never, attach: () => true }); await one.Sync.request();
  two.Store.addSession(session(A)); await two.Store.clearSessions();
  await two.Account.claim({ name: never, attach: never }); await two.Sync.request(); await one.Sync.request();
  assert.deepEqual([one.dates(), two.dates()], [[A], [A]]);
});

test('the first name is asked once; without it the login is cancelled', async () => {
  const server = fakeServer(), user = server.user, one = await phone(server);
  server.name = null;
  assert.equal(await one.Account.claim({ name: () => '  ', attach: never }), 'refused');
  assert.equal(server.user, null);
  server.user = user;
  assert.equal(await one.Account.claim({ name: async () => ' Sam ', attach: never }), 'ready');
  assert.deepEqual([server.name, one.owner().name], ['Sam', 'Sam']);
});

test('another account is refused while the phone holds data of someone else', async () => {
  const server = fakeServer(), one = await phone(server);
  await one.Account.claim({ name: never, attach: never });
  one.Store.addSession(session(A));
  server.user = { id: 'other', email: 'alex@example.com' };
  assert.equal(await one.Account.claim({ name: never, attach: never }), 'other');
  assert.deepEqual([server.user, one.owner().id, one.dates()], [null, 'me', [A]]);
});

test('signing out empties the phone, not the account', async () => {
  const server = fakeServer(), one = await phone(server);
  await one.Account.claim({ name: never, attach: never });
  one.Store.addSession(session(A)); one.Store.set('muscle-timer-presets', [{ id: 'p' }]);
  assert.equal(await one.Account.leave({ leave: () => false, keep: never }), 'cancelled');
  assert.equal(await one.Account.leave({ leave: () => true, keep: never }), 'done');
  assert.deepEqual([one.Store.listDocs(), one.owner(), server.user, server.rows.size], [[], null, null, 1]);
  assert.equal(server.rows.get('session ' + A).data.date, A);
  assert.deepEqual(one.Store.get('muscle-timer-presets'), [{ id: 'p' }]);
});

test('signing out without having sent everything: cancel, or leave and keep the data', async () => {
  const server = fakeServer(), one = await phone(server);
  await one.Account.claim({ name: never, attach: never });
  one.Store.addSession(session(A));
  server.cut = () => true;
  assert.equal(await one.Account.leave({ leave: () => true, keep: () => false }), 'cancelled');
  assert.ok(server.user);
  assert.equal(await one.Account.leave({ leave: () => true, keep: () => true }), 'kept');
  assert.deepEqual([server.user, one.owner().id, one.dates()], [null, 'me', [A]]);
});

test('what is saved while signing out is sent, or stays on the phone', async () => {
  const server = fakeServer(), user = server.user, { push, signOut } = server, one = await phone(server);
  const leave = () => one.Account.leave({ leave: () => true, keep: never });
  await one.Account.claim({ name: never, attach: never });
  one.Store.addSession(session(A));
  server.push = (...a) => { server.push = push; one.Store.setWeight('2026-01-01', 82.4); return push(...a); }; // during the last sync
  assert.equal(await leave(), 'done');
  assert.deepEqual([[...server.rows.keys()], one.Store.listDocs()], [['session ' + A, 'weight 2026-01-01'], []]);

  for (const late of [() => one.Store.setWeight('2026-01-02', 82), () => one.Store.set('muscle-timer-current', { exercises: [{}] })]) {
    server.user = user;
    await one.Account.claim({ name: never, attach: never });
    server.signOut = async () => { await signOut(); late(); }; // during the sign-out itself
    assert.equal(await leave(), 'kept');
    assert.equal(one.owner().id, 'me');
  }
  assert.deepEqual(one.Store.getWeights().at(-1), { day: '2026-01-02', kg: 82 });
});

test('signing out waits for the end of the session in progress', async () => {
  const one = await phone(fakeServer());
  one.Store.set('muscle-timer-current', { exercises: [{}] });
  assert.equal(await one.Account.leave({ leave: never, keep: never }), 'session');
});

test('sync status in plain words', () => {
  const text = (s, onLine = true) => load(['account.js'], { navigator: { onLine } }).Account.statusText(s);
  assert.match(text({ state: 'ok', time: Date.now() }), /^✓ À jour, \d\d:\d\d$/);
  assert.deepEqual([text({ state: 'pending', count: 1 }), text({ state: 'pending', count: 2 })], ['1 élément en attente', '2 éléments en attente']);
  assert.deepEqual([text({ state: 'offline' }, false), text({ state: 'offline' }), text({ state: 'reconnect' }), text({ state: 'off' })], ['Hors ligne', 'Serveur injoignable', 'Reconnexion nécessaire', '']);
});

test('the question about what the phone already holds', () => {
  const { question } = load(['account.js']).Account;
  assert.equal(question('42 séances', 'Sam'), 'Ce téléphone contient 42 séances. Les ajouter au compte de Sam ?');
  assert.equal(question('1 séance', 'Élise'), "Ce téléphone contient 1 séance. L'ajouter au compte d'Élise ?");
  assert.match(question('1 séance et 2 pesées', 'Alex'), /Les ajouter au compte d'Alex/);
});

test('the old address, shared with other sites: no login, and the way to the new one', () => {
  const { page, document } = fakePage();
  load(['account.js'], { location: { hostname: 'someone.github.io' }, document }).Account.init();
  assert.equal(page.moved.hidden, false);
  assert.equal(page.account, undefined);
});

// The settings section on a fake page, where every sync ends with the same status
async function screen(state) {
  const seen = { lists: 0, reloads: 0, heard: {} };
  load(['account.js'], {
    document: fakePage().document, location: { hostname: 'localhost', reload() { seen.reloads++; } },
    window: { addEventListener(type, f) { seen.heard[type] = f; } }, Follow: { refresh() { seen.lists++; } },
    Store: { get: () => ({ id: 'me' }), onEdit() { } }, Cloud: { hasLogin: () => true },
    Sync: { OWNER_KEY: 'muscle-timer-owner', onStatus() { }, request: async () => ({ state }) }
  }).Account.init();
  await new Promise(setImmediate);
  return seen;
}

test('who follows whom is read again each time the server answers, even if it refused a document', async () => {
  for (const [state, lists] of [['ok', 1], ['pending', 1], ['offline', 0], ['reconnect', 0], ['off', 0]]) assert.equal((await screen(state)).lists, lists, state);
});

test('a login or a sign-out in another tab reloads this one', async () => {
  const seen = await screen('ok');
  seen.heard.storage({ key: 'muscle-timer-sessions' });
  assert.equal(seen.reloads, 0);
  seen.heard.storage({ key: 'muscle-timer-owner' });
  assert.equal(seen.reloads, 1);
});
