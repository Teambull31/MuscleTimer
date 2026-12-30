# Comptes, synchronisation et suivi coach : Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donner à chaque personne un compte qui synchronise ses séances et son poids entre ses appareils, et la laisser les montrer à une coach en lecture seule, sans jamais rendre le réseau ou le compte obligatoires.

**Architecture:** L'appli reste locale d'abord : `Store` garde tout sur le téléphone, sous forme de documents datés. `Sync` compare la liste du téléphone à celle du compte et échange ce qui diffère. `Cloud` est le seul fichier qui parle à Supabase, où la base vérifie les droits. Les écrans s'appuient sur ces trois modules.

**Tech Stack:** JavaScript sans framework, `node --test` (Node 22.13 ou plus), Supabase (Postgres 17, `@supabase/supabase-js` 2.121.0 copié dans `vendor/`), Cloudflare Pages, Capacitor 9.

**Spec:** `docs/superpowers/specs/2026-12-30-comptes-synchro-coach-design.md`, validée le 30/12/2026. Les numéros de section et de critère renvoient à ce document.

**Annexes:** le dossier `docs/superpowers/plans/2026-12-30-comptes-synchro-coach/` contient les tests et le SQL, déjà écrits. Chaque tâche déplace les siens à leur place avec `git mv` ; le dossier est vide à la fin. Ils ont été essayés sur un prototype jetable, absent du dépôt : 46 tests passent, et les 77 défauts introduits exprès dans le code et dans les droits sont tous détectés. Le SQL a tourné sur un Postgres 17 local, avec le vrai client Supabase devant une vraie API PostgREST.

## Actions de la personne propriétaire du projet

| Quand | Quoi | Où |
|---|---|---|
| Fin de la tâche 4 | Ajouter `muscletimer` aux schémas exposés (« Exposed schemas ») | Supabase, réglages de l'API |
| Fin de la tâche 4 | Fermer l'inscription publique. Vaut pour les trois applications du projet : vérifier d'abord que les deux autres n'en ont pas besoin | Supabase, Authentication |
| Fin de la tâche 4 | Activer « Require current password when changing password ». Laisser désactivé « Require reauthentication when changing password », qui passe par l'e-mail | Supabase, Authentication |
| Fin de la tâche 4 | Créer deux comptes d'essai, avec « Auto Confirm User » coché et un mot de passe réservé aux essais | Supabase, Authentication, Users |
| Tâche 10 | Brancher un téléphone Android avec le débogage USB | téléphone |
| Tâche 11 | Créer le projet Pages, puis donner son accord avant l'envoi de la branche, et de nouveau avant la fusion | Cloudflare, puis ici |
| Après la tâche 12 | Créer les vrais comptes, supprimer les deux comptes d'essai. Une adresse déjà connue du projet garde son compte et son mot de passe | Supabase |
| Après la tâche 12 | Sur chaque téléphone : exporter à l'ancienne adresse, importer à la nouvelle | téléphones |

## Global Constraints

- Branche de travail `feat/comptes-synchro`, créée depuis `feat/capacitor-android` à la tâche 1. Commits locaux ; rien n'est poussé ni fusionné sans accord explicite.
- Aucun framework, outil de construction ou CDN. Bibliothèques copiées dans `vendor/`, version exacte dans `devDependencies`.
- Code et commentaires en anglais, comme l'existant. Textes affichés en français, au tutoiement.
- Dépôt public : ni secret, ni nom de personne, ni nom des deux autres applications. Seule la clé « publishable » figure dans l'appli.
- Projet Supabase `pjehjrqlgyozxeatxkjc` : ne toucher qu'au schéma `muscletimer`. Tout le SQL passe par `execute_sql`, jamais par `apply_migration`, qui écrirait dans un historique partagé avec les deux autres applications.
- Le chrono et l'enregistrement d'une séance n'attendent jamais le réseau. Sans compte, tout le reste fonctionne.
- Limites : poids de 20 à 400 kg, une décimale ; document de 64 Ko ; prénom de 1 à 40 caractères ; code de 8 caractères, 24 heures, un seul usage ; 20 presets ; 1 000 lignes par page ; 15 secondes par requête ; 50 documents par envoi.
- Tout texte venu d'un compte s'affiche par `textContent` ou `escapeHtml`, y compris les prénoms.
- Tout nouveau fichier servi est ajouté à `index.html`, à `ASSET_NAMES` et à la commande `build` ; `tests/assets.test.js` le vérifie.
- Ordre des scripts : `vendor/capacitor.js`, `store.js`, `native.js`, `exercises-db.js`, `session.js`, `weights.js`, `progress.js`, `app.js`, `vendor/supabase.js`, `sync.js`, `cloud.js`, `account.js`, `follow.js`, `sw-register.js`.

`app.js` démarre l'appli dans `Store.ready().then(...)`, donc après le chargement de tous les scripts : il peut appeler les modules placés après lui.

## Review Focus

1. **Poids tapé « 82,4 », « 82,45 » ou « 82,4 kg »** : accepté et arrondi à une décimale, pas refusé (tâche 6).
2. **Serveur qui ne répond jamais** (Wi-Fi d'hôtel, projet en pause) : la synchro abandonne après un seul essai et la suivante peut partir (tâche 5).
3. **Appli ouverte dans deux onglets** : une séance enregistrée dans l'un n'est pas effacée par l'autre (tâche 2).
4. **Historique effacé avant d'avoir un compte** : la connexion ne supprime rien dans le compte (tâche 8).
5. **Gros historique sur réseau lent** : chaque paquet reçu est gardé, la synchro suivante reprend après (tâche 3).

## Fichiers

| Fichier | Rôle |
|---|---|
| `store.js` | données du téléphone, sous forme de documents datés |
| `sync.js` | échange entre le téléphone et le compte |
| `cloud.js` | requêtes vers Supabase, erreurs ramenées à trois codes |
| `account.js` | connexion, appartenance des données, déconnexion, état de la synchro |
| `follow.js` | codes et liens de partage |
| `weights.js` | carte de poids |
| `progress.js`, `session.js`, `app.js` | écrans existants, adaptés |
| `sw-register.js`, `service-worker.js`, `_headers`, `404.html`, `.nojekyll` | mise en ligne et hors ligne |
| `supabase/*.sql` | schéma, tests des droits, relevé du projet partagé |
| `tests/*.js` | tests, lancés par `npm test` |

---

### Task 1: Fichiers servis et garde-fous

**Files:**
- Create: `sw-register.js`, `_headers`, `404.html`, `.nojekyll`
- Modify: `service-worker.js` (entier), `index.html:330`, `package.json:5-9`
- Test: `tests/helpers.js`, `tests/assets.test.js`

**Interfaces:**
- Produces: `npm test`. `tests/helpers.js` exporte `load(files, { storage, now, window, ...globals })` → `{ Store, Sync, Cloud, SessionManager, ProgressManager, WeightCard, Account }` (chaque appel est un appareil séparé), `memoryStorage()`, `sqlitePlugin()`, `android(plugin)`, `fakeServer(user)`, `session(date, more)`, `read(file)`.

- [ ] **Step 1: Créer la branche et y enregistrer ces documents.** `git switch -c feat/comptes-synchro`, `git add docs/superpowers`, commit `docs: plan for accounts, sync and coach sharing`. Sans ce commit, `git mv` refuse les annexes.
- [ ] **Step 2: Mettre les tests en place.** `mkdir tests && git mv` de `helpers.js` et `assets.test.js`. Ajouter le script `"test": "node --test \"tests/*.test.js\""`.
- [ ] **Step 3: Lancer `npm test`.** Attendu : 3 échecs, dont `404.html is missing`.
- [ ] **Step 4: Écrire `_headers`**, à l'identique :

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://pjehjrqlgyozxeatxkjc.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
```

- [ ] **Step 5: Écrire les autres fichiers.**
  - `sw-register.js` : l'enregistrement actuel de `index.html:330`, qui charge ce fichier à la place.
  - `404.html` : une phrase et un lien vers `/`, sans script.
  - `.nojekyll` : vide. GitHub Pages ne passe plus les documents du dépôt dans Jekyll, où une accolade double ferait échouer la mise à jour de l'ancienne adresse.
  - `service-worker.js` : `CACHE_NAME = 'muscle-timer-v4.0'` ; `ASSET_NAMES` sans `index.html` et avec `sw-register.js` ; installation avec `new Request(url, { cache: 'reload' })`, pour ne pas mélanger anciens et nouveaux fichiers ; aucune réponse aux requêtes vers un autre domaine ; seules les réponses `ok` sont gardées.
  - `package.json` : `404.html _headers sw-register.js` dans `build`.
- [ ] **Step 6: Lancer `npm test`.** Attendu : les 3 tests passent.
- [ ] **Step 7: Commit** `feat: security headers, 404 page and stricter service worker`

### Task 2: Stockage daté, pesées et import qui complète

**Files:**
- Modify: `store.js`, `session.js:449-460` et `:549`, `app.js:529-588`
- Test: `tests/store.test.js`

**Interfaces:**
- Produces, `Store` : `readSession(raw)` → séance prête à afficher ou `null` ; `getSessions()`, plus récentes d'abord ; `addSession(session)`, `clearSessions()`, `setWeight(day, kg)`, `removeWeight(day)`, `adopt()`, `wipe()` → `Promise` ; `getWeights()` → `[{ day, kg }]`, plus anciennes d'abord ; `isWeight(day, kg)` → booléen ; `importDocs(sessions, weights)` → `{ added, present, unreadable, weights }` ; `listDocs()` → `[{ kind, key, at }]`, suppressions comprises ; `readDoc(kind, key)` → `{ kind, key, at, data }`, `data` à `null` si supprimé ; `applyDocs(docs)` → nombre appliqué ; `onEdit(callback)`. `replaceSessions` disparaît.
- Produces, `SessionManager` : `importPresets(list)` → nombre ajouté ; `escapeHtml(text)`.

- [ ] **Step 1: `git mv` de `store.test.js`.** Les mêmes tests tournent sur `localStorage` et sur un vrai SQLite : survie au redémarrage, règles 1 à 3, 6 et 7 de la section 8, import, rattachement, deux onglets, presets.
- [ ] **Step 2: Lancer `npm test`.** Attendu : ÉCHEC, `store.setWeight is not a function`.
- [ ] **Step 3: Adapter `store.js`.** Ce que les tests ne fixent pas :
  - clés : `muscle-timer-sessions` garde son format, chaque séance gagne `at` ; `muscle-timer-weight/<jour>` contient `{ kg, at }`, ou `{ at }` si supprimée ; `muscle-timer-deleted/<date ISO>` contient `at` ;
  - nouvelle date d'un document : `Math.max(Date.now(), at de la version remplacée + 1)` ;
  - un changement est écrit en une seule opération. Android : un seul `executeSet`, donc une transaction. Web : suppressions d'abord, puis la liste relue dans `localStorage` et complétée, jamais recopiée depuis la mémoire ;
  - une séance illisible est ignorée à l'écran mais reste sur le disque.
- [ ] **Step 4: Ajouter `importPresets` et exposer `escapeHtml`** dans `session.js`.
- [ ] **Step 5: Lancer `npm test`.** Attendu : 16 tests passent.
- [ ] **Step 6: Adapter `app.js`.** Export en version `'3.2'` avec `weights: Store.getWeights()`. Import : `Store.importDocs(data.sessions, data.weights)`, `SessionManager.importPresets(data.presets)`, préférences remplacées et rechargement comme aujourd'hui. Message : « 12 séances ajoutées, 30 déjà présentes », suivi s'il y a lieu de « , 1 illisible », « , 5 pesées ajoutées » et « , 2 presets ajoutés ».
- [ ] **Step 7: Vérifier dans le navigateur** (`npm run build`, puis `python3 -m http.server -d www 8080`). Importer deux fois le même export : le second annonce « 0 séance ajoutée ». Importer un fichier 3.0, sans `id` : ses séances s'affichent.
- [ ] **Step 8: Commit** `feat(store): dated documents, weigh-ins and imports that only add`

### Task 3: Moteur de synchronisation

**Files:**
- Create: `sync.js`
- Modify: `index.html`, `service-worker.js`, `package.json`
- Test: `tests/sync.test.js`

**Interfaces:**
- Consumes: `Store.listDocs`, `readDoc`, `applyDocs`, `flush`, `get` ; `Cloud.currentUser()` → `{ id, email }`, `Cloud.list(userId)` → `[{ kind, key, at }]`, `Cloud.push(userId, docs)` → documents refusés, `Cloud.fetch(userId, wanted)` → documents. Leurs erreurs portent un `code` : `'offline'`, `'reconnect'` ou `'refused'`.
- Produces: `Sync.OWNER_KEY` (`'muscle-timer-owner'`, valeur `{ id, email, name }`) ; `Sync.request()` → état d'une synchro commencée après l'appel, sans jamais échouer ; `Sync.onStatus(callback)`. État : `{ state, count, pulled, time }`, avec `state` parmi `'off'`, `'ok'`, `'pending'`, `'offline'`, `'reconnect'`.

- [ ] **Step 1: `git mv` de `sync.test.js`.** Il fait tourner le vrai code sur plusieurs téléphones simulés, dont 2 000 histoires tirées au hasard à trois appareils, avec coupures et horloges décalées de 24 heures.
- [ ] **Step 2: Lancer `npm test`.** Attendu : ÉCHEC, `sync.js` introuvable.
- [ ] **Step 3: Écrire `sync.js`.** Une synchro : lire le propriétaire (absent : `'off'`) ; vérifier que `currentUser()` est bien lui, sinon `'reconnect'` ; comparer les deux listes ; envoyer puis recevoir par paquets de 50. Avant chaque envoi et après chaque réception, s'arrêter si le propriétaire a changé. Appliquer chaque paquet dès son arrivée. Un appel pendant une synchro partage la suivante avec les autres appels en attente.
- [ ] **Step 4: Lancer `npm test`.** Attendu : 24 tests passent.
- [ ] **Step 5: Commit** `feat(sync): offline-first sync engine`

### Task 4: Base de données et droits

Première écriture sur le projet partagé. Elle ne crée que le schéma `muscletimer`.

**Files:**
- Create: `supabase/muscletimer.sql`, `supabase/muscletimer_rights.sql`, `supabase/project_snapshot.sql`

**Interfaces:**
- Produces: tables `documents`, `profiles`, `links`, `codes` (section 7) ; `create_code()` → texte de 8 caractères ; `accept_code(code)` → rien, erreur `22023` si le code est refusé.

- [ ] **Step 1: `mkdir supabase && git mv` des trois fichiers.**
- [ ] **Step 2: Relevé avant.** Exécuter `project_snapshot.sql` et garder le résultat hors du dépôt.
- [ ] **Step 3: Essai sans le schéma.** `begin;` + `muscletimer_rights.sql` + `rollback;`. Attendu : ÉCHEC, `relation "muscletimer.profiles" does not exist`.
- [ ] **Step 4: Essai à blanc.** `begin;` + `muscletimer.sql` + `muscletimer_rights.sql` + `rollback; select 'ok';`. Attendu : `ok`. Puis `select count(*) from pg_namespace where nspname = 'muscletimer'`. Attendu : 0.
- [ ] **Step 5: Créer le schéma** avec `muscletimer.sql`, puis relancer les droits seuls dans une transaction annulée. Attendu : `ok`.
- [ ] **Step 6: Relevé après.** Attendu : identique au premier, ligne par ligne (critère 16).
- [ ] **Step 7: Conseils de sécurité de Supabase** (`get_advisors`). Attendu pour `muscletimer`, et voulu : les deux fonctions `security definer`, seules entrées pour créer un lien, et `codes` sans règle d'accès.
- [ ] **Step 8: Commit** `feat(db): muscletimer schema with rights tests`
- [ ] **Step 9: Demander les quatre actions manuelles du tableau.** Les tâches 5 à 7 peuvent avancer sans elles. Une fois faites, demander `/rest/v1/documents` sans connexion, avec l'en-tête `Accept-Profile: muscletimer`. Attendu : statut 401 et code `42501`. `PGRST106` veut dire que le schéma n'est pas encore exposé. Refaire le relevé et expliquer toute différence.

### Task 5: Couche réseau

**Files:**
- Create: `cloud.js`, `vendor/supabase.js`, `vendor/supabase.LICENSE`
- Modify: `package.json`, `package-lock.json`, `index.html`, `service-worker.js`
- Test: `tests/cloud.test.js`

**Interfaces:**
- Consumes: `Store.readSession`, `Store.isWeight`, les tables et fonctions de la tâche 4.
- Produces: les quatre fonctions lues par `Sync`, et `hasLogin()` → booléen ; `signIn(email, password)` → `{ id, email }` ; `signOut()` ; `changePassword(current, next)` ; `getName()` → texte ou `null` ; `setName(name)` ; `people()` → `{ following, followers }`, deux listes de `{ id, name }` ; `readPerson(id)` → `{ sessions, weights }`, ou `null` si le partage est arrêté ; `createCode()` ; `acceptCode(code)` ; `stopLink(coachId, athleteId)`.

- [ ] **Step 1: Copier la bibliothèque.** `npm install --save-dev --save-exact @supabase/supabase-js@2.121.0`, puis copier `dist/umd/supabase.js` et `LICENSE` dans `vendor/`.
- [ ] **Step 2: `git mv` de `cloud.test.js`.** Il place le vrai client devant un faux réseau, où une seconde dure 10 ms.
- [ ] **Step 3: Lancer `npm test`.** Attendu : ÉCHEC, `cloud.js` introuvable.
- [ ] **Step 4: Écrire `cloud.js`.** Le client est créé au premier appel, pas au chargement du fichier. L'adresse est celle du projet, la clé est la clé « publishable » nommée `default` (`get_publishable_keys`). Options :

```js
auth: { storage: localStorage, storageKey: 'muscle-timer-login', detectSessionInUrl: false },
db: { schema: 'muscletimer', timeout: 15000 }, // without it a silent server is asked four times
global: { fetch: (url, options) => fetch(url, { ...options, signal: options && options.signal || AbortSignal.timeout(15000) }) }
```

  Ce que les tests ne fixent pas :
  - `currentUser()` : `'offline'` tout de suite si `navigator.onLine` est faux. Sans session, `'offline'` si la connexion est encore enregistrée, sinon `'reconnect'` ;
  - `readPerson(id)` lit les documents d'abord et le lien ensuite : si le partage s'arrête entre les deux, la réponse est `null` et non une liste vide ;
  - `createCode()` : `rpc('create_code')`. `changePassword` : `auth.updateUser({ password: next, current_password: current })`.
- [ ] **Step 5: Lancer `npm test`.** Attendu : 32 tests passent.
- [ ] **Step 6: Commit** `feat(cloud): supabase client with timeouts and plain error codes`

### Task 6: Carte de poids

**Files:**
- Create: `weights.js`
- Modify: `index.html:278`, `style.css`, `progress.js:27-31`, `app.js:603`, `service-worker.js`, `package.json`
- Test: `tests/weights.test.js`

**Interfaces:**
- Consumes: `Store.getWeights`, `setWeight`, `removeWeight`.
- Produces: `WeightCard.parseKg(text)` → nombre ou `null` ; `dayOf(date)` → `'AAAA-MM-JJ'` local ; `summary(weights, today)` → `{ value, diff }`, textes ; `init()` ; `render(weights, editable)`.

- [ ] **Step 1: `git mv` de `weights.test.js`** : saisies réelles, jour local à 0 h 30, écart sur 30 jours.
- [ ] **Step 2: Lancer `npm test`.** Attendu : ÉCHEC, `weights.js` introuvable.
- [ ] **Step 3: Écrire `parseKg`, `dayOf` et `summary`**, puis relancer `npm test`. Attendu : 35 tests passent.
- [ ] **Step 4: Écrire la carte**, sous le titre de l'onglet Progression, dans le style `.weekly-card` :
  - valeur, écart, courbe à partir de deux pesées, bouton « Ajouter une pesée » ;
  - formulaire replié : jour (`type="date"`, aujourd'hui par défaut et au plus tard), poids (`type="text"`, `inputmode="decimal"`), « Enregistrer », et « Supprimer » si ce jour a déjà une pesée. Changer de jour reprend la valeur existante ;
  - refus : « Poids entre 20 et 400 kg, par exemple 82,4 » ou « Choisis un jour jusqu'à aujourd'hui » ;
  - courbe Chart.js sur un axe linéaire (numéro du jour), pour que les écarts entre pesées soient à l'échelle, avec des repères `JJ/MM` ;
  - `style.css` gagne `[hidden] { display: none !important }`. Sans elle, une règle `display` existante l'emporte sur l'attribut `hidden`, dont se servent aussi les tâches 7 à 9 ;
  - `render(weights, false)` retire le bouton et le formulaire. `onTabActivated` appelle `WeightCard.render(Store.getWeights(), true)`.
- [ ] **Step 5: Vérifier dans le navigateur** : ajouter, remplacer le même jour, supprimer, recharger.
- [ ] **Step 6: Commit** `feat(progress): weight card`

### Task 7: Progression : affichage sûr et choix de la personne

**Files:**
- Modify: `progress.js`, `index.html:278`, `style.css`
- Test: `tests/progress.test.js`

**Interfaces:**
- Consumes: `SessionManager.escapeHtml`, `Cloud.readPerson`, `WeightCard.render`, `Sync.OWNER_KEY`.
- Produces: `ProgressManager.historyHtml(sessions)` et `weeklyHtml(sessions, now)` → HTML, vide si aucune séance dans les sept jours ; `setPeople(people, reload)`, avec `people` : `[{ id, name }]` et `reload` : fonction qui relit cette liste.

- [ ] **Step 1: `git mv` de `progress.test.js`** : du HTML placé dans chaque champ d'une séance doit s'afficher comme du texte (critère 11).
- [ ] **Step 2: Lancer `npm test`.** Attendu : 2 échecs, `historyHtml is not a function` et `weeklyHtml is not a function`.
- [ ] **Step 3: Extraire les deux fonctions** de `renderHistory` et `renderWeeklyStats` : tout texte par `escapeHtml`, tout nombre par `Number(x) || 0`. Relancer `npm test`. Attendu : 37 tests passent.
- [ ] **Step 4: Ajouter le choix de la personne.**
  - Boutons `.pos-btn` : « Moi », puis une personne par bouton. Cachés si la liste est vide. Si la personne affichée quitte la liste, retour à « Moi ».
  - Les cinq lectures de `SessionManager.getSessions()` passent par une seule fonction, qui rend les séances de la personne affichée. Ses données restent en mémoire seulement.
  - Choisir une personne, ou rouvrir l'onglet sur elle, vide l'écran, affiche « Chargement… » et appelle `Cloud.readPerson(id)`. Une réponse arrivée après un autre choix est ignorée.

| Réponse | Écran |
|---|---|
| données | ses séances et son poids, sans « Ajouter une pesée » ni « Effacer l'historique » |
| `null` | « Alex ne partage plus ses progrès », retour à « Moi », puis `reload()` |
| `'offline'` | « Pas de réseau : les données de la personne suivie se lisent en ligne. » et rien d'autre |
| `'reconnect'` | « Reconnecte-toi dans les réglages pour voir cette personne. » |

- [ ] **Step 5: Compléter la confirmation d'effacement** quand le téléphone a un propriétaire : « La suppression vaut pour tous tes appareils et pour les personnes qui te suivent. »
- [ ] **Step 6: Vérifier dans le navigateur** avec `ProgressManager.setPeople([{ id: 'x', name: '<b>Alex</b>' }], () => {})` : le bouton montre le texte tel quel, l'écran annonce qu'il faut se reconnecter, « Moi » ramène mes séances.
- [ ] **Step 7: Commit** `feat(progress): safe rendering and person selector`

### Task 8: Compte

**Files:**
- Create: `account.js`
- Modify: `index.html:27`, `style.css:1491`, `app.js:604`, `service-worker.js`, `package.json`
- Test: `tests/account.test.js`

**Interfaces:**
- Consumes: `Cloud`, `Sync`, `Store`, `ProgressManager.onTabActivated`.
- Produces: `Account.claim({ name(), attach(contents, name) })` → `'ready'`, `'refused'` ou `'other'` ; `Account.leave({ leave(), keep() })` → `'session'`, `'cancelled'`, `'kept'` ou `'done'` ; `Account.statusText(status)` ; `Account.init()`. Les questions passées en argument peuvent répondre par une `Promise`.

- [ ] **Step 1: `git mv` de `account.test.js`** : toutes les règles de la section 9 sur la première connexion, l'autre compte et la déconnexion, avec les vrais `Store` et `Sync`.
- [ ] **Step 2: Lancer `npm test`.** Attendu : ÉCHEC, `account.js` introuvable.
- [ ] **Step 3: Écrire `claim`, `leave` et `statusText`.** `claim` appelle `Store.adopt()` même si le téléphone paraît vide, car il peut contenir d'anciennes suppressions, et écrit le propriétaire en dernier. Relancer `npm test`. Attendu : 46 tests passent.
- [ ] **Step 4: Écrire la section « Compte »**, première des réglages (maquette section 6) :
  - cachée au départ, et toujours cachée sur `*.github.io` ;
  - propriétaire et connexion présents : prénom, adresse, état, trois boutons. Sinon : formulaire de connexion, avec l'adresse déjà remplie et « Reconnexion nécessaire. Tes données restent sur ce téléphone. » s'il y a un propriétaire ;
  - mot de passe : ancien et nouveau, 8 caractères au moins ;
  - un bouton est inactif tant que sa demande tourne. Après `'done'` ou `'kept'`, la page se recharge ;
  - panneau des réglages : `max-height: 85vh` et défilement.
- [ ] **Step 5: Déclencher les synchros** au démarrage, à l'événement `online`, au retour au premier plan, par `Store.onEdit` et par le bouton. Une connexion sans propriétaire repose la question de `claim`, une seule fois à la fois. Si `pulled` n'est pas nul, redessiner la progression.
- [ ] **Step 6: Placer les textes** :

| Moment | Texte |
|---|---|
| prénom | « Ton prénom ? Les personnes avec qui tu partages le verront. » |
| rattachement | « Ce téléphone contient 42 séances. Les ajouter au compte de Sam ? » (« d'Alex » devant une voyelle) |
| connexion refusée | « E-mail ou mot de passe incorrect. » |
| serveur injoignable | « Connexion impossible. Vérifie le réseau et réessaie. » |
| autre compte | « Ce téléphone contient les données d'un autre compte. » |
| déconnexion | « Se déconnecter ? Tes séances et pesées seront effacées de ce téléphone. Elles restent dans ton compte. » |
| envoi incomplet | « Tout n'a pas pu être envoyé. Se déconnecter en gardant les données sur ce téléphone ? » |
| séance en cours | « Termine ou abandonne d'abord la séance en cours. » |
| mot de passe refusé | « Ancien mot de passe incorrect, ou nouveau trop simple. » |

- [ ] **Step 7: Vérifier dans le navigateur** avec un compte d'essai : première connexion avec un historique, refus, acceptation, seconde fenêtre privée qui reçoit tout, mode hors ligne, déconnexion.
- [ ] **Step 8: Commit** `feat(account): login, ownership, sign-out and sync status`

### Task 9: Suivi

**Files:**
- Create: `follow.js`
- Modify: `index.html` (après « Compte »), `account.js`, `app.js:604`, `service-worker.js`, `package.json`

**Interfaces:**
- Consumes: `Cloud.people`, `createCode`, `acceptCode`, `stopLink` ; `ProgressManager.setPeople`.
- Produces: `Follow.init()`, `Follow.refresh()` → `Promise`, appelée après chaque synchro à l'état `'ok'`.

Pas de nouveau test automatique : ce fichier n'affiche que des fonctions déjà testées aux tâches 4 et 5.

- [ ] **Step 1: Écrire la section « Suivi »** (maquettes section 6), visible seulement avec une connexion :
  - « Suivre quelqu'un » affiche le code sous la forme `K7QM-2XPA`, « Valable 24 heures, une seule fois », « Copier » et « Envoyer » (`navigator.share`, ou le plugin `Share` dans l'APK ; bouton absent si aucun n'existe) ;
  - « Partager mes progrès » : champ du code, texte d'accord de la section 6 à l'identique, « Partager », « Annuler ». Refus : « Code inconnu, expiré ou déjà utilisé. » ;
  - « Arrêter », après confirmation, dans les deux sens ;
  - après chaque changement : `refresh()`, qui met aussi à jour `ProgressManager.setPeople(following, Follow.refresh)`. En cas d'erreur, l'affichage précédent reste.
- [ ] **Step 2: Vérifier avec les deux comptes d'essai**, dans deux profils de navigateur : créer un code, l'accepter, voir les séances et le poids, arrêter le partage pendant que la coach regarde, constater l'annonce et le retour à « Moi ». Le `localStorage` de la coach ne contient alors aucune séance ni pesée de la personne suivie (critère 8).
- [ ] **Step 3: Vérifier le critère 11** : importer dans le compte suivi une séance dont le nom d'exercice, les notes et les totaux contiennent `<img src=x onerror=alert(1)>`. La coach voit du texte.
- [ ] **Step 4: Lancer `npm test`, puis commit** `feat(follow): sharing codes and links`

### Task 10: APK

**Files:**
- Modify: `android/app/src/main/AndroidManifest.xml:49`, `android/app/build.gradle:16-17`, `package.json:3`

- [ ] **Step 1: Ajouter la permission** `android.permission.ACCESS_NETWORK_STATE`. D'après le code de Chromium, la page n'est sinon pas prévenue du retour du réseau ; l'étape 3 le confirme. Passer à `versionCode 2`, `versionName "4.0"`, et `package.json` à `4.0.0`.
- [ ] **Step 2: Lancer `npm run apk`.** Attendu : `BUILD SUCCESSFUL`.
- [ ] **Step 3: Vérifier sur le téléphone** (critères 2, 3 et 14) : les séances déjà présentes sont toujours là ; connexion ; séance terminée en mode avion, puis envoyée seule au retour du réseau, sans toucher à l'appli ; chrono de repos écran éteint ; envoi d'un code.
- [ ] **Step 4: Commit** `feat(android): network state permission, version 4.0`

### Task 11: Mise en ligne

Cloudflare conseille désormais Workers pour les nouveaux projets, et propose toujours Pages. Pages est gardé, comme prévu dans la conception.

**Files:**
- Modify: `index.html`, `account.js`, `README.md`

- [ ] **Step 1: Attendre la création du projet Pages** : dépôt relié, branche de production `main`, commande `npm run build`, dossier `www`. Le premier essai sur `main` échoue, car `package.json` n'y est pas encore : c'est attendu.
- [ ] **Step 2: Écrire l'annonce de l'ancienne adresse**, en haut de l'appli, sur `*.github.io` seulement : « MuscleTimer a changé d'adresse », un bouton qui lance l'export existant, et le lien vers la nouvelle adresse.
- [ ] **Step 3: Compléter `README.md`** : `npm test`, `npm run build`, hébergement, rôle de `supabase/`, obligation de changer `CACHE_NAME` à chaque mise en ligne, et mot de passe oublié (section 9) : `auth.admin.updateUserById(id, { password })`, lancé avec la clé secrète lue dans une variable d'environnement, jamais écrite dans un fichier.
- [ ] **Step 4: Commit** `feat: move to the new address`
- [ ] **Step 5: Avec l'accord explicite, pousser la branche.** Sur l'adresse d'essai : `curl -I` montre la CSP, un fichier absent répond 404, la connexion et l'usage hors ligne fonctionnent, et la console ne signale aucun refus.
- [ ] **Step 6: Ouvrir la demande de fusion vers `main`.** Avec un nouvel accord explicite, fusionner, puis vérifier les deux adresses. À l'ancienne : historique présent, export possible, connexion absente (critère 15).

### Task 12: Recette

- [ ] **Step 1: Passer les 16 critères** à la nouvelle adresse et noter chaque résultat.

| Critères | Preuve automatique | À la main |
|---|---|---|
| 1, 12 | `account`, `sync`, `cloud` | téléphone vide ; connexion révoquée depuis Supabase |
| 2, 3, 14 | | tâche 10, puis PWA en mode avion avec `expires_at` dépassé |
| 4, 5, 6 | `store`, `sync` | même export importé sur deux appareils |
| 7, 8, 9, 10 | `cloud`, droits SQL | tâche 9 |
| 11 | `progress` | tâche 9 |
| 13 | `store` | chrono, séance, export et import sans compte |
| 15 | | tâche 11 |
| 16 | | relevé final comparé à celui de la tâche 4 |

- [ ] **Step 2: Faire essayer la réinitialisation d'un mot de passe** du `README.md` sur un compte d'essai, par la personne qui détient la clé secrète.
- [ ] **Step 3: Rappeler les dernières actions manuelles** du tableau du début, dont la suppression des comptes d'essai, qui efface aussi leurs lignes dans les trois applications.
