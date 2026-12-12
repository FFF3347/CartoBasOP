/* Tests de non-régression de la couche géo (js/state.js) :
   - index spatial par grille : le vainqueur « premier polygone contenant le point » est
     identique à un balayage complet, y compris pour les points sur une frontière commune ;
   - repli « centroïde le plus proche < maxKm » : identique à un balayage complet (turf stubbé) ;
   - conversion Lambert II étendu -> WGS84 centralisée et mémoïsée (proj4 stubbé). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

// Maillage 3x3 de carrés unité [i,i+1] x [j,j+1], avec trous pour tester les cas limites.
function makeGridFeatures() {
    const features = [];
    for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 3; j += 1) {
            if (i === 1 && j === 1) continue; // trou au centre
            features.push({
                type: "Feature",
                properties: { insee: `${i}${j}`, nom: `C${i}${j}` },
                geometry: {
                    type: "Polygon",
                    coordinates: [[[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1], [i, j]]]
                }
            });
        }
    }
    return features;
}

// Point-in-polygon par lancer de rayon (référence indépendante de turf).
function pip(lon, lat, feature) {
    const ring = feature.geometry.coordinates[0];
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const xi = ring[i][0], yi = ring[i][1];
        const xj = ring[j][0], yj = ring[j][1];
        if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
}

testName("index spatial : le vainqueur (1er polygone contenant le point) = balayage complet", () => {
    const features = makeGridFeatures();
    const index = buildGeoSpatialIndex(features);
    let seed = 42;
    const rand = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
    };
    for (let n = 0; n < 500; n += 1) {
        const lon = -0.5 + rand() * 4;
        const lat = -0.5 + rand() * 4;
        const candidates = index.query(lon, lat);
        const winnerIndex = candidates.find(f => pip(lon, lat, f)) || null;
        let winnerFull = null;
        for (const f of features) {
            if (pip(lon, lat, f)) { winnerFull = f; break; }
        }
        assert.strictEqual(winnerIndex, winnerFull, `point (${lon.toFixed(3)}, ${lat.toFixed(3)})`);
    }
});

testName("index spatial : un point sur une frontière commune est candidat des deux communes", () => {
    const features = makeGridFeatures();
    const index = buildGeoSpatialIndex(features);
    // (1.0, 0.5) est sur le segment partagé par C00 ([0,1]x[0,1]) et C10 ([1,2]x[0,1])
    const candidates = index.query(1.0, 0.5).map(f => f.properties.insee);
    assert(candidates.includes("00"), "C00 doit être candidat");
    assert(candidates.includes("10"), "C10 doit être candidat");
    // ordre des candidats = ordre d'origine des features (tri par index croissant)
    const positions = index.query(1.5, 0.5).map(f => features.indexOf(f));
    assert.deepStrictEqual(positions, positions.slice().sort((a, b) => a - b), "candidats triés par ordre d'origine");
    assert(positions.length > 0 && index.query(1.5, 0.5).some(f => f.properties.insee === "10"));
});

testName("repli centroïde < maxKm : identique au balayage complet (turf stubbé)", () => {
    // Stub minimal de turf : point + distance (haversine), suffisant pour nearestCommuneCentroidWithin.
    const R = 6371;
    global.turf = {
        point: c => ({ type: "Feature", geometry: { type: "Point", coordinates: c } }),
        centroid: f => {
            const ring = f.geometry.coordinates[0];
            const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length;
            const cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
            return { type: "Feature", geometry: { type: "Point", coordinates: [cx, cy] } };
        },
        distance: (a, b, opts) => {
            const c1 = a.geometry.coordinates, c2 = b.geometry.coordinates;
            const rad = Math.PI / 180;
            const dLat = (c2[1] - c1[1]) * rad;
            const dLon = (c2[0] - c1[0]) * rad;
            const h = Math.sin(dLat / 2) ** 2 + Math.cos(c1[1] * rad) * Math.cos(c2[1] * rad) * Math.sin(dLon / 2) ** 2;
            const km = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * R;
            return opts && opts.units === "kilometers" ? km : km * 1000;
        }
    };
    const features = makeGridFeatures();
    AppState.communesData = { features };
    const geo = getCommunesGeoIndex();

    let seed = 7;
    const rand = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
    };
    for (let n = 0; n < 300; n += 1) {
        const lon = -0.05 + rand() * 3.1;
        const lat = -0.05 + rand() * 3.1;
        const viaIndex = nearestCommuneCentroidWithin(geo, lon, lat, 2);
        let viaScan = null;
        let bestDist = 2;
        for (const entry of geo.centroids) {
            const d = turf.distance(turf.point([lon, lat]), entry.centroid, { units: "kilometers" });
            if (d < bestDist) {
                bestDist = d;
                viaScan = entry.feature;
            }
        }
        assert.strictEqual(viaIndex, viaScan, `point (${lon.toFixed(3)}, ${lat.toFixed(3)})`);
    }
    // Point très éloigné : aucun repli
    assert.strictEqual(nearestCommuneCentroidWithin(geo, 10, 10, 2), null);
    delete global.turf;
});

testName("lambertToWgs84 : conversion mémoïsée, tableau en sortie, null sans proj4", () => {
    let calls = 0;
    const fakeProj4 = (from, to) => {
        calls += 1;
        assert.strictEqual(from, "EPSG:27572");
        assert.strictEqual(to, "EPSG:4326");
        return { forward: ([x, y]) => [x / 100000, y / 100000] };
    };
    fakeProj4.defs = () => {};
    global.proj4 = fakeProj4;
    assert.deepStrictEqual(lambertToWgs84(600000, 2200000), [6, 22]);
    assert.deepStrictEqual(lambertToWgs84(600000, 2200000), [6, 22]);
    assert.strictEqual(calls, 1, "le convertisseur proj4 doit être créé une seule fois");
    const saved = global.proj4;
    delete global.proj4;
    assert.strictEqual(lambertToWgs84(600000, 2200000), null);
    global.proj4 = saved;
});
