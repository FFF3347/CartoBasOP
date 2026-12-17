# Dictionnaire des données — CartoBasOp

- **Projet** : FFF3347/CartoBasOP — cartographie / reventilation des Bases Opérationnelles (BO) par commune.
- **Date d'analyse** : 2026-12-16 · **Commit de référence** : `7a0e0e772dc8851dc59d1106cb0b07acefbe3119`.
- **Source canonique** : [`data-map.json`](data-map.json) (74 éléments). La version tableur est [`data-dictionary.csv`](data-dictionary.csv) (générée, UTF-8 BOM).
- **Granularité retenue** : un élément = un fichier, un champ/colonne, une structure dérivée, une config ou un service externe référencé.
- **Niveaux** : 🟢 exploité · 🟠 sous-exploité · 🔴 non exploité · 🟣 manquant · ⚪ à qualifier. **★** = donnée stratégique.
- Les liens ci-dessous pointent vers le dépôt GitHub (`archive/multi-fichiers/…` = sources ; `cartobasop-standalone.html` = distribution officielle générée).

## 1. Référentiel géographique communal (`geo.communes`)

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| Communes GeoJSON dept 40 | 🟢 | ★ | embarqué — [`archive/multi-fichiers/data/communes-40.geojson`](https://github.com/FFF3347/CartoBasOP/blob/main/archive/multi-fichiers/data/communes-40.geojson) | GeoJSON (327 communes) | Fond de carte hors-ligne (Landes) | `fetchDepartmentGeoJSONWithFallback` (state.js) |
| Communes GeoJSON dept 64 | 🟢 | ★ | embarqué — [`communes-64.geojson`](https://github.com/FFF3347/CartoBasOP/blob/main/archive/multi-fichiers/data/communes-64.geojson) | GeoJSON (~1,9 Mo) | Fond hors-ligne (Pyrénées-Atlantiques) | idem |
| Communes GeoJSON dept 65 | 🟢 | ★ | embarqué — [`communes-65.geojson`](https://github.com/FFF3347/CartoBasOP/blob/main/archive/multi-fichiers/data/communes-65.geojson) | GeoJSON (~1,3 Mo) | Fond hors-ligne (Hautes-Pyrénées) | idem |
| API geo.api.gouv.fr | 🟢 | ★ | externe — `https://geo.api.gouv.fr/departements/{dept}/communes?format=geojson&geometry=contour` | GeoJSON live | Source géographique principale, tout département | state.js:768 |
| GeoJSON importé | 🟢 | | fichier local — zone de dépôt | GeoJSON | Découpage communal personnalisé | `detectTypeFromGeoJSON` |
| `nom` | 🟢 | ★ | `properties.nom` | texte | Nom affiché, recherche, règle du siège de BO | sidebar.js, main.js, pdf-export.js |
| `code` (INSEE) | 🟢 | ★ | `properties.code` | texte 5 chiffres | **Clé de jointure universelle** communes/chantiers/BO/incidents | `getCommuneInsee` (state.js) |
| `codeDepartement` | 🟢 | | `properties.codeDepartement` | texte 2 chiffres | Filtre par département | state.js, main.js |
| `population` | 🔴 | | `properties.population` | entier | Présente, **jamais exploitée** (listes d'exclusion uniquement) | aucun |
| `siren` | 🔴 | | `properties.siren` | texte 9 chiffres | Présente, non exploitée | aucun |
| `codeEpci` | 🔴 | | `properties.codeEpci` | texte | Présente, non exploitée | aucun |
| `codeRegion` | 🔴 | | `properties.codeRegion` | texte | Présente, non exploitée | aucun |
| `codesPostaux` | 🔴 | | `properties.codesPostaux` | tableau | Présente, non exploitée | aucun |
| Géométrie contour | 🟢 | ★ | `geometry` des features | polygone GeoJSON | Rendu carte, point-in-polygone, frontières partagées | map.js, state.js, bo-propose.js |
| Centroïde / bbox | 🟢 | | calculé — `geometryBBox` | [lon,lat] | Ancrage marqueurs, temps de trajet, étiquettes BO | map.js, pdf-export.js, bo-spread.js |
| Index géospatial | 🟢 | | calculé — `buildGeoSpatialIndex` (state.js:113) | hash grille en mémoire | Rattachement point → commune, invalidé à chaque changement de GeoJSON | `matchIncidentToCommune` |

## 2. Cols / vallées (`geo.cols`)

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| `cols-fr.json` | 🟠 | | embarqué — [`data/cols-fr.json`](https://github.com/FFF3347/CartoBasOP/blob/main/archive/multi-fichiers/data/cols-fr.json) | JSON | 82 cols **curatés manuellement** ; régénération Overpass documentée ([`COLS.md`](https://github.com/FFF3347/CartoBasOP/blob/main/archive/multi-fichiers/data/COLS.md)) mais non automatisée | `vallees.js` |
| Métadonnées cols (`proximite_km`, `_meta`) | 🟢 | | embarqué | JSON | Seuil de proximité par défaut (5 km), provenance | `vallees.js proximityKm()` |
| Tag « vallée via col X » + pénalité | 🟢 | | calculé — `vallees.js` | texte + min | +20 min (réglable) sur trajets inter-vallées | pdf-export.js, badge inter-vallées |

## 3. Chantiers (`metier.chantiers`) — import utilisateur, jamais committé

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| Fichier chantiers | 🟢 | ★ | fichier local (navigateur) — `import-export.js` | XLSX/CSV (en-têtes ou positionnel) | Travaux par commune et par année | `handleChantierFileImport` |
| INSEE (chantiers) | 🟢 | ★ | colonne « INSEE » / position A | texte 5 chiffres | Jointure chantiers → communes | `mergeChantiersIntoCommunes` |
| Colonnes par année | 🟢 | ★ | en-têtes année ou « Année N » | numérique | Indicateur courant, dérive, graphiques | `getChantierMetricColumns`, sidebar.js |
| Colonne « Moyenne » | 🟠 | | dernière colonne si = moyenne | numérique | Détectée mais **masquée par défaut** | `isMoyenneColumn` |
| `travaux2024` (dérivé) | 🟢 | | `properties.travaux2024` | numérique | Colonne historique de dérive (défaut : « 2024 ») | bo-propose.js, analysis-panel.js |
| `travaux2026Projete` (dérivé) | 🟢 | | `properties.travaux2026Projete` | numérique | Colonne projetée (défaut : « 2026 »/« projeté ») | bo-propose.js |
| Indicateur courant + dérive (`currentMetric`, `driftColumns`) | 🟢 | | `AppState`, persisté en session | nom de colonne | Choix utilisateur des colonnes affichées | main.js |

## 4. Bases Opérationnelles (`metier.bo`) — import utilisateur, jamais committé

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| Fichier BO (« Frontières AI BO ») | 🟢 | ★ | fichier local — 9 colonnes positionnelles A–I | XLSX/CSV | Périmètre communal de chaque BO, AI, effectifs | `handleBOFileImport` |
| `Département` | 🟢 | | colonne A | 2 chiffres | Filtre au département étudié | `deptFilter()` |
| `INSEE` (BO) | 🟢 | ★ | colonne B | 5 chiffres | Jointure BO → communes | `mergeBOsIntoCommunes` |
| `Commune` | 🟢 | | colonne C | texte | Libellé affiché | sidebar.js |
| `Libellé Concession` | ⚪ | | colonne D | texte | Lue, **aucun usage identifié** | aucun |
| `Agence Intervention` (AI) | 🟢 | | colonne E (« Agence »/« AI ») | texte | Tableaux PDF par AI, modes « sameAgency » | `getBOAgencies`, pdf-export.js |
| `Base Opérationnelle` (BO) | 🟢 | ★ | colonne F | texte | Identifiant métier cœur du reventilation | `rebuildBOListFromData`, bo-propose.js |
| `Couleur` (fichier) | ⚪ | | colonne G | code couleur | Lue ; l'app utilise sa palette interne `BO_PALETTE` | boColors |
| `Libellé EPCI` | 🔴 | | colonne H | texte | Non exploitée | aucun |
| `Libellé Unité Urbaine` | 🔴 | | colonne I | texte | Non exploitée | aucun |
| Effectifs (onglet EFFECTIFS, « Eff. ») | 🟢 | | 2ᵉ feuille du classeur → `AppState.boStaff` | nombre par BO | Ratios Ch./agent, Inc./agent avant/après (PDF) | `getBOEffectif`, pdf-export.js |
| Listes dérivées (`boList`, `boColors`, `visibleBOs`) | 🟢 | ★ | `AppState` | listes | Jeu de BO actifs, couleurs, visibilité | rebuildBOListFromData, sidebar.js, map.js |
| Affectation `bo` / `originalBO` | 🟢 | ★ | `properties.bo`, `properties.originalBO` | texte | Avant/après reventilation ; base des exports | updateCommuneBO, bo-propose.js |

## 5. Incidents HTA (`metier.incidents`) — import utilisateur, jamais committé

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| Fichier incidents HTA | 🟢 | ★ | fichier local (préambule toléré) | XLSX/CSV | Incidents géolocalisés multi-années | `handleIncidentFileImport` |
| `Longitude X` / `Latitude Y` | 🟢 | ★ | colonnes normalisées | numérique, **Lambert-93 (EPSG:27572)** | Géolocalisation ; conversion proj4 → WGS84 | `mergeIncidentsIntoCommunes` |
| `Date-heure` | 🟢 | ★ | colonne « Date-heure » | date / texte / série Excel | Année d'agrégation, filtres, couleurs | incident-years.js `getYear` |
| `Numéro BIE` | 🟢 | | ligne compacte | texte | Identifiant incident (pas de dédoublonnage) | `compactIncidentRow` |
| `Départ HTA` | 🟢→🟠 | | ligne compacte | texte | Conservé ; aucun filtre/analyse par départ | `compactIncidentRow` |
| `Régime d'incident` | 🟢→🟠 | | ligne compacte | texte | Conservé ; non analysé | `compactIncidentRow` |
| `Siège` | 🟢→🟠 | | ligne compacte | texte | Conservé ; non analysé | `compactIncidentRow` |
| `Cause` | 🟢→🟠 | | ligne compacte | texte | Conservée ; pas d'analyse (Pareto) | `compactIncidentRow` |
| `Nb clients coupés au déclenchement` | 🟠 | | ligne compacte | entier | **Non agrégé ni pondéré** (pas d'indicateur de fiabilité) | `compactIncidentRow` |
| Autres colonnes source | 🔴 | | lignes brutes | divers | Non retenues (seules 9 colonnes compactées) | aucun |
| `accidents{année}` par commune | 🟢 | ★ | `properties.accidents` | objet année→entier | Cœur de la carte, des stats et du poids « Proposer » | mergeIncidentsIntoCommunes, bo-propose.js |
| Compteurs de rattachement | 🟢 | | `AppState.matchedIncidentsCount / matchedProximityCount` | entiers | Badge qualité du rattachement (périmètre, sinon proximité < 2 km) | main.js |

## 6. Réseau électrique OSM (`metier.reseau-osm`)

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| Overpass live (5 miroirs) | 🟠 | | `overpass-api.de` + 4 miroirs — osm-power.js | JSON Overpass | Couches HTB/HTA/BT/postes en ligne (rate limits possibles) | osm-power.js |
| Fichier local réseau | 🟢 | | `AppState.osmPowerLocal` (mémoire session) | Overpass JSON / GeoJSON | Mode hors-ligne | `parseLocalPowerFile` |
| Couches dérivées HTB/HTA/BT/postes | 🟢 | | couches Leaflet | features internes | Affichage carte + légende | map.js |

## 7. État applicatif & persistance (`applicatif.etat`)

| Libellé | Niveau | ★ | Source / emplacement | Format | Description | Consommateurs |
|---|---|---|---|---|---|---|
| Préférences légères (sessionStorage, `LIGHT_KEYS`) | 🟢 | | navigateur — clé `cartobasop:<dept>` | JSON | Filtres, métrique, couleurs, réglages vallée, moves (session) | storage.js |
| Données lourdes (IndexedDB `cartobasop` v1, stores `state`/`state_backup`) | 🟢 | | navigateur | JSON | Persistance des 4 jeux (communes, chantiers, BO, incidents) + backup ; **rien ne quitte la machine** | storage.js |
| Mouvements (`moves`, `proposalMoves`, enclaves, adjacency) | 🟢 | ★ | `AppState` | objets | Scénario avant/après, base des exports | bo-propose.js, main.js |
| Cache temps de trajet | 🟢 | | `driveTimeCache` | map clé→min | Évite les appels OSRM répétés | `osrmDriveMinutes` |
| Département choisi (accueil) | 🟢 | | sessionStorage `selectedDeptCode` | texte | Pré-sélection du département | home.js |

## 8. Configuration & constantes (`applicatif.config`)

| Libellé | Niveau | ★ | Source / emplacement | Format | Description |
|---|---|---|---|---|---|
| Constantes codées en dur | 🟠 | | state.js, bo-propose.js | littéraux JS | `DEFAULT_BO` (« Hors périmètre BO »), `BO_PALETTE`, seuils (adjacence 5e-4°, proximité incident 2 km, pénalité col 20 min) — partiellement réglables en UI |
| Fonds de carte (6 URL de tuiles) | 🟢 | | map.js | URL | ArcGIS ×4 + opentopomap ; mode « sans fond » hors-ligne |
| Librairies CDN inlinées au build | 🟢 | | build-standalone.js + cache `.build-cache` | JS/CSS inlinés | Standalone autonome ; le build **échoue** si un CDN est injoignable |

## 9. Restitutions (`restitutions.exports`)

| Libellé | Niveau | ★ | Source / emplacement | Format | Description |
|---|---|---|---|---|---|
| Export CSV communes déplacées | 🟢 | | `exportMovedCommunesCSV` | CSV | Scénario de reventilation |
| Export Excel nouveaux BO | 🟢 | | `exportNewBOsExcel` | XLSX | Périmètres après reventilation |
| Dossier PDF | 🟢 | ★ | `pdf-export.js` | PDF | Histogrammes, tableaux avant/après par BO/AI, ratios effectifs, délais (OSRM/estimation), vallées, cartes |

## 10. Services externes (`externes.services`)

| Libellé | Niveau | ★ | Source | Format | Description |
|---|---|---|---|---|---|
| OSRM public | 🟠 | | `https://router.project-osrm.org/route/v1/driving/` | JSON | Temps de trajet réels (serveur démo, rate limits) ; repli estimation haversine |
| Serveurs de tuiles | 🟢 | | map.js | tuiles raster | Fonds de carte en ligne |

## 11. Données manquantes identifiées (`donnees-manquantes`) — 🟣 (propositions, aucune n'existe dans le dépôt)

| Libellé | Description | Piste |
|---|---|---|
| Indicateurs par habitant | `population` présente mais jamais croisée | Ratios chantiers/hab, incidents/hab |
| Série temporelle longue des chantiers | Seules les colonnes du fichier importé sont lues | Historiser les imports successifs |
| Temps de trajet hors-ligne de qualité | Estimation à vol d'oiseau seule hors-ligne | Graphe routier local (OSRM/Valhalla offline) |
| Régénération auto de `cols-fr.json` | Requête Overpass documentée, mais manuelle | CI mensuelle ou script dédié |
| Audit trail des reventilation | Aucun historique persistant des changements de BO | Historiser sessions/exports |
| GeoJSON embarqués hors 40/64/65 | Hors-ligne limité à 3 départements | Embarquer d'autres départements (import local déjà possible) |
| Indicateurs de fiabilité (SAIDI/SAIFI…) | « Nb clients coupés » jamais agrégé | Agréger par BO/année |
