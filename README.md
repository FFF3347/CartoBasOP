# CartoBasOp 🗺️

Cartographie et **reventilation des Bases Opérationnelles (BO)** par commune :
visualisez les chantiers (par code INSEE) et les incidents HTA géolocalisés,
simulez des rééquilibrages entre BO (« Proposer »), exportez le résultat
(CSV / Excel / dossier PDF).

**Un seul fichier HTML autonome** (`cartobasop-standalone.html`), utilisable **hors-ligne**
(fond GeoJSON local de secours pour les départements 40 / 64 / 65).

## 🔗 Liens

- ▶️ **Application en ligne** (GitHub Pages) : https://fff3347.github.io/CartoBasOP/cartobasop-standalone.html
- 🏠 Page d'accueil en ligne : https://fff3347.github.io/CartoBasOP/
- 📦 **Fichier autonome** à télécharger (dans ce dépôt) : [`cartobasop-standalone.html`](cartobasop-standalone.html) — double-clic, aucune installation
- 📖 [Guide express](docs/guide-express-cartobasop.html) (aussi embarqué dans l'app, bouton « 📖 Guide »)
- 🖼️ [Vignette](docs/vignette-cartobasop.svg) · [Flyer A4](docs/flyer-cartobasop.html) · [Bandeau 1800×480](docs/CartoBasOp_Bandeau_V3.svg)
- ✅ [Checklist de recette navigateur](docs/recette-standalone.md)

## 🚀 Utilisation rapide

1. Ouvrez `cartobasop-standalone.html` (ou le lien Pages ci-dessus).
2. Choisissez la zone (40 / 64 / 65, ou plusieurs départements en ligne).
3. Glissez vos fichiers dans la zone unique : **Chantiers**, **Bases Op.**, **Incidents**, GeoJSON — le type est détecté automatiquement.
4. Cliquez sur une commune, filtrez par BO, lancez **« Lancer l'étude automatique »**, exportez (CSV / Excel / PDF).

À chaque ouverture, l'application démarre sur un **écran neuf** : réimportez vos 3 fichiers à chaque session.

## 🛠️ Développement

Vanilla JS + Leaflet (CDN épinglées, inline dans le standalone). Aucune dépendance npm.

```bash
# tests (Node, sans dépendances)
for t in tests/*.test.js; do node "$t"; done   # 108 PASS / 0 FAIL

# régénérer + vérifier le fichier autonome
node build-standalone.js
node build-standalone.js --check
```

CI GitHub Actions (`.github/workflows/ci.yml`) : tests + build + vérification du standalone à chaque push.

## 📂 Structure

- `index.html` / `carte.html` — accueil et application (SPA)
- `js/` — modules classiques (state, map, import-export, bo-propose, pdf-export, osm-power, storage…)
- `data/communes-{40,64,65}.geojson` — fonds de secours hors-ligne (données publiques INSEE/IGN)
- `docs/` — guide, flyer, vignette, bandeau, recette
- `cartobasop-standalone.html` — **distribution officielle** (généré par `build-standalone.js`)

## 🔒 Données

Aucune donnée métier n'est embarquée ni committée : les fichiers chantiers / BO / incidents
sont lus localement dans le navigateur (session) et ne quittent jamais la machine.
