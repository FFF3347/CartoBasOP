/* ==========================================================================
   CartoBasOp - Stockage persistant (js/storage.js)
   - Préférences légères (filtres, affichage, métadonnées) -> sessionStorage
   - Gros volumes (communes, chantiers, BO, incidents) -> IndexedDB
   - Migration rétrocompatible : un ancien enregistrement sessionStorage
     complet est migré vers IndexedDB avec sauvegarde dans un store de backup
     (aucune donnée existante supprimée sans copie préalable).
   ========================================================================== */
(function () {
    const DB_NAME = "cartobasop";
    const DB_VERSION = 1;
    const STORE_STATE = "state";
    const STORE_BACKUP = "state_backup";

    const LIGHT_KEYS = [
        "deptCode", "geoSource", "currentMetric", "driftColumns", "boList", "boColors",
        "visibleBOs", "visibleRangesChantier", "visibleChantierTypes", "chantierTypes", "incidentDisplay", "moves",
        "proposalMoves", "proposalAdjacency", "matchedIncidentsCount", "boStaff",
        "colPenaltyMin", "colProximiteKm"
    ];
    const HEAVY_KEYS = ["communesData", "chantierData", "boData", "incidentData"];

    function idbAvailable() {
        return typeof indexedDB !== "undefined";
    }

    function reqToPromise(req) {
        return new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error("Erreur IndexedDB"));
        });
    }

    let dbPromise = null;
    function openDB() {
        if (!dbPromise) {
            dbPromise = new Promise((resolve, reject) => {
                let req;
                try {
                    req = indexedDB.open(DB_NAME, DB_VERSION);
                } catch (err) {
                    dbPromise = null;
                    reject(err);
                    return;
                }
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE);
                    if (!db.objectStoreNames.contains(STORE_BACKUP)) db.createObjectStore(STORE_BACKUP);
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => {
                    dbPromise = null;
                    reject(req.error || new Error("Ouverture IndexedDB impossible"));
                };
            });
        }
        return dbPromise;
    }

    async function idbGet(store, key) {
        const db = await openDB();
        const tx = db.transaction(store, "readonly");
        return reqToPromise(tx.objectStore(store).get(key));
    }

    async function idbPut(store, key, value) {
        const db = await openDB();
        const tx = db.transaction(store, "readwrite");
        await reqToPromise(tx.objectStore(store).put(value, key));
    }

    async function idbDelete(store, key) {
        const db = await openDB();
        const tx = db.transaction(store, "readwrite");
        await reqToPromise(tx.objectStore(store).delete(key));
    }

    function pickLight(payload) {
        const light = {};
        LIGHT_KEYS.forEach(k => {
            if (payload[k] !== undefined) light[k] = payload[k];
        });
        return light;
    }

    function pickHeavy(payload) {
        const heavy = {};
        HEAVY_KEYS.forEach(k => {
            if (payload[k] !== undefined) heavy[k] = payload[k];
        });
        return heavy;
    }

    function readSessionRaw(storageKey) {
        try {
            return sessionStorage.getItem(storageKey);
        } catch (err) {
            console.warn("Lecture sessionStorage impossible :", err);
            return null;
        }
    }

    function parseSessionPayload(storageKey) {
        const raw = readSessionRaw(storageKey);
        if (!raw) return null;
        try {
            return JSON.parse(raw);
        } catch (err) {
            console.warn("Enregistrement sessionStorage illisible (JSON corrompu) :", err);
            return null;
        }
    }

    // Repli historique : tout écrire dans sessionStorage (avec version essentielle si quota dépassé).
    function legacySessionFallback(storageKey, payload) {
        try {
            sessionStorage.setItem(storageKey, JSON.stringify(payload));
        } catch (err) {
            try {
                const essential = Object.assign(pickLight(payload), {
                    communesData: payload.communesData,
                    incidentData: payload.incidentData
                });
                sessionStorage.setItem(storageKey, JSON.stringify(essential));
            } catch (err2) {
                console.warn("Quota sessionStorage dépassé, état non persisté :", err2);
            }
        }
    }

    async function savePayload(storageKey, payload) {
        // 1. Préférences légères -> sessionStorage (toujours prioritaire et synchrone).
        try {
            sessionStorage.setItem(storageKey, JSON.stringify(pickLight(payload)));
        } catch (err) {
            console.warn("Quota sessionStorage atteint pour les préférences :", err);
        }

        // 2. Gros volumes -> IndexedDB, avec sauvegarde de l'enregistrement précédent.
        if (!idbAvailable()) {
            legacySessionFallback(storageKey, payload);
            return;
        }
        try {
            const existing = await idbGet(STORE_STATE, storageKey);
            if (existing !== undefined && existing !== null) {
                await idbPut(STORE_BACKUP, storageKey, {
                    savedAt: new Date().toISOString(),
                    origin: "previous-state",
                    payload: existing
                });
            }
            await idbPut(STORE_STATE, storageKey, pickHeavy(payload));
        } catch (err) {
            console.warn("IndexedDB indisponible, repli sur sessionStorage :", err);
            legacySessionFallback(storageKey, payload);
        }
    }

    // Retourne le payload fusionné (léger + lourd) ou null. Migre un ancien
    // enregistrement sessionStorage complet vers IndexedDB (avec backup) sans le supprimer avant copie.
    async function loadPayload(storageKey) {
        const sessionParsed = parseSessionPayload(storageKey);
        const legacy = sessionParsed && sessionParsed.communesData ? sessionParsed : null;

        let heavy = null;
        if (idbAvailable()) {
            try {
                heavy = await idbGet(STORE_STATE, storageKey);
            } catch (err) {
                console.warn("Lecture IndexedDB impossible :", err);
            }
        }

        let migrated = false;
        if ((!heavy || !heavy.communesData) && legacy) {
            migrated = true;
            if (idbAvailable()) {
                try {
                    await idbPut(STORE_BACKUP, storageKey, {
                        savedAt: new Date().toISOString(),
                        origin: "legacy-session-migration",
                        payload: legacy
                    });
                    const heavyPart = pickHeavy(legacy);
                    await idbPut(STORE_STATE, storageKey, heavyPart);
                    heavy = heavyPart;
                } catch (err) {
                    console.warn("Migration vers IndexedDB impossible, lecture directe de la session :", err);
                }
            }
        }

        // Dernier recours : la sauvegarde (lecture seule, jamais réécrite ici) si l'état principal est illisible.
        let backupLight = null;
        if ((!heavy || !heavy.communesData) && idbAvailable()) {
            try {
                const backup = await idbGet(STORE_BACKUP, storageKey);
                const bp = backup && backup.payload;
                if (bp && bp.communesData && Array.isArray(bp.communesData.features) && bp.communesData.features.length) {
                    heavy = pickHeavy(bp);
                    backupLight = pickLight(bp);
                    console.warn("État IndexedDB principal illisible : repli sur la sauvegarde (lecture seule).");
                }
            } catch (err) {
                console.warn("Lecture de la sauvegarde impossible :", err);
            }
        }

        // Sans IndexedDB (ou si la migration a échoué), les données lourdes restent dans la session.
        if (!heavy && legacy) heavy = pickHeavy(legacy);

        const light = legacy ? pickLight(legacy) : (sessionParsed || backupLight);
        if (!light && !heavy) return null;

        // Après migration, la session ne contient plus que les préférences légères.
        if (migrated && legacy) {
            try {
                sessionStorage.setItem(storageKey, JSON.stringify(pickLight(legacy)));
            } catch (err) {
                console.warn("Réécriture légère de la session impossible :", err);
            }
        }

        return Object.assign({}, light || {}, heavy || {});
    }

    async function clearPayload(storageKey) {
        try {
            sessionStorage.removeItem(storageKey);
        } catch (err) {
            console.warn("Suppression sessionStorage impossible :", err);
        }
        if (!idbAvailable()) return;
        try {
            await idbDelete(STORE_STATE, storageKey);
            await idbDelete(STORE_BACKUP, storageKey);
        } catch (err) {
            console.warn("Suppression IndexedDB impossible :", err);
        }
    }

    const api = {
        DB_NAME,
        STORE_STATE,
        STORE_BACKUP,
        LIGHT_KEYS,
        HEAVY_KEYS,
        idbAvailable,
        savePayload,
        loadPayload,
        clearPayload
    };

    if (typeof module === "object" && module.exports) module.exports = api;
    if (typeof window !== "undefined") window.StorageDB = api;
    if (typeof globalThis !== "undefined") globalThis.StorageDB = api;
})();
