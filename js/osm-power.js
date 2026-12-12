/* ==========================================================================
   CartoBasOp - Réseau électrique OSM (js/osm-power.js)
   Couches « live » OpenStreetMap (Overpass) pilotées par cases à cocher :
   lignes HTB (>= 63 kV), HTA (1-63 kV), câbles BT (<= 1 kV),
   postes source (power=substation) et postes HTA/BT (transformer / distribution).
   Hors connexion, le chargement live est indisponible (message explicite).
   ========================================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.OSMPower = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

    const CATEGORIES = {
        htb: { label: "Lignes HTB (≥ 63 kV)", color: "#ef4444", kind: "line" },
        hta: { label: "HTA (1–63 kV)", color: "#f59e0b", kind: "line" },
        bt: { label: "BT (≤ 1 kV)", color: "#38bdf8", kind: "cable" },
        posteSource: { label: "Postes source", color: "#c084fc", kind: "point" },
        posteHtaBt: { label: "Postes HTA/BT", color: "#4ade80", kind: "point" }
    };
    const CATEGORY_KEYS = Object.keys(CATEGORIES);

    // "20000", "20 kV", "400 V", "225000;400000" -> 20000 / 400 / 400000 (valeur max)
    function parseVoltage(raw) {
        if (raw === undefined || raw === null) return null;
        const text = String(raw);
        const kv = text.match(/(\d[\d\s]*)\s*kV/i);
        if (kv) {
            const n = Number(kv[1].replace(/\s/g, "")) * 1000;
            return Number.isFinite(n) ? n : null;
        }
        const nums = text.match(/\d[\d\s]*/g);
        if (!nums) return null;
        const values = nums.map(s => Number(s.replace(/\s/g, ""))).filter(Number.isFinite);
        return values.length ? Math.max(...values) : null;
    }

    // Classe un élément OSM (tags) -> liste de clés de catégories.
    function classifyTags(tags) {
        if (!tags || typeof tags !== "object") return [];
        const power = String(tags.power || "");
        const voltage = parseVoltage(tags.voltage);
        const out = [];
        if (power === "transformer") out.push("posteHtaBt");
        else if (power === "substation") {
            out.push(String(tags.substation || "") === "distribution" ? "posteHtaBt" : "posteSource");
        } else if (power === "line" || power === "cable") {
            if (voltage === null) {
                out.push(power === "cable" ? "bt" : "hta"); // sans tension : câble -> BT, ligne -> HTA
            } else if (voltage >= 63000) out.push("htb");
            else if (voltage > 1000) out.push("hta");
            else out.push("bt");
        }
        return out;
    }

    // Requête Overpass : toutes les entités power=line/cable/substation/transformer de la zone.
    function buildQuery(bbox) {
        const s = bbox[0], w = bbox[1], n = bbox[2], e = bbox[3];
        return `[out:json][timeout:60];
(
  way["power"~"^(line|cable|substation|transformer)$"](${s},${w},${n},${e});
  node["power"~"^(substation|transformer)$"](${s},${w},${n},${e});
  relation["power"~"^(line|cable)$"](${s},${w},${n},${e});
);
out geom;`;
    }

    // Overpass JSON -> features aplaties [{ id, kind, latlngs|latlng, tags, categories }]
    function overpassToFeatures(json) {
        const elements = (json && Array.isArray(json.elements)) ? json.elements : [];
        const features = [];
        elements.forEach(el => {
            const tags = el.tags || {};
            const categories = classifyTags(tags);
            if (!categories.length) return;
            if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
                features.push({ id: "n" + el.id, kind: "point", latlng: [el.lat, el.lon], tags, categories });
            } else if (Array.isArray(el.geometry) && el.geometry.length > 1) {
                features.push({
                    id: (el.type[0] || "x") + el.id,
                    kind: String(tags.power) === "cable" ? "cable" : "line",
                    latlngs: el.geometry.map(p => [p.lat, p.lon]),
                    tags,
                    categories
                });
            }
        });
        return features;
    }

    // ---------- Partie UI (navigateur uniquement) ----------
    const bboxCache = new Map();

    function bboxKey(bounds) {
        const r = v => Math.round(v * 1000) / 1000;
        return [r(bounds.getSouth()), r(bounds.getWest()), r(bounds.getNorth()), r(bounds.getEast())].join(",");
    }

    async function fetchOSM(bounds, fetchImpl) {
        const key = bboxKey(bounds);
        if (bboxCache.has(key)) return bboxCache.get(key);
        const query = buildQuery([bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()]);
        const doFetch = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
        if (!doFetch) throw new Error("fetch indisponible");
        const response = await doFetch(OVERPASS_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: "data=" + encodeURIComponent(query),
            signal: AbortSignal.timeout(60000)
        });
        if (!response.ok) throw new Error("Overpass HTTP " + response.status);
        const json = await response.json();
        const features = overpassToFeatures(json);
        bboxCache.set(key, features);
        if (bboxCache.size > 12) bboxCache.delete(bboxCache.keys().next().value);
        return features;
    }

    function enabledCategories() {
        return CATEGORY_KEYS.filter(k => {
            const cb = document.getElementById("osmLayer_" + k);
            return cb && cb.checked;
        });
    }

    let mapRef = null;
    let layerGroup = null;
    let reloadTimer = null;

    async function reloadOSMLayers() {
        if (!mapRef || typeof L === "undefined") return;
        const cats = enabledCategories();
        if (!layerGroup) {
            layerGroup = L.layerGroup().addTo(mapRef);
        }
        layerGroup.clearLayers();
        if (!cats.length) return;
        try {
            const bounds = mapRef.getBounds();
            const features = await fetchOSM(bounds);
            features.forEach(f => {
                const catsHere = f.categories.filter(c => cats.includes(c));
                if (!catsHere.length) return;
                const cat = CATEGORIES[catsHere[0]];
                if (f.kind === "point") {
                    L.circleMarker(f.latlng, {
                        radius: cat.kind === "point" ? 6 : 4,
                        color: cat.color,
                        weight: 2,
                        fillColor: cat.color,
                        fillOpacity: 0.85
                    }).bindTooltip(cat.label + (f.tags.name ? " — " + f.tags.name : "")).addTo(layerGroup);
                } else {
                    L.polyline(f.latlngs, {
                        color: cat.color,
                        weight: cat.color === CATEGORIES.htb.color ? 3 : 2,
                        dashArray: f.kind === "cable" ? "4 4" : null,
                        opacity: 0.9
                    }).bindTooltip(cat.label + (f.tags.voltage ? " — " + f.tags.voltage + " V" : "")).addTo(layerGroup);
                }
            });
        } catch (err) {
            console.warn("OSM power indisponible :", err);
            if (typeof showSidebarToast === "function") {
                showSidebarToast("Réseau électrique OSM indisponible (connexion requise pour le chargement live).");
            }
        }
    }

    function initOSMPower() {
        mapRef = typeof initMap === "function" ? initMap() : null;
        CATEGORY_KEYS.forEach(k => {
            const cb = document.getElementById("osmLayer_" + k);
            if (cb) cb.addEventListener("change", () => { reloadOSMLayers(); });
        });
        if (mapRef && mapRef.on) {
            mapRef.on("moveend", () => {
                if (!enabledCategories().length) return;
                clearTimeout(reloadTimer);
                reloadTimer = setTimeout(reloadOSMLayers, 600);
            });
        }
    }

    return {
        OVERPASS_URL,
        CATEGORIES,
        CATEGORY_KEYS,
        parseVoltage,
        classifyTags,
        buildQuery,
        overpassToFeatures,
        fetchOSM,
        initOSMPower,
        _bboxCache: bboxCache
    };
});
