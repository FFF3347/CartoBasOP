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

testName("BASEMAPS : 7 fonds (sans fond, Plan, Relief, Courbes de niveau, Altitude/hillshade, Plan sombre, Satellite), sans Plan OSM (403 en file://)", () => {
    assert.deepStrictEqual(Object.keys(BASEMAPS).sort(), ["contour", "hillshade", "none", "planDarkEsri", "planEsri", "reliefEsri", "satellite"]);
    assert.strictEqual(BASEMAPS.none, null, "fond sombre par défaut = aucune tuile");
    assert(!BASEMAPS.plan, "le fond Plan OSM est retiré (403 tile.openstreetmap.org en local)");
    assert(BASEMAPS.planEsri.url.includes("World_Street_Map/MapServer/tile/{z}/{y}/{x}"), "Plan Esri, ordre MapServer {z}/{y}/{x}");
    assert(BASEMAPS.reliefEsri.url.includes("World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}"), "relief Esri (World Shaded Relief), ordre MapServer {z}/{y}/{x}");
    assert(BASEMAPS.contour.url.includes("tile.opentopomap.org/{z}/{x}/{y}.png"), "courbes de niveau OpenTopoMap, ordre {z}/{x}/{y}");
    assert(BASEMAPS.hillshade.url.includes("Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}"), "hillshade Esri, ordre MapServer {z}/{y}/{x}");
    assert(BASEMAPS.planDarkEsri.url.includes("Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"), "fond sombre Esri, ordre MapServer {z}/{y}/{x}");
    assert(BASEMAPS.satellite.url.includes("World_Imagery/MapServer/tile/{z}/{y}/{x}"), "ordre MapServer {z}/{y}/{x}");
    ["planEsri", "reliefEsri", "contour", "hillshade", "planDarkEsri", "satellite"].forEach(k => assert(BASEMAPS[k].attribution.length > 0, `attribution requise pour ${k}`));
});

testName("initMap : le contrôle de couches est créé avec les 6 fonds (L stubbé)", () => {
    const layersAdded = [];
    const tileLayers = [];
    global.L = {
        DomEvent: { disableClickPropagation() {}, on() {}, preventDefault() {} },
        map: () => ({
            setView() {}, on() {},
            invalidateSize() {},
            getContainer: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) })
        }),
        tileLayer: (url, opts) => { const t = { url, opts }; tileLayers.push(t); return t; },
        layerGroup: () => ({ addTo() { return this; } }),
        control: {
            layers: (bases, overlays, opts) => ({
                getContainer: () => ({ style: {}, title: "" }),
                addTo(map) { layersAdded.push({ bases: Object.keys(bases), opts }); return this; }
            })
        }
    };
    const map = initMap();
    assert(map, "initMap retourne la carte");
    assert.strictEqual(layersAdded.length, 1, "un contrôle de couches ajouté");
    assert.deepStrictEqual(layersAdded[0].bases, ["Sans fond (sombre)", "Plan (Esri)", "Relief (Esri)", "Plan sombre (Esri)", "Courbes de niveau (OpenTopoMap)", "Altitude (Esri hillshade)", "🛰️ Satellite (Esri)"]);
    assert.strictEqual(tileLayers.length, 6, "six couches de tuiles créées");
    assert.strictEqual(layersAdded[0].opts.position, "bottomright", "bas droite par défaut : le coin haut droit reste au bouton flottant Analyse");
    assert.strictEqual(layersAdded[0].opts.collapsed, false, "toujours d\u00e9pli\u00e9 : l'ic\u00f4ne repli\u00e9e est une image indisponible hors ligne (standalone)");
});
