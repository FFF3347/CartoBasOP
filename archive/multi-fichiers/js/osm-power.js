/* ==========================================================================
   CartoBasOp - Réseau électrique OSM (js/osm-power.js)
   Couches « live » OpenStreetMap (Overpass) pilotées par cases à cocher.

   Classification des tensions (domaine français) :
     - BT  : jusqu'à 1 kV inclus ;
     - HTA : au-dessus de 1 kV et jusqu'à 50 kV inclus ;
     - HTB : au-dessus de 50 kV ;
     - tension inconnue : ligne/câble sans voltage exploitable (jamais classée
       arbitrairement HTA ou BT).
   Postes : power=substation (source si substation=transmission ou tension > 50 kV, sinon
   poste HTA/BT — y compris quand aucun tag ni tension ne sont renseignés : en France, un
   power=substation sans info est un poste de distribution HTA/BT, pas un poste source) et
   power=transformer / substation=distribution (poste HTA/BT).
   Hors connexion, le chargement live est indisponible (message explicite).
   ========================================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.OSMPower = api;
    // Expos\u00e9 aussi en global nu : main.js appelle initOSMPower() directement.
    root.initOSMPower = api.initOSMPower;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
    // Miroirs publics : si le principal est saturé (429/504) ou indisponible, on essaie les suivants.
    const OVERPASS_MIRRORS = [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.openstreetmap.fr/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
        "https://overpass.private.coffee/api/interpreter",
        "https://overpass.nchc.org.tw/api/interpreter"
    ];
    const OVERPASS_TIMEOUT_MS = 25000;
    const BT_MAX_V = 1000;   // BT : <= 1 kV
    const HTA_MAX_V = 50000; // HTA : > 1 kV et <= 50 kV ; HTB : > 50 kV

    const CATEGORIES = {
        htb: { label: "Lignes HTB (> 50 kV)", color: "#ef4444", kind: "line" },
        hta: { label: "HTA (> 1 kV, ≤ 50 kV)", color: "#f59e0b", kind: "line" },
        bt: { label: "BT (≤ 1 kV)", color: "#38bdf8", kind: "cable" },
        unknown: { label: "Tension inconnue", color: "#94a3b8", kind: "line" },
        posteSource: { label: "Postes source", color: "#c084fc", kind: "point" },
        posteHtaBt: { label: "Postes HTA/BT", color: "#4ade80", kind: "point" }
    };
    const CATEGORY_KEYS = Object.keys(CATEGORIES);
    const AREA_POWER_TAGS = new Set(["substation", "plant", "generator"]);

    // "20000", "20 kV", "20.0 kV", "20000 V", "20 000", "225000;400000" -> volts (max si liste).
    // Retourne null si aucune valeur numérique exploitable.
    function parseVoltage(raw) {
        if (raw === undefined || raw === null) return null;
        const text = String(raw);
        // S&eacute;parateurs de liste : ";", "/", " et " (la virgule reste un s&eacute;parateur d&eacute;cimal fran&ccedil;ais).
        const parts = text.split(/[;/]| et /i);
        let best = null;
        for (const part of parts) {
            const kv = part.match(/(\d[\d\s.,]*)\s*k\s*v/i);
            const plain = part.match(/(\d[\d\s.,]*)\s*v(?:olts?)?\b/i);
            let n = null;
            if (kv) n = Number(kv[1].replace(/[\s,]/g, m => (m === "," ? "." : ""))) * 1000;
            else if (plain) n = Number(plain[1].replace(/[\s,]/g, m => (m === "," ? "." : "")));
            else {
                const num = part.match(/(\d[\d\s.,]*)/);
                if (num) n = Number(num[1].replace(/[\s,]/g, m => (m === "," ? "." : "")));
            }
            if (Number.isFinite(n) && n > 0 && (best === null || n > best)) best = n;
        }
        return best;
    }

    // Classe un élément OSM (tags) -> clés de catégories (jamais de classe arbitraire si tension inconnue).
    function classifyTags(tags) {
        if (!tags || typeof tags !== "object") return [];
        const power = String(tags.power || "");
        if (power === "transformer") return ["posteHtaBt"];
        if (power === "substation") {
            // La tension prime sur le tag substation= : en France, les postes source 63/20 kV
            // sont souvent tagués substation=distribution (la « distribution » OSM couvre le 63 kV).
            // Règle : transmission ou tension > 50 kV -> poste source ; tout le reste (distribution,
            // tension <= 50 kV, ou AUCUNE info) -> poste HTA/BT : un power=substation non renseigné
            // est un poste de distribution, jamais un poste source (sinon des centaines de faux
            // postes source apparaissent sur le périmètre).
            const sub = String(tags.substation || "");
            const v = parseVoltage(tags.voltage);
            if (sub === "transmission" || (v !== null && v > HTA_MAX_V)) return ["posteSource"];
            return ["posteHtaBt"];
        }
        if (power === "plant" || power === "generator") return ["posteSource"];
        if (power === "line" || power === "cable") {
            const v = parseVoltage(tags.voltage);
            if (v === null) return ["unknown"];
            if (v <= BT_MAX_V) return ["bt"];
            if (v <= HTA_MAX_V) return ["hta"];
            return ["htb"];
        }
        return [];
    }

    // Requête Overpass : ways (lignes/câbles/postes), nodes (postes), relations (lignes groupées).
    function buildQuery(bbox) {
        const s = bbox[0], w = bbox[1], n = bbox[2], e = bbox[3];
        return `[out:json][timeout:60];
(
  way["power"~"^(line|cable|substation|transformer|plant|generator)$"](${s},${w},${n},${e});
  node["power"~"^(substation|transformer|plant|generator)$"](${s},${w},${n},${e});
  relation["power"~"^(line|cable)$"](${s},${w},${n},${e});
);
out geom;`;
    }

    function ringCenter(coords) {
        let sx = 0, sy = 0;
        coords.forEach(p => { sx += p[0]; sy += p[1]; });
        return [sx / coords.length, sy / coords.length];
    }

    // Overpass JSON -> features [{ id, kind, latlngs|latlng, tags, categories }]
    // - node -> point ; way ouvert -> polyligne ; way fermé (surface) -> point au centre ;
    // - relation -> polylignes concaténées depuis les membres.
    function overpassToFeatures(json) {
        const elements = (json && Array.isArray(json.elements)) ? json.elements : [];
        const features = [];
        elements.forEach(el => {
            const tags = el.tags || {};
            const categories = classifyTags(tags);
            if (!categories.length) return;
            if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
                features.push({ id: "n" + el.id, kind: "point", latlng: [el.lat, el.lon], tags, categories });
            } else if (el.type === "way" && Array.isArray(el.geometry) && el.geometry.length > 1) {
                const latlngs = el.geometry.map(p => [p.lat, p.lon]);
                const closed = latlngs.length > 3
                    && latlngs[0][0] === latlngs[latlngs.length - 1][0]
                    && latlngs[0][1] === latlngs[latlngs.length - 1][1];
                if (closed && (String(tags.area || "") === "yes" || AREA_POWER_TAGS.has(String(tags.power || "")))) {
                    // Poste/surface : représenté par un point au centre (pas une polyligne).
                    features.push({ id: "w" + el.id, kind: "point", latlng: ringCenter(latlngs), tags, categories });
                } else {
                    features.push({
                        id: "w" + el.id,
                        kind: String(tags.power) === "cable" ? "cable" : "line",
                        latlngs,
                        tags,
                        categories
                    });
                }
            } else if (el.type === "relation" && Array.isArray(el.members)) {
                const latlngs = [];
                el.members.forEach(m => {
                    if (m.type === "way" && Array.isArray(m.geometry)) {
                        m.geometry.forEach(p => latlngs.push([p.lat, p.lon]));
                    }
                });
                if (latlngs.length > 1) {
                    features.push({ id: "r" + el.id, kind: "line", latlngs, tags, categories });
                }
            }
        });
        return features;
    }

    // ---------- Requêtes réseau : cache, annulation, anti-réponse-périmée ----------
    // GeoJSON FeatureCollection (tags OSM en properties) -> features internes (même format qu'overpassToFeatures).
    function geojsonToFeatures(gj) {
        const features = [];
        (gj && gj.type === "FeatureCollection" && Array.isArray(gj.features) ? gj.features : []).forEach((f, i) => {
            const tags = (f && f.properties) || {};
            const categories = classifyTags(tags);
            if (!categories.length) return;
            const g = (f && f.geometry) || {};
            if (g.type === "Point" && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
                features.push({ id: "g" + i, kind: "point", latlng: [g.coordinates[1], g.coordinates[0]], tags, categories });
            } else if (g.type === "LineString" && Array.isArray(g.coordinates) && g.coordinates.length > 1) {
                features.push({ id: "g" + i, kind: String(tags.power) === "cable" ? "cable" : "line", latlngs: g.coordinates.map(c => [c[1], c[0]]), tags, categories });
            } else if ((g.type === "Polygon" || g.type === "MultiPolygon") && Array.isArray(g.coordinates) && g.coordinates.length) {
                // Surface de poste -> point au centre du 1er ring externe.
                const ring = g.type === "Polygon" ? g.coordinates[0] : (g.coordinates[0] && g.coordinates[0][0]);
                if (Array.isArray(ring) && ring.length) {
                    features.push({ id: "g" + i, kind: "point", latlng: ringCenter(ring.map(c => [c[0], c[1]])), tags, categories });
                }
            }
        });
        return features;
    }

    // Fichier local du réseau élec. : export Overpass brut ({elements:[...]}) OU GeoJSON FeatureCollection.
    function parseLocalPowerFile(text) {
        let json;
        try { json = JSON.parse(String(text)); } catch (e) { throw new Error("JSON invalide"); }
        if (json && Array.isArray(json.elements)) return overpassToFeatures(json);
        if (json && json.type === "FeatureCollection" && Array.isArray(json.features)) return geojsonToFeatures(json);
        throw new Error("format non reconnu (attendu : export Overpass JSON ou GeoJSON)");
    }

    const bboxCache = new Map();

    function bboxKey(bounds) {
        const r = v => Math.round(v * 1000) / 1000;
        return [r(bounds.getSouth()), r(bounds.getWest()), r(bounds.getNorth()), r(bounds.getEast())].join(",");
    }

    // Garde de séquencement : seule la requête la plus récente peut s'appliquer.
    function createRequestGuard() {
        let current = 0;
        return {
            begin() {
                current += 1;
                const token = current;
                return { token, isCurrent: () => token === current };
            }
        };
    }

    // options.timeoutMs : timeout par essai (tests). Un délai expiré tente le miroir suivant ;
    // seule une annulation externe (signal, déplacement de carte) arrête tout immédiatement.
    async function fetchOSM(bounds, fetchImpl, signal, options = {}) {
        const key = bboxKey(bounds);
        if (bboxCache.has(key)) return bboxCache.get(key);
        const query = buildQuery([bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()]);
        const doFetch = fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
        if (!doFetch) throw new Error("fetch indisponible");
        const timeoutMs = options.timeoutMs || OVERPASS_TIMEOUT_MS;
        let lastErr = null;
        for (const base of OVERPASS_MIRRORS) {
            const controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
            let timedOut = false;
            let timer = null;
            if (controller) {
                if (signal) signal.addEventListener("abort", () => controller.abort(), { once: true });
                timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
            }
            try {
                const response = await doFetch(base, {
                    method: "POST",
                    headers: { "Content-Type": "application/x-www-form-urlencoded" },
                    body: "data=" + encodeURIComponent(query),
                    signal: controller ? controller.signal : undefined
                });
                if (!response.ok) throw new Error("Overpass HTTP " + response.status);
                const json = await response.json();
                const features = overpassToFeatures(json);
                bboxCache.set(key, features);
                if (bboxCache.size > 12) bboxCache.delete(bboxCache.keys().next().value);
                return features;
            } catch (err) {
                if (err && err.name === "AbortError" && !timedOut) throw err; // annulation externe : on arrête tout
                lastErr = err; // erreur HTTP/réseau/délai : on tente le miroir suivant
            } finally {
                if (timer) clearTimeout(timer);
            }
        }
        throw lastErr || new Error("Overpass indisponible");
    }

    // ---------- Partie UI (navigateur uniquement) ----------
    function enabledCategories() {
        return CATEGORY_KEYS.filter(k => {
            const cb = document.getElementById("osmLayer_" + k);
            return cb && cb.checked;
        });
    }

    let mapRef = null;
    let layerGroup = null;
    let reloadTimer = null;
    let abortController = null;
    const requestGuard = createRequestGuard();
    let lastBboxKey = null;
    let lastCatsKey = null;
    const OSM_ATTRIBUTION = "Réseau élec.: © OpenStreetMap contributors";

    async function reloadOSMLayers() {
        if (!mapRef || typeof L === "undefined") return;
        const cats = enabledCategories();
        if (!layerGroup) layerGroup = L.layerGroup().addTo(mapRef);
        const hasCats = cats.length > 0;
        // Attribution OSM visible dès que la couche est active, quel que soit le fond.
        if (mapRef.attributionControl && mapRef.attributionControl.addAttribution) {
            if (hasCats) mapRef.attributionControl.addAttribution(OSM_ATTRIBUTION);
            else mapRef.attributionControl.removeAttribution(OSM_ATTRIBUTION);
        }
        if (!hasCats) {
            lastBboxKey = null;
            lastCatsKey = null;
            layerGroup.clearLayers();
            return;
        }

        const catsKey = cats.slice().sort().join(",");
        // Source locale prioritaire : fichier réseau chargé dans la session (fonctionne hors connexion).
        const local = (typeof AppState !== "undefined" && Array.isArray(AppState.osmPowerLocal)) ? AppState.osmPowerLocal : null;
        if (local) {
            if (catsKey === lastCatsKey && layerGroup.getLayers().length) { updateOsmLocalStatus(); return; }
            renderFeatures(local, cats);
            lastCatsKey = catsKey;
            lastBboxKey = null;
            updateOsmLocalStatus();
            return;
        }

        const key = bboxKey(mapRef.getBounds());
        // Rien de changé (même zone ET même cases cochées) : on garde l'affichage tel quel.
        if (key === lastBboxKey && catsKey === lastCatsKey && layerGroup.getLayers().length) return;

        // Annule la requête précédente si une nouvelle démarre.
        if (abortController) abortController.abort();
        abortController = (typeof AbortController !== "undefined") ? new AbortController() : null;
        const guard = requestGuard.begin();
        try {
            const features = await fetchOSM(mapRef.getBounds(), null, abortController ? abortController.signal : undefined);
            if (!guard.isCurrent()) return; // une réponse plus récente est arrivée entre-temps
            renderFeatures(features, cats);
            lastBboxKey = key;
            lastCatsKey = catsKey;
        } catch (err) {
            if (err && err.name === "AbortError") return; // requête remplacée, pas une erreur
            // Erreur réseau / délai : on conserve l'affichage existant (ne pas vider la couche).
            console.warn("OSM power indisponible :", err);
            if (typeof showSidebarToast === "function") {
                showSidebarToast("Réseau électrique OSM indisponible (" + (err && err.message ? err.message : "connexion ou serveurs Overpass indisponibles") + ").");
            }
        }
    }

    // Rendu dans un groupe neuf, puis swap atomique : l'affichage actuel n'est jamais vidé
    // tant que les nouvelles données ne sont pas prêtes.
    function renderFeatures(features, cats) {
        const fresh = L.layerGroup();
        features.forEach(f => {
            const catsHere = f.categories.filter(c => cats.includes(c));
            if (!catsHere.length) return;
            const cat = CATEGORIES[catsHere[0]];
            const tip = cat.label + (f.tags.voltage ? " — " + f.tags.voltage + " V" : "") + (f.tags.name ? " — " + f.tags.name : "");
            if (f.kind === "point") {
                L.circleMarker(f.latlng, { radius: 6, color: cat.color, weight: 2, fillColor: cat.color, fillOpacity: 0.85 }).bindTooltip(tip).addTo(fresh);
            } else {
                L.polyline(f.latlngs, { color: cat.color, weight: cat === CATEGORIES.htb ? 3 : 2, dashArray: f.kind === "cable" ? "4 4" : null, opacity: 0.9 }).bindTooltip(tip).addTo(fresh);
            }
        });
        layerGroup.clearLayers();
        fresh.eachLayer(l => layerGroup.addLayer(l));
    }

    function updateOsmLocalStatus() {
        const el = document.getElementById("osmLocalStatus");
        const clearBtn = document.getElementById("osmLocalClearBtn");
        if (!el) return;
        const n = (typeof AppState !== "undefined" && Array.isArray(AppState.osmPowerLocal)) ? AppState.osmPowerLocal.length : 0;
        if (n) {
            el.textContent = "Réseau local chargé : " + n + " objet(s) (fichier, session en cours) — prioritaire sur le chargement live.";
            if (clearBtn && clearBtn.style) clearBtn.style.display = "";
        } else {
            el.textContent = "Chargement en direct depuis OpenStreetMap (Overpass) sur la zone affichée. Hors connexion : charger un fichier local (bouton ci-dessus).";
            if (clearBtn && clearBtn.style) clearBtn.style.display = "none";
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
                reloadTimer = setTimeout(reloadOSMLayers, 900); // anti-requêtes excessives
            });
        }
        // Import d'un fichier réseau local (export Overpass JSON ou GeoJSON) — fonctionne hors connexion.
        const localBtn = document.getElementById("osmLocalFileBtn");
        const localInput = document.getElementById("osmLocalFileInput");
        const clearBtn = document.getElementById("osmLocalClearBtn");
        if (localBtn && localInput) localBtn.addEventListener("click", () => localInput.click());
        if (localInput) localInput.addEventListener("change", () => {
            const file = localInput.files && localInput.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    const feats = parseLocalPowerFile(String(reader.result || ""));
                    AppState.osmPowerLocal = feats;
                    if (typeof showSidebarToast === "function") showSidebarToast("Réseau local chargé : " + feats.length + " objet(s) (session en cours).");
                    reloadOSMLayers();
                } catch (err) {
                    if (typeof showSidebarToast === "function") showSidebarToast("Fichier réseau non reconnu : " + err.message);
                }
                localInput.value = "";
            };
            reader.readAsText(file);
        });
        if (clearBtn) clearBtn.addEventListener("click", () => {
            AppState.osmPowerLocal = null;
            lastCatsKey = null;
            reloadOSMLayers();
        });
        updateOsmLocalStatus();
        // Chargement initial si des cases sont déjà cochées (sinon au premier moveend).
        reloadOSMLayers();
    }

    return {
        OVERPASS_URL,
        OVERPASS_MIRRORS,
        CATEGORIES,
        CATEGORY_KEYS,
        BT_MAX_V,
        HTA_MAX_V,
        parseVoltage,
        classifyTags,
        buildQuery,
        overpassToFeatures,
        geojsonToFeatures,
        parseLocalPowerFile,
        fetchOSM,
        createRequestGuard,
        initOSMPower,
        _reloadOSMLayers: reloadOSMLayers,
        _resetUILayers: () => { layerGroup = null; lastBboxKey = null; lastCatsKey = null; },
        _bboxCache: bboxCache
    };
});
