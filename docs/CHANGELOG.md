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

### Dernières améliorations (déc. 2026, lots suivants)

- **Bouton « 🚀 Proposer » en CTA pleine largeur** : dégradé + halo lumineux, **pulsation tant qu'aucune proposition n'est active** (s'arrête après un calcul, reprend après « Annuler »/« Réinitialiser »), pastille 🚀 sur l'onglet « Proposer ».
- **Partie « col » consolidée** : liste `cols-fr.json` dédupliquée et triée (82 cols), **validée par les tests** (schéma, bbox France, doublons) ; règle « commune-siège » unique partagée badge/PDF ; régénération Overpass documentée dans `data/COLS.md`.
- **Réglages vallées persistés** : pénalité col (min) et proximité col (km) réglables dans Outils, conservés au rechargement.
- **Valeurs par défaut des cols précisées dans l'UI** : les champs « Vallées » (Outils) affichent désormais explicitement les défauts — **pénalité +20 min, proximité 5 km** (libellés, placeholders et texte d'aide ; champ vide = valeur par défaut).
- **Page d'accueil repensée** (structure type page d'accueil MoulinetteRetraiteIEG) : hero avec bandeau + CTA (ouvrir en ligne / télécharger le fichier autonome / dépôt), badges, sections « À quoi ça sert », « Fonctionnalités » (cartes), « Utilisation en 3 étapes » avec sélection du département, « Confidentialité », « Sources des données », FAQ et pied de page — thème sombre et parcours existants conservés.
- **Landing page à la racine du site** : `index.html` racine généré par `build-standalone.js` (bandeau + boutons liens vers l'outil, le guide et le dépôt) — la racine du dépôt n'ayant pas d'`index.html`, GitHub Pages y servait auparavant le README ; `--check` couvre désormais ce fichier.
- **Flyer A4 mis à jour** (`docs/flyer-cartobasop.html`) : page d'accueil en ligne (bandeau + boutons), option de couleur des incidents selon le nb de clients coupés (blanc→noir), valeurs par défaut des cols explicites (+20 min / 5 km, réglables).
- **Page racine = page générale du projet** (landing avec bandeau, explication du projet, « En bref », liens) ; le CTA « 🚀 Ouvrir l'outil en ligne » mène à l'**accueil de l'outil avec les départements 40 / 64 / 65 en grand** (le standalone ne force plus la vue carte : celle-ci s'ouvre via `?dep=…` ou en cliquant une carte département).
- **Accueil de l'outil allégé** : retour à une home légère (titre, description courte, 3 grosses cartes 40/64/65 + « autres départements », topbar guide/missions/app en ligne/dépôt) — les sections longues (fonctionnalités, FAQ, sources) restent sur la page générale racine.
- **Standalone : le haut de la page d'accueil est supprimé** — la page démarre directement à « ✨ Fonctionnalités » (plus de topbar/hero/« À quoi ça sert ») ; les liens utilitaires (guide, missions, nouveautés, app en ligne, dépôt) sont déplacés dans le pied de page ; le choix des départements 40/64/65 reste dans « Utilisation en 3 étapes ».
- **Postes sources OSM corrigés** : un `power=substation` sans tag `substation` ni `voltage` est désormais classé **poste HTA/BT** (et non plus poste source) — on ne compte comme postes sources que `substation=transmission` ou tension > 50 kV (plus plant/generator). Sur 40/64/65, le compte retombe à ~72 postes sources au lieu de centaines.
- **Export PDF : les incidents exportés sont limités aux BO affichées (cochées)** — le top sièges/causes filtrait déjà sur le périmètre ; il filtre désormais aussi sur les BO visibles (avant/après bascule), comme les tableaux par BO. Le PDF l'indique en clair : « Export : seuls les N incident(s) situés sur une BO affichée (cochée) sont comptés dans ce dossier ».
- **Audit global** : README (compteur de tests figé remplacé par une formulation stable), guide express + flyer (règle « incidents limités aux BO affichées » documentée), lien guide corrigé en dev multi-fichiers (`../../docs/…`), nouveau `scripts/check-links.js` exécuté en CI (liens Markdown + src/href des sources HTML).
- **Nettoyage du dépôt** : artefacts générés non suivis supprimés (`dist/`, `.build-cache/`, déjà dans `.gitignore`) ; historique git compacté (`git gc --aggressive --prune=now` : `.git` 73 Mo → 4,5 Mo) ; README à jour (commande `check-links`, répertoire `scripts/`, note sur les répertoires générés).`
- **Documentation 100 % HTML** : suppression des PDF obsolètes (`CartoBasOp_Flyer_V3.pdf/.png`, `CartoBasOp_Mode_Operatoire_V2.pdf`) — seuls les documents HTML (`flyer-cartobasop.html`, `guide-express-cartobasop.html`, `recette-standalone.md`, `CHANGELOG.md`) sont maintenus à jour.
- **Pastilles incidents colorées selon l'impact** : case à cocher « ⚡ Couleur selon le nb de clients coupés » dans les filtres « Incidents affichés » — une couleur unique par incident, indépendante de l'année, du blanc au noir selon les clients coupés (blanc ≤ 99, jaune ≤ 499, orange ≤ 999, rouge ≤ 4 999, noir ≥ 5 000) ; légende d'échelle affichée et préférence conservée en session.

