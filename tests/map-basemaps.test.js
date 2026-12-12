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

testName("BASEMAPS : sans fond + satellite Esri (gabarit {z}/{y}/{x}), sans Plan OSM (403 en file://)", () => {
    assert.deepStrictEqual(Object.keys(BASEMAPS).sort(), ["none", "satellite"]);
    assert.strictEqual(BASEMAPS.none, null, "fond sombre par défaut = aucune tuile");
    assert(!BASEMAPS.plan, "le fond Plan OSM est retiré (403 tile.openstreetmap.org en local)");
    assert(BASEMAPS.satellite.url.includes("World_Imagery/MapServer/tile/{z}/{y}/{x}"), "ordre MapServer {z}/{y}/{x}");
    assert(BASEMAPS.satellite.attribution.length > 0, "attribution Esri requise");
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
    assert.deepStrictEqual(layersAdded[0].bases, ["Sans fond (sombre)", "🛰️ Satellite (Esri)"]);
    assert.strictEqual(tileLayers.length, 1, "une seule couche de tuiles créée (satellite)");
    assert.strictEqual(layersAdded[0].opts.position, "topright");
    assert.strictEqual(layersAdded[0].opts.collapsed, false, "toujours d\u00e9pli\u00e9 : l'ic\u00f4ne repli\u00e9e est une image indisponible hors ligne (standalone)");
});
