# Flux de données — CartoBasOp

Analyse du 2026-12-16 · commit `7a0e0e772dc8851dc59d1106cb0b07acefbe3119`.
Chaîne type : **Source → Acquisition → Validation → Transformation → Stockage → Exploitation → Restitution**.

## 1. Flux principal (session navigateur, 100 % local)

```mermaid
flowchart LR
    subgraph SOURCES["Sources"]
        U1["Fichier chantiers<br/>(XLSX/CSV, local)"]
        U2["Fichier BO<br/>(XLSX/CSV, local)"]
        U3["Fichier incidents HTA<br/>(XLSX/CSV, local)"]
        U4["GeoJSON communes importé<br/>(optionnel)"]
        API["API geo.api.gouv.fr<br/>(communes, tout dept)"]
        EMB["GeoJSON embarqués 40/64/65<br/>(repli hors-ligne)"]
        OSM["Overpass (5 miroirs) /<br/>fichier local réseau"]
    end

    subgraph ACQ["Acquisition & validation"]
        DET["Détection auto du type<br/>(en-têtes / positionnel / GeoJSON)"]
        VAL["Validation schéma GeoJSON<br/>+ normalisation clés (INSEE)"]
        L93["Conversion Lambert-93 → WGS84<br/>(proj4, EPSG:27572)"]
    end

    subgraph STOCK["Stockage (navigateur uniquement)"]
        IDB["IndexedDB « cartobasop »<br/>state + state_backup (4 jeux)"]
        SS["sessionStorage (préférences LIGHT_KEYS)"]
        MEM["Mémoire : AppState,<br/>index géospatial, driveTimeCache"]
    end

    subgraph TRANSFO["Transformations"]
        J1["Jointure chantiers → communes<br/>(INSEE) : métriques + travaux2024/2026"]
        J2["Jointure BO → communes :<br/>bo / originalBO, boList, AI"]
        J3["Rattachement incidents → communes :<br/>périmètre, sinon proximité < 2 km,<br/>agrégé par année (accidents{an})"]
        PROP["Moteur « Proposer » :<br/>adjacence, poids chantiers/incidents,<br/>objectifs, mode limitrophe"]
        VAL2["Vallées : col < 5 km du segment<br/>→ tag + pénalité (déf. +20 min)"]
        DRIVE["Temps de trajet : OSRM live<br/>ou estimation haversine hors-ligne"]
    end

    subgraph EXPLOIT["Exploitation"]
        CARTE["Carte Leaflet (6 fonds)"]
        PAN["Panneau d'analyse :<br/>tableaux BO, stats, filtres"]
        PDF["Dossier PDF<br/>(avant/après, AI, effectifs,<br/>délais, vallées, cartes)"]
        XLSX["Export CSV / Excel"]
    end

    U1 --> DET
    U2 --> DET
    U3 --> DET
    U4 --> VAL
    API --> VAL
    EMB -. repli .-> VAL
    OSM --> CARTE
    DET --> IDB
    VAL --> IDB
    IDB --> SS
    IDB --> MEM
    MEM --> J1 & J2 & J3
    U3 --> L93 --> J3
    J1 & J2 & J3 --> PROP
    PROP --> VAL2 & DRIVE
    J1 & J2 & J3 & PROP & VAL2 & DRIVE --> CARTE & PAN
    PROP --> PDF & XLSX
```

## 2. Points de vigilance identifiés sur les flux

```mermaid
flowchart TD
    A["Incidents non rattachés<br/>(hors périmètre, > 2 km)"] -->|exclus des compteurs commune| B["Comptabilisés uniquement dans<br/>matchedIncidentsCount"]
    C["Colonnes incidents non retenues<br/>(compactIncidentRow = 9 colonnes)"] -->|perdues à l'export| D["Export CSV/PDF appauvri<br/>vs fichier source"]
    E["OSRM serveur démo public"] -->|rate limit / indisponible| F["Repli silencieux :<br/>estimation haversine (à vol d'oiseau)"]
    G["Overpass (5 miroirs publics)"] -->|tous en échec| H["Couche réseau indisponible<br/>(repli : fichier local)"]
    I["API geo.api.gouv.fr en échec"] -->|repli| J["GeoJSON embarqués<br/>limité aux dept 40/64/65"]
    K["Changement de GeoJSON importé"] --> L["Invalidation de l'index géospatial<br/>(invalidateAfterGeoJSONChange)"]
```

## 3. Synthèse des ruptures et risques

| # | Point du flux | Constat (vérifié dans le code) | Risque |
|---|---|---|---|
| 1 | Rattachement incidents | Périmètre d'abord, proximité < 2 km sinon ; non rattachés exclus des communes (`mergeIncidentsIntoCommunes`, import-export.js) | Sous-estimation silencieuse si coordonnées Lambert-93 erronées (valeurs 0 ignorées sans alerte) |
| 2 | Export incidents | `compactIncidentRow` ne conserve que 9 colonnes | Perte de colonnes métier à l'export |
| 3 | Temps de trajet | OSRM public en ligne ; haversine hors-ligne (`osrmDriveMinutes`, state.js:276) | Désynchronisation OSRM vs estimation ; pas de graphe routier local |
| 4 | Réseau OSM | 5 miroirs Overpass publics, aucune garantie de dispo | Couche indisponible en ligne ; fichier local perdu à la fermeture de l'onglet |
| 5 | Géographie | Repli embarqué = 40/64/65 uniquement | Hors-ligne impossible ailleurs |
| 6 | Persistance | IndexedDB conserve les 4 jeux au-delà de la session ; sessionStorage en session seule | Données métier restent dans le navigateur (conforme au choix de confidentialité, mais à documenter pour l'utilisateur) |
| 7 | Cols | Liste manuelle (82 cols), régénération Overpass manuelle | Obsolescence / incomplétude de `cols-fr.json` |

*Aucune donnée ne transite vers un service externe : les fichiers métier sont lus localement dans le navigateur (README, section 🔒 Données). Seules les requêtes géographiques (API gouv, OSRM, Overpass, tuiles) partent en réseau.*
