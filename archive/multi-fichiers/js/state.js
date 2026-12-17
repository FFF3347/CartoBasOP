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
// Normalise un nom de BO pour jointure (APOR <-> EFFECTIFS <-> carte).
function normalizeBOName(value) {
    return stripAccents(String(value ?? "")).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().toUpperCase().replace(/^BO\s+/, "");
}

// Effectif techniciens d'une BO (onglet EFFECTIFS), ou null si non renseigné.
function getBOEffectif(bo) {
    const staff = AppState.boStaff || {};
    const v = staff[normalizeBOName(bo)];
    return Number.isFinite(Number(v)) ? Number(v) : null;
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

// Conversion centralisée Lambert II étendu (EPSG:27572, coordonnées X/Y des incidents) -> WGS84.
// Le convertisseur proj4 est mis en cache : un seul parsing des définitions par session.
let lambertConverter = null;
function lambertToWgs84(lon, lat) {
    if (typeof proj4 === "undefined") return null;
    if (!lambertConverter) {
        try {
            lambertConverter = proj4("EPSG:27572", "EPSG:4326");
        } catch (err) {
            return null;
        }
    }
    if (!lambertConverter) return null;
    try {
        const forward = typeof lambertConverter === "function" ? lambertConverter : lambertConverter.forward;
        const out = forward.call(lambertConverter, [Number(lon), Number(lat)]);
        return Array.isArray(out) ? out : null;
    } catch (err) {
        return null;
    }
}

// Index spatial par grille uniforme sur les boîtes englobantes des communes.
// Exact : tout polygone contenant le point a une boîte englobante contenant le point,
// donc la requête ne renvoie qu'un sur-ensemble ordonné des candidats d'un scan complet.
// Boîte englobante d'une géométrie GeoJSON (Polygone/MultiPolygone), ou infinis si invalide.
function geometryBBox(geometry) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const walk = coords => {
        if (typeof coords[0] === "number") {
            if (coords[0] < minX) minX = coords[0];
            if (coords[0] > maxX) maxX = coords[0];
            if (coords[1] < minY) minY = coords[1];
            if (coords[1] > maxY) maxY = coords[1];
        } else {
            coords.forEach(walk);
        }
    };
    try {
        walk(geometry && geometry.coordinates);
    } catch (err) {
        return [Infinity, Infinity, -Infinity, -Infinity];
    }
    return [minX, minY, maxX, maxY];
}

function buildGeoSpatialIndex(features) {
    const items = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    features.forEach((feature, index) => {
        const bbox = geometryBBox(feature.geometry);
        if (!Number.isFinite(bbox[0])) return;
        items.push({ index, feature, bbox });
        if (bbox[0] < minX) minX = bbox[0];
        if (bbox[1] < minY) minY = bbox[1];
        if (bbox[2] > maxX) maxX = bbox[2];
        if (bbox[3] > maxY) maxY = bbox[3];
    });
    const n = items.length || 1;
    const area = Math.max((maxX - minX) * (maxY - minY), 1e-12);
    const cell = Math.max(Math.sqrt(area / n) * 2, 1e-6);
    const grid = new Map();
    const keyOf = (cx, cy) => cx + ":" + cy;
    items.forEach(item => {
        const bbox = item.bbox;
        const x0 = Math.floor(bbox[0] / cell), x1 = Math.floor(bbox[2] / cell);
        const y0 = Math.floor(bbox[1] / cell), y1 = Math.floor(bbox[3] / cell);
        for (let cx = x0; cx <= x1; cx += 1) {
            for (let cy = y0; cy <= y1; cy += 1) {
                const k = keyOf(cx, cy);
                let arr = grid.get(k);
                if (!arr) {
                    arr = [];
                    grid.set(k, arr);
                }
                arr.push(item);
            }
        }
    });
    return {
        cell,
        query(lon, lat) {
            const arr = grid.get(keyOf(Math.floor(lon / cell), Math.floor(lat / cell)));
            if (!arr) return [];
            return arr.slice().sort((a, b) => a.index - b.index).map(item => item.feature);
        },
        // Communes dont la boîte englobante intersecte le disque (lon, lat, radiusKm),
        // triées par ordre d'origine. Sert au repli par proximité (distance à la frontière).
        queryNear(lon, lat, radiusKm) {
            const rLat = radiusKm / 110.57;
            const rLon = radiusKm / Math.max(111.32 * Math.cos(lat * Math.PI / 180), 1e-6);
            const pad = cell;
            const x0 = Math.floor((lon - rLon - pad) / cell), x1 = Math.floor((lon + rLon + pad) / cell);
            const y0 = Math.floor((lat - rLat - pad) / cell), y1 = Math.floor((lat + rLat + pad) / cell);
            const seen = new Set();
            const out = [];
            for (let cx = x0; cx <= x1; cx += 1) {
                for (let cy = y0; cy <= y1; cy += 1) {
                    const arr = grid.get(keyOf(cx, cy));
                    if (!arr) continue;
                    for (const item of arr) {
                        if (seen.has(item.index)) continue;
                        seen.add(item.index);
                        out.push(item);
                    }
                }
            }
            return out.sort((a, b) => a.index - b.index).map(item => item.feature);
        }
    };
}

// Index + centroïdes des communes, mis en cache tant que AppState.communesData ne change pas
// (les propositions de bascule ne modifient que les propriétés, pas les géométries).
let communesGeoCache = { data: null, index: null, centroids: null };
function getCommunesGeoIndex() {
    const data = AppState.communesData;
    if (communesGeoCache.data !== data || !communesGeoCache.index) {
        const features = (data && Array.isArray(data.features)) ? data.features : [];
        const index = buildGeoSpatialIndex(features);
        let centroids = [];
        let centroidGrid = new Map();
        const centroidCell = 0.03;
        if (typeof turf !== "undefined") {
            centroids = features.map((feature, idx) => {
                try {
                    const centroid = turf.centroid(feature);
                    const c = centroid.geometry.coordinates;
                    return { idx, feature, centroid, lon: c[0], lat: c[1] };
                } catch (err) {
                    return null;
                }
            }).filter(Boolean);
            centroids.forEach(entry => {
                const k = Math.floor(entry.lon / centroidCell) + ":" + Math.floor(entry.lat / centroidCell);
                let arr = centroidGrid.get(k);
                if (!arr) {
                    arr = [];
                    centroidGrid.set(k, arr);
                }
                arr.push(entry);
            });
        }
        communesGeoCache = { data, index, centroids, centroidGrid, centroidCell };
    }
    return communesGeoCache;
}

// Repli « plus proche commune » : centroïde à moins de maxKm (haversine turf, seuil strict),
// en ne testant que les centroïdes des cellules de la grille qui intersectent le disque visé :
// même vainqueur (premier au sens de l'ordre des communes) qu'un balayage complet.
function nearestCommuneCentroidWithin(geo, wgsLon, wgsLat, maxKm) {
    if (typeof turf === "undefined" || !geo.centroidGrid) return null;
    const pt = turf.point([wgsLon, wgsLat]);
    const marginKm = maxKm + 0.5;
    const rLat = marginKm / 110.57;
    const rLon = marginKm / Math.max(111.32 * Math.cos(wgsLat * Math.PI / 180), 1e-6);
    const cell = geo.centroidCell;
    const x0 = Math.floor((wgsLon - rLon) / cell), x1 = Math.floor((wgsLon + rLon) / cell);
    const y0 = Math.floor((wgsLat - rLat) / cell), y1 = Math.floor((wgsLat + rLat) / cell);
    const cands = [];
    for (let cx = x0; cx <= x1; cx += 1) {
        for (let cy = y0; cy <= y1; cy += 1) {
            const arr = geo.centroidGrid.get(cx + ":" + cy);
            if (arr) cands.push(...arr);
        }
    }
    cands.sort((a, b) => a.idx - b.idx);
    let best = null;
    let bestDist = maxKm;
    for (const entry of cands) {
        try {
            const d = turf.distance(pt, entry.centroid, { units: "kilometers" });
            if (d < bestDist) {
                bestDist = d;
                best = entry.feature;
            }
        } catch (err) {
            // ignore
        }
    }
    return best;
}

// Distance à vol d'oiseau (haversine, R = 6371008,8 m) entre deux [lon, lat] en km.
function haversineKm(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return NaN;
    const rad = Math.PI / 180;
    const dLat = (b[1] - a[1]) * rad;
    const dLon = (b[0] - a[0]) * rad;
    const h = Math.sin(dLat / 2) ** 2
        + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 6371.0088;
}

// Délai de route ESTIMÉ entre deux [lon, lat], en minutes : distance à vol d'oiseau x 1,35
// (détour routier moyen) à 55 km/h, arrondi à la minute (0 si même point).
// Déterministe et hors-ligne : aucun appel à un service de routage externe.
function estimateDriveMinutes(from, to) {
    const km = haversineKm(from, to);
    if (!Number.isFinite(km) || km <= 0) return 0;
    return Math.max(1, Math.round((km * 1.35 / 55) * 60));
}

// Vrai temps de conduite (minutes) via OSRM (démo publique) entre deux [lon, lat].
// Retourne null si hors ligne / erreur : l'appelant retombe sur estimateDriveMinutes.
// Résultat mis en cache par paire de points arrondis (évite les appels répétés).
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving/";
const driveTimeCache = new Map();
async function osrmDriveMinutes(from, to, fetchImpl) {
    if (!Array.isArray(from) || !Array.isArray(to)) return null;
    const key = [from, to].map(p => p.map(v => Math.round(v * 1e4) / 1e4).join(",")).join(";");
    if (driveTimeCache.has(key)) return driveTimeCache.get(key);
    const doFetch = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    if (!doFetch) return null;
    try {
        const url = OSRM_URL + from[0] + "," + from[1] + ";" + to[0] + "," + to[1] + "?overview=false";
        const response = await doFetch(url, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) return null;
        const json = await response.json();
        if (!json || json.code !== "Ok" || !Array.isArray(json.routes) || !json.routes[0]) return null;
        const minutes = Math.max(1, Math.round(json.routes[0].duration / 60));
        driveTimeCache.set(key, minutes);
        return minutes;
    } catch (err) {
        return null;
    }
}

// Point-in-polygone par lancer de rayon (utilisé si turf absent, ex. tests).
function pointInPolygon(lon, lat, feature) {
    const geom = feature && feature.geometry;
    if (!geom) return false;
    const polys = geom.type === "Polygon" ? [geom.coordinates] : (geom.type === "MultiPolygon" ? geom.coordinates : []);
    let inside = false;
    polys.forEach(poly => poly.forEach(ring => {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];
            if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
        }
    }));
    return inside;
}

function pointInPolygonSafe(lon, lat, feature) {
    if (typeof turf !== "undefined" && turf.booleanPointInPolygon) {
        try {
            return turf.booleanPointInPolygon(turf.point([lon, lat]), feature);
        } catch (err) {
            return pointInPolygon(lon, lat, feature);
        }
    }
    return pointInPolygon(lon, lat, feature);
}

// Segments du contour d'une commune, mis en cache (WeakMap) par feature.
const segmentsCache = new WeakMap();
function featureSegments(feature) {
    let segs = segmentsCache.get(feature);
    if (!segs) {
        segs = [];
        const addPolygon = polygon => {
            if (!Array.isArray(polygon)) return;
            polygon.forEach(ring => {
                if (!Array.isArray(ring)) return;
                for (let i = 0; i < ring.length - 1; i += 1) {
                    if (Array.isArray(ring[i]) && Array.isArray(ring[i + 1])) {
                        segs.push([ring[i], ring[i + 1]]);
                    }
                }
            });
        };
        const geom = feature && feature.geometry;
        if (geom) {
            if (geom.type === "Polygon") addPolygon(geom.coordinates);
            else if (geom.type === "MultiPolygon") geom.coordinates.forEach(addPolygon);
        }
        segmentsCache.set(feature, segs);
    }
    return segs;
}

// Distance point -> segment, en degrés (x corrigé du cos(lat) pour la longitude).
function pointSegmentDist(lon, lat, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return Math.hypot(lon - a[0], lat - a[1]);
    let t = ((lon - a[0]) * dx + (lat - a[1]) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    const px = a[0] + t * dx, py = a[1] + t * dy;
    return Math.hypot((lon - px) * Math.cos(lat * Math.PI / 180), lat - py);
}

// Distance minimale (km) d'un point à la FRONTIÈRE réelle d'une commune (pas au centroïde).
function boundaryDistanceKm(lon, lat, feature) {
    const segs = featureSegments(feature);
    let min = Infinity;
    for (const seg of segs) {
        const d = pointSegmentDist(lon, lat, seg[0], seg[1]);
        if (d < min) min = d;
        if (min === 0) break;
    }
    return min * 111.32; // degrés -> km (ordre de grandeur suffisant pour le seuil de 2 km)
}

const INCIDENT_PROXIMITY_KM = 2; // seuil de rattachement de secours
const INCIDENT_AMBIGUITY_KM = 0.1; // marge d'ambiguïté entre 1er et 2e plus proches

// Rattachement d'un incident (WGS84) à une commune. SOURCE UNIQUE DE VÉRITÉ :
// utilisé par les statistiques, les marqueurs carte, les tableaux et les exports.
// method : "polygon" (inclusion) | "proximity" (frontière < 2 km, non ambigu) | "none".
function matchIncidentToCommune(wgsLon, wgsLat) {
    const geo = getCommunesGeoIndex();
    // 1. Inclusion polygonale (candidats via index spatial, ordre d'origine conservé).
    for (const feature of geo.index.query(wgsLon, wgsLat)) {
        if (pointInPolygonSafe(wgsLon, wgsLat, feature)) {
            return { feature, method: "polygon", distKm: 0 };
        }
    }
    // 2. Repli par proximité : distance à la FRONTIÈRE réelle (< 2 km), candidats issus de
    // l'index des boîtes englobantes élargi (et non du seul centroïde, qui manque les points
    // proches d'une frontière de grande commune).
    {
        const cands = geo.index.queryNear(wgsLon, wgsLat, INCIDENT_PROXIMITY_KM + 0.5);
        let best = null, bestD = Infinity, secondD = Infinity;
        for (const feature of cands) {
            const d = boundaryDistanceKm(wgsLon, wgsLat, feature);
            if (d < bestD) {
                secondD = bestD;
                bestD = d;
                best = feature;
            } else if (d < secondD) {
                secondD = d;
            }
        }
        if (best && bestD < INCIDENT_PROXIMITY_KM) {
            const ambiguous = secondD < INCIDENT_PROXIMITY_KM && (secondD - bestD) <= INCIDENT_AMBIGUITY_KM;
            if (!ambiguous) {
                return { feature: best, method: "proximity", distKm: bestD };
            }
            return { feature: null, method: "none", distKm: bestD, ambiguous: true };
        }
        return { feature: null, method: "none", distKm: best ? bestD : null, ambiguous: false };
    }
    return { feature: null, method: "none", distKm: null, ambiguous: false };
}

// Invalidation centralisée après remplacement du fond GeoJSON (AppState.communesData) :
// - caches géographiques (index spatial, centroïdes) ;
// - propositions et résultats dérivés de la géométrie (moves, proposalMoves, proposalAdjacency,
//   proposalEnclaves, flags proposalMoved) ;
// - recalcul des rattachements d'incidents (géométrie modifiée).
// Les données métier INDÉPENDANTES du fond (chantiers, BO, incidents bruts) sont conservées.
// Retourne un résumé { proposalsReset, incidentsRematched } pour le message utilisateur.
function invalidateAfterGeoJSONChange() {
    communesGeoCache = { data: null, index: null, centroids: null, centroidGrid: null, centroidCell: 0.03 };

    const hadProposals = !!(AppState.moves && Object.keys(AppState.moves).length)
        || !!(AppState.proposalMoves && Object.keys(AppState.proposalMoves).length)
        || !!AppState.proposalAdjacency;
    AppState.proposalAdjacency = null;
    AppState.proposalEnclaves = [];
    AppState.moves = {};
    AppState.proposalMoves = {};
    if (AppState.communesData && Array.isArray(AppState.communesData.features)) {
        AppState.communesData.features.forEach(feature => {
            const p = feature.properties;
            if (p) p.proposalMoved = false;
        });
    }

    let rematched = 0;
    if (typeof window !== "undefined" && typeof window.mergeIncidentsIntoCommunes === "function" && Array.isArray(AppState.incidentData)) {
        window.mergeIncidentsIntoCommunes();
        rematched = AppState.matchedIncidentsCount || 0;
    }
    return { proposalsReset: hadProposals, incidentsRematched: rematched };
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
    boStaff: {},
    incidentData: null,
    currentMetric: null,
    driftColumns: { historical: null, projected: null },
    selectedInsee: null,
    selectedInsees: [],
    boList: [DEFAULT_BO],
    boColors: { [DEFAULT_BO]: "#64748b" },
    visibleBOs: new Set([DEFAULT_BO]),
    visibleRangesChantier: new Set(DEFAULT_RANGES_CHANTIER.map(r => r.key)),
    chantierTypes: [],                 // types de chantier présents dans le fichier importé
    visibleChantierTypes: new Set(),   // types cochés (vide = tous visibles)
    incidentDisplay: "all",
    moves: {},
    proposalMoves: {},
    proposalAdjacency: null,
    proposalEnclaves: [],
    proposalMode: "cross", // "cross" | "sameAgency" | "sameAgencyEnclaves"
    matchedIncidentsCount: 0,
    matchedProximityCount: 0,
    colPenaltyMin: null,   // pénalité col (min) — null = défaut (20)
    colProximiteKm: null,   // proximité col (km) — null = défaut (5, cf. cols-fr.json)
    osmPowerLocal: null      // réseau élec. chargé depuis un fichier local (mémoire session uniquement)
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

function isValidGeometry(geometry) {
    if (!geometry || (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")) return false;
    if (!Array.isArray(geometry.coordinates)) return false;
    let ok = false;
    const check = c => {
        if (Array.isArray(c) && c.length && typeof c[0] === "number" && typeof c[1] === "number") {
            ok = true;
            return;
        }
        if (Array.isArray(c)) c.forEach(check);
    };
    check(geometry.coordinates);
    return ok;
}

// Rapport de validation d'un GeoJSON de communes (import ou restauration).
function validateCommunesGeoJSON(geojson) {
    const errors = [];
    if (!geojson || typeof geojson !== "object" || Array.isArray(geojson)) {
        return { ok: false, errors: ["Contenu JSON invalide : objet attendu."], validFeatures: 0, dropped: 0 };
    }
    if (geojson.type && geojson.type !== "FeatureCollection") {
        errors.push("type « " + geojson.type + " » au lieu de « FeatureCollection ».");
    }
    if (!Array.isArray(geojson.features)) {
        errors.push("champ « features » absent ou non tableau.");
        return { ok: false, errors, validFeatures: 0, dropped: 0 };
    }
    let valid = 0;
    let dropped = 0;
    geojson.features.forEach(f => {
        if (f && typeof f === "object" && isValidGeometry(f.geometry)) valid += 1;
        else dropped += 1;
    });
    if (!valid) errors.push("aucune feature avec une géométrie Polygone/MultiPolygone valide.");
    else if (dropped) errors.push(dropped + " feature(s) ignorée(s) : géométrie invalide.");
    return { ok: valid > 0, errors, validFeatures: valid, dropped };
}

function normalizeCommunesGeoJSON(geojson) {
    if (!geojson || !Array.isArray(geojson.features)) {
        return { type: "FeatureCollection", features: [] };
    }

    const features = geojson.features.filter(f => f && typeof f === "object" && isValidGeometry(f.geometry));
    features.forEach(feature => {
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

    return { type: "FeatureCollection", features };
}

function saveStateToSession() {
    if (!AppState.deptCode) return Promise.resolve(false);

    const payload = {
        deptCode: AppState.deptCode,
        geoSource: AppState.geoSource,
        communesData: AppState.communesData,
        chantierData: AppState.chantierData,
        boData: AppState.boData,
    boStaff: AppState.boStaff || {},
        incidentData: AppState.incidentData,
        currentMetric: AppState.currentMetric,
        driftColumns: AppState.driftColumns,
        boList: AppState.boList,
        boColors: AppState.boColors,
        visibleBOs: Array.from(AppState.visibleBOs),
        visibleRangesChantier: Array.from(AppState.visibleRangesChantier),
        visibleChantierTypes: Array.from(AppState.visibleChantierTypes || []),
        incidentDisplay: AppState.incidentDisplay,
        moves: AppState.moves,
        proposalMoves: AppState.proposalMoves,
        proposalAdjacency: serializeAdjacency(AppState.proposalAdjacency),
        matchedIncidentsCount: AppState.matchedIncidentsCount ?? 0
    };

    // Stockage fiable : préférences légères en sessionStorage, gros volumes en IndexedDB.
    if (typeof StorageDB !== "undefined" && StorageDB && typeof StorageDB.savePayload === "function") {
        return StorageDB.savePayload(getStorageKey(AppState.deptCode), payload);
    }

    // Repli historique (sessionStorage seul) si js/storage.js absent.
    try {
        sessionStorage.setItem(getStorageKey(AppState.deptCode), JSON.stringify(payload));
    } catch (err) {
        console.warn("Impossible d'enregistrer l'état dans sessionStorage :", err);
    }
    return Promise.resolve(true);
}

async function restoreStateFromSession(deptCode) {
    try {
        let saved = null;
        if (typeof StorageDB !== "undefined" && StorageDB && typeof StorageDB.loadPayload === "function") {
            saved = await StorageDB.loadPayload(getStorageKey(deptCode));
        } else {
            const raw = sessionStorage.getItem(getStorageKey(deptCode));
            if (raw) saved = JSON.parse(raw);
        }
        if (!saved || !saved.communesData) return false;

        AppState.deptCode = deptCode;
        AppState.geoSource = saved.geoSource || "session";
        AppState.communesData = normalizeCommunesGeoJSON(saved.communesData);
        AppState.chantierData = Array.isArray(saved.chantierData) ? saved.chantierData : null;
        AppState.boData = Array.isArray(saved.boData) ? saved.boData : null;
        AppState.boStaff = (saved.boStaff && typeof saved.boStaff === "object") ? saved.boStaff : {};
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
        AppState.chantierTypes = Array.isArray(saved.chantierTypes) ? saved.chantierTypes : [];
        AppState.visibleChantierTypes = new Set(
            Array.isArray(saved.visibleChantierTypes) && saved.visibleChantierTypes.length
                ? saved.visibleChantierTypes
                : AppState.chantierTypes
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
        console.warn("Restauration de l'état impossible :", err);
        return false;
    }
}

function clearSessionState(deptCode = AppState.deptCode) {
    if (!deptCode) return Promise.resolve(false);
    const key = getStorageKey(deptCode);
    if (typeof StorageDB !== "undefined" && StorageDB && typeof StorageDB.clearPayload === "function") {
        return StorageDB.clearPayload(key);
    }
    try {
        sessionStorage.removeItem(key);
    } catch (err) {
        console.warn("Suppression sessionStorage impossible :", err);
    }
    return Promise.resolve(true);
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

    // Fonds embarqués (build mono-fichier) stockés en texte JSON : parsés à la demande,
    // une seule fois par département, pour ne pas alourdir le démarrage du mono-fichier.
    const embeddedGeoJSONCache = new Map();
    const parseEmbeddedGeoJSON = (value, cacheKey) => {
        if (!value) return null;
        if (typeof value !== "string") return value;
        if (!embeddedGeoJSONCache.has(cacheKey)) embeddedGeoJSONCache.set(cacheKey, JSON.parse(value));
        return embeddedGeoJSONCache.get(cacheKey);
    };

    // Hors-ligne : fonds embarqués (build mono-fichier) ou fichiers locaux, un par département.
    // Seuls les départements connus (40/64/65) disposent d'un fond de secours.
    const features = [];
    for (const code of codes) {
        let data = null;
        if (typeof window !== "undefined" && window.EMBEDDED_COMMUNES_BY_DEPT && window.EMBEDDED_COMMUNES_BY_DEPT[code]) {
            data = parseEmbeddedGeoJSON(window.EMBEDDED_COMMUNES_BY_DEPT[code], "dept-" + code);
        } else if (typeof window !== "undefined" && codes.length === 1 && window.EMBEDDED_COMMUNES_GEOJSON) {
            data = parseEmbeddedGeoJSON(window.EMBEDDED_COMMUNES_GEOJSON, "legacy");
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
    AppState.chantierTypes = [];
    AppState.visibleChantierTypes = new Set();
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

    if (!forceReload && (await restoreStateFromSession(AppState.deptCode))) {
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
window.lambertToWgs84 = lambertToWgs84;
window.normalizeBOName = normalizeBOName;
window.getBOEffectif = getBOEffectif;
window.buildGeoSpatialIndex = buildGeoSpatialIndex;
window.getCommunesGeoIndex = getCommunesGeoIndex;
window.nearestCommuneCentroidWithin = nearestCommuneCentroidWithin;
window.resetDataState = resetDataState;
window.AppState = AppState;
window.getCommuneInsee = getCommuneInsee;
window.getCommuneName = getCommuneName;
window.isValidGeometry = isValidGeometry;
window.geometryBBox = geometryBBox;
window.haversineKm = haversineKm;
window.estimateDriveMinutes = estimateDriveMinutes;
window.osrmDriveMinutes = osrmDriveMinutes;
window.OSRM_URL = OSRM_URL;
window.driveTimeCache = driveTimeCache;
window.matchIncidentToCommune = matchIncidentToCommune;
window.boundaryDistanceKm = boundaryDistanceKm;
window.pointInPolygon = pointInPolygon;
window.INCIDENT_PROXIMITY_KM = INCIDENT_PROXIMITY_KM;
window.invalidateAfterGeoJSONChange = invalidateAfterGeoJSONChange;
window.validateCommunesGeoJSON = validateCommunesGeoJSON;
window.normalizeCommunesGeoJSON = normalizeCommunesGeoJSON;
window.saveStateToSession = saveStateToSession;
window.restoreStateFromSession = restoreStateFromSession;
window.clearSessionState = clearSessionState;
window.resetAppState = resetAppState;
window.fetchDepartmentGeoJSONWithFallback = fetchDepartmentGeoJSONWithFallback;
window.initDepartmentState = initDepartmentState;