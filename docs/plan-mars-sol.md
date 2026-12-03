# Plan : noms par famille et observateur au sol (branche `mars-sol`)

Fichiers touchés : `mars/index.html`, `mars/mars.js`, `tests/mars.e2e.cjs`, ce plan et les captures. `tests/app.e2e.cjs` seulement s’il faut le découper pour tenir le budget. Rien d’autre.

## Déroulé

1. `main` à jour (`git pull`), branche `mars-sol` créée depuis lui. Fait.
2. Ce plan, relu par Astra. Ses remarques sont intégrées, ou leur rejet est expliqué, avant toute ligne de code.
3. Captures « avant » prises sur `main`, avant tout changement de code : vue globale avec les noms, et Jezero vu de près au plus bas permis (60 m).
4. Implémentation.
5. Relecture du code par Astra (`git diff main...`), puis correction de ce qui est réel. Trois tours au plus.
6. `npm test`, puis `npx playwright test --trace off` : tout doit passer. Durées notées.
7. Captures « après » (mêmes vues, plus la vue au sol à Jezero), puis commit sur `mars-sol`. Pas de fusion dans `main` sans accord.

## Règle absolue : les repères

- Le code des repères ne bouge pas : `PIN_KEY`, la lecture, `savePins`, `pinsKept`, `pinsReadable`, `renderPins`, `addPin`.
- Les préférences nouvelles vont sous `satsky.mars.prefs`, jamais sous `satsky.mars.pins`.
- Les deux tests « repères conservés » et « un repère modifié ne fait perdre ni changer aucun autre repère » restent tels quels.
- Le nouveau test du sol pose des repères dans le stockage avant le chargement et vérifie à la fin qu'ils n'ont pas changé d'un octet.

## Tâche 1 : masquer les noms par famille

HTML : le bouton `#bNames` devient deux boutons dans la même rangée :
`<button id="bSites" aria-pressed="true">Sites</button>` (texte ambre) et `<button id="bRelief" aria-pressed="true">Reliefs</button>` (texte bleu glacier).
`bSpeed` passe sur sa propre rangée pour que les trois boutons tiennent sur 250 px.

JS :
- `labels` garde le drapeau `site` de chaque lieu.
- `namesOn` devient `names = { sites: true, relief: true }`.
- Dans `updateLabels`, un nom s'affiche si sa famille est allumée (`l.site ? names.sites : names.relief`), puis les tests actuels (distance, horizon, chevauchement).
- Préférences : `PREF_KEY = 'satsky.mars.prefs'`.
  - Lecture dans un `try/catch`. On ne retient que des booléens ; tout le reste prend la valeur par défaut (allumé).
  - Écriture dans un `try/catch`. On relit l'objet stocké et on n'écrit que nos deux champs, pour garder les champs inconnus (une version future). Si le contenu stocké n'est pas un objet, on ne l'écrase pas.
- Chaque bouton bascule sa famille, met à jour `aria-pressed` et enregistre.

## Tâche 2 : observateur au sol

### Ce que dit le code actuel

- La caméra orbite autour d'un pivot. Deux garde-fous empêchent de descendre : `CLEAR` (60 m au-dessus du sol) dans `updateCamera`, et `MIN_DIST` (300 m) sur la distance au pivot.
- `camera.near` ne descend pas sous 6 m.
- Le tampon de profondeur n'est pas logarithmique. Sa précision vaut à peu près `d² / (near × 2²⁴)` à la distance `d`. Elle dépend de `near` et presque pas de `far`. Avec `near` = 0,3 m, l'erreur vaut 0,2 m à 1 km, 80 m à 20 km et 2 km à 100 km : les crêtes lointaines scintilleraient. Réduire `far` ne corrige donc presque rien.
- Les tuiles sont placées par rapport à leur centre, et la matrice modèle-vue est calculée en double précision : la géométrie reste juste au centimètre près à 2 m du sol. Les positions `vPos` des shaders, elles, sont en float 32 bits à 3 400 km du centre, soit environ 0,2 m d'erreur. Elles ne servent qu'à l'ombrage (grain fractal à 23 m et plus, atmosphère) : pas de trou attendu, à vérifier sur les captures.
- À 1,8 m du sol, `wantsSplit` demande bien le niveau 17 : texel 0,16 m pour 1,8 m de distance, très au-dessus du seuil `DETAIL`.

### Modèle : un état « marcheur » à part, plutôt que de tordre le pivot

Un objet `walk` :
```
walk = { on, up (Vector3, verticale du point), fwd (Vector3, cap à l'horizontale), pitch, eye (rayon lissé),
         prevEx, trans: { kind: 'down' | 'up', t0, dur, fromPos, fromQuat, d0 } | null, input (joystick) }
```
- Cap et verticale sont des vecteurs, pas des latitude et longitude : la marche reste juste près des pôles.
- `updateCamera` garde sa partie orbitale telle quelle, rangée dans `orbitPose()`. S'y ajoute `walkPose(dt)`, qui place la caméra à `R + ex × surfaceAt + 1,8 m` sous les pieds, regard selon `fwd` et `pitch`.
- La fin de `updateCamera` (near et far, Soleil, ciel, chargement des altitudes) reste commune.
- Le pivot orbital (`view`) n'est pas touché pendant la marche. On le remet à jour en repartant.

### Se poser (outil `land`)

- Bouton `#bLand` « Se poser » dans le dock, géré par `setTool('land')` comme Repères et Mesurer, avec la consigne : « Touchez le sol à l'endroit où vous voulez vous poser. »
- Au toucher, `groundAt` donne le point. On mémorise `prevEx` (si on n'est pas déjà au sol), on ferme l'outil et la transition `down` démarre (2 s).
  - Le cap reste celui du regard actuel, ramené à l'horizontale au point visé. Si on regardait à la verticale, on prend le haut de l'écran.
  - Position : on part de la caméra actuelle vers le point d'arrivée, et la distance restante décroît de façon géométrique, de `d0` à ~0, sur une courbe adoucie. On ralentit en approchant, sans traverser le sol : le point a été visé, donc la ligne de vue est dégagée.
  - Orientation : `slerp` entre l'orientation de départ et l'orientation finale, à l'horizontale.
  - Relief : `uEx` passe en douceur de `prevEx` à 1 pendant la descente. Le curseur `#sEx` suit et se grise.
  - La cible est recalculée à chaque image : si un relief plus fin arrive en route, l'arrivée s'y adapte.
- Se poser ailleurs alors qu'on est déjà au sol marche aussi (outil « Se poser » au sol), sans perdre `prevEx`.

### Au sol

- Regarder : glisser à un doigt ou à la souris tourne le regard (même sens que le mode « Regarder »). L'inclinaison est bornée à ±85°.
- Marcher : WASD ou ZQSD, et les flèches qui font la même chose (↑ avancer, ↓ reculer, ← et → de côté), comme le demande la consigne. Un joystick à l'écran sur les appareils tactiles (`#joy`, en bas à gauche, au-dessus des mesures). 1,5 m/s, ×4 avec Maj. Le joystick dose la vitesse.
  - Le déplacement fait tourner `up` et `fwd` autour de l'axe `up × direction`, d'un angle distance / R. On suit la sphère.
- Les yeux suivent le sol : le rayon visé est `R + ex × surfaceAt(point) + 0,0018`, lissé (constante d'environ 0,1 s) pour qu'un relief plus fin qui arrive ne fasse pas sauter la vue. Le lissage n'est jamais plus bas que 0,5 m au-dessus du sol.
- Désactivés au sol, parce qu'ils pilotent le pivot : molette, pincement, deux doigts, double-toucher, R et F, et `anchor()` au début d'un geste ou d'une touche.
- Ce qui appelle `flyTo` (clic sur un nom, « Aller » d'un repère, Vue globale, Nord en haut) quitte d'abord le sol sans animation : `uEx` est rendu, le pivot recalé sur la caméra par `anchor()`, puis le vol part normalement.
- Repères, mesure et noms continuent de marcher : ils projettent depuis `camera`, qui reste juste.
- Les noms s'affichent selon la distance à la caméra (`view.dist` est figé pendant la marche, on prend `camAgl` au sol).
- La rotation de Mars sous le Soleil (`follow`) ne s'applique pas au sol : seul le Soleil bouge.

### Repartir

- Bouton `#bUp` « Repartir », visible au sol seulement (`#groundBar`, au-dessus du dock).
- Le pivot orbital est placé au point où on est, cap conservé, `dist` de 20 km, inclinaison automatique (à 3 km, elle couche la vue presque à l'horizontale : la caméra finissait à 600 m du sol).
- Une transition `up` (2 s) mène de la vue au sol à la vue orbitale. Elle se calcule à chaque image avec la partie orbitale de `updateCamera`, sur des cibles figées (`q = qGoal`, `dist = distGoal`).
- `uEx` revient en douceur de 1 à `prevEx`, le curseur aussi, puis se dégrise.

### Rendu

- `near` : en mode sol (marche ou transition), `clamp(camAgl × 0,12, 0,0003, 3000)`. Au sol, cela donne 0,3 m. L'orbite garde sa borne de 6 m, qu'elle n'atteint de toute façon jamais (`CLEAR`).
- `far` (sol) : la distance au-delà de laquelle aucun relief ne peut dépasser l'horizon, `√(camDist² − (R − 9ex)²) + √((R + 22ex)² − (R − 9ex)²)`, soit environ 700 km pour ×1. On garde le plus petit de cette valeur et de l'actuel.
- Profondeur : en mode sol, le terrain est dessiné en deux tranches de profondeur, sans toucher aux shaders.
  - D'abord le lointain (`near` = S, `far` = F), puis on efface la profondeur, puis le proche (`near` = 0,3 m, `far` = S × 1,01), avec S = 3 000 × near (environ 0,9 km).
  - Précision : environ 0,16 m à S, 32 m à 700 km.
  - three.js écarte de lui-même les tuiles hors de chaque tranche. Seules celles qui chevauchent S sont dessinées deux fois.
  - Je préfère cette solution au tampon logarithmique, qui obligerait à modifier le shader du terrain et écrirait la profondeur pixel par pixel (perte du test de profondeur anticipé, coûteux sur mobile).
- Ciel : la passe du ciel garde ses propres `near` et `far` (ceux d'aujourd'hui). La coque d'atmosphère est vue jusqu'à environ 730 km à l'horizontale, il ne faut donc pas la couper. `skyRoot` et `sunMesh` prennent le milieu de cette passe.
- Après le rendu, la caméra garde le `near` et le `far` principaux. Labels, repères et `rayAt` s'en servent.
- Le rendu passe dans une fonction `renderFrame()`, utilisée par `tick` et `probe`.

### Réseau : une file par serveur, la tuile la plus proche d'abord

Première idée (une seule file, 8 puis 48 places) écartée à l'essai : Esri met plus d'une seconde par image, et le relief R2 restait coincé derrière, rien au-delà du niveau 2 en 24 s.

Ce qui a été retenu ensuite, mesures à l'appui :
- une plongée vers le sol lance environ 1 000 requêtes d'un coup, surtout vers Esri ; Chrome en refuse la plupart (`ERR_INSUFFICIENT_RESOURCES`) et une image refusée ne revient jamais ;
- `netFetch` tient donc une file par serveur, 24 téléchargements à la fois au plus. Une place reste prise jusqu'à la fin du corps, l'échéance de 15 s court du vrai départ, et une requête dont plus aucune tuile ne veut part à la corbeille sans être envoyée ;
- la file sert d'abord la case la plus proche de la caméra, distance comptée en tailles de case (à égalité, la plus grossière). Sans cela, posé au sol, les milliers de cases de l'horizon passent avant celles qui sont sous les pieds : 27 s pour voir le niveau 17 après un posé ; avec, 5 s ;
- le relief fin d'un niveau ne sert qu'à décoder celui du niveau suivant : les deux téléchargements partent ensemble ;
- un relief fin refusé (R2 renvoie parfois une réponse sans en-tête CORS) est redemandé, quatre fois au plus, et la tuile se reconstruit avec lui.

### Accessibilité, interface

- « Se poser » : `aria-pressed`, comme Repères et Mesurer. « Repartir » est un bouton simple. Le joystick a `role="group"`, `aria-label="Marcher"`, et il est caché aux lecteurs d'écran quand on n'est pas au sol.
- Le panneau « Réglages » ne change pas. Le texte d'aide s'enrichit d'une phrase sur « Se poser ».
- HUD : « Au-dessus du sol » affiche des mètres sous 1 km (`1,8 m`).
- Échap au sol, sans outil ouvert : ne fait rien (pas de sortie involontaire).

## Tests (dans `tests/mars.e2e.cjs`)

Un seul test e2e, pour tenir le temps : « Mars : se poser à Jezero, regarder, marcher, repartir ». Il couvre :
1. Des repères posés dans le stockage avant le chargement, et une préférence existante. Aucune erreur de page.
2. Vol vers Jezero (18,4447 N, 77,4508 E), « Se poser », toucher le centre de l'écran. Puis attente de `agl` ≈ 0,0018 km (±0,3 m), de `uEx` = 1 et d'une tuile de niveau 17.
3. Regarder (glisser à la souris) : la direction change, la position reste à 1 cm près.
4. Marcher (touche W tenue environ 2 s, puis ↑) : la position bouge de 2 à 4 m à chaque fois, et `agl` reste ≈ 1,8 m.
5. « Repartir » : `uEx` retrouve sa valeur d'avant (3 par défaut), la caméra remonte (`agl` > 1 km), le mode sol est fini.
6. Repères dans le stockage : identiques au départ. Préférences : sous `satsky.mars.prefs` seulement.

Tâche 1, sans nouveau test : dans le test existant « repères gardés au rechargement », qui recharge déjà la page. « Sites » éteint cache les noms jaunes et garde les bleus, l'état survit au rechargement, et il est rangé sous `satsky.mars.prefs`.

`window.mars` expose en plus : `walk` (lecture), `land(lat, lon)` et `leaveGround()` pour les tests et la console.

## Temps des tests

Le budget des tests est de 30 s pour toute la suite. Je mesure la durée sur `main` avant de coder, puis après.

Deux consignes se contredisent si la suite dépasse déjà le budget :
- la règle générale : « budget dépassé : rien n'entre » ;
- la demande de cette branche, qui exige ces tests e2e précis.

Mesure sur `main`, avec le Chrome du poste et sa puce graphique :
- e2e : 28,0 s pour toute la suite. Le fichier `app.e2e.cjs` tourne à la file (27,3 s) pendant que les tests de Mars tournent à côté, sur d'autres processus.
- `npm test` : 0,1 s.

Étape ferme : la suite doit tenir en 30 s après mes ajouts, avec toutes les vérifications demandées.
- Un seul test pour le sol. Les vérifications de la tâche 1 vont dans un test existant.
- Le test du sol attend des conditions (hauteur atteinte, niveau 17 chargé), jamais une durée fixe, sauf les 2 s de marche demandées.
- Si la suite dépasse 30 s, je l'accélère avant de livrer, sans retirer aucune vérification. Par exemple : découper `app.e2e.cjs` pour qu'il tourne en parallèle, ou raccourcir les attentes du nouveau test.
- Je ne coupe aucune vérification existante sans accord. Je donne les chiffres avant et après.

## Hors champ

- Pas de collision avec les rochers ni de pente infranchissable. On marche partout.
- Pas de relief plus fin que les données. Hors Jezero, le sol est à 200 m par point et paraîtra lisse.
