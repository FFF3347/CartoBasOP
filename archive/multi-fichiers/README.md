# Archive — version multi-fichiers (développement)

Ce dossier contient les **sources multi-fichiers** de CartoBasOp (avant packaging) :
`index.html`, `carte.html`, `css/`, `js/`, `tests/`, `data/`, archivées car la
distribution officielle est le **fichier autonome** à la racine du dépôt :
[`../../cartobasop-standalone.html`](../../cartobasop-standalone.html).

## Régénérer le standalone depuis ces sources

```bash
# depuis la racine du dépôt
node build-standalone.js          # régénère cartobasop-standalone.html (racine)
node build-standalone.js --check  # vérifie qu'il est à jour

# tests (depuis ce dossier)
for t in tests/*.test.js; do node "$t"; done
```

Le script `build-standalone.js` (racine) lit les sources dans ce dossier
(`archive/multi-fichiers/`) et écrit le standalone à la racine.
