# Cols de France (`cols-fr.json`) — provenance & régénération

## À quoi sert ce fichier ?

`cols-fr.json` embarque la liste des **cols (passes) de France** utilisée par `js/vallees.js`
pour détecter les trajets **inter-vallées** : si un col se trouve à moins de `proximite_km`
(5 km par défaut, réglable dans l'app) du segment commune↔siège de BO, le trajet est tagué
« vallée via <col> » et pénalisé (+20 min par défaut, réglable aussi).

La proximité effective se lit dans l'ordre : réglage UI (`AppState.colProximiteKm`) >
`proximite_km` de ce JSON > défaut 5 km.

## Provenance actuelle

Liste **curatée manuellement** (83 cols : Pyrénées, Alpes, Massif central, Vosges, Jura, Corse),
saisie faute d'accès aux serveurs Overpass/Wikidata depuis l'environnement de développement.
Voir le champ `_meta` dans le JSON.

## Régénération depuis OpenStreetMap (recommandé)

Requête Overpass QL (tous les `mountain_pass` de France métropolitaine + Corse) :

```overpass
[out:json][timeout:120];
area["ISO3166-1"="FR"][admin_level=2]->.fr;
(
  node["natural"="peak"]["peak"="mountain_pass"](area.fr);
  node["mountain_pass"](area.fr);
);
out tags center;
```

Mise en forme JSON attendu (`{ proximite_km: 5, cols: [{ nom, lat, lon }, ...] }`) :

```bash
# 1. Exporter Overpass (https://overpass-turbo.eu) -> JSON brut
# 2. Convertir en cols-fr.json :
jq '{ proximite_km: 5, cols: [.elements[] | select(.tags.mountain_pass or .tags["natural"]=="peak") |
     { nom: (.tags.name // .tags["mountain_pass"] // "Col sans nom"),
       lat: .lat, lon: .lon } ] }' overpass-export.json > cols-fr.json
```

Puis régénérer le standalone : `node build-standalone.js` (depuis la racine du dépôt).

> **Note (2026-12)** : la régénération Overpass a été tentée depuis l'environnement de développement, sans succès (miroirs 429/500, IP bannie sur overpass-api.de). À relancer depuis un réseau standard. La liste embarquée (82 cols) est validée par les tests : schéma, bbox France, sans doublon, triée (`node tests/vallees.test.js`).

> Ne pas oublier de conserver le champ `proximite_km` (utilisé comme valeur par défaut de proximité).
