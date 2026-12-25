# CartoBasOp — flyer (version texte)

> **Brouillon à valider par Fred — ne pas diffuser avant validation.**
> Version texte synchronisée le 2026-12-25 avec le flyer V4 ([PDF](CartoBasOp_Flyer_V4.pdf) · [HTML](https://fff3347.github.io/CartoBasOP/docs/flyer-cartobasop.html)) et le README. Voir l'index [FLYER-MODOP.md](FLYER-MODOP.md), notamment l'écart flyer V4 / modop V3 signalé.

## CartoBasOp

Cartographie et reventilation des Bases Opérationnelles (BO) par commune : visualisez les chantiers (par code INSEE) et les incidents HTA géolocalisés, simulez des rééquilibrages entre BO (« Proposer »), exportez le résultat (CSV / Excel / dossier PDF).

Un seul fichier HTML autonome (`cartobasop-standalone.html`), utilisable hors-ligne (fond GeoJSON local de secours pour les départements 40 / 64 / 65), aussi en ligne via la page d'accueil : https://fff3347.github.io/CartoBasOP/

## Le problème

Comment répartir les communes entre BO pour équilibrer la charge de chantiers, sans casser les périmètres historiques ni les Agences Interventions ? Les essais manuels (tableur + cartes) sont longs, subjectifs et sources d'erreurs ; aucun outil ne croise chantiers, incidents HTA géolocalisés et territoire.

## En 3 étapes

1. Ouvrez `cartobasop-standalone.html` (double-clic, aucune installation) ou l'application en ligne.
2. Choisissez la zone (40 / 64 / 65, ou plusieurs départements en ligne) et glissez vos fichiers dans la zone unique : Chantiers, Bases Op., Incidents, GeoJSON — le type est détecté automatiquement.
3. Cliquez sur une commune, filtrez par BO, lancez « Lancer l'étude automatique », exportez (CSV / Excel / PDF).

À chaque ouverture, l'application démarre sur un écran neuf : réimportez vos fichiers à chaque session.

## Fonctionnalités (d'après le README)

- 6 fonds de carte : sans fond (sombre, défaut, hors-ligne), plan, plan sombre, courbes de niveau, altitude (hillshade), satellite.
- Étude automatique (« Proposer ») avec mode limitrophe (pas de trou interne) ; communes basculées marquées ★.
- Passage des vallées (France entière) : trajet commune↔siège franchissant un col tagué « vallée via col X » avec pénalité +20 min, réglable dans la section Outils.
- Effectifs par BO : colonne « Eff. » et ratios « Ch./agent » / « Inc./agent » avant/après.
- Dossier PDF : histogrammes, tableaux avant/après par BO/AI, délais de route, vallées/cols, cartes par BO ; menu de contenu (Intégral par défaut, Synthèse seule, Cartes seules).
- Réseau électrique OSM (HTB/HTA/BT/postes) en ligne ou depuis un fichier local pour le hors-ligne.
- Incidents HTA géolocalisés, rattachés par périmètre puis par proximité.

## Données

Aucune donnée métier n'est embarquée ni committée : les fichiers chantiers / BO / incidents sont lus localement dans le navigateur (session) et ne quittent jamais la machine.

## Pour aller plus loin

- [Guide express](guide-express-cartobasop.html) (aussi embarqué dans l'app, bouton « Guide »)
- [Mode opératoire V3 (PDF)](CartoBasOp_Mode_Operatoire_V3.pdf) — ⚠️ écart de version avec ce flyer V4, voir [FLYER-MODOP.md](FLYER-MODOP.md)
- Version texte du modop : [modop.md](modop.md)
