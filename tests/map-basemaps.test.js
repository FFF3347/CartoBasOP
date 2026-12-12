/* Tests des fonds de carte (js/map.js) : URLs Plan/Satellite et contrôle de couches. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/map.js"), "utf8"));

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

testName("BASEMAPS : 4 fonds (sans fond, Plan Esri, Plan sombre CARTO, Satellite), sans Plan OSM (403 en file://)", () => {
    assert.deepStrictEqual(Object.keys(BASEMAPS).sort(), ["none", "planCartoDark", "planEsri", "satellite"]);
    assert.strictEqual(BASEMAPS.none, null, "fond sombre par défaut = aucune tuile");
    assert(!BASEMAPS.plan, "le fond Plan OSM est retiré (403 tile.openstreetmap.org en local)");
    assert(BASEMAPS.planEsri.url.includes("World_Street_Map/MapServer/tile/{z}/{y}/{x}"), "Plan Esri, ordre MapServer {z}/{y}/{x}");
    assert(BASEMAPS.planCartoDark.url.includes("basemaps.cartocdn.com/dark_all/{z}/{x}/{y}"), "CARTO dark_all, ordre standard {z}/{x}/{y}");
    assert.strictEqual(BASEMAPS.planCartoDark.subdomains, "abcd");
    assert(BASEMAPS.satellite.url.includes("World_Imagery/MapServer/tile/{z}/{y}/{x}"), "ordre MapServer {z}/{y}/{x}");
    ["planEsri", "planCartoDark", "satellite"].forEach(k => assert(BASEMAPS[k].attribution.length > 0, `attribution requise pour ${k}`));
});

testName("initMap : le contrôle de couches est créé avec les 3 fonds (L stubbé)", () => {
    const layersAdded = [];
    const tileLayers = [];
    global.L = {
        map: () => ({
            setView() {}, on() {},
            invalidateSize() {}
        }),
        tileLayer: (url, opts) => { const t = { url, opts }; tileLayers.push(t); return t; },
        layerGroup: () => ({ addTo() { return this; } }),
        control: {
            layers: (bases, overlays, opts) => ({
                addTo(map) { layersAdded.push({ bases: Object.keys(bases), opts }); return this; }
            })
        }
    };
    const map = initMap();
    assert(map, "initMap retourne la carte");
    assert.strictEqual(layersAdded.length, 1, "un contrôle de couches ajouté");
    assert.deepStrictEqual(layersAdded[0].bases, ["Sans fond (sombre)", "Plan (Esri)", "Plan sombre (CARTO)", "🛰️ Satellite (Esri)"]);
    assert.strictEqual(tileLayers.length, 3, "trois couches de tuiles créées");
    const carto = tileLayers.find(t => t.url.includes("cartocdn"));
    assert.strictEqual(carto.opts.subdomains, "abcd", "sous-domaines CARTO transmis à la couche");
    assert.strictEqual(layersAdded[0].opts.position, "topright");
    assert.strictEqual(layersAdded[0].opts.collapsed, false, "toujours d\u00e9pli\u00e9 : l'ic\u00f4ne repli\u00e9e est une image indisponible hors ligne (standalone)");
});
