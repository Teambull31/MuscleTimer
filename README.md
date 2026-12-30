# MuscleTimer

Chronomètre de repos et suivi de musculation : PWA et application Android. Tout marche sans réseau et sans compte. Un compte, facultatif, synchronise les séances et les pesées entre appareils, et permet de les montrer à une autre personne.

## Développer

| Commande | Effet |
|---|---|
| `npm test` | lance les tests (Node 22.13 ou plus) |
| `npm run build` | copie les fichiers servis dans `www/` |
| `npm run apk` | construit l'APK (Node 24 ou plus, et `JAVA_HOME` sur un JDK 21 complet, par exemple le dossier `jbr` d'Android Studio) |

Aucun framework. Les bibliothèques sont copiées dans `vendor/`, avec leur version exacte dans `package.json`.

Un nouveau fichier servi s'ajoute à `index.html`, à `ASSET_NAMES` dans `service-worker.js` et à la commande `build`. `npm test` le vérifie.

## Mettre en ligne

Cloudflare (Workers) suit ce dépôt : branche de production `main`, construction `npm run build`, mise en ligne `npx wrangler deploy`. Les autres branches donnent une adresse d'essai (`npx wrangler preview`). `wrangler.jsonc` désigne le dossier `www`, où le fichier `_headers` porte la politique de sécurité (CSP).

**À chaque mise en ligne, changer `CACHE_NAME` dans `service-worker.js`.** Sinon les téléphones gardent l'ancienne version.

L'ancienne adresse, sur `github.io`, reste ouverte tant que tout le monde n'a pas déménagé, car elle contient l'historique. La connexion y est masquée : ce domaine est partagé avec d'autres sites.

## Base de données

Le dossier `supabase/` décrit le schéma `muscletimer` :

| Fichier | Rôle |
|---|---|
| `muscletimer.sql` | crée les tables, les droits et les fonctions |
| `muscletimer_rights.sql` | vérifie les droits, entre `begin` et `rollback` |
| `project_snapshot.sql` | relevé du reste du projet, à comparer avant et après une modification |

Le projet Supabase est partagé avec deux autres applications. Ne toucher qu'au schéma `muscletimer`, et ne pas passer par les migrations : leur historique est commun.

### Créer un compte

L'inscription publique est fermée. Dans Supabase : Authentication, Users, « Add user », avec « Auto Confirm User » coché. Sans cette case, l'appli répond « E-mail ou mot de passe incorrect ». La personne change ensuite son mot de passe dans les réglages de l'appli.

Avant de supprimer un compte, s'en déconnecter sur chacun de ses téléphones : un téléphone rattaché à un compte supprimé refuse tous les autres. S'il est trop tard : exporter, effacer les données du site ou de l'appli, puis importer.

### Mot de passe oublié

La personne qui détient la clé secrète du projet en définit un autre, depuis le dossier du dépôt. La clé n'est jamais écrite dans un fichier. L'identifiant est celui de la liste des utilisateurs de Supabase.

```bash
read -rsp 'Clé secrète : ' KEY; echo; read -rp 'Identifiant : ' ID; read -rsp 'Nouveau mot de passe : ' PASSWORD; echo
KEY="$KEY" ID="$ID" PASSWORD="$PASSWORD" node -e '
const { KEY, ID, PASSWORD } = process.env;
require("@supabase/supabase-js")
  .createClient("https://pjehjrqlgyozxeatxkjc.supabase.co", KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  .auth.admin.updateUserById(ID, { password: PASSWORD })
  .then(({ error }) => console.log(error ? error.message : "Mot de passe changé"));
'; unset KEY PASSWORD
```
