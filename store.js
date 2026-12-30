/* ========================================
   MUSCLE TIMER — Store
   Durable persistence: SQLite on Android (Capacitor), localStorage on the web.
   Everything is loaded into memory by Store.ready(); reads are synchronous
   from that cache, writes go to the backend in the background, in order.

   Sessions and weigh-ins are "documents": { kind, key, at, data }. `at` dates the last change
   and an empty `data` means deleted. Sync only relies on listDocs / readDoc / applyDocs.
   ======================================== */

var Store = (function () {
    'use strict';

    var SESSIONS_KEY = 'muscle-timer-sessions';
    var WEIGHT = 'muscle-timer-weight/';    // + local day -> { kg, at }, or { at } once deleted
    var DELETED = 'muscle-timer-deleted/';  // + session key -> at. Kept out of the sessions list, which older versions read
    var DB = 'muscletimer';

    var kv = {};          // key -> parsed value
    var sessions = [];    // newest first
    var backend = null;
    var onEdit = null;
    var queue = Promise.resolve(); // serialises writes so order is kept

    function uuid() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }

    // The end date identifies a session: ids differ from one import to the next.
    function keyOf(s) {
        var time = s ? Date.parse(s.date) : NaN;
        return isNaN(time) ? null : new Date(time).toISOString();
    }

    // Returns the session ready to use, or null when the screens could not display it.
    function readSession(s) {
        var key = keyOf(s);
        var readable = key && Array.isArray(s.exercises) && s.exercises.every(function (ex) {
            return ex && Array.isArray(ex.sets) && ex.sets.every(function (set) { return set && typeof set === 'object'; });
        });
        if (!readable) return null;
        s.date = key;
        s.at = Number(s.at) || Date.parse(key); // saved before sync existed: dated by its end
        if (!s.id) s.id = uuid();
        s.exercises.forEach(function (ex) {
            ex.sets.forEach(function (set) { if (!set.id) set.id = uuid(); });
        });
        return s;
    }

    function newestFirst(a, b) { return String(a.date) < String(b.date) ? 1 : -1; }

    function enqueue(fn) {
        queue = queue.then(fn).catch(function (e) {
            console.error('[Store] write failed', e);
            if (typeof window.showToast === 'function') window.showToast('Erreur de sauvegarde !', 'error');
        });
        return queue;
    }

    // ---- Web backend: same keys and format as the original PWA ----
    var unsaved = { keys: [], sessions: [] }; // changes not written yet; a full storage (large photo) leaves them for the next write
    function writeUnsaved() {
        if (unsaved.sessions.length) { // first: a deletion makes room for its mark
            // starts from the stored list, not from memory: another tab may have saved in the meantime
            var changed = function (key) { return unsaved.sessions.indexOf(key) !== -1; };
            var kept = (parse(localStorage.getItem(SESSIONS_KEY)) || []).filter(function (s) { return s && !changed(keyOf(s)); });
            localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.filter(function (s) { return changed(s.date); }).concat(kept).sort(newestFirst)));
            unsaved.sessions = [];
        }
        unsaved.keys.forEach(function (k) {
            if (kv.hasOwnProperty(k)) localStorage.setItem(k, JSON.stringify(kv[k])); else localStorage.removeItem(k);
        });
        unsaved.keys = [];
    }
    var webBackend = {
        load: function () {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k === SESSIONS_KEY) continue;
                kv[k] = parse(localStorage.getItem(k));
            }
            return Promise.resolve(parse(localStorage.getItem(SESSIONS_KEY)) || []);
        },
        setKv: function (k, v) { localStorage.setItem(k, JSON.stringify(v)); writeUnsaved(); },
        removeKv: function (k) { localStorage.removeItem(k); writeUnsaved(); },
        saveDocs: function (c) {
            unsaved.keys = unsaved.keys.concat(Object.keys(c.set), c.unset);
            unsaved.sessions = unsaved.sessions.concat(c.added.concat(c.removed).map(keyOf));
            writeUnsaved();
        }
    };

    function parse(str) {
        if (str === null || str === undefined) return null;
        try { return JSON.parse(str); } catch (e) { return str; } // muscle-timer-bg is a raw data URL
    }

    // ---- SQLite backend (Android) ----
    var PUT_KV = 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', DROP_KV = 'DELETE FROM kv WHERE key = ?';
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
                    .then(function (res) { return (res.values || []).map(function (row) { return parse(row.json); }); });
            },
            setKv: function (k, v) { return run(PUT_KV, [k, JSON.stringify(v)]); },
            removeKv: function (k) { return run(DROP_KV, [k]); },
            // executeSet runs as one transaction: a change never leaves half the history
            saveDocs: function (c) {
                var set = Object.keys(c.set).map(function (k) { return { statement: PUT_KV, values: [k, JSON.stringify(c.set[k])] }; })
                    .concat(c.unset.map(function (k) { return { statement: DROP_KV, values: [k] }; }))
                    .concat(c.removed.map(function (s) { return { statement: 'DELETE FROM sessions WHERE id = ?', values: [s.id] }; }))
                    .concat(c.added.map(function (s) {
                        return { statement: 'INSERT OR REPLACE INTO sessions (id, date, json) VALUES (?, ?, ?)', values: [s.id, s.date, JSON.stringify(s)] };
                    }));
                if (set.length) return sql.executeSet({ database: DB, set: set, transaction: true, readonly: false }); // the plugin refuses an empty set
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
        }).then(function (list) {
            sessions = list.map(readSession).filter(Boolean).sort(newestFirst);
        });
        return readyPromise;
    }

    function get(key) { return kv.hasOwnProperty(key) ? kv[key] : null; }
    function set(key, value) { kv[key] = value; return enqueue(function () { return backend.setKv(key, value); }); }
    function remove(key) { delete kv[key]; return enqueue(function () { return backend.removeKv(key); }); }

    // ---- Documents ----
    function keysAfter(prefix) {
        return Object.keys(kv).filter(function (k) { return k.indexOf(prefix) === 0; }).map(function (k) { return k.slice(prefix.length); });
    }
    function findSession(key) { return sessions.find(function (s) { return s.date === key; }); }

    function readDoc(kind, key) {
        if (kind === 'weight') {
            var w = get(WEIGHT + key);
            return { kind: kind, key: key, at: w ? w.at : 0, data: w && w.kg ? { kg: w.kg } : null };
        }
        var s = findSession(key);
        return { kind: kind, key: key, at: s ? s.at : get(DELETED + key) || 0, data: s || null };
    }

    function listDocs() {
        return sessions.map(function (s) { return { kind: 'session', key: s.date, at: s.at }; })
            .concat(keysAfter(DELETED).filter(function (key) { return !findSession(key); }).map(function (key) { return { kind: 'session', key: key, at: get(DELETED + key) }; }))
            .concat(keysAfter(WEIGHT).map(function (day) { return { kind: 'weight', key: day, at: get(WEIGHT + day).at }; }));
    }

    // Every change goes through here, whether it comes from the person or from another device.
    function write(docs) {
        var c = { set: {}, unset: [], added: [], removed: [] };
        docs.forEach(function (d) {
            if (d.kind === 'weight') { c.set[WEIGHT + d.key] = d.data ? { kg: d.data.kg, at: d.at } : { at: d.at }; return; }
            var old = findSession(d.key);
            if (old) c.removed.push(old);
            if (!d.data) { c.set[DELETED + d.key] = d.at; return; }
            d.data.at = d.at;
            c.added.push(d.data);
            if (get(DELETED + d.key)) c.unset.push(DELETED + d.key);
        });
        return save(c);
    }

    function save(c) {
        Object.assign(kv, c.set);
        c.unset.forEach(function (k) { delete kv[k]; });
        sessions = c.added.concat(sessions.filter(function (s) { return c.removed.indexOf(s) === -1; })).sort(newestFirst);
        return enqueue(function () { return backend.saveDocs(c); });
    }

    // A change made on this phone: dated now, or just after the version it replaces if the clock is late.
    function edit(docs) {
        docs.forEach(function (d) { d.at = Math.max(Date.now(), readDoc(d.kind, d.key).at + 1); });
        if (!docs.length) return queue;
        var saved = write(docs);
        if (onEdit) onEdit();
        return saved;
    }

    // Versions from the server: only the ones newer than what the phone holds now.
    function applyDocs(docs) {
        var newer = docs.filter(function (d) {
            if (d.at <= readDoc(d.kind, d.key).at) return false;
            if (!d.data) return true;
            return d.kind === 'weight' ? isWeight(d.key, d.data.kg) : keyOf(d.data) === d.key && !!readSession(d.data);
        });
        if (newer.length) write(newer);
        return newer.length;
    }

    function isWeight(day, kg) { return /^\d{4}-\d{2}-\d{2}$/.test(day) && typeof kg === 'number' && kg >= 20 && kg <= 400; }

    // Adds what is missing, never replaces.
    function importDocs(list, weights) {
        var result = { added: 0, present: 0, unreadable: 0, weights: 0 };
        var docs = [], seen = {};
        (Array.isArray(list) ? list : []).forEach(function (raw) {
            var s = readSession(raw);
            if (!s) { result.unreadable++; return; }
            if (findSession(s.date) || seen[s.date]) { result.present++; return; }
            seen[s.date] = true;
            result.added++;
            docs.push({ kind: 'session', key: s.date, data: s });
        });
        (Array.isArray(weights) ? weights : []).forEach(function (w) {
            if (!w || !isWeight(w.day, w.kg) || readDoc('weight', w.day).data) return;
            result.weights++;
            docs.push({ kind: 'weight', key: w.day, data: { kg: w.kg } });
        });
        edit(docs);
        return result;
    }

    return {
        ready: ready,
        uuid: uuid,
        isNative: isNative,
        get: get,
        set: set,
        remove: remove,
        flush: function () { return queue; },
        onEdit: function (cb) { onEdit = cb; },

        getSessions: function () { return sessions; },
        addSession: function (s) { return edit([{ kind: 'session', key: s.date, data: readSession(s) }]); },
        clearSessions: function () { return edit(sessions.map(function (s) { return { kind: 'session', key: s.date, data: null }; })); },
        getWeights: function () {
            return keysAfter(WEIGHT).sort().map(function (day) { return { day: day, kg: get(WEIGHT + day).kg }; }).filter(function (w) { return w.kg; });
        },
        setWeight: function (day, kg) { return edit([{ kind: 'weight', key: day, data: { kg: kg } }]); },
        removeWeight: function (day) { return edit([{ kind: 'weight', key: day, data: null }]); },
        importDocs: importDocs,

        readSession: readSession,
        isWeight: isWeight,
        listDocs: listDocs,
        readDoc: readDoc,
        applyDocs: applyDocs,
        // Attaching to an account: what is here counts as added now, what was deleted before is forgotten.
        adopt: function () {
            var here = listDocs().map(function (d) { return readDoc(d.kind, d.key); });
            var gone = here.filter(function (d) { return !d.data; }).map(function (d) { return (d.kind === 'weight' ? WEIGHT : DELETED) + d.key; });
            save({ set: {}, unset: gone, added: [], removed: [] });
            return edit(here.filter(function (d) { return d.data; }));
        },
        // Signing out: empties the phone without telling the server anything.
        wipe: function () {
            var keys = Object.keys(kv).filter(function (k) { return k.indexOf(WEIGHT) === 0 || k.indexOf(DELETED) === 0; });
            return save({ set: {}, unset: keys, added: [], removed: sessions });
        }
    };
})();
