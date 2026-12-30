/* ========================================
   MUSCLE TIMER — Sync
   Compares the documents of this phone with those of its account, sends what the server lacks
   and fetches what the phone lacks. The newest version wins. Nothing here deletes anything:
   a deletion is a version with empty data, like any other.
   ======================================== */

const Sync = (function () {
    'use strict';

    const OWNER_KEY = 'muscle-timer-owner'; // { id, email, name }: whose data this phone holds, even when signed out
    const PACKET = 50; // documents per request: about 150 KB

    // Documents of `list` that are missing or older in `other`
    function newer(list, other) {
        const at = new Map(other.map(d => [d.kind + d.key, d.at]));
        return list.filter(d => !(at.get(d.kind + d.key) >= d.at));
    }

    function packets(docs) {
        const list = [];
        for (let i = 0; i < docs.length; i += PACKET) list.push(docs.slice(i, i + PACKET));
        return list;
    }

    async function run(owner) {
        const user = await Cloud.currentUser();
        if (user.id !== owner.id) throw Object.assign(new Error('other account'), { code: 'reconnect' });
        // the phone may change hands while we wait for the network
        const stillMine = () => (Store.get(OWNER_KEY) || {}).id === owner.id;
        const remote = await Cloud.list(owner.id), local = Store.listDocs();
        const result = { pulled: 0, refused: 0 };
        for (const docs of packets(newer(local, remote))) {
            if (!stillMine()) return result;
            result.refused += (await Cloud.push(owner.id, docs.map(d => Store.readDoc(d.kind, d.key)))).length;
        }
        for (const docs of packets(newer(remote, local))) {
            const received = await Cloud.fetch(owner.id, docs);
            if (!stillMine()) return result;
            result.pulled += Store.applyDocs(received); // kept packet by packet: a slow network moves forward each time
        }
        await Store.flush();
        return result;
    }

    // ---- One run at a time ----
    let listener = null, running = null, next = null;

    async function attempt() {
        const owner = Store.get(OWNER_KEY);
        if (!owner) return report({ state: 'off' });
        try {
            const { pulled, refused } = await run(owner);
            return report({ state: refused ? 'pending' : 'ok', count: refused, pulled, time: Date.now() });
        } catch (e) {
            if (e.code !== 'offline' && e.code !== 'reconnect') console.error('[Sync]', e);
            return report({ state: e.code === 'reconnect' ? 'reconnect' : 'offline' });
        }
    }

    function report(status) { if (listener) listener(status); return status; }

    // Resolves with the status of a run that started after this call. Never rejects.
    function request() {
        if (!running) return running = attempt().finally(() => { running = null; });
        if (!next) next = running.then(() => { next = null; return request(); });
        return next;
    }

    return { OWNER_KEY, request, onStatus: cb => { listener = cb; } };
})();
