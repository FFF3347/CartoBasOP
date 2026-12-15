# Recette manuelle — version autonome (`cartobasop-standalone.html`)

Fichier testé : `cartobasop-standalone.html` à la racine du dépôt (ouvrir en **double-clic**, sans serveur).
 navigateur utilisé : ____________  date : ____________  testeur : ____________

Cochez chaque étape. En cas d'échec, notez le symptôme exact + capture d'écran.

## 1. Ouverture locale du fichier
- [ ] À chaque ouverture du fichier : écran neuf (aucune commune basculée/étoilée de l'étude précédente, aucun fichier réimporté automatiquement).
- [ ] La page s'ouvre sans erreur dans la console (F12 → Console : aucune erreur rouge).
- [ ] La page d'accueil s'affiche (choix de département 40 / 64 / 65 ou saisie libre, compteur de communes sur chaque carte).
- [ ] Bouton « 🆕 Nouveautés » : la fenêtre affiche l'historique des versions embarqué (changelog) ; Échap la ferme.

## 2. Chargement des cartes et données
- [ ] Choisir le département 65 : la carte des communes s'affiche (contours colorés par BO).
- [ ] Le panneau indique « 469 communes » (badge en haut de la sidebar).
- [ ] Cliquer sur une commune : le popup affiche nom, INSEE, BO.
- [ ] Sélecteur de fonds en bas à droite de la carte (déplaçable à la souris ; un simple clic ne le fait pas disparaître) : « Sans fond (sombre) » (défaut, hors ligne), « Plan (Esri) », « Plan sombre (Esri) », « Courbes de niveau (OpenTopoMap) », « Altitude (Esri hillshade) », « 🛰️ Satellite (Esri) » (les 5 derniers nécessitent Internet mais fonctionnent en file://). Hors connexion : revenir à « Sans fond ». NB : le fond « Plan (OSM) » est retiré pour le moment (403 de tile.openstreetmap.org en file://).

## 3. Import de fichiers (zone de dépôt unique, détection auto)
- [ ] Déposer le fichier **Chantiers** (.xlsx) → pastille « Chantiers : chargés », communes colorées selon l'indicateur.
- [ ] Déposer le fichier **Frontières AI / BO** (.xlsx) → pastille « Bases Op. : chargées », légende BO mise à jour. Si le classeur contient aussi un onglet **EFFECTIFS** (Base Opérationnelle + Nb de techniciens) : colonne « Eff. » renseignée dans le tableau par BO.
- [ ] Déposer le fichier **Incidents HTA** (.xlsx) → pastille « Incidents : chargés », éclairs sur la carte.
- [ ] Déposer un **GeoJSON** de scénario → import pris en compte.
- [ ] Déposer un fichier **inconnu** → message clair « Type de fichier non reconnu… », rien ne casse.

## 4. Manipulation des incidents
- [ ] Clic sur un éclair → popup « Incident HTA » avec Siège et Cause renseignés.
- [ ] Sélecteur « Incidents affichés » : Rien / 2025 / 2026 / Tout → les marqueurs suivent.
- [ ] Les années d'incidents se décochent dans la légende.

## 5. Analyses et filtres
- [ ] Changer l'indicateur (année de chantiers) → la carte se recolore.
- [ ] Décocher des tranches de chantiers et des BO → la carte et les compteurs suivent.
- [ ] Recherche « Tarbes » → la commune est trouvée et centrée.
- [ ] Bouton **📊 Analyse** → panneau droit Synthèse (3 histogrammes + tableau par BO).
- [ ] Section « Réseau élec. (OSM) » : cocher « Lignes HTB » → couche OSM live sur la zone (nécessite Internet) ; hors connexion → toast « indisponible ».
- [ ] Onglet **Proposer** → choisir un des 3 périmètres → « Proposer des bascules » → liste des communes proposées + étoiles ★ sur la carte. Bouton « 🚀 Proposer » en CTA pleine largeur pulsant (pastille 🚀 sur l’onglet Proposer tant qu’aucune proposition ; la pulsation s’arrête après un calcul, reprend après « Annuler »/« Réinitialiser BO »).

## 6. Exports
- [ ] **Bascules (CSV)** → fichier téléchargé, trié par « Ancienne BO ».
- [ ] **Nouvelles BO (Excel)** → 4 colonnes Ancienne/Nouvelle BO + AI, communes basculées uniquement.
- [ ] **Dossier (PDF)** → génération (~30 s, popup d'attente), puis bandeau « Dossier PDF prêt » en haut de page : cliquer sur **« Enregistrer »** télécharge le fichier **sans aucune invite du navigateur** (« télécharger plusieurs fichiers » ne doit jamais apparaître, même après plusieurs exports successifs). PDF lisible : histogrammes page 1, tableaux (colonne « Ch./agent » en dégradé vert = min → orange = max), cartes par BO avec communes entrantes/sortantes. Menu « Contenu du dossier PDF » : « Intégral » par défaut ; tester « Synthèse seule » (aucune page carte) et « Cartes seules » (pas de tableaux). Tableaux : colonnes « Ch./agent avant/après » et « Inc./agent avant/après » en dégradé vert→orange.

## 7. Rechargement de la page
- [ ] Recharger (F5) → l'état est restauré (communes, filtres, propositions, incidents rattachés).
- [ ] Changer de département puis revenir → pas de mélange d'état entre départements.

## 8. Fonctionnement sans connexion Internet
- [ ] **Couper le Wi-Fi / débrancher le câble**, recharger le fichier autonome.
- [ ] Section « Réseau élec. (OSM) » : cocher une case sans connexion → message explicite « indisponible » ; puis bouton « 📂 Charger un réseau local… » avec un export Overpass JSON ou GeoJSON → la couche s'affiche (statut « Réseau local chargé : N objet(s) »), bouton ✕ pour revenir au live.
- [ ] Accueil + carte 65 + imports + analyses + exports fonctionnent intégralement.
- [ ] Aucune ressource externe demandée (F12 → Réseau : 0 requête http/https).

## Bilan
- Étapes OK : ____ / 24
- Anomalies trouvées (étape, symptôme, capture) :
  1.
  2.
  3.

**Verdict** : [ ] OK pour diffusion   [ ] OK avec réserves   [ ] KO (bloquant)

- [ ] Passage des cols (France entière) : après une étude avec bascules, le PDF tague les délais inter-vallées « (vallée via col X) » et affiche la ligne « % de bascules inter-vallées » ; le panneau Analyse montre le badge « Inter-vallées » ; hors ligne, l'estimation ajoute +20 min par trajet inter-vallées. Section **Outils** : régler « pénalité col » (ex. 30 min) et « proximité col » (ex. 1 km) → le badge Inter-vallées et le dossier PDF se mettent à jour, réglages conservés au rechargement.
