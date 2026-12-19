/* ========================================
   MUSCLE TIMER — Store
   Durable persistence: SQLite on Android (Capacitor), localStorage on the web.
   Everything is loaded into memory by Store.ready(); reads are synchronous
   from that cache, writes go to the backend in the background, in order.
   ======================================== */

var Store = (function () {
    'use strict';

    var SESSIONS_KEY = 'muscle-timer-sessions';
    var DB = 'muscletimer';

    var kv = {};          // key -> parsed value
    var sessions = [];    // newest first
    var backend = null;
    var queue = Promise.resolve(); // serialises writes so order is kept

    function uuid() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }

    // Gives every session and set an id (data from export v3.0 or older has none).
    function normalizeSession(s) {
        if (!s.id) s.id = uuid();
        (s.exercises || []).forEach(function (ex) {
            (ex.sets || []).forEach(function (set) { if (!set.id) set.id = uuid(); });
        });
        return s;
    }

    function enqueue(fn) {
        queue = queue.then(fn).catch(function (e) {
            console.error('[Store] write failed', e);
            if (typeof window.showToast === 'function') window.showToast('Erreur de sauvegarde !', 'error');
        });
        return queue;
    }

    // ---- Web backend: same keys and format as the original PWA ----
    var webBackend = {
        load: function () {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k === SESSIONS_KEY) continue;
                kv[k] = parse(localStorage.getItem(k));
            }
            sessions = (parse(localStorage.getItem(SESSIONS_KEY)) || []).map(normalizeSession);
            return Promise.resolve();
        },
        setKv: function (k, v) { localStorage.setItem(k, JSON.stringify(v)); },
        removeKv: function (k) { localStorage.removeItem(k); },
        putSession: function () { localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions)); },
        replaceSessions: function () { localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions)); }
    };

    function parse(str) {
        if (str === null || str === undefined) return null;
        try { return JSON.parse(str); } catch (e) { return str; } // muscle-timer-bg is a raw data URL
    }

    // ---- SQLite backend (Android) ----
    function sqliteBackend(sql) {
        function run(statement, values) {
            return sql.run({ database: DB, statement: statement, values: values || [], transaction: true, readonly: false });
        }
        return {
            load: function () {
                return sql.createConnection({ database: DB, encrypted: false, mode: 'no-encryption', version: 1, readonly: false })
                    .catch(function (e) { if (!/already exists/i.test(String(e && e.message))) throw e; })
                    .then(function () { return sql.open({ database: DB, readonly: false }); })
                    .then(function () {
                        return sql.execute({
                            database: DB, readonly: false, transaction: true,
                            // the Android plugin splits statements on ";\n" only: keep the newline
                            statements: 'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT);\n' +
                                'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY NOT NULL, date TEXT NOT NULL, json TEXT NOT NULL);\n'
                        });
                    })
                    .then(function () { return sql.query({ database: DB, statement: 'SELECT key, value FROM kv', values: [], readonly: false }); })
                    .then(function (res) {
                        (res.values || []).forEach(function (row) { kv[row.key] = parse(row.value); });
                        return sql.query({ database: DB, statement: 'SELECT json FROM sessions ORDER BY date DESC', values: [], readonly: false });
                    })
                    .then(function (res) {
                        sessions = (res.values || []).map(function (row) { return JSON.parse(row.json); });
                    });
            },
            setKv: function (k, v) { return run('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', [k, JSON.stringify(v)]); },
            removeKv: function (k) { return run('DELETE FROM kv WHERE key = ?', [k]); },
            putSession: function (s) { return run('INSERT OR REPLACE INTO sessions (id, date, json) VALUES (?, ?, ?)', [s.id, s.date, JSON.stringify(s)]); },
            replaceSessions: function () {
                var set = [{ statement: 'DELETE FROM sessions', values: [] }];
                sessions.forEach(function (s) {
                    set.push({ statement: 'INSERT OR REPLACE INTO sessions (id, date, json) VALUES (?, ?, ?)', values: [s.id, s.date, JSON.stringify(s)] });
                });
                // executeSet runs as one transaction: an import never leaves half the history
                return sql.executeSet({ database: DB, set: set, transaction: true, readonly: false });
            }
        };
    }

    function isNative() {
        return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    }

    var readyPromise = null;
    function ready() {
        if (readyPromise) return readyPromise;
        // wrapped so a synchronous throw becomes a rejection the caller can report
        readyPromise = Promise.resolve().then(function () {
            backend = isNative() ? sqliteBackend(window.Capacitor.registerPlugin('CapacitorSQLite')) : webBackend;
            return backend.load();
        });
        return readyPromise;
    }

    return {
        ready: ready,
        uuid: uuid,
        isNative: isNative,
        get: function (key) { return kv.hasOwnProperty(key) ? kv[key] : null; },
        set: function (key, value) { kv[key] = value; return enqueue(function () { return backend.setKv(key, value); }); },
        remove: function (key) { delete kv[key]; return enqueue(function () { return backend.removeKv(key); }); },
        getSessions: function () { return sessions; },
        addSession: function (s) {
            normalizeSession(s);
            sessions.unshift(s);
            return enqueue(function () { return backend.putSession(s); });
        },
        replaceSessions: function (list) {
            sessions = list.map(normalizeSession).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
            return enqueue(function () { return backend.replaceSessions(); });
        },
        clearSessions: function () { return this.replaceSessions([]); },
        flush: function () { return queue; }
    };
})();
