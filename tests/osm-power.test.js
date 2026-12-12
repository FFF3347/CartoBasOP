/* Tests du module réseau électrique OSM (js/osm-power.js) :
   parsing de tension, classification des tags power=*, requête Overpass,
   conversion Overpass -> features, cache par zone. */
const assert = require("assert");
const OSMPower = require("../js/osm-power.js");

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

testName("parseVoltage : nombres, kV, suffrages, null", () => {
    assert.strictEqual(OSMPower.parseVoltage("20000"), 20000);
    assert.strictEqual(OSMPower.parseVoltage("20 kV"), 20000);
    assert.strictEqual(OSMPower.parseVoltage("400 V"), 400);
    assert.strictEqual(OSMPower.parseVoltage("225000;400000"), 400000);
    assert.strictEqual(OSMPower.parseVoltage("20 000"), 20000);
    assert.strictEqual(OSMPower.parseVoltage(""), null);
    assert.strictEqual(OSMPower.parseVoltage(undefined), null);
});

testName("classifyTags : HTB / HTA / BT / postes", () => {
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "400000" }), ["htb"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "63000" }), ["htb"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line", voltage: "20000" }), ["hta"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "cable", voltage: "400" }), ["bt"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "line" }), ["hta"], "ligne sans tension -> HTA");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "cable" }), ["bt"], "câble sans tension -> BT");
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", substation: "transmission" }), ["posteSource"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation" }), ["posteSource"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "substation", substation: "distribution" }), ["posteHtaBt"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "transformer" }), ["posteHtaBt"]);
    assert.deepStrictEqual(OSMPower.classifyTags({ power: "pole" }), []);
    assert.deepStrictEqual(OSMPower.classifyTags(null), []);
});

testName("buildQuery : filtre power + bbox présents", () => {
    const q = OSMPower.buildQuery([43.0, 0.0, 43.6, 0.8]);
    assert(q.includes('way["power"~"^(line|cable|substation|transformer)$"](43,0,43.6,0.8)'));
    assert(q.includes('node["power"~"^(substation|transformer)$"]'));
    assert(q.includes("out geom;"));
});

testName("overpassToFeatures : ways -> polylignes, nodes -> points, catégories", () => {
    const json = {
        elements: [
            { type: "way", id: 1, tags: { power: "line", voltage: "225000" }, geometry: [{ lat: 43.1, lon: 0.1 }, { lat: 43.2, lon: 0.2 }] },
            { type: "way", id: 2, tags: { power: "cable" }, geometry: [{ lat: 43.1, lon: 0.1 }, { lat: 43.1, lon: 0.15 }] },
            { type: "node", id: 9, lat: 43.23, lon: 0.07, tags: { power: "transformer" } },
            { type: "node", id: 10, lat: 43.3, lon: 0.3, tags: { power: "pole" } }
        ]
    };
    const features = OSMPower.overpassToFeatures(json);
    assert.strictEqual(features.length, 3, "le poteau est ignoré");
    const line = features.find(f => f.id === "w1");
    assert.deepStrictEqual(line.latlngs, [[43.1, 0.1], [43.2, 0.2]]);
    assert.deepStrictEqual(line.categories, ["htb"]);
    assert.strictEqual(line.kind, "line");
    const cable = features.find(f => f.id === "w2");
    assert.strictEqual(cable.kind, "cable");
    assert.deepStrictEqual(cable.categories, ["bt"]);
    const transfo = features.find(f => f.id === "n9");
    assert.deepStrictEqual(transfo.latlng, [43.23, 0.07]);
    assert.deepStrictEqual(transfo.categories, ["posteHtaBt"]);
});

testName("fetchOSM : cache par zone (un seul appel réseau pour la même bbox)", async () => {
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
});
