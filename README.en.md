# SatSky

[Français](README.md) · **English**

Explore Mars in your browser on foot, in a rover, aboard a hover barge or by jet. The mountains and canyons you cross take their shape from maps made by space missions.

**[Explore Mars in 3D](https://thomaspoum.github.io/satsky/mars/)** · **[Choose a vehicle](#vehicles)**

## Mars in 3D

Follow the cliffs of Valles Marineris, fly over the delta where Perseverance landed or pick a spot on Mars and touch down. Spacecraft have measured the heights and photographed the surface. SatSky combines those observations to show what the landscape might look like from a place no camera has visited. [Explore Mars in your browser](https://thomaspoum.github.io/satsky/mars/)

[![A canyon wall cut by gullies recedes to the left in SatSky. The canyon floor is just visible through the haze.](docs/mars-panorama-valles.png)](https://thomaspoum.github.io/satsky/docs/mars-panorama-valles.png)

*Valles Marineris, 11.9° S, 64.5° W, at 11:10 local solar time. From 8.2 km above the ground, you can pick out the ridges between the gullies. [Open the full-size screenshot (2,932 × 1,458 pixels)](https://thomaspoum.github.io/satsky/docs/mars-panorama-valles.png).*

### Mount Sharp from rover height

| Curiosity’s Mastcam panorama | SatSky from the same spot |
|:---:|:---:|
| [<img src="docs/mars-mont-sharp-curiosity.jpg" width="440" alt="Curiosity’s photograph of Mount Sharp. The rounded ridge drops in two steps to the right.">](docs/mars-mont-sharp-curiosity.jpg) | [<img src="docs/mars-mont-sharp-satsky.jpg" width="440" alt="Mount Sharp on foot in SatSky, with the same shoulder to the right of the visible summit.">](docs/mars-mont-sharp-satsky.jpg) |

Trace the ridge from left to right. It rises, rounds off, then forms a shoulder before it drops. On **20 September 2012**, the 45th Martian day of its mission, Curiosity photographed this slope from the floor of Gale crater. In SatSky, the camera looks southeast from eye level at **4.5904° S, 137.4453° E**. Both views show a crop around the ridge. On the left, the slope keeps the colours Mastcam recorded. The mission team extended the sky using the patches the camera captured. On the right, SatSky uses its own colour map and calculates the light. [Original panorama, NASA/JPL-Caltech/MSSS](https://www.jpl.nasa.gov/images/pia16769-mount-sharp-panorama-in-raw-colors/) · [Curiosity’s positions, NASA](https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_waypoints.json)

### Olympus Mons from Mars Express and SatSky

| Mars Express HRSC camera | SatSky looking straight down |
|:---:|:---:|
| [<img src="docs/mars-caldeira-esa.jpg" width="440" alt="Mars Express view of the Olympus Mons caldera. A small round hollow sits at the lower left, below several nested arcs.">](docs/mars-caldeira-esa.jpg) | [<img src="docs/mars-caldeira-satsky.jpg" width="440" alt="The same caldera in SatSky, with the small hollow and arcs in the same orientation as in the photograph.">](docs/mars-caldeira-satsky.jpg) |

Start at the small round hollow at the lower left. Follow its rim to the right, then up to the two arcs that overlap at the top. **Mars Express** photographed the summit on 21 January 2004 from an altitude of 273 km. SatSky shows it from about 108 km above the terrain, with south at the top as in the photograph. The elevation data give the rings and terraces their shape. The shadows change with the solar time you set in the game.

*Left photo © ESA/DLR/FU Berlin (G. Neukum). The crop retains the CC BY-SA 3.0 IGO licence. [Full photograph and mission caption](https://www.esa.int/ESA_Multimedia/Images/2004/02/Detail_of_the_complex_caldera_of_Olympus_Mons) · [Licence](https://creativecommons.org/licenses/by-sa/3.0/igo/)*

### The Jezero delta from the side

| USGS perspective view from CTX orbital photographs | SatSky flying west |
|:---:|:---:|
| [<img src="docs/mars-delta-usgs.jpg" width="440" alt="USGS view of the fan-shaped delta. A round crater marks its centre and a valley cuts through the crater rim in the background.">](docs/mars-delta-usgs.jpg) | [<img src="docs/mars-delta-satsky.jpg" width="440" alt="The Jezero delta in SatSky, with the round crater, the uneven front of the delta and the gap in the distant rim.">](docs/mars-delta-satsky.jpg) |

The round crater on the delta is about **one kilometre across**. Behind it, a valley opens through the rim. In front, several lobes of the delta reach out onto the plain. The USGS stitched together CTX photographs and projected them into perspective for the view on the left. On the right, SatSky uses its own tiles. For this flight, **Relief ×2** doubles the terrain heights to bring out the edges of the delta. [Original view and method, NASA/MSSS/USGS, public domain](https://www.usgs.gov/media/images/jezero-crater-mars-1)

<details>
<summary>How small a feature can you recognise? A look at Valle Grande</summary>

| Curiosity at Valle Grande | SatSky from the rover’s position |
|:---:|:---:|
| [<img src="docs/mars-valle-grande-curiosity.jpg" width="440" alt="Curiosity’s tracks run between two buttes. The north rim of Gale crater appears in the haze.">](docs/mars-valle-grande-curiosity.jpg) | [<img src="docs/mars-valle-grande-satsky.jpg" width="440" alt="In SatSky, the floor of Gale stretches to the distant rim, with smoother slopes in the foreground.">](docs/mars-valle-grande-satsky.jpg) |

Curiosity took this panorama on 1 and 2 August 2026. NASA published this detail with the colours adjusted for Earth-like lighting. In SatSky the view starts at **4.8210° S, 137.3856° E**, the rover’s position when it began the panorama. The camera looks roughly north-northwest. Both views show the floor of Gale and its distant rim. The 200 m elevation grid misses the small buttes on either side of the pass. Curiosity’s tracks appear in the photograph. Its 100 mm telephoto camera can also pick out individual layers and boulders from the landing site. [Valle Grande, figure A, NASA/JPL-Caltech/MSSS](https://science.nasa.gov/mars/curiosity-reaches-1-kilometer-elevation-gain/) · [Telephoto view, NASA/JPL-Caltech/MSSS](https://www.jpl.nasa.gov/images/pia16104-focusing-the-100-millimeter-mastcam/)

</details>

### Where does the landscape come from as you descend?

**Shape, surface markings and colour come from three sources.** An elevation map gives a ridge its shape. An orbital photograph shows the light and dark bands on its flank. A colour map supplies the tint. A photograph can reveal a band even where the height measurements are too far apart to tell how high it stands.

| Camera view | What the browser can show |
|---|---|
| **The whole globe** | The large basins and volcanoes take their shape from **MOLA**, the laser altimeter aboard *Mars Global Surveyor*. It timed how long light took to travel from the spacecraft to the ground and back. The game first opens a coarse grid, then loads sections of the bundled map at 32 points per degree, or about **1.85 km between points at the equator**. The colours come from the Solar System Scope world map. [NASA MOLA archive](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html) · [Colour map, CC BY 4.0](https://www.solarsystemscope.com/textures/) |
| **A region or a large canyon** | The **USGS** global elevation map adds detail on a **200 m grid**. It combines MOLA measurements with stereo views from **HRSC**, the camera aboard ESA’s *Mars Express*, wherever those views exist. Two views of a slope from different angles let scientists calculate its height. The detail varies with the observations available. [USGS MOLA–HRSC map](https://astrogeology.usgs.gov/search/map/mars_mgs_mola_mex_hrsc_blended_dem_global_200m) |
| **Low flight** | Black-and-white images from **CTX**, aboard *Mars Reconnaissance Orbiter*, show valleys, dunes and rock layers. SatSky uses the **beta01** mosaic from Caltech’s Murray Lab at about **5 m per pixel**. The game applies the image contrast to its colour map. Towards the poles it fades out CTX between about 62° and 75° latitude to soften the seams between image strips. [CTX mosaic used in SatSky, NASA/JPL/MSSS/Caltech/Esri](https://astro.arcgis.com/arcgis/rest/services/OnMars/CTX/MapServer?f=pjson) |
| **Close to the ground in a photographed strip** | **HiRISE**, another camera on the same spacecraft, shows detail at **25 cm to 1 m per pixel**, depending on the image. This mosaic uses red-band images published through 2018 and covers about **3% of Mars**. Elsewhere, CTX provides the best photograph in the game where it has coverage. Zooming further on foot enlarges the available pixels. [HiRISE mosaic used in SatSky, NASA/JPL/University of Arizona/USGS/Esri](https://astro.arcgis.com/arcgis/rest/services/OnMars/HiRISE/MapServer?f=pjson) |
| **Near the Jezero delta** | Here the game also has **local elevation data** from the HiRISE stereo model prepared for the Mars 2020 landing. The source grid has a spacing of **1 m**. In SatSky the spacing reaches **1.6 m between points** across an area of about **20 × 21 km** and blends it into the global terrain at the edges. At Gale or Candor Chasma, you can see a HiRISE photograph while driving on the global 200 m terrain. [USGS Jezero elevation model](https://astrogeology.usgs.gov/search/map/mars_2020_terrain_relative_navigation_hirise_dtm_mosaic) |

**Same height, different maps.** At 624 m above the **Delta de Jezero** starting point, the tile under the camera showed CTX and HiRISE with about **3 m between elevation points**. At **Dunes de Gale**, the same framing also loaded CTX and HiRISE, with **200 m between elevation points**. Those values describe the spacing of the measurements. Their absolute position has a separate uncertainty. Esri reports that some strips in this HiRISE mosaic may be several hundred metres out of place.

### How tiles load

A tile is a piece of a map with a latitude, a longitude and a level of detail. The browser starts with two halves of the planet. When a tile takes up too much of the screen, the browser splits it into four and repeats the process for the tiles in view. A nearby cliff may need dozens of small tiles while a distant slope fits in one. The game bases this choice on distance, field of view and screen resolution.

Watch **Au-dessus du sol** (height above ground) as you descend. **Altitude** measures height from the Martian reference surface, the *areoid*. In a deep basin, your altitude can be negative while you are still flying high above the floor.

In a measured descent over Jezero, the camera looked straight down in a **1,440 × 900** window at a device pixel ratio of 1. The tile beneath it went from **level 8 at 100 km** to **level 11 at 10 km**, then **level 14 at 1 km**, where HiRISE appeared. At **300 m**, the overhead zoom reached its limit and the game showed **level 16**. On foot you can see **level 17** underfoot, as in the Gale crater screenshots. At that level, one tile pixel spans about **16 cm at the equator**. The imagery service can enlarge a coarser photograph to fill that grid. [Tile selection and rendering](mars/mars.js)

The site supplies the colour map, the MOLA heights and the slopes used to light the globe. Finer elevations come from Cloudflare R2 and photographs from Esri. For the global terrain, SatSky reads a pack index, then requests just the bytes for the tile it needs. Finer levels store the difference from the previous level. The browser reconstructs the heights and joins the points into triangles. When you drive a rover, it also prepares the terrain under the wheels and along your path. [Global terrain preparation](scripts/build-mars-relief.py) · [Jezero terrain](scripts/build-mars-island.py) · [Rover tile priorities](mars/rover-tiles.js)

If you approach quickly, a photograph may look blurry or a slope may look smooth at first. The browser keeps the best tile it has while the next four load. Images and heights can arrive at different times. If Esri or R2 is unavailable, you can keep exploring with the data bundled with the site.

### What SatSky adds

- **Sky and light.** The browser lights the slopes for the solar time and season you choose. It calculates the dust haze and the blue glow near the setting Sun, and places the stars in the sky. In **Réglages** (settings), keep **Relief** at **×1** for true vertical proportions. In orbit you can exaggerate the heights up to ×10 to bring out slopes.
- **Detail under the wheels.** The game adds small variations in slope when calculating light. At close range it also uses textures from photographs taken by Curiosity, Perseverance and Ingenuity. Slope, CTX contrast and, where available, regional **TES** measurements of how the ground retains heat guide the choice of sand, gravel or rock slabs. The game places the individual stones. To see the effect of the close-up textures, untick **Grain du sol simulé** in **Réglages**. [TES measurements, NASA/PDS](https://pds-geosciences.wustl.edu/missions/mgs/tesspecial.html) · [Gravel photographed by Curiosity](https://science.nasa.gov/photojournal/gravel-covered-martian-surface/) · [Sand ripples photographed by Ingenuity](https://science.nasa.gov/photojournal/ingenuitys-view-of-sand-ripples-during-flight-70/)
- **Terraforming.** The **Terraformation** slider starts at zero. Raise it and water fills the mapped basins, starting in Hellas and the northern plains. Rivers follow flow paths calculated from MOLA slopes. The lakes, vegetation and northern ocean belong to this fictional scenario. [How rivers and lakes are calculated](scripts/build-mars-water.py)

### Set out to explore

| Along the cliffs of Candor Chasma | Above the terraces of Olympus Mons |
|:---:|:---:|
| [<img src="docs/mars-panorama-candor.jpg" width="440" alt="A flight past the dark layers of Candor Chasma in SatSky. A long cliff fills the horizon.">](docs/mars-panorama-candor.jpg) | [<img src="docs/mars-panorama-olympus.jpg" width="440" alt="In SatSky, the stepped walls at the summit of Olympus Mons form arcs stretching to the horizon.">](docs/mars-panorama-olympus.jpg) |

Both screenshots show the terrain at **Relief ×1**. On the left, the camera flies about **7 km** above the ground. CTX photographs show the light and dark layers in the foreground. On the right, the camera follows the caldera rim about **15 km** above the ground. Click either view to enlarge it. The controls below use the French labels you will see in the game.

1. **Pick a landscape.** Open **Explorer → Les plus beaux sites**. Try **Candor Chasma** for its cliffs, **Delta de Jezero** for fine terrain or **Sommet d’Olympus Mons** for its volcanic hollows. Each site card gives the coordinates and the resolution of both the photograph and the elevation data. **Voir en orbite** takes you above the site. **Voler en jet** starts you in flight. **Se poser ici** takes you to the vehicle dock, where you can choose a vehicle or set out on foot (**Partir à pied**). To start elsewhere, select **Se poser** on the globe and tap a landing spot.
2. **Find a HiRISE strip.** In **Explorer**, tick **Voir les zones HD sur le globe** to see the turquoise coverage strips. **HD la plus proche** checks the imagery around the point you are looking at and verifies that a photograph covers the suggested site. Once on the ground, open **Destination** to search around you or follow one of your saved markers.
3. **Mark your route.** In **Outils → Repères**, place and name your own markers. The browser saves them on this device. Choose **Mesurer** and click two spots, or add more for a route with several legs. The distance follows the curve of a sphere with a radius of **3,389.5 km**. The elevation change is the height at the last point minus the height at the first.

| Mode | Controls |
|---|---|
| **Free view** | Drag to move. Use the scroll wheel or pinch to zoom. Right-drag or use two fingers to orbit the point you are looking at. Shift-drag to look around. Use WASD or ZQSD to move the camera, R to rise and F to descend. |
| **On foot** | Drag to look around. Walk with the arrow keys, WASD/ZQSD or the touch joystick. Click a spot on the ground to walk there. **Repartir** takes you back to free view above the terrain. |

<details>
<summary>Data sources and preparation scripts</summary>

The [starting site catalogue](mars/data/atlas/sites.json) lists the coordinates of the places in the menu. The [atlas previews](scripts/build-mars-atlas.py) come from the same HiRISE service as the photographs you see in flight.

| Data to rebuild | Files and sources |
|---|---|
| Base globe | The [bundled tile script](scripts/build-mars.py) reads the MOLA file `megt90n000fb.img` and Solar System Scope’s `8k_mars.jpg` colour map (CC BY 4.0). It prepares the colours, elevations and slopes. |
| Fine terrain | The [global terrain script](scripts/build-mars-relief.py) splits `Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif` into 128 packs. The [Jezero script](scripts/build-mars-island.py) uses the 1 m HiRISE model and the global pack that contains the delta. Both scripts list their source files and commands. |
| Close-up textures | The [ground texture](scripts/build-mars-ground.py) and [terrain field](scripts/build-mars-ground-fields.py) scripts prepare the bundled images. Sources include the slabs at [Old Soaker](https://science.nasa.gov/photojournal/mars-rovers-mastcam-view-of-possible-mud-cracks/), [rocks at Jezero](https://science.nasa.gov/resource/perseverances-mastcam-z-images-intriguing-rocks/) and [Ingenuity’s view of Séítah](https://science.nasa.gov/photojournal/flight-12-view-of-south-seitah/). |

To rebuild the maps from mission data, run these commands from the repository root.

```bash
python3 scripts/build-mars.py megt90n000fb.img 8k_mars.jpg mars/data
python3 scripts/build-mars-relief.py Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif sortie/
python3 scripts/build-mars-island.py JEZ_hirise_soc_006_DTM_MOLAtopography_DeltaGeoid_1m_Eqc_latTs0_lon0_blend40.tif sortie/r11_3.bin jezero.bin
```

The browser reads packs under `relief/v1/` in a public R2 bucket. Put `jezero.bin` next to the global packs. The CORS rule must allow the site’s origin, the methods `GET` and `HEAD`, and headers `*`. Serve each file with `Cache-Control: public, max-age=31536000, immutable`. To publish new data, use a new directory such as `relief/v2/` and update `FINE_URL` in `mars/mars.js`.

SatSky renders Mars with three.js. [MIT licence](mars/three.LICENSE)

</details>

## Vehicles

At the dock (**Le quai**), all four vehicles share the same scale. Tap a vehicle or use the arrows to move along the dock and see its top speed. Choose **Inspecter** to orbit it and zoom with the scroll wheel or two fingers. Choose **Embarquer** to set off. Once on the ground, **Destination → Rejoindre le quai** lets you change vehicles. **Repartir** takes you back to free view, about 20 km above the terrain.

| Light rover · Gale crater | Heavy transporter · Jezero delta |
|:---:|:---:|
| [<img src="docs/mars-rover-leger.jpg" width="440" alt="The six-wheeled light rover on the floor of Gale crater, with Mount Sharp on the horizon.">](https://thomaspoum.github.io/satsky/docs/mars-rover-leger.jpg) | [<img src="docs/mars-transporteur.jpg" width="440" alt="The eight-wheeled transporter seen almost side-on in front of the buttes and ridges of Jezero.">](https://thomaspoum.github.io/satsky/docs/mars-transporteur.jpg) |

| 240 m hover barge · Low flight | Alizé jet · Valles Marineris |
|:---:|:---:|
| [<img src="docs/mars-barge.jpg" width="440" alt="The barge skims the plain with its twin bows pointing left. A shadow stretches beneath the hull and dust trails behind the stern.">](https://thomaspoum.github.io/satsky/docs/mars-barge.jpg) | [<img src="docs/mars-jet-alize.jpg" width="440" alt="Alizé’s wings and twin tail fins from above, with the cliffs of Valles Marineris behind them.">](https://thomaspoum.github.io/satsky/docs/mars-jet-alize.jpg) |

Click a thumbnail for the **1,920 × 1,080** screenshot. SatSky simulates the vehicles, their tyre tracks and the dust. Maps of Mars supply the terrain under the wheels and wings.

- **The light rover** has six wheels, turns tightly and brakes quickly. Take it around the foot of a butte. Its top speed is **144 km/h**.
- **The heavy transporter** has eight wheels and a higher cab. It reaches **250 km/h** on flat ground. Leave more room to turn or stop.
- **The hover barge** is **240 m** long. It rises ahead of ridges and kicks up two trails of dust as it skims the ground. Hold **↑ + Shift** or push the joystick all the way forward to reach **1,800 km/h**. Press **C** to look out over the twin bows from the bridge. [See the barge in flight](docs/mars-barge.jpg)
- **The Alizé jet** flies at **120 to 2,400 km/h**. Follow a canyon at low speed to see its walls from the side, then accelerate towards the next one.

**Driving a rover.** Steer with the arrow keys or the touch joystick. Hold **Shift** to boost and press **Space** to brake. While moving forward, press **V** or tap **Régulateur** to hold your speed. Press **C** or open **Caméra → Vue cockpit** for the driver’s view.

**Flying the jet with a mouse.** Click the sky and move the white circle towards the gap you want to fly through. The yellow marker shows where the jet is heading. Aim at the horizon to hold your altitude. **Esc** releases the mouse. If your browser declines to capture it, hold the left button to steer. On a touchscreen, use the joystick to turn and set your speed. Open **Pilotage** to set your cruise speed and altitude. [Rover controls](mars/rover.js) · [Alizé flight controls](mars/jet.js)

## Run locally

```bash
npm install
npm run serve
```

Open [Mars on your computer](http://localhost:8765/mars/).

## Tests

```bash
npm test
npm run test:e2e
```

GitHub Actions runs both suites on every push.
