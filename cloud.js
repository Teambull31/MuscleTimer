/* ========================================
   MUSCLE TIMER — Cloud
   Everything that talks to Supabase. Functions reject with an error whose `code` is
   'offline' (no answer), 'reconnect' (login expired or revoked) or 'refused' (the server said no).
   ======================================== */

const Cloud = (function () {
    'use strict';

    const API_URL = 'https://pjehjrqlgyozxeatxkjc.supabase.co';
    const API_KEY = 'sb_publishable_IgyVfCxee6GYzj4ek6qRTw_qyQWxFUA'; // public by design: rights are checked by the database
    const LOGIN_KEY = 'muscle-timer-login';
    const ROWS = 1000, TIMEOUT = 15000;
    const UNAVAILABLE = [402, 429, 540, 544]; // project restricted, too many requests, project paused, too slow

    let client = null;
    function api() {
        if (!client) client = supabase.createClient(API_URL, API_KEY, {
            // each request refreshes the login if needed; refreshing in the background too, without network, would block them for a minute
            auth: { storage: localStorage, storageKey: LOGIN_KEY, detectSessionInUrl: false, autoRefreshToken: false },
            db: { schema: 'muscletimer', timeout: TIMEOUT }, // without it a silent server is asked four times
            global: { fetch: request }
        });
        return client;
    }

    async function request(url, options) {
        const response = await fetch(url, { ...options, signal: options && options.signal || AbortSignal.timeout?.(TIMEOUT) }); // absent from iOS 15
        // the client would take these answers for a revoked login, and erase it
        if (url.startsWith(API_URL + '/auth/') && UNAVAILABLE.includes(response.status)) throw new Error('HTTP ' + response.status);
        return response;
    }

    const failure = (code, cause) => Object.assign(new Error(cause && cause.message || code), { code, cause });

    function check({ data, error, status }) {
        if (!error) return data;
        if (status === 401) throw failure('reconnect', error);
        if (/^(22|23)/.test(error.code)) throw failure('refused', error); // invalid value, broken rule
        if (status) console.error('[Cloud]', status, error);
        throw failure('offline', error);
    }

    const authFailure = error => failure(error.status >= 400 && error.status < 500 ? 'refused' : 'offline', error);

    const hasLogin = () => localStorage.getItem(LOGIN_KEY) !== null;

    async function currentUser() {
        if (!navigator.onLine) throw failure('offline');
        const asked = api(), { data } = await asked.auth.getSession();
        if (data.session) return { id: data.session.user.id, email: data.session.user.email };
        // offline, the client answers "no session" but keeps the login; it erases it only when the server revokes it
        if (!hasLogin()) throw failure('reconnect');
        asked.auth.dispose(); // it would repeat this answer for a minute without asking the server again
        if (client === asked) client = null;
        throw failure('offline');
    }

    async function signIn(email, password) {
        const { data, error } = await api().auth.signInWithPassword({ email, password });
        if (error) throw authFailure(error);
        return { id: data.user.id, email: data.user.email };
    }

    // Only this phone: by default every device would be signed out.
    const signOut = () => api().auth.signOut({ scope: 'local' });

    async function pages(query) {
        const rows = [];
        for (;;) {
            const page = check(await query().range(rows.length, rows.length + ROWS - 1));
            rows.push(...page);
            if (page.length < ROWS) return rows;
        }
    }

    const documents = () => api().from('documents');

    const list = userId => pages(() => documents().select('kind,key,at').eq('user_id', userId).order('kind').order('key'));

    // Returns the refused documents: one bad row must not hold back the others.
    async function push(userId, docs) {
        const rows = docs.map(d => ({ user_id: userId, kind: d.kind, key: d.key, at: d.at, data: d.data }));
        try {
            check(await documents().upsert(rows));
            return [];
        } catch (e) {
            if (e.code !== 'refused') throw e;
            if (docs.length === 1) return docs;
            const refused = [];
            for (const d of docs) refused.push(...await push(userId, [d]));
            return refused;
        }
    }

    async function fetchDocs(userId, wanted) {
        const docs = [];
        for (const kind of ['session', 'weight']) {
            const keys = wanted.filter(d => d.kind === kind).map(d => d.key);
            if (keys.length) docs.push(...check(await documents().select('kind,key,at,data').eq('user_id', userId).eq('kind', kind).in('key', keys)));
        }
        return docs;
    }

    async function getName() {
        const me = await currentUser();
        const rows = check(await api().from('profiles').select('name').eq('user_id', me.id));
        return rows.length ? rows[0].name : null;
    }
    async function setName(name) {
        const me = await currentUser();
        check(await api().from('profiles').upsert({ user_id: me.id, name }));
    }

    async function people() {
        const me = (await currentUser()).id;
        const links = check(await api().from('links').select('coach_id,athlete_id'));
        const names = new Map(check(await api().from('profiles').select('user_id,name')).map(p => [p.user_id, p.name]));
        const person = id => ({ id, name: names.get(id) || '?' });
        return {
            following: links.filter(l => l.coach_id === me).map(l => person(l.athlete_id)),
            followers: links.filter(l => l.athlete_id === me).map(l => person(l.coach_id))
        };
    }

    // Sessions and weigh-ins of someone I follow, or null once they stopped sharing.
    async function readPerson(id) {
        const me = (await currentUser()).id;
        const rows = await pages(() => documents().select('kind,key,data').eq('user_id', id).order('kind').order('key'));
        // checked last: if sharing stopped while reading, the rows above are missing for that reason
        const link = check(await api().from('links').select('athlete_id').eq('coach_id', me).eq('athlete_id', id));
        if (!link.length) return null;
        const of = kind => rows.filter(r => r.kind === kind);
        return {
            sessions: of('session').map(r => Store.readSession(r.data)).filter(Boolean).reverse(),
            weights: of('weight').map(r => ({ day: r.key, kg: r.data.kg })).filter(w => Store.isWeight(w.day, w.kg))
        };
    }

    const createCode = async () => check(await api().rpc('create_code'));
    const acceptCode = async code => { check(await api().rpc('accept_code', { code })); };
    const stopLink = async (coachId, athleteId) => { check(await api().from('links').delete().eq('coach_id', coachId).eq('athlete_id', athleteId)); };

    async function changePassword(current, password) {
        const { error } = await api().auth.updateUser({ password, current_password: current });
        if (error) throw authFailure(error);
    }

    return { hasLogin, currentUser, signIn, signOut, changePassword, getName, setName, list, push, fetch: fetchDocs, people, readPerson, createCode, acceptCode, stopLink };
})();
