/* ========================================
   MUSCLE TIMER — Follow
   Links between two accounts: a code given by the person who follows,
   accepted by the person who shares. Either of them can stop at any time.
   ======================================== */

const Follow = (function () {
    'use strict';

    const el = id => document.getElementById(id);
    const shareSheet = Store.isNative() ? Capacitor.registerPlugin('Share') : navigator.share ? navigator : null;
    let following = null, calls = 0; // null until the first answer

    function init() {
        el('send-code').hidden = !shareSheet;
        el('follow-btn').addEventListener('click', e => Account.busy(e.currentTarget, newCode));
        el('copy-code').addEventListener('click', copyCode);
        el('send-code').addEventListener('click', sendCode);
        el('share-form').addEventListener('submit', e => {
            e.preventDefault();
            Account.busy(e.target.querySelector('[type=submit]'), share);
        });
        el('share-cancel').addEventListener('click', closeShare);
    }

    // ---- The two lists ----
    // Without an answer from the server, the previous display stays.
    async function refresh() {
        const call = ++calls;
        let people;
        try { people = await Cloud.people(); } catch { return; }
        if (call !== calls) return; // a newer answer is coming
        if (following && people.following.length > following.length) el('code-box').hidden = true; // the code has been used
        following = people.following;
        list(el('following'), following, stopFollowing);
        list(el('followers'), people.followers, stopSharing);
        ProgressManager.setPeople(following, refresh);
    }

    function list(box, people, stop) {
        box.replaceChildren(...people.map(person => {
            const line = document.createElement('div'), name = document.createElement('strong'), btn = document.createElement('button');
            line.className = 'account-line';
            name.textContent = person.name;
            btn.className = 'remove-bg-btn visible';
            btn.textContent = 'Arrêter';
            btn.setAttribute('aria-label', `Arrêter avec ${person.name}`);
            btn.addEventListener('click', () => Account.busy(btn, () => stop(person)));
            line.append(name, btn);
            return line;
        }));
        if (!people.length) box.textContent = 'personne';
    }

    async function stopFollowing(person) {
        if (!confirm(`Ne plus suivre ${person.name} ? Il faudra un nouveau code pour recommencer.`)) return;
        await Cloud.stopLink((await Cloud.currentUser()).id, person.id);
        await refresh();
    }

    async function stopSharing(person) {
        if (!confirm(`Arrêter le partage ? ${person.name} ne verra plus tes séances ni ton poids.`)) return;
        await Cloud.stopLink(person.id, (await Cloud.currentUser()).id);
        await refresh();
    }

    // ---- Follow someone: give a code ----
    async function newCode() {
        const code = await Cloud.createCode();
        el('code').textContent = `${code.slice(0, 4)}-${code.slice(4)}`;
        el('code-box').hidden = false;
    }

    async function copyCode() {
        try {
            await navigator.clipboard.writeText(el('code').textContent);
            window.showToast('Code copié', 'success');
        } catch {
            window.showToast('Copie impossible : appuie longuement sur le code.', 'warning');
        }
    }

    function sendCode() {
        shareSheet.share({
            text: `Mon code MuscleTimer : ${el('code').textContent}\nDans l'appli : Réglages, puis « Partager mes progrès ». Il est valable 24 heures.`
        }).catch(() => { }); // closing the share sheet is not an error, and the code stays on screen
    }

    // ---- Share my progress: accept a code ----
    async function share() {
        try {
            await Cloud.acceptCode(el('share-code').value);
        } catch (e) {
            if (e.code !== 'refused') throw e;
            window.showToast('Code inconnu, expiré ou déjà utilisé.', 'error');
            return;
        }
        closeShare();
        window.showToast('Partage activé', 'success');
        await refresh();
    }

    function closeShare() {
        el('share-form').reset();
        el('share-edit').open = false;
    }

    return { init, refresh };
})();
