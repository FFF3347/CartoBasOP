/* ==========================================================================
   CartoBasOp - État global & chargement hybride (js/state.js)
   ========================================================================== */

const STORAGE_PREFIX = "cartobasop_state_v1_";

// Fond de secours hors-ligne, par département (40 / 64 / 65).
function getFallbackGeoJSONPath(depCode) {
    return `data/communes-${String(depCode || "65").trim()}.geojson`;
}

// Découpe une sélection de départements : « 40 », « 40,64 » ou « 40, 64, 31 » -> ["40","64","31"]
// Codes acceptés : 2 chiffres (métropole), 3 chiffres (DOM-TOM 971-976) ou Corse (2A/2B).
function splitDeptCodes(value) {
    return String(value || "")
        .split(/[,;\s]+/)
        .map(code => code.trim().toUpperCase())
        .filter(code => /^\d{2,3}$/.test(code) || code === "2A" || code === "2B");
}

// Échappement HTML pour toute valeur issue des fichiers importés, avant injection dans innerHTML.
function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
}

// Supprime les accents (forme NFD + marques combinantes) : base commune aux normalisations de clés.
function stripAccents(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// Normalisation canonique d'un en-tête de fichier importé.
function normalizeHeaderKey(value) {
    return stripAccents(value)
        .replace(/[\u2019']/g, "")
        .replace(/[\s_]+/g, " ")
        .trim()
        .toLowerCase();
}

// Variante « espaces seulement » (les tirets bas restent tels quels).
function normalizeHeaderLoose(value) {
    return stripAccents(value)
        .replace(/[\u2019']/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

// Variante compacte : tous les espaces supprimés.
function normalizeCompactKey(value) {
    return stripAccents(String(value)).replace(/\s+/g, "").toLowerCase();
}

function serializeAdjacency(adjacency) {
    if (!(adjacency instanceof Map)) return null;
    const out = {};
    adjacency.forEach((neighbours, id) => { out[id] = Array.from(neighbours); });
    return out;
}

function deserializeAdjacency(saved) {
    if (!saved || typeof saved !== "object") return null;
    const map = new Map();
    Object.entries(saved).forEach(([id, neighbours]) => {
        if (Array.isArray(neighbours)) map.set(id, new Set(neighbours));
    });
    return map.size ? map : null;
}

const DEFAULT_RANGES_CHANTIER = [
    { key: "nodata", label: "Pas de données", color: "#1e3a8a", min: null, max: null },
    { key: "0-5", label: "0 – 5", color: "#f4f2d3", min: -Infinity, max: 5 },
    { key: "6-10", label: "6 – 10", color: "#e8d854", min: 5, max: 10 },
    { key: "11-100", label: "11 – 100", color: "#e99542", min: 10, max: 100 },
    { key: "101-250", label: "101 – 250", color: "#c0392b", min: 100, max: 250 },
    { key: "251-500", label: "251 – 500", color: "#7d3c98", min: 250, max: 500 },
    { key: "500+", label: "> 500", color: "#2e86c1", min: 500, max: Infinity }
];

const BO_PALETTE = [
    "#38bdf8",
    "#c084fc",
    "#4ade80",
    "#f87171",
    "#fb923c",
    "#2dd4bf",
    "#f472b6",
    "#facc15",
    "#a3e635",
    "#60a5fa"
];

const DEFAULT_BO = "Hors périmètre BO";

const AppState = {
    deptCode: null,
    geoSource: null, // "api" | "fallback" | "imported"
    communesData: null,
    chantierData: null,
    boData: null,
    incidentData: null,
    currentMetric: null,
    driftColumns: { historical: null, projected: null },
    selectedInsee: null,
    selectedInsees: [],
    boList: [DEFAULT_BO],
    boColors: { [DEFAULT_BO]: "#64748b" },
    visibleBOs: new Set([DEFAULT_BO]),
    visibleRangesChantier: new Set(DEFAULT_RANGES_CHANTIER.map(r => r.key)),
    incidentDisplay: "all",
    moves: {},
    proposalMoves: {},
    proposalAdjacency: null,
    proposalEnclaves: [],
    proposalMode: "cross", // "cross" | "sameAgency" | "sameAgencyEnclaves"
    matchedIncidentsCount: 0
};

function getStorageKey(deptCode = AppState.deptCode) {
    return `${STORAGE_PREFIX}${deptCode || "default"}`;
}

function getCommuneInsee(props = {}) {
    return String(props.insee || props.code || props.CODE_INSEE || "").trim();
}

function getCommuneName(props = {}) {
    return String(props.nom || props.commune || props.NOM_COM || getCommuneInsee(props) || "Commune");
}

function normalizeCommunesGeoJSON(geojson) {
    if (!geojson || !Array.isArray(geojson.features)) {
        return { type: "FeatureCollection", features: [] };
    }

    geojson.features.forEach(feature => {
        if (!feature.properties) {
            feature.properties = {};
        }
        const p = feature.properties;
        const insee = getCommuneInsee(p);
        if (insee) {
            p.insee = insee;
        }
        if (!p.nom && (p.commune || p.NOM_COM)) {
            p.nom = p.commune || p.NOM_COM;
        }
        if (!p.bo) {
            p.bo = DEFAULT_BO;
        }
        if (!p.originalBO) {
            p.originalBO = p.bo;
        }
        if (!p.accidents || typeof p.accidents !== "object") {
            p.accidents = {};
        }
    });

    return geojson;
}

function saveStateToSession() {
    if (!AppState.deptCode) return;

    try {
        const payload = {
            deptCode: AppState.deptCode,
            geoSource: AppState.geoSource,
            communesData: AppState.communesData,
            chantierData: AppState.chantierData,
            boData: AppState.boData,
            incidentData: AppState.incidentData,
            currentMetric: AppState.currentMetric,
            driftColumns: AppState.driftColumns,
            boList: AppState.boList,
            boColors: AppState.boColors,
            visibleBOs: Array.from(AppState.visibleBOs),
            visibleRangesChantier: Array.from(AppState.visibleRangesChantier),
            incidentDisplay: AppState.incidentDisplay,
            moves: AppState.moves,
            proposalMoves: AppState.proposalMoves,
            proposalAdjacency: serializeAdjacency(AppState.proposalAdjacency),
            matchedIncidentsCount: AppState.matchedIncidentsCount ?? 0
        };
        sessionStorage.setItem(getStorageKey(AppState.deptCode), JSON.stringify(payload));
    } catch (err) {
        if (err && err.name === "QuotaExceededError") {
            try {
                const essentialPayload = {
                    deptCode: AppState.deptCode,
                    geoSource: AppState.geoSource,
                    communesData: AppState.communesData,
                    incidentData: AppState.incidentData,
                    matchedIncidentsCount: AppState.matchedIncidentsCount ?? 0,
                    currentMetric: AppState.currentMetric,
            driftColumns: AppState.driftColumns,
                    boList: AppState.boList,
                    boColors: AppState.boColors,
                    visibleBOs: Array.from(AppState.visibleBOs),
                    visibleRangesChantier: Array.from(AppState.visibleRangesChantier),
            incidentDisplay: AppState.incidentDisplay,
                    moves: AppState.moves,
                    proposalMoves: AppState.proposalMoves
                };
                sessionStorage.setItem(getStorageKey(AppState.deptCode), JSON.stringify(essentialPayload));
                return;
            } catch (fallbackErr) {
                console.warn("Impossible d'enregistrer même l'état essentiel dans sessionStorage :", fallbackErr);
            }
        }
        console.warn("Impossible d'enregistrer l'état dans sessionStorage :", err);
    }
}

function restoreStateFromSession(deptCode) {
    try {
        const raw = sessionStorage.getItem(getStorageKey(deptCode));
        if (!raw) return false;

        const saved = JSON.parse(raw);
        if (!saved || !saved.communesData) return false;

        AppState.deptCode = deptCode;
        AppState.geoSource = saved.geoSource || "session";
        AppState.communesData = normalizeCommunesGeoJSON(saved.communesData);
        AppState.chantierData = Array.isArray(saved.chantierData) ? saved.chantierData : null;
        AppState.boData = Array.isArray(saved.boData) ? saved.boData : null;
        AppState.incidentData = Array.isArray(saved.incidentData) ? saved.incidentData : null;
        AppState.currentMetric = saved.currentMetric || null;
        AppState.driftColumns = {
            historical: (saved.driftColumns && saved.driftColumns.historical) || null,
            projected: (saved.driftColumns && saved.driftColumns.projected) || null
        };
        AppState.selectedInsee = null;
        AppState.selectedInsees = [];
        AppState.boList = Array.isArray(saved.boList) && saved.boList.length ? saved.boList : [DEFAULT_BO];
        AppState.boColors = saved.boColors && typeof saved.boColors === "object"
            ? saved.boColors
            : { [DEFAULT_BO]: "#64748b" };

        AppState.visibleBOs = new Set(
            Array.isArray(saved.visibleBOs) && saved.visibleBOs.length
                ? saved.visibleBOs
                : AppState.boList
        );

        AppState.visibleRangesChantier = new Set(
            Array.isArray(saved.visibleRangesChantier) && saved.visibleRangesChantier.length
                ? saved.visibleRangesChantier
                : DEFAULT_RANGES_CHANTIER.map(r => r.key)
        );
        AppState.moves = saved.moves && typeof saved.moves === "object" ? saved.moves : {};
        AppState.proposalMoves = saved.proposalMoves && typeof saved.proposalMoves === "object" ? saved.proposalMoves : {};
        AppState.proposalAdjacency = deserializeAdjacency(saved.proposalAdjacency);
        AppState.matchedIncidentsCount = typeof saved.matchedIncidentsCount === "number" ? saved.matchedIncidentsCount : 0;
        AppState.incidentDisplay = typeof saved.incidentDisplay === "string" && saved.incidentDisplay ? saved.incidentDisplay : "all";

        AppState.communesData.features.forEach(feature => {
            const p = feature.properties || (feature.properties = {});
            const insee = getCommuneInsee(p);
            if (!p.originalBO) p.originalBO = p.bo || DEFAULT_BO;
            const targetBO = AppState.moves[insee];
            if (typeof targetBO === "string" && AppState.boList.includes(targetBO)) {
                p.bo = targetBO;
                p.proposalMoved = AppState.proposalMoves[insee] === targetBO;
            } else {
                p.proposalMoved = false;
            }
        });

        if (!AppState.chantierData && AppState.communesData.features.length) {
            const excluded = new Set(["insee", "code", "nom", "commune", "bo", "originalBO", "accidents", "proposalMoved", "population", "codesPostaux", "departement", "region", "siren", "contour", "travaux2024", "travaux2026Projete"]);
            const metricNames = new Set(saved.currentMetric ? [saved.currentMetric] : []);

            AppState.communesData.features.forEach(feature => {
                Object.keys(feature.properties || {}).forEach(key => {
                    const normalized = stripAccents(key).toLowerCase();
                    if (!excluded.has(normalized) && !normalized.startsWith("code") && typeof (feature.properties || {})[key] !== "object") {
                        metricNames.add(key);
                    }
                });
            });

            if (metricNames.size) {
                AppState.chantierData = AppState.communesData.features.map(feature => {
                    const props = feature.properties || {};
                    const row = { INSEE: getCommuneInsee(props), Commune: getCommuneName(props) };
                    metricNames.forEach(metric => { row[metric] = props[metric] ?? null; });
                    return row;
                });
            }
        }

        if (!AppState.boData && AppState.communesData.features.length) {
            AppState.boData = AppState.communesData.features.map(feature => {
                const props = feature.properties || {};
                return {
                    "Département": String(deptCode),
                    INSEE: getCommuneInsee(props),
                    "Base Opérationnelle": props.bo || DEFAULT_BO
                };
            });
        }

        return true;
    } catch (err) {
        console.warn("Lecture sessionStorage impossible :", err);
        return false;
    }
}

function clearSessionState(deptCode = AppState.deptCode) {
    if (!deptCode) return;
    try {
        sessionStorage.removeItem(getStorageKey(deptCode));
    } catch (err) {
        console.warn("Suppression sessionStorage impossible :", err);
    }
}

function resetAppState(deptCode = AppState.deptCode) {
    AppState.deptCode = deptCode;
    resetDataState();
    AppState.deptCode = deptCode;
    clearSessionState(deptCode);
}

async function fetchDepartmentGeoJSONWithFallback(depCode) {
    const codes = splitDeptCodes(depCode);
    if (!codes.length) codes.push("65");

    // En ligne : l'API officielle couvre tous les départements, y compris hors 40/64/65.
    if (navigator.onLine) {
        try {
            const parts = await Promise.all(codes.map(async code => {
                const apiUrl = `https://geo.api.gouv.fr/departements/${encodeURIComponent(code)}/communes?format=geojson&geometry=contour`;
                const response = await fetch(apiUrl);
                if (!response.ok) throw new Error(`HTTP ${response.status} pour le département ${code}`);
                return response.json();
            }));
            return {
                source: "api",
                data: normalizeCommunesGeoJSON({
                    type: "FeatureCollection",
                    features: parts.flatMap(json => (json && json.features) || [])
                })
            };
        } catch (err) {
            console.warn("Échec appel API découpage communal, repli vers GeoJSON local :", err);
        }
    }

    // Hors-ligne : fonds embarqués (build mono-fichier) ou fichiers locaux, un par département.
    // Seuls les départements connus (40/64/65) disposent d'un fond de secours.
    const features = [];
    for (const code of codes) {
        let data = null;
        if (typeof window !== "undefined" && window.EMBEDDED_COMMUNES_BY_DEPT && window.EMBEDDED_COMMUNES_BY_DEPT[code]) {
            data = window.EMBEDDED_COMMUNES_BY_DEPT[code];
        } else if (typeof window !== "undefined" && codes.length === 1 && window.EMBEDDED_COMMUNES_GEOJSON) {
            data = window.EMBEDDED_COMMUNES_GEOJSON;
        } else {
            try {
                const fallbackResponse = await fetch(getFallbackGeoJSONPath(code));
                if (fallbackResponse.ok) data = await fallbackResponse.json();
            } catch (err) {
                console.warn(`Pas de fond de secours local pour le département ${code} :`, err);
            }
        }
        if (data && Array.isArray(data.features)) features.push(...data.features);
    }

    if (!features.length) {
        throw new Error(`Aucun fond de secours hors-ligne pour : ${codes.join(", ")} (fonds locaux : 40, 64, 65 uniquement).`);
    }

    return {
        source: "fallback",
        data: normalizeCommunesGeoJSON({ type: "FeatureCollection", features })
    };
}

// Réinitialise les données métier (imports, filtres, propositions) sans toucher
// à la session : utilisé au chargement frais d'un département (changement de zone en SPA).
function resetDataState() {
    AppState.geoSource = null;
    AppState.communesData = null;
    AppState.chantierData = null;
    AppState.boData = null;
    AppState.incidentData = null;
    AppState.currentMetric = null;
    AppState.driftColumns = { historical: null, projected: null };
    AppState.selectedInsee = null;
    AppState.selectedInsees = [];
    AppState.boList = [DEFAULT_BO];
    AppState.boColors = { [DEFAULT_BO]: "#64748b" };
    AppState.visibleBOs = new Set([DEFAULT_BO]);
    AppState.visibleRangesChantier = new Set(DEFAULT_RANGES_CHANTIER.map(r => r.key));
    AppState.incidentDisplay = "all";
    AppState.moves = {};
    AppState.proposalMoves = {};
    AppState.proposalAdjacency = null;
    AppState.proposalEnclaves = [];
    AppState.proposalMode = "cross";
    AppState.matchedIncidentsCount = 0;
}

async function initDepartmentState(depCode, { forceReload = false } = {}) {
    AppState.deptCode = String(depCode);

    if (!forceReload && restoreStateFromSession(AppState.deptCode)) {
        return {
            source: AppState.geoSource,
            restored: true,
            data: AppState.communesData
        };
    }

    // Chargement frais (nouveau département, ex. changement de zone en version mono-fichier).
    resetDataState();
    AppState.deptCode = String(depCode);

    const { source, data } = await fetchDepartmentGeoJSONWithFallback(AppState.deptCode);
    AppState.geoSource = source;
    AppState.communesData = data;
    saveStateToSession();

    return {
        source,
        restored: false,
        data: AppState.communesData
    };
}

window.DEFAULT_RANGES_CHANTIER = DEFAULT_RANGES_CHANTIER;
window.BO_PALETTE = BO_PALETTE;
window.DEFAULT_BO = DEFAULT_BO;
window.getFallbackGeoJSONPath = getFallbackGeoJSONPath;
window.splitDeptCodes = splitDeptCodes;
window.escapeHtml = escapeHtml;
window.stripAccents = stripAccents;
window.normalizeHeaderKey = normalizeHeaderKey;
window.normalizeHeaderLoose = normalizeHeaderLoose;
window.normalizeCompactKey = normalizeCompactKey;
window.resetDataState = resetDataState;
window.AppState = AppState;
window.getCommuneInsee = getCommuneInsee;
window.getCommuneName = getCommuneName;
window.normalizeCommunesGeoJSON = normalizeCommunesGeoJSON;
window.saveStateToSession = saveStateToSession;
window.restoreStateFromSession = restoreStateFromSession;
window.clearSessionState = clearSessionState;
window.resetAppState = resetAppState;
window.fetchDepartmentGeoJSONWithFallback = fetchDepartmentGeoJSONWithFallback;
window.initDepartmentState = initDepartmentState;