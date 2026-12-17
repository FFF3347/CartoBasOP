# Feuille de route & opportunités — CartoBasOp

Analyse du 2026-12-16 · commit `7a0e0e772dc8851dc59d1106cb0b07acefbe3119`.
Chaque proposition est évaluée : **valeur métier (V)**, **intérêt utilisateur (U)**, **faisabilité (F)**, **complexité (C)**, **dépendances (D)**, **risques (R)**, **priorité**. Échelle : ●●● fort / ●● moyen / ● faible. Les Quick Wins (QW) sont à forte valeur et faible effort.

## 1. Opportunités par donnée sous-exploitée / non exploitée / manquante

| # | Donnée concernée | Proposition concrète | V | U | F | C | D | R | Priorité |
|---|---|---|---|---|---|---|---|---|---|
| O1 | `population` (geojson, 🔴) | **Indicateurs par habitant** : chantiers/hab et incidents/hab par BO, comparables avant/après (tableau + histogramme PDF) | ●●● | ●●● | ●●● | ● | aucune (donnée déjà là) | faible | **P1 — QW** |
| O2 | `Nb clients coupés` (🟠) | **Pondérer les incidents par clients coupés** dans le poids « Proposer » et agréger un indicateur de fiabilité (clients coupés cumulés par BO/année, type SAIDI simplifié) | ●●● | ●●● | ●● | ●● | colonne déjà importée | faible | **P1 — QW** |
| O3 | `Cause`, `Régime`, `Départ HTA`, `Siège` (🟠) | **Analyse des causes d'incidents** : Pareto des causes par BO/année dans le panneau et le PDF | ●● | ●●● | ●●● | ● | aucune | faible | **P1 — QW** |
| O4 | `cols-fr.json` (🟠) | **Automatiser la régénération** des cols via Overpass (requête déjà documentée dans COLS.md) : script + CI mensuelle optionnelle | ●● | ●● | ●● | ●● | accès Overpass en CI | moyen (rate limits CI) | P2 |
| O5 | Colonne « Moyenne » chantiers (🟠) | Proposer la **moyenne comme indicateur par défaut** quand aucune colonne annuelle n'est détectée (au lieu de masquée) | ●● | ●● | ●●● | ● | aucune | faible | **P2 — QW** |
| O6 | `Libellé EPCI` (BO) + `codeEpci` (communes) (🔴) | **Croisement EPCI** : regrouper/filtrer les stats par EPCI (tableaux PDF + filtre panneau) | ●● | ●● | ●● | ●● | deux champs déjà présents | faible | P2 |
| O7 | Hors-ligne : estimation haversine (🟣) | **Temps de trajet hors-ligne de qualité** : embarquer un mini-graphe routier ou un cache de temps OSRM persistant (IndexedDB) | ●●● | ●● | ● | ●●● | graphe routier local lourd | moyen (taille) | P3 |
| O8 | Audit trail (🟣) | **Historiser les reventilation** : journal local (IndexedDB) des moves par date, exportable | ●●● | ●● | ●● | ●● | aucun | faible (local) | P2 |
| O9 | Série chantiers (🟣) | **Historique des imports** : conserver les métriques des N dernières sessions pour calculer des tendances | ●● | ●● | ●● | ●● | persistance locale | moyen (stockage) | P3 |
| O10 | `Couleur` fichier BO (⚪), `Concession` (⚪) | **Qualifier puis exploiter** : appliquer la couleur du fichier BO si fournie, afficher Concession dans le détail commune | ● | ●● | ●●● | ● | décision métier | faible | **P3 — QW** |
| O11 | AI / modes sameAgency | **Nouveaux indicateurs par AI** dans le PDF (déjà amorcé) + comparaison inter-AI | ●● | ●● | ●● | ●● | colonne AI facultative | faible | P2 |
| O12 | OSRM (🟠) | **Mise en cache persistante des temps OSRM** (au-delà de la session) pour le hors-ligne partiel | ●● | ●● | ●● | ●● | IndexedDB | faible | P2 |

## 2. Quick Wins (forte valeur, faible effort)

1. **O1 — Ratios par habitant** (population déjà embarquée, calcul local immédiat).
2. **O2 — Pondération incidents par clients coupés** + indicateur fiabilité cumulé.
3. **O3 — Pareto des causes d'incidents** (colonne déjà lue).
4. **O5 — Moyenne chantiers comme indicateur par défaut** quand pas d'année détectée.
5. **O10 — Couleur/Concession du fichier BO** affichées (décision de qualification incluse).

## 3. Feuille de route priorisée

- **Court terme (0–1 mois)** : QW O1, O2, O3, O5, O10 ; documenter la persistance IndexedDB (point audit #10) ; alerte quand des incidents sont non rattachés (audit #3).
- **Moyen terme (1–3 mois)** : O4 (régénération auto des cols), O6 (croisement EPCI), O8 (audit trail local), O11 (indicateurs AI), O12 (cache OSRM persistant).
- **Long terme (3–6 mois)** : O7 (temps de trajet hors-ligne de qualité), O9 (historique multi-sessions des chantiers).

## 4. Synthèse exécutive

1. **Forces** : traitement 100 % local, aucune donnée métier/secret dans le dépôt, tests + CI solides (135 PASS), replis hors-ligne géographiques, architecture mono-fichier maintenable.
2. **Données les plus stratégiques (★)** : code INSEE (clé de jointure), contours communaux, fichier BO + `bo`/`originalBO`, chantiers (métriques annuelles), incidents + `accidents{année}`, sièges de BO, `cols-fr.json`, état de session (moves/propositions).
3. **Principales sous-exploitations** : `population`, « Nb clients coupés », Cause/Régime/Départ/Siège, colonne « Moyenne », liste de cols manuelle, OSRM non persistant.
4. **Données manquantes à forte valeur** : indicateurs par habitant (calcul pur), audit trail des reventilation, temps de trajet hors-ligne de qualité, série longue des chantiers.
5. **Risques** : dépendances externes publiques (OSRM/Overpass/tuiles) avec replis ; heuristiques d'import fragiles ; persistance navigateur à documenter ; cols manuels.
6. **Top 5 opportunités** : O1, O2, O3, O4, O8.
7. **Quick Wins** : O1, O2, O3, O5, O10 (tous faisables sans dépendance externe, en lecture seule sur des données déjà présentes).
