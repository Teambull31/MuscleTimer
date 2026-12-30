/* ========================================
   MUSCLE TIMER — Account
   Login, ownership of the data on this phone, sign-out and sync status.
   The owner is remembered apart from the login: an expired login changes nothing on the phone.
   ======================================== */

const Account = (function () {
    'use strict';

    const CURRENT_KEY = 'muscle-timer-current';
    const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

    function contents() {
        return [[Store.getSessions().length, 'séance'], [Store.getWeights().length, 'pesée']]
            .filter(([n]) => n).map(([n, word]) => plural(n, word)).join(' et ');
    }

    // After a login, decides whose data this phone holds. ask = { name(), attach(contents, name) }
    async function claim(ask) {
        const user = await Cloud.currentUser();
        const owner = Store.get(Sync.OWNER_KEY);
        if (owner && owner.id !== user.id) { await Cloud.signOut(); return 'other'; }
        let name = await Cloud.getName();
        if (!name) {
            name = [...String(await ask.name() || '').trim()].slice(0, 40).join('');
            if (!name) { await Cloud.signOut(); return 'refused'; }
            await Cloud.setName(name);
        }
        if (!owner) {
            const here = contents();
            if (here && !await ask.attach(here, name)) { await Cloud.signOut(); return 'refused'; }
            Store.adopt(); // even with nothing visible: what was deleted before must not delete anything in the account
        }
        await Store.set(Sync.OWNER_KEY, { id: user.id, email: user.email, name });
        return 'ready';
    }

    // ask = { leave(), keep() }
    async function leave(ask) {
        if (Store.get(CURRENT_KEY)) return 'session';
        if (!await ask.leave()) return 'cancelled';
        // the app stays usable while we wait: empty the phone only if it still holds exactly what was sent
        const held = () => JSON.stringify(Store.listDocs());
        let sent, before;
        do {
            before = held();
            sent = (await Sync.request()).state === 'ok';
        } while (sent && held() !== before);
        if (!sent && !await ask.keep()) return 'cancelled';
        await Cloud.signOut();
        if (!sent || held() !== before || Store.get(CURRENT_KEY)) return 'kept';
        await Store.wipe();
        await Store.remove(Sync.OWNER_KEY);
        return 'done';
    }

    function statusText(s) {
        if (s.state === 'ok') return `✓ À jour, ${new Date(s.time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
        if (s.state === 'pending') return `${plural(s.count, 'élément')} en attente`;
        if (s.state === 'offline') return navigator.onLine ? 'Serveur injoignable' : 'Hors ligne';
        return s.state === 'reconnect' ? 'Reconnexion nécessaire' : '';
    }

    function question(contents, name) {
        const plain = name.normalize('NFD'); // É starts with a vowel too
        const them = /^1 \S+$/.test(contents) ? "L'ajouter" : 'Les ajouter';
        return `Ce téléphone contient ${contents}. ${them} au compte ${/^([aeiou]|y[^aeiou])/i.test(plain) ? "d'" : 'de '}${name} ?`;
    }

    // ---- Settings section ----
    const el = id => document.getElementById(id);
    let status = { state: 'off' }, claiming = null;

    function init() {
        if (location.hostname.endsWith('.github.io')) { // old address, shared with other sites: no password there
            el('moved').hidden = false;
            el('moved-export').addEventListener('click', () => el('export-data-btn').click());
            return;
        }
        el('account').hidden = false;
        Sync.onStatus(s => { status = s; render(); });
        el('login-form').addEventListener('submit', e => submit(e, login));
        el('password-form').addEventListener('submit', e => submit(e, changePassword));
        el('sync-btn').addEventListener('click', e => busy(e.currentTarget, sync));
        el('sign-out-btn').addEventListener('click', e => busy(e.currentTarget, signOut));
        window.addEventListener('online', sync);
        // login or sign-out in another tab: this one still holds the data and the owner of before
        window.addEventListener('storage', e => { if (e.key === Sync.OWNER_KEY) location.reload(); });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
        Store.onEdit(sync);
        render();
        sync();
    }

    function render() {
        const owner = Store.get(Sync.OWNER_KEY);
        const connected = !!owner && Cloud.hasLogin() && status.state !== 'reconnect';
        el('login-form').hidden = connected;
        el('login-note').hidden = !owner;
        el('account-card').hidden = el('follow').hidden = !connected;
        if (!owner) return;
        el('account-who').textContent = `${owner.name} · ${owner.email}`;
        if (!el('login-email').value) el('login-email').value = owner.email;
        el('sync-status').textContent = statusText(status) || 'Synchronisation…';
    }

    function submit(e, work) {
        e.preventDefault();
        busy(e.target.querySelector('[type=submit]'), work);
    }

    // A button stays inactive while its request runs
    async function busy(button, work) {
        button.disabled = true;
        try {
            await work();
        } catch (e) {
            if (!e.code) console.error('[Account]', e);
            window.showToast('Connexion impossible. Vérifie le réseau et réessaie.', 'error');
        } finally {
            button.disabled = false;
        }
    }

    // Every trigger comes here: start-up, network, return to the app, edit, button
    async function sync() {
        if (Cloud.hasLogin() && !Store.get(Sync.OWNER_KEY)) {
            try { await attach(); } catch { return; } // no answer from the server: asked again next time
        }
        const { state, pulled } = await Sync.request();
        if (pulled) ProgressManager.refresh();
        if (state === 'ok' || state === 'pending') Follow.refresh(); // the server answered
    }

    // After a login, or later if the app was closed before the answer. One question at a time.
    function attach() {
        if (!claiming) claiming = claim({
            name: () => prompt('Ton prénom ? Les personnes avec qui tu partages le verront.'),
            attach: (here, name) => confirm(question(here, name))
        }).finally(() => { claiming = null; status = { state: 'off' }; render(); });
        return claiming;
    }

    async function login() {
        try {
            await Cloud.signIn(el('login-email').value.trim(), el('login-password').value);
        } catch (e) {
            if (e.code !== 'refused') throw e;
            window.showToast('E-mail ou mot de passe incorrect.', 'error');
            return;
        }
        if (await attach() === 'other') window.showToast('Ce téléphone contient les données d\'un autre compte.', 'error');
        el('login-password').value = '';
        sync();
    }

    async function changePassword() {
        try {
            await Cloud.changePassword(el('old-password').value, el('new-password').value);
        } catch (e) {
            if (e.code !== 'refused') throw e;
            window.showToast('Ancien mot de passe incorrect, ou nouveau trop simple.', 'error');
            return;
        }
        el('password-form').reset();
        el('password-edit').open = false;
        window.showToast('Mot de passe changé', 'success');
    }

    async function signOut() {
        const result = await leave({
            leave: () => confirm('Se déconnecter ? Tes séances et pesées seront effacées de ce téléphone. Elles restent dans ton compte.'),
            keep: () => confirm('Tout n\'a pas pu être envoyé. Se déconnecter en gardant les données sur ce téléphone ?')
        });
        if (result === 'session') window.showToast('Termine ou abandonne d\'abord la séance en cours.', 'warning');
        if (result === 'done' || result === 'kept') location.reload();
    }

    return { claim, leave, statusText, question, init, busy };
})();
