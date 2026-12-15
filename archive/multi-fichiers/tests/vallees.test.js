/* Tests du module vallées/cols (js/vallees.js) - règle France entière :
   un trajet est inter-vallées si un col (data/cols-fr.json) est à < 5 km du segment. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/vallees.js"), "utf8"));

global.EMBEDDED_COLS_FR = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/cols-fr.json"), "utf8"));
AppState.deptCode = "65";

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

testName("cols France : données embarquées présentes (Pyrénées, Alpes, Corse...)", () => {
    const d = window.Vallees.colsData();
    assert.ok(d && d.cols.length >= 60, `au moins 60 cols (reçu ${d && d.cols.length})`);
    assert.ok(d.cols.some(c => /Tourmalet/i.test(c.nom)), "Tourmalet présent");
    assert.ok(d.cols.some(c => /Galibier/i.test(c.nom)), "Galibier présent");
    assert.ok(d.cols.some(c => /Bavella/i.test(c.nom)), "Bavella (Corse) présent");
});

testName("colOnSegment / interValley : franchissement détecté seulement près d'un col", () => {
    const V = window.Vallees;
    // Tarbes (plaine) -> Arreau (vallée d'Aure) : le segment passe près du col d'Aspin
    const tarbes = [0.074, 43.233], arreau = [0.333, 42.914];
    const col = V.colOnSegment(tarbes, arreau);
    assert.ok(col, "un col est proche du segment Tarbes->Arreau");
    assert.ok(/Aspin|Ancizan/i.test(col.nom), "col attendu Aspin/Ancizan, reçu " + (col && col.nom));
    assert.strictEqual(V.interValley(tarbes, arreau), true);
    // Tarbes -> Bagnères : même bassin, aucun col sur le segment
    const bagneres = [0.134, 42.979];
    assert.strictEqual(V.colOnSegment(tarbes, bagneres), null, "pas de col entre Tarbes et Bagnères");
    assert.strictEqual(V.interValley(tarbes, bagneres), false);
    // Tarbes -> Lourdes : pas de col
    assert.strictEqual(V.interValley(tarbes, [-0.046, 43.097]), false);
});

testName("pointSegmentKm : distance point-segment correcte", () => {
    const V = window.Vallees;
    // segment horizontal lat=43 de lon 0 à 1 ; point à (0.5, 43) -> 0 km ; (0.5, 43.01) -> ~1.1 km
    assert.ok(Math.abs(V.pointSegmentKm([0.5, 43], [0, 43], [1, 43])) < 0.01);
    assert.ok(Math.abs(V.pointSegmentKm([0.5, 43.01], [0, 43], [1, 43]) - 1.11) < 0.1);
});

testName("pénalité : +20 min par défaut, ajustable via AppState.colPenaltyMin", () => {
    assert.strictEqual(window.Vallees.colPenaltyMin(), 20);
    AppState.colPenaltyMin = 35;
    assert.strictEqual(window.Vallees.colPenaltyMin(), 35);
    AppState.colPenaltyMin = -5;
    assert.strictEqual(window.Vallees.colPenaltyMin(), 20, "valeur invalide -> défaut 20");
    AppState.colPenaltyMin = 20;
});

testName("countInterValleyMoves : compte les bascules qui franchissent un col", () => {
    const mk = (insee, bo, lon, lat) => ({ properties: { insee, bo }, geometry: { type: "Point", coordinates: [lon, lat] } });
    const communesData = {
        features: [
            mk("65001", "TARBES", 0.074, 43.233),  // siège proxy TARBES
            mk("65002", "ARREAU", 0.333, 42.914),  // siège proxy ARREAU
            mk("65100", "TARBES", 0.074, 43.233),  // commune TARBES (plaine)
            mk("65101", "ARREAU", 0.330, 42.920)   // commune ARREAU (vallée d'Aure)
        ]
    };
    // 65100 (plaine) -> ARREAU : franchit l'Aspin = inter-vallées ; 65101 -> ARREAU : non
    const n = window.Vallees.countInterValleyMoves({ "65100": "ARREAU", "65101": "ARREAU" }, communesData, []);
    assert.strictEqual(n, 1, "1 seule bascule inter-vallées sur 2");
});

testName("proximité col surchargeable via AppState.colProximiteKm (réglage UI prioritaire sur le JSON)", () => {
    const V = window.Vallees;
    const a = [0.074, 43.233];   // siège TARBES
    const b = [0.333, 42.914];   // ARREAU : col à ~3-4 km du segment
    const sauv = AppState.colProximiteKm;
    try {
        AppState.colProximiteKm = null;
        assert.strictEqual(V.proximityKm(), 5, "défaut JSON = 5 km");
        assert.ok(V.colOnSegment(a, b), "à 5 km le col est détecté");
        AppState.colProximiteKm = 1;
        assert.strictEqual(V.proximityKm(), 1, "réglage UI = 1 km");
        assert.strictEqual(V.colOnSegment(a, b), null, "à 1 km le col trop loin n'est plus détecté");
        AppState.colProximiteKm = 50;
        assert.ok(V.colOnSegment(a, b), "à 50 km le col est de nouveau détecté");
        AppState.colProximiteKm = 0;
        assert.strictEqual(V.proximityKm(), 5, "valeur invalide (0) -> repli sur le JSON");
    } finally {
        AppState.colProximiteKm = sauv;
    }
});

testName("cols-fr.json : champ _meta de provenance présent et ignoré par le traitement (data.cols intact)", () => {
    const fs2 = require("fs");
    const path2 = require("path");
    const raw = JSON.parse(fs2.readFileSync(path2.join(__dirname, "../data/cols-fr.json"), "utf8"));
    assert.ok(raw._meta && raw._meta.source && raw._meta.regeneration, "_meta documente source + régénération");
    assert.ok(Array.isArray(raw.cols) && raw.cols.length >= 80, "liste des cols toujours lue via .cols");
    assert.strictEqual(typeof raw.proximite_km, "number", "proximite_km conservé");
});

testName("cols-fr.json consolidé : schéma valide, coordonnées dans la bbox France, sans doublon, trié par nom", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/cols-fr.json"), "utf8"));
    assert.ok(raw._meta && raw._meta.source, "_meta présent");
    assert.strictEqual(typeof raw.proximite_km, "number");
    assert.ok(Array.isArray(raw.cols) && raw.cols.length >= 80, "au moins 80 cols");
    const seen = new Set();
    for (const c of raw.cols) {
        assert.ok(typeof c.nom === "string" && c.nom.length > 0, "nom non vide");
        assert.ok(Number.isFinite(c.lat) && Number.isFinite(c.lon), "lat/lon numériques");
        assert.ok(c.lat >= 41 && c.lat <= 51.6 && c.lon >= -5.6 && c.lon <= 9.9, `col ${c.nom} dans la bbox France`);
        const k = c.lat.toFixed(3) + "," + c.lon.toFixed(3);
        assert.ok(!seen.has(k), `pas de doublon de coordonnées (${c.nom})`);
        seen.add(k);
    }
    const noms = raw.cols.map(c => c.nom);
    const tries = [...noms].sort((a, b) => a.localeCompare(b, "fr"));
    assert.deepStrictEqual(noms, tries, "cols triés par nom (localeCompare fr)");
});

testName("seatFeatureOfBO : règle unique — commune nommée comme la BO, sinon 1ère commune de la BO", () => {
    const V = window.Vallees;
    const mk = (insee, nom, bo, lon, lat) => ({ properties: { insee, nom, bo }, geometry: { type: "Point", coordinates: [lon, lat] } });
    const feats = [
        mk("1", "Zeta", "BO Arreau", 0.330, 42.910),   // 1ère commune de la BO, nom sans rapport
        mk("2", "Arreau", "BO Arreau", 0.333, 42.914)  // commune nommée comme la BO -> siège
    ];
    assert.strictEqual(V.seatFeatureOfBO(feats, "BO Arreau").properties.insee, "2", "siège = commune nommée comme la BO (pas la 1ère)");
    assert.strictEqual(V.seatFeatureOfBO(feats, "bo arreau").properties.insee, "2", "normalisation insensible à la casse/« BO »");
    const feats2 = [mk("3", "Quelquepart", "BO X", 1.0, 44.0)];
    assert.strictEqual(V.seatFeatureOfBO(feats2, "BO X").properties.insee, "3", "repli sur la 1ère commune de la BO");
    assert.strictEqual(V.seatFeatureOfBO(feats2, "BO Inconnue"), null, "BO absente -> null");
});

testName("countInterValleyMoves utilise la même règle de siège que le PDF (seatFeatureOfBO)", () => {
    const V = window.Vallees;
    const mk = (insee, nom, bo, lon, lat) => ({ properties: { insee, nom, bo }, geometry: { type: "Point", coordinates: [lon, lat] } });
    // BO ARREAU : 1ère commune « Zeta » loin du col, siège « Arreau » près du col de l'Aspin.
    const communesData = { features: [
        mk("65100", "Tarbes", "BO Tarbes", 0.074, 43.233),
        mk("65999", "Zeta", "ARREAU", 0.50, 43.10),     // 1ère commune de la BO ARREAU (pas le siège)
        mk("65101", "Arreau", "ARREAU", 0.333, 42.914)   // siège (nom = BO)
    ] };
    // Si on utilisait Zeta comme siège, le trajet Tarbes->ARREAU passerait près de Zeta (pas de col) ;
    // avec le bon siège Arreau, le segment Tarbes->Arreau franchit l'Aspin -> inter-vallées.
    const n = V.countInterValleyMoves({ "65100": "ARREAU" }, communesData, []);
    assert.strictEqual(n, 1, "le siège utilisé est bien la commune nommée comme la BO");
});

console.log("Tous les tests vallées/col passent.");
