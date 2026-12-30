// Runs the browser scripts in Node. Each call to load() is a separate device: its own storage, clock and network.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const NAMES = ['Store', 'Sync', 'Cloud', 'Icons', 'Motion', 'ExercisesDB', 'SessionManager', 'ProgressManager', 'WeightCard', 'Account', 'Follow'];

const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

function memoryStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
}

function load(files, { storage = memoryStorage(), now = Date.now, window = {}, ...globals } = {}) {
  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }
  const env = { window, localStorage: storage, Date: Clock, navigator: { onLine: true }, location: { hostname: 'localhost' }, ...globals };
  const names = NAMES.map(n => `${n}: typeof ${n} === 'undefined' ? null : ${n}`).join(', ');
  return new Function(...Object.keys(env), `${files.map(read).join('\n')}\nreturn { ${names} };`)(...Object.values(env));
}

// The Android SQLite plugin, on a real SQLite.
function sqlitePlugin() {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const run = ({ statement, values }) => { db.prepare(statement).run(...values); };
  return {
    createConnection: async () => { }, open: async () => { },
    execute: async ({ statements }) => { db.exec(statements); },
    query: async ({ statement, values }) => ({ values: db.prepare(statement).all(...values) }),
    run: async o => run(o),
    executeSet: async ({ set }) => { if (!set.length) throw new Error('ExecuteSet: Must provide a non-empty set of SQL statements'); db.exec('BEGIN'); try { set.forEach(run); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  };
}
const android = plugin => ({ Capacitor: { isNativePlatform: () => true, registerPlugin: () => plugin } });

// A page without a browser: every element exists and remembers what is written on it.
function fakePage() {
  const page = {}, node = () => ({ style: {}, parentElement: { style: {} }, addEventListener(type, f) { this['on' + type] = f; }, setAttribute() { }, append() { }, appendChild() { }, replaceChildren(...list) { this.children = list; } });
  return { page, document: { addEventListener() { }, createElement: node, getElementById: id => page[id] ||= node() } };
}

const failure = code => Object.assign(new Error(code), { code });

// Same rules as the real server: a version that is not newer is ignored, a row can be refused.
function fakeServer(user = { id: 'me', email: 'sam@example.com' }) {
  const rows = new Map(), id = d => d.kind + ' ' + d.key;
  const step = () => { if (server.cut()) throw failure('offline'); };
  const server = {
    rows, user, name: 'Sam', lists: 0, cut: () => false, refuses: () => false,
    currentUser: async () => { step(); if (!server.user) throw failure('reconnect'); return server.user; },
    signOut: async () => { server.user = null; },
    getName: async () => { step(); return server.name; },
    setName: async name => { step(); server.name = name; },
    list: async () => { step(); server.lists++; return [...rows.values()].map(({ kind, key, at }) => ({ kind, key, at })); },
    push: async (userId, docs) => {
      step();
      const refused = docs.filter(server.refuses);
      structuredClone(docs).forEach(d => { if (!refused.some(r => id(r) === id(d)) && !(rows.get(id(d))?.at >= d.at)) rows.set(id(d), d); });
      return refused;
    },
    fetch: async (userId, wanted) => { step(); return wanted.map(d => structuredClone(rows.get(id(d)))); }
  };
  return server;
}

const session = (date, more = {}) => ({
  date, duration: 40, notes: '', totalVolume: 480, totalSets: 1,
  exercises: [{ id: 'bench', name: 'Développé couché', emoji: '🏋️', muscle: 'Pectoraux', sets: [{ weight: 60, reps: 8 }] }], ...more
});

module.exports = { read, load, memoryStorage, sqlitePlugin, android, fakePage, fakeServer, session };
