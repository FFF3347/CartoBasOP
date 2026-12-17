/* Tests du module réseau électrique OSM (js/osm-power.js) - LOT 4 :
   classification des tensions (BT ≤ 1 kV, HTA > 1 kV et ≤ 50 kV, HTB > 50 kV,
   catégorie « tension inconnue »), parsing de tension (formats OSM réels),
   géométries node/way/relation/surface, requête Overpass, cache par zone,
   garde de séquence (réponses hors ordre) et annulation. */
const assert = require("assert");
const OSMPower = require("../js/osm-power.js");

let failures = 0;
async function testName(name, fn) {
    try {
        await fn();
        console.log("PASS " + name);
    } catch (error) {
        failures += 1;
        console.error("FAIL " + name);
        console.error(error);
    }
}

async function main() {

await testName("initOSMPower est exposé en global nu (main.js appelle initOSMPower() directement)", () => {
    assert.strictEqual(typeof globalThis.initOSMPower, "function", "window.initOSMPower doit exister");
    assert.strictEqual(globalThis.initOSMPower, OSMPower.initOSMPower);
});

await testName("parseVoltage : formats OSM réels (kV, V, décimaux, listes, espaces)", () => {
    assert.strictEqual(OSMPower.parseVoltage("20000"), 20000);
    assert.strictEqual(OSMPower.parseVoltage("20 kV"), 20000);
    assert.strictEqual(OSMPower.parseVoltage("20.0 kV"), 20000);
    assert.strictEqual(OSMPower.parseVoltage("20,0 kV"), 20000, "décimale avec virgule");
    assert.strictEqual(OSMPower.parseVoltage("20000 V"), 20000);
    assert.strictEqual(OSMPower.parseVoltage("400 V"), 400);
    assert.strictEqual(OSMPower.parseVoltage("225000;400000"), 400000, "liste -> max");
    assert.strictEqual(OSMPower.parseVoltage("20 000"), 20000, "espace séparateur de milliers");
    assert.strictEqual(OSMPower.parseVoltage("63000;20000"), 63000);
    assert.strictEqual(OSMPower.parseVoltage(""), null);
    assert.strictEqual(OSMPower.parseVoltage(undefined), null);
    assert.strictEqual(OSMPower.parseVoltage(null), null);
    assert.strictEqual(OSMPower.parseVoltage("inconnu"), null);
});

await testName("classifyTags : bornes BT/HTA/HTB (domaine français)", () => {
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "cable", voltage: "400" }), ["bt"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "1000" }), ["bt"], "1 kV inclus -> BT");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "1001" }), ["hta"], "au-dessus de 1 kV -> HTA");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "20000" }), ["hta"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "50000" }), ["hta"], "50 kV inclus -> HTA");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "50001" }), ["htb"], "au-dessus de 50 kV -> HTB");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "63000" }), ["htb"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "400000" }), ["htb"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "225 kV" }), ["htb"]);
});

await testName("classifyTags : tension inconnue (jamais de classe arbitraire HTA/BT)", () => {
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line" }), ["unknown"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "cable" }), ["unknown"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "" }), ["unknown"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "inconnu" }), ["unknown"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "20000;inconnu" }), ["hta"], "liste mixte : valeur exploitable retenue");
});

await testName("classifyTags : postes et autres tags", () => {
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", substation: "transmission" }), ["posteSource"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation" }), ["posteHtaBt"], "sans tag ni tension -> poste HTA/BT (pas un poste source)");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", substation: "distribution" }), ["posteHtaBt"]);
    // La tension prime sur substation=distribution (postes source 63/20 kV mal tagués) :
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", substation: "distribution", voltage: "63000;20000" }), ["posteSource"], "63 kV -> poste source même si distribution");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", voltage: "225000;63000" }), ["posteSource"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", substation: "distribution", voltage: "20000;400" }), ["posteHtaBt"], "20 kV/400 V -> poste HTA/BT");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", voltage: "20000" }), ["posteHtaBt"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "transformer" }), ["posteHtaBt"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "plant" }), ["posteSource"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "generator" }), ["posteSource"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "pole" }), []);
    assert.deepStrictEqual(OSMPower.classifyTags(null), []);
    assert.deepStrictEqual(OSMPower.classifyTags({}), []);
});

await testName("buildQuery : ways/nodes/relations power + bbox + out geom", () => {
    const q = OSMPower.buildQuery([43.0, 0.0, 43.6, 0.8]);
    assert(q.includes('way["power"~"^(line|cable|substation|transformer|plant|generator)$"](43,0,43.6,0.8)'));
    assert(q.includes('node["power"~"^(substation|transformer|plant|generator)$"](43,0,43.6,0.8)'));
    assert(q.includes('relation["power"~"^(line|cable)$"]'));
    assert(q.includes("out geom;"));
});

await testName("overpassToFeatures : node -> point, way ouvert -> polyligne, relation -> polyligne", () => {
    const json = {
        elements: [
            { type: "way", id: 1, tags: { power: "line", voltage: "225000" }, geometry: [{ lat: 43.1, lon: 0.1 }, { lat: 43.2, lon: 0.2 }] },
            { type: "way", id: 2, tags: { power: "cable" }, geometry: [{ lat: 43.1, lon: 0.1 }, { lat: 43.1, lon: 0.15 }] },
            { type: "node", id: 9, lat: 43.23, lon: 0.07, tags: { power: "transformer" } },
            { type: "node", id: 10, lat: 43.3, lon: 0.3, tags: { power: "pole" } },
            { type: "relation", id: 7, tags: { power: "line", voltage: "63000" }, members: [
                { type: "way", geometry: [{ lat: 43.0, lon: 0.0 }, { lat: 43.05, lon: 0.05 }] },
                { type: "way", geometry: [{ lat: 43.05, lon: 0.05 }, { lat: 43.1, lon: 0.1 }] }
            ] }
        ]
    };
    const features = OSMPower.overpassToFeatures(json);
    assert.strictEqual(features.length, 4, "le poteau est ignoré");
    const line = features.find(f => f.id === "w1");
    assert.deepStrictEqual(line.latlngs, [[43.1, 0.1], [43.2, 0.2]]);
    assert.deepStrictEqual(line.categories, ["htb"]);
    assert.strictEqual(line.kind, "line");
    const cable = features.find(f => f.id === "w2");
    assert.strictEqual(cable.kind, "cable");
    assert.deepStrictEqual(cable.categories, ["unknown"], "câble sans tension -> inconnue");
    const transfo = features.find(f => f.id === "n9");
    assert.deepStrictEqual(transfo.latlng, [43.23, 0.07]);
    assert.strictEqual(transfo.kind, "point");
    assert.deepStrictEqual(transfo.categories, ["posteHtaBt"]);
    const rel = features.find(f => f.id === "r7");
    assert.strictEqual(rel.kind, "line");
    assert.deepStrictEqual(rel.latlngs, [[43.0, 0.0], [43.05, 0.05], [43.05, 0.05], [43.1, 0.1]], "membres concaténés");
    assert.deepStrictEqual(rel.categories, ["htb"]);
});

await testName("overpassToFeatures : way fermé en surface (poste) -> point au centre, pas une polyligne", () => {
    const ring = [
        { lat: 43.0, lon: 0.0 }, { lat: 43.0, lon: 0.01 }, { lat: 43.01, lon: 0.01 }, { lat: 43.01, lon: 0.0 }, { lat: 43.0, lon: 0.0 }
    ];
    const json = { elements: [
        { type: "way", id: 5, tags: { power: "substation", area: "yes" }, geometry: ring },
        { type: "way", id: 6, tags: { power: "plant" }, geometry: ring }
    ] };
    const features = OSMPower.overpassToFeatures(json);
    assert.strictEqual(features.length, 2);
    features.forEach(f => {
        assert.strictEqual(f.kind, "point", "surface -> point, pas une polyligne");
        assert.ok(Math.abs(f.latlng[0] - 43.004) < 1e-9, "centre du ring");
    });
    assert.deepStrictEqual(features[0].categories, ["posteHtaBt"], "substation sans info (surface) -> poste HTA/BT");
    assert.deepStrictEqual(features[1].categories, ["posteSource"], "plant -> poste source");
});

await testName("createRequestGuard : une réponse ancienne ne peut plus s'appliquer", () => {
    const guard = OSMPower.createRequestGuard();
    const a = guard.begin();
    const b = guard.begin();
    assert.strictEqual(a.isCurrent(), false, "A est périmée dès que B démarre");
    assert.strictEqual(b.isCurrent(), true);
    const c = guard.begin();
    assert.strictEqual(b.isCurrent(), false);
    assert.strictEqual(c.isCurrent(), true);
});

await testName("fetchOSM : cache par zone, erreur HTTP, annulation (AbortError propagée)", async () => {
    OSMPower._bboxCache.clear();
    let calls = 0;
    const fakeFetch = async () => {
        calls += 1;
        return { ok: true, json: async () => ({ elements: [] }) };
    };
    const bounds = { getSouth: () => 43.0, getWest: () => 0.0, getNorth: () => 43.6, getEast: () => 0.8 };
    await OSMPower.fetchOSM(bounds, fakeFetch);
    await OSMPower.fetchOSM(bounds, fakeFetch);
    assert.strictEqual(calls, 1, "la même zone est servie par le cache");
    const bounds2 = { getSouth: () => 44.0, getWest: () => 1.0, getNorth: () => 44.5, getEast: () => 1.5 };
    await OSMPower.fetchOSM(bounds2, fakeFetch);
    assert.strictEqual(calls, 2, "une autre zone déclenche un nouvel appel");

    const badFetch = async () => ({ ok: false, status: 504 });
    const bounds3 = { getSouth: () => 45.0, getWest: () => 2.0, getNorth: () => 45.5, getEast: () => 2.5 };
    await assert.rejects(OSMPower.fetchOSM(bounds3, badFetch), /HTTP 504/, "erreur HTTP propagée");

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    const abortFetch = async () => { throw abortErr; };
    const bounds4 = { getSouth: () => 46.0, getWest: () => 3.0, getNorth: () => 46.5, getEast: () => 3.5 };
    await assert.rejects(OSMPower.fetchOSM(bounds4, abortFetch), err => err.name === "AbortError", "annulation propagée");
});

await testName("reloadOSMLayers : succès -> swap ; même zone+cases -> pas de re-fetch ; erreur -> couche conservée", async () => {
    // Stub DOM + Leaflet suffisants pour la partie UI.
    const checked = { htb: true };
    global.document = { getElementById: id => (id === "osmLayer_htb" ? { checked: checked.htb, addEventListener() {} } : { checked: false, addEventListener() {} }) };
    const mkLayer = () => { const layers = []; return { addTo(g) { (g || stubMap).layers.push(this); return this; }, layers, clearLayers() { this.layers.length = 0; }, getLayers() { return this.layers; }, eachLayer(fn) { this.layers.forEach(fn); }, addLayer(l) { this.layers.push(l); } }; };
    const stubMap = {
        layers: [],
        on() {},
        attributionControl: { addAttribution() {}, removeAttribution() {} },
        getBounds: () => ({ getSouth: () => 43.0, getWest: () => 0.0, getNorth: () => 43.6, getEast: () => 0.8 })
    };
    global.L = {
        layerGroup: mkLayer,
        circleMarker: (latlng, opts) => ({ bindTooltip() { return this; }, addTo(g) { g.layers.push(this); return this; } }),
        polyline: (latlngs, opts) => ({ bindTooltip() { return this; }, addTo(g) { g.layers.push(this); return this; } })
    };
    // initOSMPower attache mapRef via initMap global ; on renseigne directement via un faux initMap.
    global.initMap = () => stubMap;
    OSMPower.initOSMPower();
    OSMPower._bboxCache.clear();
    OSMPower._resetUILayers();

    let calls = 0;
    const okFetch = async () => {
        calls += 1;
        return { ok: true, json: async () => ({ elements: [
            { type: "way", id: 1, tags: { power: "line", voltage: "225000" }, geometry: [{ lat: 43.1, lon: 0.1 }, { lat: 43.2, lon: 0.2 }] }
        ] }) };
    };
    // 1er chargement : succès -> 1 couche affichée.
    global.fetch = okFetch;
    await OSMPower._reloadOSMLayers();
    const group = stubMap.layers[stubMap.layers.length - 1]; // dernier groupe = layerGroup actif
    assert.strictEqual(group.getLayers().length, 1, "ligne HTB affichée après succès");
    assert.strictEqual(calls, 1);
    // 2e appel même zone + mêmes cases -> pas de nouvel appel réseau, couche conservée.
    await OSMPower._reloadOSMLayers();
    assert.strictEqual(calls, 1, "pas de re-fetch inutile");
    assert.strictEqual(group.getLayers().length, 1);
    // 3e appel avec réseau en panne -> la couche existante est conservée (pas vidée).
    global.fetch = async () => { throw new Error("down"); };
    OSMPower._bboxCache.clear();
    await OSMPower._reloadOSMLayers();
    assert.strictEqual(group.getLayers().length, 1, "erreur réseau : la couche reste affichée");
    // 4e appel de nouveau OK (cache vidé) -> swap, toujours 1 couche.
    global.fetch = okFetch;
    OSMPower._bboxCache.clear();
    await OSMPower._reloadOSMLayers();
    assert.strictEqual(group.getLayers().length, 1, "après rechargement réussi, 1 couche (swap atomique)");
    delete global.document; delete global.L; delete global.initMap;
});

await testName("fetchOSM : repli sur les miroirs Overpass si le principal échoue ; AbortError propagé sans repli", async () => {
    OSMPower._bboxCache.clear();
    assert.ok(OSMPower.OVERPASS_MIRRORS.length >= 2, "plusieurs miroirs configurés");
    let calls = 0;
    const urls = [];
    const flakyFetch = async (url) => {
        calls += 1; urls.push(url);
        if (calls === 1) return { ok: false, status: 429 }; // 1er miroir saturé
        return { ok: true, json: async () => ({ elements: [{ type: "node", id: 3, lat: 43.2, lon: 0.1, tags: { power: "transformer" } }] }) };
    };
    const b = { getSouth: () => 43.0, getWest: () => 0.0, getNorth: () => 43.6, getEast: () => 0.8 };
    const feats = await OSMPower.fetchOSM(b, flakyFetch);
    assert.strictEqual(calls, 2, "2 miroirs essayés");
    assert.strictEqual(urls[0], OSMPower.OVERPASS_MIRRORS[0]);
    assert.strictEqual(urls[1], OSMPower.OVERPASS_MIRRORS[1]);
    assert.strictEqual(feats.length, 1);
    assert.deepStrictEqual(feats[0].categories, ["posteHtaBt"]);
    // AbortError : pas de repli sur un autre miroir.
    OSMPower._bboxCache.clear();
    let abortCalls = 0;
    const abortErr = new Error("aborted"); abortErr.name = "AbortError";
    const abortFetch = async () => { abortCalls += 1; throw abortErr; };
    const b2 = { getSouth: () => 44.0, getWest: () => 1.0, getNorth: () => 44.5, getEast: () => 1.5 };
    await assert.rejects(OSMPower.fetchOSM(b2, abortFetch), err => err.name === "AbortError");
    assert.strictEqual(abortCalls, 1, "annulation : un seul essai, pas de repli miroir");
});

await testName("fetchOSM : un timeout par essai tente le miroir suivant (pas un arrêt silencieux)", async () => {
    OSMPower._bboxCache.clear();
    let calls = 0;
    const hangThenOk = async () => {
        calls += 1;
        if (calls === 1) return new Promise((_, rej) => setTimeout(() => { const e = new Error("aborted"); e.name = "AbortError"; rej(e); }, 60));
        return { ok: true, json: async () => ({ elements: [] }) };
    };
    const b = { getSouth: () => 43.0, getWest: () => 0.0, getNorth: () => 43.6, getEast: () => 0.8 };
    // timeoutMs court : le 1er essai "expire", le 2e réussit.
    const feats = await OSMPower.fetchOSM(b, hangThenOk, undefined, { timeoutMs: 30 });
    assert.strictEqual(calls, 2, "le timeout du 1er miroir a mené au 2e essai");
    assert.deepStrictEqual(feats, []);
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
testName("geojsonToFeatures : point / ligne / surface de poste, classification par properties.power", async () => {
    const gj = {
        type: "FeatureCollection",
        features: [
            { type: "Feature", properties: { power: "line", voltage: "225000" }, geometry: { type: "LineString", coordinates: [[0.1, 43.2], [0.2, 43.3]] } },
            { type: "Feature", properties: { power: "cable", voltage: "400" }, geometry: { type: "LineString", coordinates: [[0.1, 43.2], [0.1, 43.25]] } },
            { type: "Feature", properties: { power: "substation", substation: "transmission" }, geometry: { type: "Point", coordinates: [0.15, 43.25] } },
            { type: "Feature", properties: { power: "substation", voltage: "20000" }, geometry: { type: "Polygon", coordinates: [[[0.3, 43.3], [0.31, 43.3], [0.31, 43.31], [0.3, 43.3]]] } },
            { type: "Feature", properties: { power: "line" }, geometry: { type: "LineString", coordinates: [[0.4, 43.4], [0.41, 43.41]] } },
            { type: "Feature", properties: { amenity: "cafe" }, geometry: { type: "Point", coordinates: [0.5, 43.5] } }
        ]
    };
    const feats = OSMPower.geojsonToFeatures(gj);
    assert.strictEqual(feats.length, 5, "l'objet sans tag power (café) est ignoré");
    assert.deepStrictEqual(feats[0].categories, ["htb"], "ligne 225 kV -> HTB");
    assert.strictEqual(feats[0].kind, "line");
    assert.deepStrictEqual(feats[0].latlngs[0], [43.2, 0.1], "GeoJSON [lon,lat] -> [lat,lon]");
    assert.deepStrictEqual(feats[1].categories, ["bt"], "câble 400 V -> BT");
    assert.strictEqual(feats[1].kind, "cable");
    assert.deepStrictEqual(feats[2].categories, ["posteSource"], "substation transmission -> poste source (point)");
    assert.strictEqual(feats[2].kind, "point");
    assert.deepStrictEqual(feats[3].categories, ["posteHtaBt"], "substation 20 kV (polygone) -> poste HTA/BT en point central");
    assert.strictEqual(feats[3].kind, "point");
    assert.deepStrictEqual(feats[4].categories, ["unknown"], "ligne sans voltage -> tension inconnue");
});

testName("parseLocalPowerFile : export Overpass brut OU GeoJSON acceptés, sinon erreur claire", async () => {
    const overpass = JSON.stringify({ elements: [{ type: "node", id: 1, lat: 43.2, lon: 0.1, tags: { power: "transformer" } }] });
    const f1 = OSMPower.parseLocalPowerFile(overpass);
    assert.strictEqual(f1.length, 1);
    assert.deepStrictEqual(f1[0].categories, ["posteHtaBt"]);
    const geojson = JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { power: "line", voltage: "20000" }, geometry: { type: "LineString", coordinates: [[0, 43], [1, 44]] } }] });
    const f2 = OSMPower.parseLocalPowerFile(geojson);
    assert.strictEqual(f2.length, 1);
    assert.deepStrictEqual(f2[0].categories, ["hta"], "20 kV -> HTA (et 63 kV serait HTB, > 50 kV)");
    assert.throws(() => OSMPower.parseLocalPowerFile("pas du json"), /JSON invalide/);
    assert.throws(() => OSMPower.parseLocalPowerFile('{"foo": 1}'), /format non reconnu/);
});

console.log("Tous les tests OSM passent.");
}

main().catch(err => { console.error(err); process.exit(1); });
