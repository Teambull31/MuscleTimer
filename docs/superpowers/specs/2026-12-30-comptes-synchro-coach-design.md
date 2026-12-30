# Étape 1 : comptes, synchronisation et suivi coach

30 décembre 2026. Statut : **validé le 30 décembre 2026**.

## 1. En bref

Chaque personne a un compte et retrouve ses séances sur tous ses appareils. Elle peut laisser une coach voir ses séances et son poids, et arrêter quand elle veut. L'appli continue de marcher sans réseau et sans compte. La PWA quitte GitHub Pages pour Cloudflare Pages.

C'est la première de trois étapes. Suivent les exercices manquants avec les programmes par objectif (étape 2), puis les adaptations à la morphologie (étape 3).

## 2. Pourquoi

Une coach veut suivre les progrès d'une personne coachée, chacune sur son téléphone. Aujourd'hui, les données ne quittent pas l'appareil : rien ne se partage, et un téléphone perdu emporte l'historique. L'appli pourra être vendue plus tard, donc les choix de cette étape ne doivent pas l'empêcher.

L'étape est ratée si :

- une séance disparaît ou apparaît en double ;
- quelqu'un voit les données d'une autre personne sans son accord ;
- le chrono ou l'enregistrement d'une séance attend le réseau ;
- un compte devient obligatoire.

## 3. Périmètre

**Dans l'étape :** comptes, synchronisation des séances et du poids, lien coach / personne coachée, saisie du poids, import qui complète au lieu de remplacer, nouvel hébergement.

**Hors étape :**

- nouveaux exercices, cardio, programmes, morphologie (étapes 2 et 3) ;
- synchronisation des presets : ils restent sur le téléphone et dans l'export, car l'étape 2 les remplacera par les programmes ;
- objectif de poids, IMC, photos, mensurations ;
- messages, commentaires ou notifications entre coach et personne coachée ;
- inscription publique, mot de passe oublié par e-mail, paiement ;
- export au format Strong pour un repli vers openGym : l'export JSON contient déjà tout ce qu'il faudra pour l'écrire le jour venu ;
- icône d'écran d'accueil propre sur iPhone (l'icône actuelle est un SVG).

## 4. Contraintes

- JavaScript sans framework ni outil de construction. Les bibliothèques sont des fichiers copiés dans `vendor/`, jamais chargés depuis un CDN.
- Même code pour la PWA et l'APK. `Store` écrit dans `localStorage` sur le web et dans SQLite sur Android.
- Point de départ : la branche `feat/capacitor-android`. `store.js` n'existe pas sur `main`, qui sert la PWA en ligne.
- Le dépôt est public : aucun secret, aucune donnée personnelle. La clé « publishable » de Supabase est faite pour être publique ; la clé secrète ne sert jamais dans l'appli.
- Offres gratuites de Supabase et de Cloudflare.
- Le projet Supabase (`pjehjrqlgyozxeatxkjc`) est partagé avec deux autres applications. MuscleTimer ne crée que son propre schéma et ne modifie rien d'autre.
- Ce projet est hébergé à Zurich. La Suisse n'est pas dans l'UE, mais la Commission européenne juge sa protection des données adéquate ([liste officielle](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en)). La région d'un projet ne peut pas être changée.
- Aucun code ni texte d'openGym (licence AGPL-3.0), aucun média sans licence.

## 5. Approches étudiées

**Application**

| Approche | Ce qu'elle apporte | Ce qu'elle coûte |
|---|---|---|
| A. Installer openGym | complet tout de suite | licence AGPL-3.0 contraignante pour vendre, serveur à gérer, abandon du code actuel |
| **B. MuscleTimer + base hébergée (choisie)** | le code nous appartient, le chrono et l'APK restent | tout le suivi coach est à écrire |

B a été choisie parce qu'une vente est envisagée. A reste un repli possible.

**Base et connexion**

| Approche | Ce qu'elle apporte | Ce qu'elle coûte |
|---|---|---|
| **Supabase (choisie)** | même connexion pour PWA, iPhone et APK | mise en pause après une semaine calme, relance à la main |
| Neon | pas de pause hebdomadaire | connexion par cookies, bloquée par Safari entre deux domaines sauf serveur relais ; extension communautaire pour l'APK |

**Synchronisation**

| Approche | Ce qu'elle apporte | Ce qu'elle coûte |
|---|---|---|
| Tout lire et écrire en ligne | le moins de code | inutilisable sans réseau : écartée |
| Bibliothèque de synchronisation | gère les cas complexes | une grosse dépendance pour deux types de données |
| **Comparer deux listes (proposée)** | peu de code, reprend seule après une coupure | nos règles à tester nous-mêmes (section 8) |

**Emplacement dans Supabase**

| Approche | Ce qu'elle apporte | Ce qu'elle coûte |
|---|---|---|
| Tables dans `public` | aucun réglage | mélange avec les autres applis ; dans ce projet, les droits d'une nouvelle table de `public` sont accordés à tout le monde par défaut |
| **Schéma `muscletimer` (proposé)** | fermé par défaut, facile à déplacer vers un projet dédié | un réglage manuel |

## 6. Parcours et écrans

Décidé avec la coach : un compte par personne (e-mail et mot de passe), un lien créé par un code, un partage que la personne coachée peut arrêter à tout moment, une lecture seule pour la coach, des comptes créés à la main avec l'inscription publique fermée.

« Coach » n'est pas un type de compte : c'est un lien entre deux comptes. Une personne peut suivre quelqu'un et être suivie, et avoir plusieurs liens.

**Réglages**, nouvelles sections. Sans connexion, seul le formulaire de connexion apparaît.

```
Compte
  Sam · sam@exemple.fr
  ✓ À jour, 18:42                    [Synchroniser]
  [Changer mon mot de passe]         [Se déconnecter]
Suivi
  Je suis     Alex                   [Arrêter]
  Me suit     personne
  [Suivre quelqu'un]                 [Partager mes progrès]
```

L'état de la synchro est l'un de ceux-ci : à jour, éléments en attente, hors ligne, reconnexion nécessaire. L'adresse et le prénom servent d'exemple ; le prénom est demandé à la première connexion.

**Suivre quelqu'un** affiche un code comme `K7QM-2XPA`, à copier ou à envoyer. Il vaut 24 heures et ne sert qu'une fois.

**Partager mes progrès** demande un accord explicite :

```
Code reçu : [ K7QM-2XPA ]
La personne qui t'a donné ce code verra toutes tes séances,
y compris les anciennes et tes notes, ainsi que ton poids.
Tu peux arrêter à tout moment.
[Partager]   [Annuler]
```

**Progression** gagne un choix de personne et une carte de poids. Le reste de l'écran est inchangé et sert aussi à la coach.

```
📈 Progression
  [ Moi ]  [ Alex ]                  seulement si je suis quelqu'un
  ⚖️ Poids   82,4 kg   −1,6 kg en 30 jours
     courbe                          [Ajouter une pesée]
  📅 Cette semaine   3 séances · 54 séries · 12,4 T
  Exercice ▾   courbe
  📋 Historique des séances
```

Quand la coach regarde une autre personne, « Ajouter une pesée » et « Effacer l'historique » disparaissent. Les données sont lues sur le serveur et gardées en mémoire seulement : sans réseau, l'écran le dit et n'affiche rien d'ancien. Si le partage vient d'être arrêté, l'écran l'annonce et la personne quitte la liste.

## 7. Données et droits sur le serveur

Quatre tables dans le schéma `muscletimer`.

**`documents`** : une ligne par séance ou par pesée. Clé : (`user_id`, `kind`, `key`).

| Colonne | Contenu |
|---|---|
| `user_id` | la personne à qui appartient la ligne |
| `kind` | `session` ou `weight` |
| `key` | séance : date de fin, en ISO UTC à la milliseconde ; pesée : jour local `AAAA-MM-JJ` |
| `at` | date de la dernière modification, en millisecondes depuis 1970 |
| `data` | séance : l'objet que l'appli enregistre déjà ; pesée : `{"kg": 82.4}` ; vide = supprimé |

La date de fin identifie la séance, et non son `id` : les séances de la PWA en ligne n'ont pas d'`id`, et deux appareils qui importent la même sauvegarde leur en donnent de différents. Toutes les versions de l'appli enregistrent cette date à la milliseconde.

**`profiles`** : `user_id`, `name` (1 à 40 caractères). **`links`** : `coach_id`, `athlete_id`, `created_at` ; nul ne peut être son propre coach. **`codes`** : `code`, `coach_id`, `expires_at`.

Supprimer un compte supprime toutes ses lignes, dans les quatre tables.

| Qui demande | `documents` | `profiles` | `links` | `codes` |
|---|---|---|---|---|
| Propriétaire | lire, ajouter, modifier les siens | lire, modifier le sien | lire et supprimer ceux où il figure | aucun accès direct |
| Sa coach | lire les séances et pesées non supprimées | lire le prénom | idem | aucun accès direct |
| Autre compte | rien | rien | rien | rien |
| Sans connexion | refus | refus | refus | refus |

- La personne coachée lit aussi le prénom de sa coach.
- Les droits de la coach citent `session` et `weight` par leur nom : un futur type de document restera privé tant qu'on ne l'ajoute pas.
- Les droits sont vérifiés à chaque requête. Arrêter un partage agit donc dès la requête suivante.
- « Sans connexion » reçoit une erreur, jamais une liste vide.
- Un lien ne se crée que par `accept_code(code)`, appelée par la personne coachée. `create_code()` remplace l'ancien code de la coach. Le code a 8 caractères tirés d'un hasard cryptographique, sans caractères ambigus (0/O, 1/I). Un code inconnu, expiré ou déjà utilisé donne le même message.
- Une ligne trop grosse (plus de 64 Ko) est refusée.

## 8. Synchronisation

1. La version la plus récente gagne : le plus grand `at`, sur le téléphone comme sur le serveur. Le serveur ignore une version qui n'est pas plus récente que la sienne.
2. Une modification reçoit l'heure du téléphone, ou l'`at` de la version remplacée plus 1 si cette heure est en retard.
3. Supprimer, c'est écrire une version vide. Le contenu disparaît, la clé reste, sur le serveur et sur le téléphone.
4. À chaque synchro, l'appli lit la liste (`kind`, `key`, `at`) **de son propre compte**. Elle envoie ce qui manque au serveur ou y est plus ancien, puis télécharge ce qui manque au téléphone ou y est plus ancien.
5. Le téléphone n'efface une séance que sur une version vide reçue. Une séance absente du serveur est envoyée, jamais effacée.
6. Un ajout voulu par la personne (import, rattachement au compte) compte comme une modification faite maintenant.
7. Une séance enregistrée avant cette étape, donc sans `at`, prend sa date de fin.

La synchro part à l'ouverture, au retour du réseau, au retour au premier plan, après chaque enregistrement et sur demande. Une seule tourne à la fois. Un échec n'interrompt jamais l'utilisation : il change seulement l'état affiché. Une ligne refusée par le serveur ne bloque pas les autres et reste signalée en attente.

Ces règles ont été simulées sur 40 000 scénarios à trois appareils, avec synchros coupées et horloges décalées jusqu'à 24 heures : aucune perte, aucun retour d'une séance supprimée. Sans la règle 2, la même simulation échoue près de 10 000 fois. La simulation portait sur les règles, pas sur le code final.

Limite connue : la liste entière est relue à chaque fois, soit environ 500 lignes par an avec une pesée par jour. Au-delà de quelques milliers de lignes par compte, il faudra ne lire que les nouveautés.

## 9. Compte et données sur le téléphone

- **Démarrage :** l'appli s'affiche et fonctionne sans attendre Supabase.
- **Appartenance :** le téléphone retient à quel compte ses données appartiennent, séparément de la connexion Supabase, qui peut expirer.
- **Première connexion :** si le téléphone contient déjà des séances ou des pesées, l'appli demande : « Ce téléphone contient 42 séances. Les ajouter au compte de Sam ? » Refuser annule la connexion et ne change rien. La question revient tant qu'elle n'a pas de réponse.
- **Connexion expirée ou révoquée :** rien n'est effacé. L'appli continue d'enregistrer et demande de se reconnecter.
- **Autre compte :** refusé tant que les données du téléphone appartiennent à quelqu'un d'autre.
- **Déconnexion :** l'appli synchronise, puis efface séances et pesées du téléphone, après confirmation. Si tout n'a pas pu être envoyé, elle propose d'annuler, ou de se déconnecter en gardant les données sur le téléphone. Les autres appareils restent connectés. Presets et préférences restent sur le téléphone. Une séance en cours doit d'abord être terminée ou abandonnée : elle est conservée dans `muscle-timer-current` et finirait sinon dans le compte suivant.
- **Mot de passe :** modifiable dans l'appli en donnant l'ancien, car le premier est choisi par la personne qui crée le compte. En cas d'oubli, la personne qui administre le projet en définit un autre depuis son ordinateur, avec la clé secrète.
- **Import :** ajoute les séances, pesées et presets absents (dans la limite actuelle de 20 presets) et ne remplace que les préférences. Message : « 12 séances ajoutées, 30 déjà présentes ». Une séance sans date lisible n'est pas importée, et le message le dit. Les exports de la version en ligne (3.0, sans `id`) et de cette branche (3.1) sont acceptés.
- **Export :** contient aussi les pesées.
- **Effacer l'historique :** supprime les séances visibles sur ce téléphone. Avec un compte, la confirmation précise que la suppression vaut pour tous les appareils et pour la coach.

**Pesées.** Disponibles aussi sans compte. En kilos, une décimale, de 20 à 400. Une par jour : ressaisir le même jour remplace la valeur. La date est celle du jour, modifiable vers le passé. Une pesée peut être supprimée. L'écart sur 30 jours part de la plus ancienne pesée de cette période et n'apparaît qu'à partir de deux pesées. Le jour est celui du téléphone, pas le jour UTC.

## 10. Hébergement et changement d'adresse

- Cloudflare Pages est relié au dépôt : branche de production `main`, commande `npm run build`, dossier `www`. Les autres branches donnent une adresse d'essai.
- Un fichier `_headers` pose une politique de sécurité (CSP) : scripts du site seulement, connexions vers le site et Supabase seulement. Le script écrit dans `index.html` (ligne 330) passe donc dans un fichier.
- Un fichier `404.html` est ajouté. Sans lui, Cloudflare répond par la page d'accueil quand un fichier manque, et le service worker garderait cette page à la place d'un script.
- Le service worker ne traite plus que les fichiers du site. L'appli n'en charge aucun d'ailleurs.
- L'ancienne adresse reste en ligne, car elle contient l'historique. Sur `github.io`, l'appli masque la connexion et affiche : « MuscleTimer a changé d'adresse », avec un bouton d'export et le lien. Elle sera fermée quand tout le monde aura déménagé.
- Rien ne passe seul d'une adresse à l'autre : export sur l'ancienne, import sur la nouvelle.
- Tout nouveau fichier est ajouté à `ASSET_NAMES` (service worker) et à la commande `build`. `CACHE_NAME` change à chaque mise en ligne, sinon les téléphones gardent l'ancienne version.

Ordre : création du projet Pages, qui fixe la nouvelle adresse ; adresse écrite dans le message de l'ancien site ; essai sur l'adresse de la branche ; fusion dans `main`, qui met à jour les deux sites.

## 11. Affichage des données d'une autre personne

C'est le principal risque nouveau. Jusqu'ici, l'appli n'affichait que ses propres données. Désormais, la page de la coach affiche des textes écrits par un autre compte, et sa connexion est lisible par tout script de la page.

- `progress.js` (lignes 65 et 328) insère noms, emojis, muscles et totaux dans la page sans les neutraliser. Tout doit passer par `escapeHtml`, qui existe déjà dans `session.js:504`. Les prénoms aussi.
- Un document illisible est ignoré et ne bloque pas l'écran.
- La CSP de la section 10 est une seconde barrière. Elle ne protège pas l'APK, qui ne reçoit pas les en-têtes de Cloudflare.

## 12. Faits vérifiés à respecter

| Fait | Conséquence | Source |
|---|---|---|
| Hors ligne avec une connexion à rafraîchir, le client attend 25 s puis répond « pas de session », alors que la connexion est encore enregistrée | ne pas l'attendre au démarrage, ne pas le lire comme une déconnexion | essai avec `supabase-js` 2.121.0, réseau simulé |
| Une connexion révoquée est effacée par le client, qui émet `SIGNED_OUT` sans action de la personne | ne jamais effacer de données sur cet événement | même essai |
| Les droits d'une coach laissent passer les lignes de la personne coachée | la synchro filtre sur son propre compte, sinon ces séances entreraient dans l'historique de la coach | section 7 |
| `signOut()` déconnecte tous les appareils par défaut | demander la portée `local` | documentation Supabase |
| Une requête renvoie 1 000 lignes au plus | lire par pages | documentation Supabase |
| L'e-mail intégré n'atteint que les membres de l'équipe Supabase | comptes créés à la main ; laisser désactivé « Require reauthentication when changing password », qui envoie un code par e-mail | documentation Supabase |
| Le service worker garde les réponses externes et les rejoue hors ligne | exclure les autres domaines | essai sur le code actuel |
| Les séances sans `id` en changent à chaque lancement | clé = date de fin | essai sur le code actuel |
| Cloudflare redirige `/index.html` vers `/` | retirer `index.html` de la liste du service worker, qui contient déjà la racine | documentation Cloudflare |
| GitHub déconseille Pages pour l'envoi de mots de passe, et d'autres sites partagent son domaine | pas de connexion à l'ancienne adresse | documentation GitHub |
| Une autre application du projet crée une ligne chez elle à chaque nouveau compte | sans effet pour MuscleTimer ; ne pas y toucher | lecture du projet |

## 13. Critères d'acceptation

1. Sur un téléphone vide, se connecter fait apparaître tout l'historique.
2. Une séance terminée en mode avion est enregistrée tout de suite, puis part seule au retour du réseau.
3. L'appli s'ouvre sans délai en mode avion, avec une connexion expirée.
4. Une synchro coupée en plein milieu reprend sans perte ni doublon.
5. La même sauvegarde importée deux fois, puis sur un second appareil, ne crée aucun doublon.
6. Un historique effacé sur un appareil disparaît de l'autre et ne revient pas.
7. La coach voit les séances et le poids de la personne coachée. Ces séances n'entrent pas dans son propre historique.
8. Le serveur refuse à la coach toute écriture chez la personne coachée, et toute lecture dès l'arrêt du partage. Rien de ces données ne reste sur son téléphone.
9. Un troisième compte ne voit rien. Sans connexion, le serveur refuse tout.
10. Un code expiré ou déjà utilisé est refusé.
11. Une séance dont le nom d'exercice, les notes ou les totaux contiennent du HTML s'affiche comme du texte chez la coach.
12. Une connexion révoquée n'efface rien sur le téléphone.
13. Sans compte, chrono, séances, progression, export et import fonctionnent.
14. Dans l'APK, connexion, synchro et chrono de repos fonctionnent.
15. À l'ancienne adresse, la nouvelle version retrouve l'historique déjà présent et sait l'exporter.
16. La structure et les droits des autres applications du projet sont identiques avant et après.

Les critères 4 à 6 et 12 ont des tests automatiques avec `node --test`, sans nouvelle dépendance. Les refus du serveur (critères 8 à 10) sont testés en SQL sur le vrai projet, dans une transaction annulée à la fin. Le critère 16 compare deux relevés du projet. Les autres sont vérifiés dans l'appli, sur le web et dans l'APK.

## 14. Actions manuelles

Dans Supabase :

1. Fermer l'inscription publique (« Allow new users to sign up »). Ce réglage vaut pour toutes les applications du projet.
2. Activer « Require current password when changing password ».
3. Créer un compte par personne, avec un mot de passe provisoire. Une adresse qui a déjà un compte dans ce projet garde ce compte.
4. Ajouter `muscletimer` aux schémas exposés de l'API, une fois les tables créées.

Dans Cloudflare : créer le projet Pages et le relier au dépôt.

Sur chaque téléphone qui utilise déjà la PWA : exporter à l'ancienne adresse, importer à la nouvelle.

**Retour arrière :** republier la version précédente dans Cloudflare et supprimer le schéma `muscletimer`. Chaque téléphone garde son historique complet ; la base n'en est jamais le seul exemplaire.

## 15. Laissé au constructeur

Découpage et nom des fichiers, mise en page exacte dans le style actuel, textes secondaires, taille des envois, délais entre deux essais, organisation des tests, forme du fichier SQL.

## 16. Avant une vente

- Projet Supabase dédié, dans une région de l'UE.
- Service d'envoi d'e-mails, inscription publique, mot de passe oublié.
- Suppression du compte depuis l'appli.
- Limite d'essais sur les codes de partage.
- Politique de confidentialité. Croisé avec l'activité, le poids peut devenir une donnée de santé ([CNIL](https://www.cnil.fr/fr/quest-ce-ce-quune-donnee-de-sante)).
- Conditions commerciales des offres gratuites, non vérifiées à ce jour.
- Licence du dépôt.
