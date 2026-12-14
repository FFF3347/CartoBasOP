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
cd archive/multi-fichiers && for t in tests/*.test.js; do node "$t"; done   # 108 PASS / 0 FAIL

# régénérer + vérifier le fichier autonome (depuis la racine)
node build-standalone.js
node build-standalone.js --check
```

CI GitHub Actions (`.github/workflows/ci.yml`) : tests + build + vérification du standalone à chaque push.

## 📂 Structure

- `cartobasop-standalone.html` — **distribution officielle** (fichier autonome, généré par `build-standalone.js`)
- `docs/` — guide, flyer, vignette, bandeau, recette
- `archive/multi-fichiers/` — sources multi-fichiers archivées (`index.html`, `carte.html`, `css/`, `js/`, `tests/`, `data/`) pour maintenance et rebuild
- `build-standalone.js` — script de packaging (lit `archive/multi-fichiers/`, écrit le standalone à la racine)

## 🔒 Données

Aucune donnée métier n'est embarquée ni committée : les fichiers chantiers / BO / incidents
sont lus localement dans le navigateur (session) et ne quittent jamais la machine.
