/* Tests du merge chantiers/BO vers les communes (détection robuste de la colonne INSEE). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/import-export.js"), "utf8")
    .replace(/^if \(typeof proj4[\s\S]*?\n}\n/m, ""));

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

function resetState() {
    AppState.deptCode = "65";
    AppState.communesData = {
        features: [
            { properties: { insee: "65440", nom: "Tarbes" } },
            { properties: { insee: "65286", nom: "Lourdes" } }
        ]
    };
    AppState.chantierData = null;
    AppState.boData = null;
    // Comme dans l'app après chargement des BO : toutes les BO sont cochées.
    AppState.visibleBOs = new Set([DEFAULT_BO, "BO Tarbes", "BO Lourdes", "BO Bagnères"]);
}

testName("INSEE header variants are all matched", () => {
    const variants = ["INSEE", "Code INSEE", "Code Commune", "code_insee", "code insee", "CODE_INSEE"];
    variants.forEach(header => {
        resetState();
        const row = { Commune: "Tarbes", "2024": 120 };
        row[header] = 65440;
        AppState.chantierData = [row];
        mergeChantiersIntoCommunes();
        assert.strictEqual(AppState.communesData.features[0].properties["2024"], 120,
            `header "${header}" should match`);
    });
});

testName("unknown INSEE header leaves communes without data", () => {
    resetState();
    AppState.chantierData = [{ "X-REF": 65440, "2024": 120 }];
    mergeChantiersIntoCommunes();
    assert.strictEqual(AppState.communesData.features[0].properties["2024"], null);
});

testName("BO merge filters on the department", () => {
    resetState();
    AppState.boData = [
        { "Département": "65", INSEE: "65440", "Base Opérationnelle": "BO Tarbes" },
        { "Département": "40", INSEE: "40001", "Base Opérationnelle": "BO Mont-de-Marsan" }
    ];
    mergeBOsIntoCommunes();
    const props = AppState.communesData.features[0].properties;
    assert.strictEqual(props.bo, "BO Tarbes");
    assert.strictEqual(props.originalBO, "BO Tarbes");
});

testName("adjacency serialization round-trips through session payload shape", () => {
    const adj = new Map([["A", new Set(["B"])], ["B", new Set(["A"])]]);
    const restored = deserializeAdjacency(serializeAdjacency(adj));
    assert(restored instanceof Map);
    assert.deepStrictEqual(Array.from(restored.get("A")), ["B"]);
    assert.strictEqual(deserializeAdjacency(null), null);
    assert.strictEqual(serializeAdjacency(null), null);
});

testName("fallback geojson path is per department", () => {
    assert.strictEqual(getFallbackGeoJSONPath("40"), "data/communes-40.geojson");
    assert.strictEqual(getFallbackGeoJSONPath("65"), "data/communes-65.geojson");
});

testName("escapeHtml neutralizes markup from imported data", () => {
    assert.strictEqual(escapeHtml(`<img src=x onerror=alert(1)>`), "&lt;img src=x onerror=alert(1)&gt;");
    assert.strictEqual(escapeHtml(`BO "A" & <b>`), "BO &quot;A&quot; &amp; &lt;b&gt;");
});

testName("getBOAgencies accepts 'Agence', 'AI' and 'Agence Interventions' headers", () => {
    resetState();
    AppState.boData = [
        { "Département": "65", INSEE: "65440", "Base Opérationnelle": "BO Tarbes", "Agence Interventions": "AI Nord" },
        { "Département": "65", INSEE: "65286", "Base Opérationnelle": "BO Lourdes", AI: "AI Sud" },
        { "Département": "65", INSEE: "65100", "Base Opérationnelle": "BO Bagnères", agence: "AI Est" }
    ];
    const agencies = getBOAgencies();
    assert.strictEqual(agencies.get("BO Tarbes"), "AI Nord");
    assert.strictEqual(agencies.get("BO Lourdes"), "AI Sud");
    assert.strictEqual(agencies.get("BO Bagnères"), "AI Est");
});

testName("BO export: retired columns removed, origin/destination BO+AI columns added", () => {
    resetState();
    AppState.boData = [
        {
            "Département": "65", INSEE: "65440", Commune: "Tarbes",
            "Libellé Concession": "X", "Couleur": "#fff", "Libellé EPCI": "CA TLP", "Libellé Unité Urbaine": "Tarbes",
            "Base Opérationnelle": "BO Tarbes", "Agence Intervention": "AI Nord"
        },
        {
            "Département": "65", INSEE: "65286", Commune: "Lourdes",
            "Libellé Concession": "Y", "Couleur": "#000", "Libellé EPCI": "CA TLP", "Libellé Unité Urbaine": "Lourdes",
            "Base Opérationnelle": "BO Lourdes", "AI": "AI Sud"
        }
    ];
    // Tarbes basculée vers BO Lourdes ; Lourdes inchangée.
    AppState.communesData.features[0].properties.bo = "BO Lourdes";
    AppState.communesData.features[0].properties.originalBO = "BO Tarbes";
    AppState.communesData.features[1].properties.bo = "BO Lourdes";
    AppState.communesData.features[1].properties.originalBO = "BO Lourdes";

    const { rows, modifiedCount } = buildBOExportRows();
    assert.strictEqual(modifiedCount, 1);
    // Une seule ligne : la commune basculée (Tarbes), pas la totalité des communes.
    assert.strictEqual(rows.length, 1);

    const tarbes = rows.find(r => String(r.INSEE) === "65440");
    ["Libellé Concession", "Couleur", "Libellé EPCI", "Libellé Unité Urbaine", "Base Opérationnelle", "Agence Intervention", "AI"].forEach(col => {
        assert.ok(!(col in tarbes), `colonne retirée absente : ${col}`);
    });
    assert.strictEqual(tarbes["Ancienne BO"], "BO Tarbes");
    assert.strictEqual(tarbes["Nouvelle BO"], "BO Lourdes");
    assert.strictEqual(tarbes["Ancienne AI"], "AI Nord");
    assert.strictEqual(tarbes["Nouvelle AI"], "AI Sud");
    // Les 4 colonnes explicites sont bien présentes
    ["Ancienne BO", "Nouvelle BO", "Ancienne AI", "Nouvelle AI"].forEach(col => {
        assert.ok(col in tarbes, `colonne requise présente : ${col}`);
    });
});

testName("computeDossierData: bascules + compteurs par BO avant/après", () => {
    eval(fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8"));
    resetState();
    AppState.currentMetric = "2024";
    AppState.boData = [
        { "Département": "65", INSEE: "65440", "Base Opérationnelle": "BO Tarbes", AI: "AI Nord" },
        { "Département": "65", INSEE: "65286", "Base Opérationnelle": "BO Lourdes", AI: "AI Sud" }
    ];
    AppState.communesData.features[0].properties.bo = "BO Lourdes";
    AppState.communesData.features[0].properties.originalBO = "BO Tarbes";
    AppState.communesData.features[0].properties["2024"] = 120;
    AppState.communesData.features[1].properties.bo = "BO Lourdes";
    AppState.communesData.features[1].properties.originalBO = "BO Lourdes";
    AppState.communesData.features[1].properties["2024"] = 8;

    const d = window.PDFExport.computeDossierData();
    assert.strictEqual(d.moves.length, 1);
    assert.strictEqual(d.moves[0].boBefore, "BO Tarbes");
    assert.strictEqual(d.moves[0].boAfter, "BO Lourdes");
    assert.strictEqual(d.moves[0].aiBefore, "AI Nord");
    assert.strictEqual(d.moves[0].aiAfter, "AI Sud");
    assert.strictEqual(d.communesBefore["BO Tarbes"], 1);
    assert.strictEqual(d.communesAfter["BO Lourdes"], 2);
    assert.strictEqual(d.chantiersBefore["BO Tarbes"], 120);
    assert.strictEqual(d.chantiersAfter["BO Lourdes"], 128);
});

testName("computeDossierData: les bascules incluent le délai de route estimé (sièges de BO)", () => {
    eval(fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8"));
    resetState();
    AppState.currentMetric = "2024";
    AppState.boData = [
        { "Département": "65", INSEE: "65440", "Base Opérationnelle": "BO Tarbes", AI: "AI Nord" },
        { "Département": "65", INSEE: "65286", "Base Opérationnelle": "BO Lourdes", AI: "AI Sud" }
    ];
    // Tarbes = siège de "BO Tarbes" (nom ~= BO), Lourdes = siège de "BO Lourdes" ; Ossun bascule Tarbes -> Lourdes.
    const geom = (lon, lat) => ({ type: "Polygon", coordinates: [[[lon, lat], [lon + 0.05, lat], [lon + 0.05, lat + 0.05], [lon, lat]]] });
    AppState.communesData.features = [
        { properties: { insee: "65440", nom: "Tarbes", bo: "BO Tarbes", originalBO: "BO Tarbes", "2024": 700 }, geometry: geom(0.0668, 43.2335) },
        { properties: { insee: "65286", nom: "Lourdes", bo: "BO Lourdes", originalBO: "BO Lourdes", "2024": 400 }, geometry: geom(-0.0793, 43.5899) },
        { properties: { insee: "65337", nom: "Ossun", bo: "BO Lourdes", originalBO: "BO Tarbes", "2024": 30 }, geometry: geom(0.0, 43.3) }
    ];
    const d = window.PDFExport.computeDossierData();
    assert.strictEqual(d.moves.length, 1);
    const m = d.moves[0];
    assert.strictEqual(m.commune, "Ossun");
    assert(typeof m.driveAfter === "number" && m.driveAfter > 0, "délai vers siège nouvelle BO (Lourdes) calculé");
    assert(typeof m.driveBefore === "number" && m.driveBefore > 0, "délai vers siège ancienne BO (Tarbes) calculé");
    assert(m.driveAfter > m.driveBefore, "Ossun est plus proche de Tarbes que de Lourdes");
});

testName("pickDefaultMetricColumn: année la plus récente, moyenne exclue", () => {
    assert.strictEqual(pickDefaultMetricColumn(["2024", "2025", "2026 projeté"]), "2026 projeté");
    assert.strictEqual(pickDefaultMetricColumn(["2024", "Moyenne 2024-2026", "2025"]), "2025");
    assert.strictEqual(pickDefaultMetricColumn(["Moyenne", "2024"]), "2024");
    assert.strictEqual(pickDefaultMetricColumn(["Volume", "Total"]), "Total"); // sans année nommée : dernière colonne non moyenne
    assert.strictEqual(pickDefaultMetricColumn(["Année 1", "Année 2", "Moyenne"]), "Année 2");
    assert.strictEqual(pickDefaultMetricColumn([]), null);
});

testName("detectTypeFromRows: chantiers / BO / incidents selon les en-têtes", () => {
    assert.strictEqual(detectTypeFromRows([{ "INSEE": "65440", "Commune": "Tarbes", "2024": 10, "2026 projeté": 20 }]), "chantiers");
    assert.strictEqual(detectTypeFromRows([{ "Département": "65", "Code INSEE": "65440", "Base Opérationnelle": "BO Tarbes", "Agence Interventions": "AI Nord" }]), "bo");
    assert.strictEqual(detectTypeFromRows([{ "Coordonnées X/Y renseignées": "oui", "Longitude X": 1, "Latitude Y": 2, "Date-heure": "2025" }]), "incidents");
    assert.strictEqual(detectTypeFromRows([{ "Longitude X": 1, "Latitude Y": 2 }]), "incidents");
    assert.strictEqual(detectTypeFromRows([{ "foo": 1 }]), null);
    assert.strictEqual(detectTypeFromRows([]), null);
    // variantes usuelles + ligne de titre avant les en-têtes (union des lignes scannée)
    assert.strictEqual(detectTypeFromRows([{ "Rapport": "x" }, { "N° BIE": 1, "Départ HTA": "HTA" }]), "incidents");
    assert.strictEqual(detectTypeFromRows([{ "Département": "65", "INSEE": "65440", "Libellé BO": "BO Tarbes" }]), "bo");
    assert.strictEqual(detectTypeFromRows([{ "Département": "65", "INSEE": "65440", "BO": "BO Tarbes" }]), "bo");
    assert.strictEqual(detectTypeFromRows([{ "Titre": "Export" }, { "code_insee": "65440", "2025": 3 }]), "chantiers");
    assert.deepStrictEqual(detectHeadersFromRows([{ "A": 1 }, { "B": 2 }]), ["A", "B"]);
});

testName("detectTypeFromGeoJSON", () => {
    assert.strictEqual(detectTypeFromGeoJSON({ type: "FeatureCollection", features: [] }), "geojson");
    assert.strictEqual(detectTypeFromGeoJSON({ hello: "world" }), null);
    assert.strictEqual(detectTypeFromGeoJSON(null), null);
});

testName("detectFromRawRows + adaptRowsForImport: vrais formats (préambule, positionnel, TCD brut)", () => {
    // Fichier BO « Frontières AI BO » sans en-têtes : A=dept, B=INSEE, C=commune, D=concession, E=AI, F=BO, ...
    const boRaw = [
        ["40", "40008", "ARGELOUSE", "SYNDICAT X", "INTERVENTIONS LANDES", "PARENTIS EN BORN", "Coul14", "CC COEUR HAUTE LANDE", "hors unité urbaine"],
        ["40", "40009", "ARJUZANX", "SYNDICAT X", "INTERVENTIONS LANDES", "MORCENX", "Coul13", "CC PAYS MORCENAIS", "Morcenx"]
    ];
    const boDet = detectFromRawRows(boRaw);
    assert.strictEqual(boDet.type, "bo");
    assert.strictEqual(boDet.headerIndex, -1);
    const boRows = adaptRowsForImport(boRaw, boDet);
    assert.strictEqual(boRows[0]["INSEE"], "40008");
    assert.strictEqual(boRows[0]["Base Opérationnelle"], "PARENTIS EN BORN");
    assert.strictEqual(boRows[0]["Agence Intervention"], "INTERVENTIONS LANDES");

    // Fichier chantiers TCD brut : A=INSEE, B..=années, dernière=moyenne
    const chRaw = [
        [40015, 1, 2, 3, 3, 4, 1, 2.3333333333333335],
        [40018, 34, 70, 100, 152, 50, 39, 74.16666666666667]
    ];
    const chDet = detectFromRawRows(chRaw);
    assert.strictEqual(chDet.type, "chantiers");
    const chRows = adaptRowsForImport(chRaw, chDet);
    assert.strictEqual(chRows[0].INSEE, "40015");
    assert.strictEqual(chRows[0]["Année 1"], 1);
    assert.strictEqual(chRows[0]["Année 6"], 1);
    assert.strictEqual(chRows[0]["Moyenne"], 2.3333333333333335, "dernière colonne détectée comme moyenne");
    assert.strictEqual(pickDefaultMetricColumn(Object.keys(chRows[0]).filter(k => k !== "INSEE")), "Année 6");

    // Fichier incidents avec préambule (en-têtes ligne 14)
    const incRaw = [];
    for (let i = 0; i < 14; i++) incRaw.push(["meta", ""]);
    incRaw.push(["Numéro BIE", "Date-heure", "Départ HTA", "Coordonnées X/Y renseignées", "Longitude X", "Latitude Y"]);
    incRaw.push([63878, "01/01/2025 02:17:31", "BRINDOS", "Oui", 288778, 1836783]);
    const incDet = detectFromRawRows(incRaw);
    assert.strictEqual(incDet.type, "incidents");
    assert.strictEqual(incDet.headerIndex, 14);
    const incRows = adaptRowsForImport(incRaw, incDet);
    assert.strictEqual(incRows.length, 1);
    assert.strictEqual(incRows[0]["Longitude X"], 288778);
    assert.strictEqual(incRows[0]["Coordonnées X/Y renseignées"], "Oui");
});

testName("splitDeptCodes parses single and multiple departments", () => {
    assert.deepStrictEqual(splitDeptCodes("65"), ["65"]);
    assert.deepStrictEqual(splitDeptCodes("40, 64,31"), ["40", "64", "31"]);
    assert.deepStrictEqual(splitDeptCodes("2a; 974"), ["2A", "974"]);
    assert.deepStrictEqual(splitDeptCodes("abc, ,65"), ["65"]);
    assert.deepStrictEqual(splitDeptCodes(""), []);
});

testName("computeDossierData: les BO décochées (visibleBOs) sont exclues de l'export", () => {
    eval(fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8"));
    resetState();
    AppState.currentMetric = "2026";
    AppState.communesData.features[0].properties.bo = "BO Tarbes";
    AppState.communesData.features[0].properties.originalBO = "BO Lourdes";
    AppState.communesData.features[0].properties["2026"] = 141;
    AppState.communesData.features[1].properties.bo = "BO Lourdes";
    AppState.communesData.features[1].properties.originalBO = "BO Lourdes";
    AppState.communesData.features[1].properties["2026"] = 98;
    // BO Tarbes décochée : la bascule vers Tarbes et les compteurs Tarbes disparaissent.
    AppState.visibleBOs = new Set([DEFAULT_BO, "BO Lourdes"]);
    const d = window.PDFExport.computeDossierData();
    assert.strictEqual(d.moves.length, 0, "bascule vers une BO masquée exclue");
    assert.ok(!("BO Tarbes" in d.communesAfter), "BO masquée absente des compteurs après");
    assert.ok(!("BO Tarbes" in d.chantiersBefore), "BO masquée absente des compteurs avant");
    assert.strictEqual(d.communesAfter["BO Lourdes"], 1);
});
