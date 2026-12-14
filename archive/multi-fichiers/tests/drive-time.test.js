/* Tests du délai de route (js/state.js + js/pdf-export.js) :
   - osrmDriveMinutes : vrai temps OSRM (fetch simulé), repli null hors ligne, cache ;
   - enrichDriveTimes : remplace les estimations par OSRM quand disponible,
     garde "est" sinon ; computeDossierData expose les sièges. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "../js/import-export.js"), "utf8")
    .replace(/^if \(typeof proj4[\s\S]*?\n}\n/m, ""));
eval(fs.readFileSync(path.join(__dirname, "../js/pdf-export.js"), "utf8"));

function testName(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => console.log("PASS " + name))
        .catch(error => {
            console.error("FAIL " + name);
            throw error;
        });
}

const geom = (lon, lat) => ({ type: "Polygon", coordinates: [[[lon, lat], [lon + 0.05, lat], [lon + 0.05, lat + 0.05], [lon, lat]]] });

function setupMoves() {
    AppState.deptCode = "65";
    AppState.communesData = {
        features: [
            { properties: { insee: "65440", nom: "Tarbes", bo: "BO Tarbes", originalBO: "BO Tarbes", "2024": 700 }, geometry: geom(0.0668, 43.2335) },
            { properties: { insee: "65286", nom: "Lourdes", bo: "BO Lourdes", originalBO: "BO Lourdes", "2024": 400 }, geometry: geom(-0.0793, 43.5899) },
            { properties: { insee: "65337", nom: "Ossun", bo: "BO Lourdes", originalBO: "BO Tarbes", "2024": 30 }, geometry: geom(0.0, 43.3) }
        ]
    };
    AppState.chantierData = null;
    AppState.boData = [
        { "Département": "65", INSEE: "65440", "Base Opérationnelle": "BO Tarbes", AI: "AI Nord" },
        { "Département": "65", INSEE: "65286", "Base Opérationnelle": "BO Lourdes", AI: "AI Sud" }
    ];
    AppState.incidentData = null;
    AppState.currentMetric = "2024";
    AppState.visibleBOs = new Set([DEFAULT_BO, "BO Tarbes", "BO Lourdes"]);
    AppState.moves = {};
    AppState.proposalMoves = {};
    return window.PDFExport.computeDossierData();
}

(async () => {
    await testName("osrmDriveMinutes : durée OSRM -> minutes, cache, null hors ligne", async () => {
        let calls = 0;
        const okFetch = async url => {
            calls += 1;
            assert(url.includes("router.project-osrm.org/route/v1/driving/0,43.3;-0.0793,43.5899"), "URL OSRM avec les 2 points");
            return { ok: true, json: async () => ({ code: "Ok", routes: [{ duration: 1500 }] }) };
        };
        const m = await osrmDriveMinutes([0.0, 43.3], [-0.0793, 43.5899], okFetch);
        assert.strictEqual(m, 25, "1500 s -> 25 min");
        await osrmDriveMinutes([0.0, 43.3], [-0.0793, 43.5899], okFetch);
        assert.strictEqual(calls, 1, "cache : un seul appel pour la même paire");
        const ko = await osrmDriveMinutes([0, 43], [1, 44], async () => { throw new Error("offline"); });
        assert.strictEqual(ko, null, "hors ligne -> null (repli estimation)");
        const badCode = await osrmDriveMinutes([0, 43], [1, 44], async () => ({ ok: true, json: async () => ({ code: "NoRoute" }) }));
        assert.strictEqual(badCode, null);
    });

    await testName("enrichDriveTimes : OSRM si en ligne, 'est' sinon ; sièges exposés", async () => {
        const d = setupMoves();
        assert.strictEqual(d.moves.length, 1);
        assert(d.seatCoordsByBO["BO Tarbes"], "siège BO Tarbes détecté");
        assert(d.seatCoordsByBO["BO Lourdes"], "siège BO Lourdes détecté");
        assert.strictEqual(d.moves[0].driveSourceAfter, "est", "estimation par défaut");

        const osrmFetch = async () => ({ ok: true, json: async () => ({ code: "Ok", routes: [{ duration: 1320 }] }) });
        await window.PDFExport.enrichDriveTimes(d, { fetchImpl: osrmFetch });
        assert.strictEqual(d.moves[0].driveSourceAfter, "osrm", "OSRM pris quand disponible");
        assert.strictEqual(d.moves[0].driveAfter, 22, "1320 s -> 22 min");
        assert.strictEqual(d.moves[0].driveSourceBefore, "osrm");

        const d2 = setupMoves();
        driveTimeCache.clear(); // coordonnées identiques au 1er scénario : on isole le cas hors ligne
        const offlineFetch = async () => { throw new Error("offline"); };
        await window.PDFExport.enrichDriveTimes(d2, { fetchImpl: offlineFetch });
        assert.strictEqual(d2.moves[0].driveSourceAfter, "est", "hors ligne : estimation conservée");
        assert(d2.moves[0].driveAfter > 0, "valeur estimée toujours présente");
    });
})();
