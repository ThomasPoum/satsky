# Mars : le détail du sol arrive vite sous le regard

Branche `mars-chargement`, partie de `main` (cb85cae). La branche `claude/affectionate-euler-kzbnq2` est déjà dans `main`.
Le fichier `essai-chargement.patch` ne m'est pas parvenu : je ne m'en sers pas.

## Mesures de départ

Méthode : Chrome sur Mac (carte graphique), téléphone Pixel 7 simulé, navigateur neuf (sans cache) par site, `flyTo(lat, lon, 0.4)`.
On compte à partir de l'arrivée (`view.dist` à 0,4 km), soit 2,3 s après l'appel. Script : `scripts/mesure-mars-chargement.cjs`. C'est un essai, pas un test : il dure 2 min et dépend du réseau. On le lance à la main après tout changement du chargement des tuiles.
« max » : niveau le plus fin affiché (`levels()`). Requêtes : cumul depuis le chargement de la page.

### 9a05aed (le point de départ indiqué dans la demande)

| Site | 3 s | 10 s | 30 s | Esri : requêtes / échecs | R2 : requêtes / échecs |
|---|---|---|---|---|---|
| Valles | 7 | 7 | 17 | 3 071 / 2 575 | 64 / 64 |
| Gale | 3 | 3 | 17 | 10 638 / 10 049 | 64 / 64 |
| Jezero | 3 | 3 | 17 | 14 505 / 13 868 | 64 / 64 |

- Chrome refuse la plupart des requêtes (`ERR_INSUFFICIENT_RESOURCES`) : plus de 90 % des images manquent pour de bon.
- Les 64 premières requêtes R2 échouent, et `fineOff()` coupe alors le relief fin pour une minute.
- Le sol reste au niveau 3 plus de 10 s.

### cb85cae (main aujourd'hui : file par serveur, la case la plus proche d'abord, relief parent et enfant en parallèle)

| Site | 3 s | 10 s | 30 s | Esri : requêtes / échecs | R2 : requêtes / échecs |
|---|---|---|---|---|---|
| Valles | 6 | 17 | 17 | 458 / 20 | 760 / 0 |
| Gale | 3 | 17 | 17 | 683 / 0 | 1 208 / 0 |
| Jezero | 4 | 17 | 17 | 720 / 1 | 2 157 / 1 110 |

- Le niveau 17 arrive avant 10 s partout, mais à 3 s l'écran est encore vide ou noir (captures `avant-*-3s.png`).
- Gale à 10 s : le relief fin reste au niveau 8 (200 m par point), ce qui est normal hors des îlots fins.
- Jezero : 1 110 réponses R2 refusées. Le navigateur dit `MissingAllowOriginHeader`.
  Un essai en ligne de commande (2 500 requêtes rapides) montre la cause : au-delà d'environ 1 200, r2.dev répond `429 Too Many Requests`, sans en-tête CORS. r2.dev limite le débit, comme Cloudflare le prévient.

## Ce qui retient encore l'affichage

1. **Une tuile attend tout le réseau.** `Node.request()` met dans un seul `Promise.all` les données embarquées (`c`, `n`, `loadHi`, servies par le site, en quelques millisecondes) et les données lointaines : images CTX et HiRISE (Esri), relief fin (R2). La tuile n'existe qu'une fois tout arrivé, et ses enfants attendent qu'elle existe. D'où l'écran vide à 3 s.
2. **Trop de requêtes R2.** Chaque tuile demande son relief fin dès qu'elle est préchargée, même si elle ne sera jamais affichée (ses enfants la remplacent aussitôt). Avec les nouveaux essais (`retryFine`), Jezero dépasse 2 000 requêtes en 30 s, et r2.dev refuse la moitié.
3. **La file de construction est en ordre d'arrivée.** `buildQueue` construit 7 ms par image, les tuiles lointaines comme les proches.
4. **Rien n'est annulé en vol.** Une requête partie pour une tuile quittée va au bout (celles qui n'étaient pas parties sont déjà abandonnées, depuis cb85cae).

## Ce que je change

### 1. Une tuile s'affiche avec ses données embarquées

- `request()` n'attend plus que `c`, `n` et `loadHi`. La tuile se construit tout de suite.
- En attendant les siennes, elle reprend les données lointaines déjà là chez son parent (ou un ancêtre) :
  - images : même texture, avec l'échelle et le décalage calculés pour le niveau de cette image (`xf` généralisé à un niveau donné) ;
  - relief fin : le paquet du parent couvre la tuile, `sampleFine` le lit tel quel.
  Pas de recul visible donc : un enfant n'est jamais moins net que son parent.
- L'héritage se revoit à l'affichage, pas seulement à la construction (remarque d'Astra : trois enfants construits sans image, le parent reçoit la sienne, puis les quatre le remplacent). Chaque tuile affichée qui n'a pas encore ses propres données compare, à chaque passage dans `visit`, le niveau de ce qu'elle porte avec ce que tient l'ancêtre le plus proche qui a mieux :
  - images : on change les uniforms, c'est gratuit ;
  - relief fin : on refait la géométrie, une seule fois par niveau gagné, par la file de construction.
  Je vérifie ce cas avec des réponses retardées exprès (route Playwright qui retient les images d'un niveau) dans un essai à la main, pas dans la suite.
- Les siennes arrivent ensuite :
  - une image change les uniforms (`tK`, `tK0`, `tI`, `tI0`, échelles, `uK`, `uI`), sans toucher à la géométrie ;
  - un relief fin plus fin refait la géométrie (le chemin de `retryFine`, qui garde les textures).

### 2. Les données lointaines, seulement pour ce qui est affiché

- Une tuile ne demande ses images et son relief fin que si elle est affichée et ne veut pas se diviser, ou si elle est affichée depuis plus d'une demi-seconde (ses enfants tardent).
- `preload()` reste, mais il ne coûte plus que des données embarquées.
- La file réseau garde son ordre : la case la plus proche de la caméra d'abord, distance en tailles de case, la plus grossière à égalité.

### 3. Construire d'abord ce qui est proche

- `buildQueue` prend la tuile de plus petit rang (même rang que la file réseau) et saute celles qui ne chargent plus.

### 4. Annuler en vol

- Chaque image Esri a son `AbortController`. Quand plus aucune tuile ne la tient (`release`), la requête est coupée, en vol ou en file.
  La requête garde aussi son échéance de 15 s : les deux signaux sont réunis (`AbortSignal.any`, ou à la main là où il manque).
- Le relief fin est partagé entre tuiles et sert au décodage du niveau suivant : je ne coupe pas une requête partie, mais une requête en file dont plus aucune tuile affichée ne veut part à la corbeille.

### 5. Ménager r2.dev

- Moins de requêtes (point 2).
- `retryFine` ne relance plus quand la tuile n'est plus affichée.
- Une réponse refusée sans CORS (le 429 de r2.dev vu du navigateur) met la file R2 en pause 2 s, puis 4, 8, au plus 30 s ; une réussite remet la pause à zéro.
- Regrouper plusieurs tuiles voisines dans une seule requête Range : je mesure d'abord après les points 1 à 4. Si r2.dev refuse encore, je le fais pour les îlots (les quatre enfants d'une tuile sont souvent contigus dans le fichier). Sinon je l'écarte, chiffres à l'appui.

### Hors de mon champ : le domaine de R2

Brancher R2 sur un domaine personnalisé lève la limite de r2.dev. Il faut un domaine géré par Cloudflare sur le compte de Thomas : c'est sa décision. Je ne crée ni ne change rien chez Cloudflare.

## Écarts au plan, appris en mesurant

- **Les images partent dès que la tuile est prévue**, pas seulement une fois affichée : `preload` appelle `wantNet` pour la tuile finale de chaque branche (pas pour les niveaux intermédiaires). Attendre l'affichage laissait, à 10 s, une bande de sol sans image à Gale.
- **Une image grossière en plus par tuile** : quatre niveaux CTX plus haut (`kc`). Elle couvre 256 tuiles, donc coûte peu, et arrive tôt. Sans elle, les tuiles fines s'affichaient sans aucune image à emprunter (leurs parents, sautés aussitôt, n'avaient rien demandé) : 208 tuiles nues à 3 s à Gale, 3 avec.
- **Regroupement des requêtes R2 : écarté.** Après les points 1 à 4, Jezero ne fait plus que 340 requêtes R2 en 30 s (2 157 avant), avec 24 refus, rattrapés par la pause et les nouveaux essais.
- Les « échecs » Esri relevés après (50 à 90) sont nos propres annulations (`net::ERR_ABORTED`, tuiles quittées pendant le vol), pas des refus.

## Ce que je ne touche pas

- Les repères : `PIN_KEY`, `savePins`, `pinsKept`, `pinsReadable` et leur chargement restent tels quels. Leurs tests restent verts.
- Les shaders (les uniforms voulus existent déjà), le ciel, le mode au sol.

## Tests

Budget : 30 s pour toute la suite, 27 s aujourd'hui. Je n'ajoute pas de test.
- Le test « sans relief fin ni images CTX, repli sur les données embarquées » laisse désormais Esri **sans réponse** (R2 reste coupé, pour garder la vérification de `fineOff`), et demande le niveau 6 en moins de 10 s au lieu de 60. Faute qu'il attrape : une tuile qui attend de nouveau les images pour s'afficher. Vérifié : il échoue sur le code de `main` (10,5 s), passe en 0,5 s avec le changement.
- Les autres tests restent.

## Mesures après (758e111)

| Site | 3 s | 10 s | 30 s | Esri : requêtes / annulées | R2 : requêtes / refusées |
|---|---|---|---|---|---|
| Valles | 17 | 17 | 17 | 339 / 63 | 215 / 0 |
| Gale | 17 | 17 | 17 | 556 / 78 | 256 / 0 |
| Jezero | 17 | 17 | 17 | 605 / 81 | 522 / 0 |

- À 3 s, le sol est là partout (relief embarqué, image CTX grossière), au lieu d'un écran vide ou noir. À 10 s, les images fines couvrent l'essentiel du sol proche.
- Relief fin sous la caméra à Jezero : niveau 14 à 3 s, 15 (1,6 m) à 10 s.
- Captures : `origine-*` (9a05aed), `avant-*` (main, cb85cae), `apres-*`, chacune à 3, 10 et 30 s.

## Méthode de mesure

Mêmes sites, mêmes moments (3, 10, 30 s), même script, captures dans `docs/captures-mars-chargement/` (`avant-*`, `apres-*`, et `origine-*` pour 9a05aed).
En plus de `levels()`, je relève le niveau de la tuile sous la caméra, son relief fin et ses images, et les requêtes par service.

## Déroulé

1. Mesures (fait), plan (ce fichier).
2. Relecture du plan par Astra.
3. Code, dans l'ordre 1 → 5, mesure après chaque point.
4. Relecture du code par Astra, trois tours au plus.
5. `npm test` et `npx playwright test --trace off`, temps affiché face au budget.
6. Mesures après, captures, commit sur `mars-chargement`. Pas de fusion sans accord.
