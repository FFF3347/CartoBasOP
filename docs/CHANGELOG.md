# Changelog — CartoBasOp

## 2026-12 — version publique (GitHub Pages)

- **Application en ligne** : https://fff3347.github.io/CartoBasOP/ (boutons « ▶ App en ligne » / « ★ Code source » sur la page d'accueil).
- **6 fonds de carte** (sélecteur déplaçable, en bas à droite par défaut) : sans fond (sombre, hors-ligne), plan, plan sombre, courbes de niveau, altitude (hillshade), 🛰️ satellite.
- **Mode « limitrophe »** pour l'étude automatique : pas de « trou » interne dans une BO (la commune déplacée doit être en périphérie de sa BO d'origine).
- **Passage des vallées (France entière)** : trajet commune↔siège franchissant un col (< 5 km du segment) tagué « vallée via col X », **pénalité +20 min** (aussi sur les temps OSRM) — pénalité et proximité **réglables** dans la section Outils.
- **Effectifs par BO** (onglet EFFECTIFS du fichier BO) : colonne « Eff. », ratios **Ch./agent** et **Inc./agent avant/après** en dégradé vert→orange dans le PDF.
- **Dossier PDF** : menu « Contenu du dossier PDF » (**Intégral** par défaut, Synthèse seule, Cartes seules) ; téléchargement via le bandeau **« Enregistrer »** (plus d'invite « télécharger plusieurs fichiers » du navigateur) ; tableaux non scindés, titres solidaires des tableaux.
- **Réseau électrique OSM** : couches HTB/HTA/BT/tension inconnue/postes en live (Overpass, miroirs automatiques) **ou depuis un fichier local** (export Overpass JSON / GeoJSON) pour le hors-ligne.
- **Incidents HTA** : rattachement par périmètre puis par proximité (< 2 km) ; le tableau affiche le **cumul de toutes les années** quel que soit le filtre d'affichage.
- **Distribution officielle** : un seul fichier autonome `cartobasop-standalone.html` (les sources multi-fichiers sont archivées dans `archive/multi-fichiers/`).
- **Nouveautés embarquées** : ce changelog est affiché dans l'app (bouton « 🆕 Nouveautés » de la page d'accueil).
