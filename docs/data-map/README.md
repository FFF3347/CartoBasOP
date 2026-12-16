# 📂 Data Map — Cartographie du patrimoine de données de CartoBasOp

Espace documentaire dédié à la cartographie, au dictionnaire, aux flux, à l'audit et à la feuille de route des données du projet.

- **Projet** : [FFF3347/CartoBasOP](https://github.com/FFF3347/CartoBasOP)
- **Date de dernière analyse** : **2026-12-16**
- **Commit GitHub de référence** : `7a0e0e772dc8851dc59d1106cb0b07acefbe3119` (branche `main`)
- **Granularité de comptage** : 1 nœud de `data-map.json` = 1 élément de donnée (fichier, champ, structure dérivée, config ou service). Les relations (`edges`) sont exclues des compteurs du tableau de bord. **Aucun indicateur n'est estimé : tous sont comptés sur le référentiel.**

## Contenu

| Fichier | Rôle |
|---|---|
| [`index.html`](index.html) | 🗺️ **Carte mentale interactive** (autonome, hors-ligne, zéro dépendance) : zoom/pan, repli des branches, recherche, filtres (niveau d'exploitation, source, ★ stratégique), relations, légende permanente, infobulles, panneau de détail au clic, isolation d'une famille, export SVG/PNG, plein écran, **tableau de bord** intégré. |
| [`data-map.json`](data-map.json) | Référentiel structuré **canonique** : 74 nœuds, 41 relations, métadonnées + code couleur. |
| [`data-dictionary.md`](data-dictionary.md) / [`data-dictionary.csv`](data-dictionary.csv) | Dictionnaire des données (lizible GitHub / exploitable tableur, UTF-8 BOM). |
| [`data-flows.md`](data-flows.md) | Flux de données (diagrammes Mermaid) : ruptures, dépendances, replis. |
| [`data-audit.md`](data-audit.md) | Audit qualité & gouvernance (anomalies avérées vs risques potentiels). |
| [`data-roadmap.md`](data-roadmap.md) | Opportunités évaluées, Quick Wins, feuille de route court/moyen/long terme. |
| [`inventory.js`](inventory.js) | Inventaire **automatique** (partie détectable : modules, fichiers data, tests, CI, commit). |
| [`build.js`](build.js) | Régénère `index.html` depuis `index.template.html` + `data-map.json` (pas de duplication manuelle des données). |
| [`data-map.auto.json`](data-map.auto.json) | Sortie de l'inventaire automatique (ne contient **aucune** annotation métier). |

## Utilisation

- **En ligne (GitHub Pages)** : ouvrir `docs/data-map/index.html` une fois le dépôt servi par Pages (ou tout hébergement statique).
- **Hors-ligne / local** : double-clic sur `index.html` — le référentiel est **inliné** dans la page : aucune requête réseau, aucune dépendance externe.
- **Régénération après modification de `data-map.json`** :
  ```bash
  node docs/data-map/build.js           # régénère index.html
  node docs/data-map/build.js --check   # vérifie que index.html est à jour (CI)
  node docs/data-map/inventory.js       # régénère data-map.auto.json
  node docs/data-map/inventory.js --check
  ```

## Pérennisation

- **Détectable automatiquement** (`inventory.js`) : liste des modules JS, fichiers data embarqués, nombre de tests, présence CI, commit courant, taille du standalone.
- **Qualification métier manuelle (préservée)** : niveaux d'exploitation 🟢🟠🔴🟣⚪, criticité ★, consommateurs, opportunités — tout reste dans `data-map.json`, que l'inventaire ne modifie jamais. Ainsi, une régénération automatique ne fait jamais perdre les annotations métier.
- **Historique** : `data-map.auto.json` + le commit Git de chaque révision de `docs/data-map/` tiennent lieu d'historique des évolutions.
- **Intégration CI facultative** : ajouter `node docs/data-map/build.js --check && node docs/data-map/inventory.js --check` dans `.github/workflows/ci.yml` pour détecter toute dérive.

## Confidentialité

Aucune donnée métier, aucun secret et aucune donnée personnelle ne figurent dans cet espace : les fichiers chantiers/BO/incidents restent lus localement dans le navigateur de l'utilisateur (voir README du projet, §🔒 Données).
