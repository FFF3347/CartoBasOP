# Audit qualité & gouvernance — CartoBasOp

Analyse du 2026-12-16 · commit `7a0e0e772dc8851dc59d1106cb0b07acefbe3119` · périmètre : dépôt complet (`archive/multi-fichiers/` sources, `build-standalone.js`, `docs/`, `.github/workflows/ci.yml`).

**Méthode** : anomalies **avérées** = constatées dans le code/les fichiers ; **risques potentiels** = exposition structurelle non démontrée. Aucun secret, clé API ou donnée personnelle n'est reproduit ici.

## 1. Secrets et données sensibles

| Élément | Statut | Détail |
|---|---|---|
| Secrets / clés API dans le dépôt | ✅ **Aucun avéré** | Recherche `token|apiKey|secret|password|Bearer|Authorization` : seul un « token » de requête Overpass interne (osm-power.js:206), non secret. `.gitignore` exclut `dist/` et `.build-cache/`. |
| Données personnelles / métier commitées | ✅ **Aucune avérée** (choix volontaire) | README §🔒 : fichiers chantiers/BO/incidents lus localement, jamais committés. Vérifié : `data/` ne contient que GeoJSON de référence et cols. |
| Données dans le navigateur | ⚠️ **Risque potentiel** | IndexedDB conserve les 4 jeux métier au-delà de la session (storage.js). Conforme au choix « rien ne quitte la machine », mais l'utilisateur devrait être informé de la persistance locale. |

## 2. Qualité des données embarquées

| Élément | Statut | Détail |
|---|---|---|
| `cols-fr.json` (82 cols) | ⚠️ **Risque potentiel** | Liste **curatée manuellement** (`_meta.source`), régénération Overpass documentée (COLS.md) mais non automatisée → obsolescence/incomplétude possible. Validée par tests (schéma, bbox, doublons). |
| GeoJSON communes 40/64/65 | ✅ conforme | ~4,4 Mo embarqués, propriétés riches (population, siren, EPCI…), validés par tests (geojson-invalidation, geo-index). |
| Cohérence standalone vs sources | ✅ avéré | CI : `node build-standalone.js --check` à chaque push/PR (135 tests PASS). |

## 3. Anomalies de code liées aux données

| # | Anomalie | Statut | Où |
|---|---|---|---|
| 1 | **Valeurs codées en dur** : seuils métier (adjacence 5e-4°, proximité incident 2 km, pénalité col 20 min, `DEFAULT_BO`, palettes, 6 URL de tuiles, 5 miroirs Overpass) | avérée | bo-propose.js, state.js, map.js, osm-power.js. Partiellement réglables en UI (pénalité/proximité col uniquement). |
| 2 | **Détection de format fragile** : inférence par en-têtes/positionnel, détection de la colonne « Moyenne » par échantillonnage (30 lignes, seuil 80 %) | avérée (risque) | import-export.js `detectFromRawRows`, `adaptRowsForImport` |
| 3 | **Colonnes ignorées silencieusement** : incidents non géocodables (0/non numérique) sautés sans alerte ; colonnes source non retenues par `compactIncidentRow` | avérée | import-export.js |
| 4 | **Redondance structurelle maîtrisée** : sources multi-fichiers archivées + standalone généré ; la CI garantit la cohérence (pas de duplication divergente). | ✅ conforme | build-standalone.js, ci.yml |
| 5 | **Pas de validation d'intégrité des imports métier** (chantiers/BO/incidents) : pas de contrôle de doublons INSEE, de bornes de valeurs, de cohérence département | avérée (absence) | import-export.js |
| 6 | **Traçabilité** : bonne — chaque donnée métier est tracée vers fichier/fonction (cf. dictionnaire) ; historique des changements de périmètre BO **absent** | avérée (absence) | — |
| 7 | **Dépendances externes fragiles** : OSRM démo public (rate limits), 5 miroirs Overpass publics, tuiles ArcGIS/opentopomap, geo.api.gouv.fr | ⚠️ risque potentiel | state.js:274, osm-power.js, map.js. Replis prévus (estimation haversine, GeoJSON embarqué, miroirs, fichier local). |
| 8 | **Performance** : GeoJSON ~4,4 Mo parsés à la demande ; index géospatial en hash-grille ; cache OSRM ; build échoue si CDN down | ✅ conforme | state.js, build-standalone.js |
| 9 | **Doublons/obsolescence** : aucun jeu de données dupliqué dans le dépôt ; `archive/multi-fichiers` est la source unique, le standalone est dérivé | ✅ conforme | structure du dépôt |
| 10 | **Session « neuve » vs persistance** : README annonce un « écran neuf à chaque ouverture », mais IndexedDB/state_backup conservent les données entre sessions (migration rétrocompatible gérée) | ⚠️ incohérence doc/code à qualifier | README.md vs storage.js |

## 4. Synthèse

- **Forces** : aucune donnée métier ni secret dans le dépôt ; traitement 100 % local ; tests (135 PASS) + CI de cohérence build ; replis hors-ligne prévue sur la géographie.
- **Faiblesses** : cols curatés manuellement ; seuils codés en dur ; détection d'import par heuristiques ; incidents non rattachés exclus silencieusement ; colonnes incidents perdues à l'export ; persistance navigateur à documenter ; aucune historisation des reventilation.
