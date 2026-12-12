/* Tests de la couche de stockage (js/storage.js) et de la validation GeoJSON :
   - persistance scindée préférences (sessionStorage) / gros volumes (IndexedDB stub) ;
   - migration d'un ancien enregistrement sessionStorage complet, avec backup ;
   - robustesse : JSON corrompu, quota sessionStorage, IndexedDB indisponible ;
   - validation GeoJSON (features invalides ignorées, fichier rejeté si aucune valide). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;

// --- Stub sessionStorage en mémoire ---
function makeSessionStorage() {
    const map = new Map();
    return {
        getItem: k => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
        removeItem: k => { map.delete(k); },
        _map: map
    };
}

// --- Stub IndexedDB minimal en mémoire ---
function makeIndexedDB() {
    const stores = { state: new Map(), state_backup: new Map() };
    function makeReq(result) {
        const req = { result, error: null, onsuccess: null, onerror: null };
        Promise.resolve().then(() => { if (req.onsuccess) req.onsuccess(); });
        return req;
    }
    const db = {
        objectStoreNames: { contains: name => name in stores },
        createObjectStore: name => { stores[name] = stores[name] || new Map(); },
        transaction: storeName => ({
            objectStore: () => ({
                get: key => makeReq(stores[storeName].get(key)),
                put: (value, key) => { stores[storeName].set(key, value); return makeReq(key); },
                delete: key => { stores[storeName].delete(key); return makeReq(undefined); }
            })
        })
    };
    return {
        open: () => {
            const req = { result: db, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
            Promise.resolve().then(() => {
                if (req.onupgradeneeded) req.onupgradeneeded();
                if (req.onsuccess) req.onsuccess();
            });
            return req;
        },
        _stores: stores
    };
}

function freshEnv() {
    global.sessionStorage = makeSessionStorage();
    global.indexedDB = makeIndexedDB();
    delete global.StorageDB;
    eval(fs.readFileSync(path.join(__dirname, "../js/storage.js"), "utf8"));
    return global.StorageDB;
}

eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));

function testName(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => console.log("PASS " + name))
        .catch(error => {
            console.error("FAIL " + name);
            throw error;
        });
}

const KEY = "cartobasop_state_v1_65";
const heavy = { communesData: { type: "FeatureCollection", features: [{ type: "Feature", properties: { insee: "65440" }, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }] }, incidentData: [{ "Numéro BIE": "X" }] };
const light = { deptCode: "65", currentMetric: "2026", visibleBOs: ["BO Tarbes"], incidentDisplay: "all" };

(async () => {
    await testName("save/load : lourds en IndexedDB, légers en sessionStorage", async () => {
        const StorageDB = freshEnv();
        const payload = Object.assign({}, light, heavy);
        await StorageDB.savePayload(KEY, payload);
        const sessionVal = JSON.parse(global.sessionStorage.getItem(KEY));
        assert.strictEqual(sessionVal.deptCode, "65");
        assert.strictEqual(sessionVal.communesData, undefined, "pas de gros volume en sessionStorage");
        assert.strictEqual(global.indexedDB._stores.state.get(KEY).communesData.features.length, 1);
        const loaded = await StorageDB.loadPayload(KEY);
        assert.strictEqual(loaded.communesData.features.length, 1);
        assert.strictEqual(loaded.currentMetric, "2026");
    });

    await testName("sauvegarde de l'ancien enregistrement avant écrasement (store backup)", async () => {
        const StorageDB = freshEnv();
        await StorageDB.savePayload(KEY, Object.assign({}, light, heavy));
        await StorageDB.savePayload(KEY, Object.assign({}, light, { communesData: { type: "FeatureCollection", features: [] } }));
        const backup = global.indexedDB._stores.state_backup.get(KEY);
        assert(backup, "backup présent");
        assert.strictEqual(backup.payload.communesData.features.length, 1, "l'ancien contenu est sauvegardé");
        assert.strictEqual(backup.origin, "previous-state");
    });

    await testName("migration : ancien sessionStorage complet -> IndexedDB + session réécrite en léger, backup conservé", async () => {
        const StorageDB = freshEnv();
        const legacy = Object.assign({}, light, heavy);
        global.sessionStorage.setItem(KEY, JSON.stringify(legacy));
        const loaded = await StorageDB.loadPayload(KEY);
        assert.strictEqual(loaded.communesData.features.length, 1, "données lourdes récupérées");
        assert.strictEqual(loaded.currentMetric, "2026");
        const sessionAfter = JSON.parse(global.sessionStorage.getItem(KEY));
        assert.strictEqual(sessionAfter.communesData, undefined, "session réécrite en léger");
        assert.strictEqual(sessionAfter.currentMetric, "2026");
        assert(global.indexedDB._stores.state.get(KEY), "lourds écrits en IndexedDB");
        const backup = global.indexedDB._stores.state_backup.get(KEY);
        assert(backup && backup.origin === "legacy-session-migration", "backup de migration présent");
        assert.strictEqual(backup.payload.communesData.features.length, 1, "donnée legacy sauvegardée avant migration");
    });

    await testName("sessionStorage corrompu : aucun throw, retour null", async () => {
        const StorageDB = freshEnv();
        global.sessionStorage.setItem(KEY, "{json invalide");
        const loaded = await StorageDB.loadPayload(KEY);
        assert.strictEqual(loaded, null);
    });

    await testName("IndexedDB indisponible : repli sessionStorage sans erreur", async () => {
        freshEnv();
        delete global.indexedDB;
        const StorageDB = global.StorageDB;
        const payload = Object.assign({}, light, heavy);
        await StorageDB.savePayload(KEY, payload);
        const sessionVal = JSON.parse(global.sessionStorage.getItem(KEY));
        assert.strictEqual(sessionVal.communesData.features.length, 1, "repli complet en sessionStorage");
        const loaded = await StorageDB.loadPayload(KEY);
        assert.strictEqual(loaded.communesData.features.length, 1);
    });

    await testName("quota sessionStorage dépassé : save ne jette pas", async () => {
        const StorageDB = freshEnv();
        global.sessionStorage.setItem = () => { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; };
        await StorageDB.savePayload(KEY, Object.assign({}, light, heavy));
        const loaded = await StorageDB.loadPayload(KEY); // IDB intact
        assert.strictEqual(loaded.communesData.features.length, 1);
    });

    await testName("clearPayload nettoie sessionStorage et IndexedDB", async () => {
        const StorageDB = freshEnv();
        await StorageDB.savePayload(KEY, Object.assign({}, light, heavy));
        await StorageDB.clearPayload(KEY);
        assert.strictEqual(global.sessionStorage.getItem(KEY), null);
        assert.strictEqual(global.indexedDB._stores.state.get(KEY), undefined);
    });

    await testName("dernier recours : state illisible -> repli sur state_backup (lecture seule)", async () => {
        const StorageDB = freshEnv();
        // état principal corrompu (pas de communesData), backup sain
        global.indexedDB._stores.state.set(KEY, { chantierData: [] });
        global.indexedDB._stores.state_backup.set(KEY, {
            savedAt: "2026-01-01T00:00:00Z",
            origin: "previous-state",
            payload: Object.assign({}, light, heavy)
        });
        const loaded = await StorageDB.loadPayload(KEY);
        assert.strictEqual(loaded.communesData.features.length, 1, "données restaurées depuis la sauvegarde");
        assert.strictEqual(loaded.currentMetric, "2026");
        // la sauvegarde n'a pas été modifiée
        assert.strictEqual(global.indexedDB._stores.state_backup.get(KEY).payload.communesData.features.length, 1);
    });

    await testName("backup invalide ignoré : retombe sur la session legacy", async () => {
        const StorageDB = freshEnv();
        global.indexedDB._stores.state.set(KEY, { chantierData: [] });
        global.indexedDB._stores.state_backup.set(KEY, { payload: { communesData: { features: [] } } }); // backup vide = invalide
        global.sessionStorage.setItem(KEY, JSON.stringify(Object.assign({}, light, heavy)));
        const loaded = await StorageDB.loadPayload(KEY);
        assert.strictEqual(loaded.communesData.features.length, 1, "repli sur la session legacy");
    });

    await testName("validateCommunesGeoJSON : cas limites", () => {
        assert.strictEqual(validateCommunesGeoJSON(null).ok, false);
        assert.strictEqual(validateCommunesGeoJSON({ type: "FeatureCollection" }).ok, false);
        assert.strictEqual(validateCommunesGeoJSON({ type: "FeatureCollection", features: [] }).ok, false);
        const mixed = {
            type: "FeatureCollection",
            features: [
                null,
                { type: "Feature", properties: {}, geometry: null },
                { type: "Feature", properties: { nom: "OK" }, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }
            ]
        };
        const report = validateCommunesGeoJSON(mixed);
        assert.strictEqual(report.ok, true);
        assert.strictEqual(report.validFeatures, 1);
        assert.strictEqual(report.dropped, 2);
        assert.strictEqual(normalizeCommunesGeoJSON(mixed).features.length, 1, "les features invalides sont écartées");
    });

    await testName("restoreStateFromSession asynchrone : restaure via StorageDB, false si rien", async () => {
        const StorageDB = freshEnv();
        AppState.deptCode = null;
        assert.strictEqual(await restoreStateFromSession("65"), false);
        await StorageDB.savePayload(KEY, {
            deptCode: "65",
            geoSource: "fallback",
            communesData: heavy.communesData,
            boList: ["Hors périmètre BO"],
            visibleBOs: ["Hors périmètre BO"],
            visibleRangesChantier: ["nodata"],
            incidentDisplay: "all",
            moves: {},
            proposalMoves: {}
        });
        assert.strictEqual(await restoreStateFromSession("65"), true);
        assert.strictEqual(AppState.communesData.features.length, 1);
        assert.strictEqual(AppState.deptCode, "65");
    });
})();
