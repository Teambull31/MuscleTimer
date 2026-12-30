const test = require('node:test');
const assert = require('node:assert/strict');
const { load, memoryStorage, sqlitePlugin, android, session } = require('./helpers.js');

const A = '2026-01-01T10:00:00.000Z', B = '2026-01-02T10:00:00.000Z', NOW = Date.parse('2026-06-01T08:00:00.000Z');
const PHONES = {
  web: () => { const storage = memoryStorage(); return now => load(['store.js'], { storage, now }).Store; },
  android: () => { const window = android(sqlitePlugin()); return now => load(['store.js'], { window, now }).Store; }
};

for (const [name, newPhone] of Object.entries(PHONES)) {
  // open() starts the app on the same phone: what it reads back is what was really saved
  const phone = () => { const start = newPhone(); return async (now = () => NOW) => { const s = start(now); await s.ready(); return s; }; };

  test(`${name}: sessions, weigh-ins and deletions survive a restart`, async () => {
    const open = phone();
    let store = await open();
    store.addSession(session(A)); store.addSession(session(B));
    store.setWeight('2026-01-01', 82.4); store.setWeight('2026-01-02', 82); store.removeWeight('2026-01-02');
    await store.flush();
    store = await open();
    assert.deepEqual(store.getSessions().map(s => s.date), [B, A]);
    assert.deepEqual(store.getWeights(), [{ day: '2026-01-01', kg: 82.4 }]);
    await store.clearSessions();
    store = await open();
    assert.equal(store.getSessions().length, 0);
    assert.deepEqual(store.readDoc('session', A), { kind: 'session', key: A, at: NOW + 1, data: null });
    assert.equal(store.listDocs().length, 4);
  });

  test(`${name}: a late clock never makes a change older than what it replaces`, async () => {
    const open = phone();
    let store = await open();
    await store.setWeight('2026-01-01', 82.4);
    store = await open(() => NOW - 86400000);
    await store.setWeight('2026-01-01', 81);
    assert.equal(store.readDoc('weight', '2026-01-01').at, NOW + 1);
    await store.addSession(session(A));
    assert.equal(store.readDoc('session', A).at, NOW - 86400000);
  });

  test(`${name}: a version from the server applies only when newer and readable`, async () => {
    const open = phone();
    let store = await open();
    await store.addSession(session(A));
    const from = (key, at, data) => store.applyDocs([{ kind: 'session', key, at, data }]);
    assert.equal(from(A, NOW, session(A, { notes: 'same age' })), 0);
    assert.equal(from(A, NOW + 1, session(A, { notes: 'newer', id: 'other-id' })), 1);
    assert.equal(from(B, 5, { date: B }), 0);              // no exercises
    assert.equal(from(B, 5, session(A)), 0);               // content of another session
    assert.equal(store.applyDocs([{ kind: 'weight', key: '2026-01-01', at: 5, data: { kg: '<b>' } }]), 0);
    await store.flush();
    store = await open();
    assert.deepEqual(store.getSessions().map(s => [s.id, s.notes]), [['other-id', 'newer']]);
    assert.equal(from(A, NOW + 2, null), 1);
    await store.flush();
    assert.equal((await open()).getSessions().length, 0);
  });

  test(`${name}: importing adds what is missing and replaces nothing`, async () => {
    const open = phone();
    let store = await open();
    await store.addSession(session(A, { notes: 'mine' }));
    const file = { sessions: [session(A), session(B), session('n/a'), null], weights: [{ day: '2026-01-01', kg: 82.4 }, { day: 'x', kg: 80 }] };
    const copy = () => structuredClone(file);
    assert.deepEqual(store.importDocs(copy().sessions, copy().weights), { added: 1, present: 1, unreadable: 2, weights: 1 });
    assert.deepEqual(store.importDocs(copy().sessions, copy().weights), { added: 0, present: 2, unreadable: 2, weights: 0 });
    await store.flush();
    store = await open();
    assert.deepEqual(store.getSessions().map(s => s.notes), ['', 'mine']);
    await store.clearSessions();
    assert.equal(store.importDocs(copy().sessions).added, 2);
    assert.equal(store.readDoc('session', A).at, NOW + 2, 'an import is newer than the deletion');
  });

  test(`${name}: attaching dates everything now and forgets past deletions, leaving empties the phone`, async () => {
    const open = phone();
    let store = await open(() => NOW - 1000);
    store.addSession(session(A)); await store.clearSessions();
    store.addSession(session(B)); store.setWeight('2026-01-01', 82.4); store.removeWeight('2026-01-01'); await store.setWeight('2026-01-02', 82);
    store = await open();
    await store.adopt();
    assert.deepEqual(store.listDocs(), [{ kind: 'session', key: B, at: NOW }, { kind: 'weight', key: '2026-01-02', at: NOW }]);
    store.set('muscle-timer-presets', [{ id: 'p' }]);
    await store.wipe();
    store = await open();
    assert.deepEqual(store.listDocs(), []);
    assert.deepEqual(store.get('muscle-timer-presets'), [{ id: 'p' }]);
  });
}

test('web: the history of the previous version is read as is', async () => {
  const storage = memoryStorage();
  storage.setItem('muscle-timer-sessions', JSON.stringify([session(A)]));
  const { Store } = load(['store.js'], { storage });
  await Store.ready();
  assert.deepEqual(Store.listDocs(), [{ kind: 'session', key: A, at: Date.parse(A) }]);
});

test('web: two open tabs do not erase each other\'s sessions', async () => {
  const storage = memoryStorage();
  const tab = async () => { const { Store } = load(['store.js'], { storage }); await Store.ready(); return Store; };
  const one = await tab(), two = await tab();
  await one.addSession(session(A));
  await two.addSession(session(B));
  assert.deepEqual((await tab()).getSessions().map(s => s.date), [B, A]);
});

test('presets: an import adds the missing ones, up to 20', async () => {
  const { Store, SessionManager } = load(['store.js', 'session.js']);
  await Store.ready();
  const preset = id => ({ id, name: id, exercises: [] });
  Store.set('muscle-timer-presets', [{ ...preset('a'), name: 'mine' }]);
  assert.equal(SessionManager.importPresets([preset('a'), preset('b'), null, { id: 'c' }]), 1);
  assert.equal(SessionManager.importPresets(Array.from({ length: 30 }, (_, i) => preset('p' + i))), 18);
  const now = Store.get('muscle-timer-presets');
  assert.deepEqual([now.length, now[0].name], [20, 'mine']);
  assert.equal(SessionManager.importPresets(undefined), 0);
});

test('web: an unreadable session is hidden, stays on the phone and blocks nothing', async () => {
  const storage = memoryStorage();
  storage.setItem('muscle-timer-sessions', JSON.stringify([session(A), { date: 'n/a', notes: 'damaged' }, null]));
  const { Store } = load(['store.js'], { storage });
  await Store.ready();
  assert.equal(Store.getSessions().length, 1);
  await Store.addSession(session(B));
  assert.deepEqual(JSON.parse(storage.getItem('muscle-timer-sessions')).map(s => s.date).sort(), [A, B, 'n/a']);
});

test('android: an unreadable session is hidden, stays on the phone and blocks nothing', async () => {
  const plugin = sqlitePlugin(), window = android(plugin);
  const open = async () => { const { Store } = load(['store.js'], { window }); await Store.ready(); return Store; };
  await (await open()).addSession(session(A));
  await plugin.run({ statement: "INSERT INTO sessions (id, date, json) VALUES ('x', 'n/a', '{damaged')", values: [] });
  const store = await open();
  assert.equal(store.getSessions().length, 1);
  await store.addSession(session(B));
  assert.equal((await plugin.query({ statement: 'SELECT id FROM sessions', values: [] })).values.length, 3);
});
