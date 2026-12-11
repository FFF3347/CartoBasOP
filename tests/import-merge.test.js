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

testName("splitDeptCodes parses single and multiple departments", () => {
    assert.deepStrictEqual(splitDeptCodes("65"), ["65"]);
    assert.deepStrictEqual(splitDeptCodes("40, 64,31"), ["40", "64", "31"]);
    assert.deepStrictEqual(splitDeptCodes("2a; 974"), ["2A", "974"]);
    assert.deepStrictEqual(splitDeptCodes("abc, ,65"), ["65"]);
    assert.deepStrictEqual(splitDeptCodes(""), []);
});
