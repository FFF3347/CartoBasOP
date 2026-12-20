# CartoBasOp 🗺️

Cartographie et **reventilation des Bases Opérationnelles (BO)** par commune :
visualisez les chantiers (par code INSEE) et les incidents HTA géolocalisés,
simulez des rééquilibrages entre BO (« Proposer »), exportez le résultat
(CSV / Excel / dossier PDF).

**Un seul fichier HTML autonome** (`cartobasop-standalone.html`), utilisable **hors-ligne**
(fond GeoJSON local de secours pour les départements 40 / 64 / 65).

## ✨ Fonctionnalités

- **6 fonds de carte** (sélecteur déplaçable en bas à droite) : sans fond (sombre, défaut, hors-ligne), plan, plan sombre, courbes de niveau, altitude (hillshade), 🛰️ satellite.
- **Étude automatique** (« Proposer ») avec mode **limitrophe** (pas de trou interne) ; communes basculées marquées ★.
- **Passage des vallées** (France entière) : un trajet commune↔siège qui franchit un col (< 5 km du segment) est tagué « vallée via col X » avec **pénalité +20 min** (aussi sur les temps OSRM) — pénalité et proximité col (5 km) **réglables** dans la section Outils.
- **Effectifs par BO** (onglet EFFECTIFS du fichier BO) : colonne « Eff. » et ratios **« Ch./agent » / « Inc./agent » avant/après** (dégradé vert→orange dans le PDF).
- **Dossier PDF** : histogrammes, tableaux avant/après par BO/AI (dont Ch./agent et Inc./agent), délais de route (OSRM en ligne, estimation hors ligne) et vallées/cols (+20 min), cartes par BO — **menu de contenu** (Intégral par défaut, Synthèse seule, Cartes seules), téléchargé via le bandeau **« Enregistrer »** (aucune invite du navigateur).
- **Réseau élec. OSM** (HTB/HTA/BT/postes, live Overpass) **ou depuis un fichier local** (export Overpass JSON / GeoJSON) pour le hors-ligne.
- **Incidents HTA** géolocalisés, rattachés par périmètre puis par proximité (< 2 km), cumul toutes années affiché quel que soit le filtre.

## 🔗 Liens

- ▶️ **Application en ligne** (GitHub Pages) : https://fff3347.github.io/CartoBasOP/cartobasop-standalone.html
- 🏠 Page d'accueil en ligne : https://fff3347.github.io/CartoBasOP/
- 📦 **Fichier autonome** à télécharger (dans ce dépôt) : [`cartobasop-standalone.html`](cartobasop-standalone.html) — double-clic, aucune installation
- 📖 [Guide express](docs/guide-express-cartobasop.html) (aussi embarqué dans l'app, bouton « 📖 Guide »)
- 📘 **[Mode opératoire V3 (PDF)](docs/CartoBasOp_Mode_Operatoire_V3.pdf)** — 4 pages, préparation des données, analyse et export.
- 🖼️ **Flyer A4 V4** : [PDF](docs/CartoBasOp_Flyer_V4.pdf) · [PNG](docs/CartoBasOp_Flyer_V4.png)
- 🎨 **Bandeau V4 (1800 × 480)** : [SVG](docs/CartoBasOp_Bandeau_V4.svg) · [PNG](docs/CartoBasOp_Bandeau_V4_1800x480.png) · [Vignette](docs/vignette-cartobasop.svg)
- 📦 **[Kit documentaire V4 (ZIP)](docs/CartoBasOp_Kit_V4.zip)** — l'ensemble des supports de diffusion (actualisation du 20/12/2026).
- ✅ [Checklist de recette navigateur](docs/recette-standalone.md)
- 🆕 [Changelog](docs/CHANGELOG.md) (aussi embarqué dans l'app, bouton « 🆕 Nouveautés »)

> **Distribution officielle : le fichier autonome uniquement.** La version multi-fichiers
> (développement) est archivée dans [`archive/multi-fichiers/`](archive/multi-fichiers/README.md).

## 🚀 Utilisation rapide

1. Ouvrez `cartobasop-standalone.html` (ou le lien Pages ci-dessus).
2. Choisissez la zone (40 / 64 / 65, ou plusieurs départements en ligne).
3. Glissez vos fichiers dans la zone unique : **Chantiers**, **Bases Op.**, **Incidents**, GeoJSON — le type est détecté automatiquement.
4. Cliquez sur une commune, filtrez par BO, lancez **« Lancer l'étude automatique »**, exportez (CSV / Excel / PDF).

À chaque ouverture, l'application démarre sur un **écran neuf** : réimportez vos 3 fichiers à chaque session.

## 🛠️ Développement

Vanilla JS + Leaflet (CDN épinglées, inline dans le standalone). Aucune dépendance npm.

```bash
# tests (Node, sans dépendances ; sources archivées)
cd archive/multi-fichiers && for t in tests/*.test.js; do node "$t"; done   # tous les tests doivent passer (voir CI)

# régénérer + vérifier le fichier autonome (depuis la racine)
node build-standalone.js
node build-standalone.js --check

# vérifier les liens internes (markdown + src/href des sources HTML)
node scripts/check-links.js
```

CI GitHub Actions (`.github/workflows/ci.yml`) : tests + build + vérification du standalone + liens internes à chaque push.

## 📂 Structure

- `cartobasop-standalone.html` — **distribution officielle** (fichier autonome, généré par `build-standalone.js`)
- `docs/` — guide, flyer, vignette, bandeau, recette, data-map
- `archive/multi-fichiers/` — sources multi-fichiers archivées (`index.html`, `carte.html`, `css/`, `js/`, `tests/`, `data/`) pour maintenance et rebuild
- `build-standalone.js` — script de packaging (lit `archive/multi-fichiers/`, écrit le standalone à la racine)
- `scripts/` — outillage (`check-links.js` : vérification des liens internes, aussi en CI)

> Les répertoires générés `dist/` et `.build-cache/` sont ignorés (`.gitignore`) et supprimables à tout moment.

## 🔒 Données

Aucune donnée métier n'est embarquée ni committée : les fichiers chantiers / BO / incidents
sont lus localement dans le navigateur (session) et ne quittent jamais la machine.
