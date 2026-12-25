# CartoBasOp — mode opératoire (version texte)

> **Brouillon à valider par Fred — ne pas diffuser avant validation.**
> Version texte synchronisée le 2026-12-25 avec le [guide express](guide-express-cartobasop.html) et le README actuels. Elle complète, sans le remplacer, le [mode opératoire PDF V3](CartoBasOp_Mode_Operatoire_V3.pdf) (4 pages). ⚠️ Écart flyer V4 / modop V3 signalé dans [FLYER-MODOP.md](FLYER-MODOP.md) : à trancher avant diffusion comme ensemble synchronisé. Aucune fonction nouvelle n'est décrite ici.

## Principe

Visualisez à l'échelle communale l'activité de vos Bases Opérationnelles (chantiers par code INSEE, incidents localisés par coordonnées X/Y), comparez les charges et simulez vos nouveaux découpages territoriaux — y compris hors-ligne grâce au fond GeoJSON local de secours (départements 40 / 64 / 65).

À chaque ouverture, l'application démarre sur un écran neuf : réimportez vos fichiers à chaque session. Les fichiers sont lus localement dans le navigateur et ne quittent jamais la machine.

## 1. Démarrer en 4 étapes

1. **Choisir le secteur** : depuis l'accueil, cliquez sur le département (40, 64 ou 65), ou utilisez le menu « Autres départements » pour charger plusieurs départements simultanément, y compris hors 40/64/65 (en ligne ; hors-ligne : 40/64/65 uniquement).
2. **Importer les fichiers** : une seule zone de glisser-déposer en haut de la barre latérale. Déposez vos fichiers (.xlsx, .csv, .geojson) — Chantiers, Bases Op., Incidents ou scénario sont détectés automatiquement d'après le contenu.
3. **Explorer la carte** : clic sur une commune, recherche par nom / code INSEE, filtres par BO ; tout se pilote depuis la barre latérale.
4. **Simuler et exporter** : « Proposer » pour rééquilibrer les BO (section 3), puis exportez le résultat (section 4).

Application en ligne : https://fff3347.github.io/CartoBasOP/cartobasop-standalone.html — ou double-clic sur `cartobasop-standalone.html`, aucune installation.

## 2. Fonctionnalités clés au quotidien

- **Commune & affectation BO** : clic sur une commune (ou recherche par nom / code INSEE) pour voir ses chiffres et changer sa BO. Ctrl + clic pour sélectionner plusieurs communes d'un coup.
- **Incidents** : points colorés par année sur la carte ; pop-up « Incident HTA » (BIE, date, départ HTA, régime, siège, cause, clients coupés, INSEE). Sélecteur « Incidents affichés » : Rien / année / Tout cumulé (les tableaux de résultat affichent toujours le cumul de toutes les années).
- **Légende & filtres** : filtrez par tranches de volume de chantiers et par BO ; bouton « Écarter les BO » pour séparer visuellement les périmètres.
- **Indicateur affiché sur la carte** : choisissez la colonne de chantiers à colorer ; par défaut, l'année la plus récente est présélectionnée (hors colonne « moyenne »).
- **Synthèse (panneau « Analyse »)** : histogrammes État initial / État modifié (même échelle verticale) + Variation par BO, tableau par BO (communes, écart, incidents), mis à jour en temps réel.
- **Fonds de carte** : sélecteur en bas à droite (déplaçable) : Sans fond (sombre, défaut, hors-ligne), Plan, Plan sombre, Courbes de niveau, Altitude (hillshade), Satellite — les fonds en ligne nécessitent Internet.
- **Réseau électrique (OSM)** : HTB, HTA, BT, tension inconnue, postes source, postes HTA/BT — chargement en ligne, ou fichier local (export Overpass JSON ou GeoJSON) pour le hors-ligne.
- **Communes basculées** : étoile ★ + nom au centre de chaque commune basculée, sur la carte et dans le dossier PDF.
- **Effectifs par BO** (onglet EFFECTIFS du fichier BO) : colonne « Eff. » et ratios « Ch./agent » / « Inc./agent » avant/après.
- **Passage des vallées** : un trajet commune↔siège qui franchit un col (< 5 km du segment) est tagué « vallée via col X » avec pénalité +20 min ; pénalité et proximité du col réglables dans la section Outils.

## 3. Lancer l'étude automatique (onglet « Proposer »)

Un menu déroulant choisit le cas (un seul à la fois), puis le bouton « Lancer l'étude automatique » applique le cas choisi :

- **Toute destination (hors AI comprise)** : rééquilibrage vers n'importe quelle BO, y compris en dehors de l'AI (Agence Interventions) initiale ; communes enclavées ou non limitrophes acceptées.
- **Même AI · limitrophes** : bascules entre BO d'une même AI ; la commune doit être limitrophe de la BO cible et en périphérie de sa BO d'origine (aucun « trou » au cœur d'une BO).
- **Même AI · enclaves** : idem, mais la commune peut être enclavée (non limitrophe de sa BO cible).

Base de calcul : nombre de chantiers de l'année affichée sur la carte. Objectif : ramener chaque BO vers sa propre cible (moyenne rognée de ses années précédentes, valeurs min et max exclues), pas un niveau commun à toutes les BO. Les propositions ne portent que sur les chantiers.

Contraintes : commune siège de la BO verrouillée, BO source toujours connexe, une seule bascule par commune. Scénario réversible : annulation par commune, « Annuler les propositions » ou « Réinitialiser BO ».

Modes « même AI » : ajoutez une colonne Agence Interventions (ou AI) dans votre fichier Bases Op. (une AI par BO), puis réimportez-le.

## 4. Exporter le résultat

- **Bascules (CSV)** : communes basculées triées par Ancienne BO, avec BO origine/cible, AI origine/cible, dérive et indicateur d'enclave.
- **Nouvelles BO (Excel)** : uniquement les communes basculées, triées par Ancienne BO, avec Ancienne BO / Nouvelle BO / Ancienne AI / Nouvelle AI.
- **Dossier (PDF)** : histogrammes, tableaux avant/après par BO/AI (dont Ch./agent et Inc./agent), délais de route (OSRM en ligne, estimation hors ligne) et vallées/cols, cartes par BO ; menu de contenu (Intégral par défaut, Synthèse seule, Cartes seules), téléchargé via le bandeau « Enregistrer ».

Le périmètre affiché est respecté : seules les BO cochées figurent dans les tableaux, cartes et incidents du dossier.

## Références

- Flyer V4 : [PDF](CartoBasOp_Flyer_V4.pdf) · [version texte](flyer.md)
- Guide express : [guide-express-cartobasop.html](guide-express-cartobasop.html)
- Index et écart de version : [FLYER-MODOP.md](FLYER-MODOP.md)
