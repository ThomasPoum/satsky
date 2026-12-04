# SatSky

**Vise le ciel avec ton téléphone et vois les satellites qui passent, en direct.**

👉 **https://thomaspoum.github.io/satsky/** — à ouvrir sur mobile, puis « Ajouter à l'écran d'accueil ».

SatSky est une PWA sans serveur : elle récupère les orbites publiques, calcule la position de chaque satellite dans le téléphone et les superpose à l'image de la caméra, à l'endroit exact où ils se trouvent.

<p>
  <img src="docs/visee.png" width="200" alt="Visée : un satellite dans le réticule, l'anneau de verrouillage se remplit">
  <img src="docs/verrouille.png" width="200" alt="Cible verrouillée : trajectoire du passage, mini-globe de l'orbite">
  <img src="docs/carte.png" width="200" alt="Carte du ciel avec le prochain passage de l'ISS">
  <img src="docs/fiche.png" width="200" alt="Fiche de l'ISS : globe, orbite, contexte">
</p>

<sub>Captures réalisées avec des données de démonstration.</sub>

## Ce que ça fait

- **Visée en réalité augmentée** : caméra arrière, horizon, points cardinaux et hauteurs. Les satellites sont colorés selon qu'ils sont **visibles à l'œil nu** (ambre), éclairés mais avec un ciel trop clair (bleu) ou dans l'ombre de la Terre (gris).
- **Verrouillage automatique** : garde un satellite 2 s dans le réticule, un anneau se remplit, puis la cible se verrouille avec une vibration. Pendant la visée, seul son nom s'affiche, pour garder la vue dégagée. Vise un autre satellite et le précédent se libère. « Lâcher » efface la fiche et la trajectoire en fondu. Tu peux aussi toucher un satellite ou le chercher dans la liste.
- **Trajectoire et orbite dans le ciel** : le passage se dessine depuis la position actuelle, avec des repères de minutes, la culmination et l'heure de coucher. Une flèche indique la direction du satellite. L'orbite complète se projette aussi dans le ciel : en ambre au-dessus de l'horizon, en pointillés bleus « à travers le sol » en dessous. Si le satellite est hors champ, une flèche indique où tourner.
- **Orbite sur un globe** : le mini-globe montre l'orbite autour de la Terre, ta position, le satellite et la nuit en cours.
- **Contexte** : pays ou opérateur, date et lieu de lancement, type d'orbite, résumé de la mission, science et enjeux pour une quarantaine de familles (stations, Hubble, Starlink, GPS, Galileo, météo, Copernicus, débris…), plus un extrait de Wikipédia quand il existe.
- **Carte du ciel** : vue de dessus, tournée selon la boussole, pour quand on n'a pas envie de lever le bras.
- **Hors ligne** : l'app et les dernières orbites restent en cache.

## Comment la visée reste stable

Les capteurs d'un téléphone sont bruités, et la boussole est la plus mauvaise quand on tient le téléphone à la verticale, justement pour viser. SatSky combine :

1. **Quaternions** pour représenter l'orientation, plutôt que trois angles : pas de saut au passage 359°/0°, et pas d'instabilité quand le téléphone est vertical.
2. **Filtre « 1 € »** ([Casiez et al., CHI 2012](https://cristal.univ-lille.fr/~casiez/1euro/)) : lissage fort quand le téléphone est presque immobile, pour tuer le tremblement, et réactif dès qu'on bouge.
3. **Fusion gyroscope et boussole, sur iOS comme sur Android** : le gyroscope, fluide et sans sauts, pilote le mouvement. La boussole (`webkitCompassHeading` sur iOS, `deviceorientationabsolute` sur Android), juste mais bruitée, ne fait que recaler le nord, lentement. Ses sursauts de plus de 20° sont ignorés s'ils durent moins de 1,5 s, et elle n'est pas écoutée quand on vise près du zénith, où le cap bascule.
4. **Rendu à 60 images/s découplé des capteurs**, avec une position des satellites extrapolée entre deux calculs SGP4.
5. **Visée « aimantée »** : la cible acquise reste prioritaire tant qu'elle est proche du centre, et une perte brève (moins de 0,4 s) met le verrouillage en pause au lieu de le remettre à zéro.

Un réglage « Correction du nord » permet de recaler la boussole sur un repère connu, comme la Lune, et un autre ajuste le champ de vision de la caméra.

## Données d'orbite : un miroir plutôt que 1 000 téléphones

CelesTrak limite les gros groupes (Starlink, Active) et renvoie une erreur HTTP 403 quand on les retélécharge trop souvent. Si chaque téléphone allait directement chez CelesTrak, Starlink finissait bloqué.

La GitHub Action `Orbites (miroir CelesTrak)` télécharge donc chaque groupe **une fois toutes les 4 heures**, poliment, et les publie sur la branche `data`, sans historique. L'app lit ce miroir en premier, puis CelesTrak en secours, puis son cache local.

Les gros groupes sont préparés par tranches et le calcul SGP4 est étalé sur plusieurs images (environ 6 ms par image). La visée reste fluide même avec les quelque 9 000 satellites Starlink.

## Mars en 3D

👉 **https://thomaspoum.github.io/satsky/mars/** : une planète Mars autour de laquelle on tourne, et sur laquelle on descend en zoomant.

- **Relief réel** : altimétrie laser MOLA (Mars Global Surveyor, NASA), 1,85 km par point, embarquée dans l'app ; de près, le relief MOLA-HRSC de l'USGS (MOLA et caméra stéréo HRSC de Mars Express), **200 m par point**, chargé à la demande depuis un bucket Cloudflare R2. Autour du site d'atterrissage de Perseverance (cratère Jezero, 40 × 40 km), un îlot descend à **1,6 m par point**, tiré du modèle de terrain HiRISE de l'USGS. Dans la géométrie et dans l'éclairage ; l'exagération se règle de ×1 à ×10.
- **Images de près** : mosaïque CTX (Mars Reconnaissance Orbiter, Murray Lab / Caltech), **5 m par pixel**, servie par Esri et lue tuile par tuile. Elle module la carte couleur, qui garde les teintes ; elle s'efface au-delà de 62–75° de latitude, où givre et glace font ressortir les raccords entre bandes. Sur les sites photographiés par HiRISE (Mars Reconnaissance Orbiter, Université d'Arizona), le détail descend jusqu'à **16 cm par pixel** en approchant à 60 m du sol ; ailleurs, CTX reste la limite.
- **Sans réseau** (ou si R2 / Esri ne répondent pas), la page garde le relief et les images embarqués.
- **Niveaux de détail** : un arbre de tuiles charge des données plus fines à mesure qu'on s'approche (981 tuiles, 20 Mo en tout, quelques centaines de ko pour la vue globale).
- **Soleil et atmosphère** : heure solaire, saison, rotation de la planète, brume de poussière, lueur bleue du coucher de Soleil.
- **Lieux** : volcans, bassins, sites d'atterrissage ; un clic y emmène.
- **Repères et mesure** : « Repères » pose un point au toucher (renommable, gardé dans le navigateur) ; « Mesurer » enchaîne des points, ou des repères, et donne la distance en km par le plus court chemin à la surface (grand cercle sur la sphère de 3 389,5 km, sans le relief), le dernier tronçon et le dénivelé.
- **Vol** : glisser déplace à altitude constante (on ne plonge pas dans les ravins), clic droit ou deux doigts pour tourner autour du point visé, Maj + glisser ou le bouton « Regarder » pour tourner la caméra sur place, ZQSD/WASD, R et F au clavier.
- **Terraformation** : un curseur de 0 à 100 %. L'air s'épaissit et bleuit, puis l'eau remplit les creux du relief mesuré : d'abord Hellas et les plaines du nord, puis un océan boréal au niveau du rivage de Deuteronilus (−3,76 km) et enfin d'Arabia (−2,09 km), les deux rivages anciens proposés pour Mars (Carr et Head, 2003). Fleuves et lacs sont calculés une fois par `scripts/build-mars-water.py` : écoulement sur le relief MOLA (priority-flood, Barnes 2014), aire drainée, cuvettes fermées. La végétation (lichens, toundra, prairie, forêt) et la neige dépendent de la latitude, de l'altitude et de l'humidité ; les sommets de Tharsis restent nus. Le dernier niveau de mer demande plus d'eau que Mars n'en a de connue : c'est la part de science-fiction, celle de la trilogie martienne de Kim Stanley Robinson.

Sous 2 km par point environ, un grain fractal complète le relief mesuré. À pied ou en rover, « Grain du sol simulé » ajoute les détails trop petits pour la photo affichée. Les grains s’effacent dès qu’ils deviennent trop fins à l’écran. Les rides et les variations de teinte restent visibles plus loin. Une photo HiRISE assez fine garde ses propres formes.

Le sable, le gravier, les affleurements et les dalles se répartissent selon la pente et le contraste de la photo CTX. De 50° S à 60° N, le jeu utilise aussi l’inertie thermique mesurée par Mars Global Surveyor (TES), ramenée à environ 30 km par pixel. Un sol meuble et une roche compacte retiennent la chaleur différemment. Cette mesure guide le choix de la texture à l’échelle de la région. Dans les lacunes, le jeu utilise l’image et le relief disponibles. Les détails sous les roues et le sens des rides restent simulés. [Données TES, Mellon et coll., NASA/PDS](https://pds-geosciences.wustl.edu/missions/mgs/tesspecial.html)

`scripts/build-mars-ground-fields.py` prépare les textures de conduite et la carte régionale à partir de `global_ti_60n_50s_8ppd.img` et de six photos. Ingenuity a photographié les affleurements et les dunes. Curiosity a fourni le gravier et les deux vues de dalles. Les fragments rocheux changent d’orientation selon leur emplacement. Sur le sable, le jeu courbe et interrompt les rides selon leur position. [Raised Ridges, PIA24689](https://science.nasa.gov/photojournal/aerial-view-of-jezero-craters-raised-ridges/) · [Séítah, PIA24801](https://science.nasa.gov/photojournal/flight-12-view-of-south-seitah/) · [Rides de sable, PIA26242](https://science.nasa.gov/photojournal/ingenuitys-view-of-sand-ripples-during-flight-70/) · [Gravier, PIA16018](https://science.nasa.gov/photojournal/gravel-covered-martian-surface/) · [Old Soaker, PIA21262](https://science.nasa.gov/photojournal/mars-rovers-mastcam-view-of-possible-mud-cracks/) · [Squid Cove, PIA21263](https://science.nasa.gov/photojournal/possible-signs-of-ancient-drying-in-martian-rock/)

Le fichier `mars/data/ground-v2.webp` se prépare avec `scripts/build-mars-ground.py` à partir de trois photos. Curiosity a pris le gravier et les grains de sable (NASA/JPL-Caltech/MSSS). Perseverance a photographié la roche de Jezero (NASA/JPL-Caltech/ASU/MSSS). Le jeu choisit et tourne les fragments selon leur position sur Mars, puis les fond avec leurs voisins. Le soleil du jeu éclaire les petites pierres simulées. [Gravier de Gale, PIA16018](https://science.nasa.gov/photojournal/gravel-covered-martian-surface/) · [Roche de Jezero, PIA24627](https://science.nasa.gov/resource/perseverances-mastcam-z-images-intriguing-rocks/) · [Grains de sable, PIA20170](https://science.nasa.gov/photojournal/martian-sand-disturbed-by-rover-wheel/)

Les tuiles de `mars/data` se refabriquent avec `python3 scripts/build-mars.py megt90n000fb.img 8k_mars.jpg mars/data` (sources : [MOLA MEGDR](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html), domaine public ; [carte couleur Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0). Le relief fin se refabrique avec `python3 scripts/build-mars-relief.py Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif sortie/` ([source USGS](https://planetarymaps.usgs.gov/mosaic/Mars/HRSC_MOLA_Blend/), 11,4 Go, domaine public) : 128 paquets (un par case de 22,5°, environ 1 365 tuiles chacun) à déposer dans le bucket sous `relief/v1/`. L'îlot de Jezero se refabrique avec `python3 scripts/build-mars-island.py JEZ_hirise_soc_006_DTM_MOLAtopography_DeltaGeoid_1m_Eqc_latTs0_lon0_blend40.tif sortie/r11_3.bin jezero.bin` ([source USGS](https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/mars2020_trn/HiRISE/), 1,8 Go, domaine public) : un paquet de 20 Mo, à déposer à côté des autres. Le bucket doit être public et autoriser en CORS le site (GET, HEAD, en-têtes `*`). Les paquets s'envoient avec l'en-tête `Cache-Control: public, max-age=31536000, immutable` : un paquet ne change jamais, toute nouvelle version va dans un nouveau dossier (`relief/v2/`). Le rendu utilise [three.js](https://threejs.org) (MIT).

## Lancer en local

```bash
npm install
npm run serve          # http://localhost:8765
```

La caméra, la boussole et le GPS demandent du **HTTPS** sur mobile. Pour tester sur ton téléphone, ouvre un tunnel, par exemple `cloudflared tunnel --url http://localhost:8765`.

## Tests

```bash
npm test               # tests unitaires (node:test) : Soleil, ombre, quaternions, filtre, projection, TLE, orbites, contexte
npm run test:e2e       # tests de bout en bout (Playwright, réseau simulé) : verrouillage, changement de cible,
                       # libération, tremblement, liste, fiche, carte, secours CelesTrak, fluidité avec 9 000 satellites
```

Les deux suites tournent dans GitHub Actions à chaque push.

## Organisation

| Fichier | Rôle |
|---|---|
| `index.html` | Interface, rendu canvas, capteurs, animations |
| `core.js` | Calculs purs partagés avec les tests : Soleil, ombre, quaternions, filtre, projection, orbites |
| `kb.js` | Contexte éditorial des satellites, codes pays et sites de lancement |
| `land.js` | Contours des continents pour le globe (Natural Earth 110m) |
| `satellite.min.js` | [satellite.js](https://github.com/shashwatak/satellite-js) 5.0.0, propagation SGP4 |
| `sw.js`, `manifest.webmanifest` | PWA : installation et cache hors ligne |
| `scripts/fetch-tle.mjs` | Miroir des orbites, lancé toutes les 4 h par GitHub Actions |
| `tests/` | Tests unitaires et de bout en bout |

## Données et crédits

- Orbites (TLE) et catalogue des objets : [CelesTrak](https://celestrak.org). Les orbites passent par un miroir rafraîchi toutes les 4 h et restent 3 h en cache sur le téléphone ; le catalogue reste 30 jours en cache.
- Extraits encyclopédiques : [Wikipédia](https://fr.wikipedia.org), sous licence CC BY-SA, avec un lien vers chaque article.
- Contours des continents : [Natural Earth](https://www.naturalearthdata.com), domaine public, via world-atlas.
- Propagation : satellite.js (MIT).

## Limites connues

- La précision dépend de la boussole du téléphone : quelques degrés en général, davantage près d'objets métalliques ou d'une coque aimantée.
- Le champ de vision de la caméra varie selon les modèles : ajuste-le dans les réglages si les points glissent quand tu tournes.
- Les orbites ont quelques heures : une précision de l'ordre de la seconde d'arc n'est pas le but.
