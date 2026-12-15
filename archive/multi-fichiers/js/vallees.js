/* ==========================================================================
   CartoBasOp - Passages de cols / vallées (js/vallees.js) - FRANCE ENTIÈRE
   --------------------------------------------------------------------------
   Règle (approche « cols ») : un trajet commune <-> siège est « inter-vallées »
   si un col (mountain_pass) se trouve à moins de COL_PROXIMITY_KM (5 km) du
   segment. Le col affiché est le plus proche du segment.
   Données : data/cols-fr.json embarqué (window.EMBEDDED_COLS_FR).
   Pénalité : +20 min par trajet inter-vallées en estimation hors-ligne
   (ajustable via AppState.colPenaltyMin) ; avec OSRM, temps réel + tag.
   ========================================================================== */
(function () {
    "use strict";

    const DEFAULT_COL_PENALTY_MIN = 20;
    const DEFAULT_PROXIMITY_KM = 5;

    function colPenaltyMin() {
        const raw = AppState && AppState.colPenaltyMin;
        if (raw == null) return DEFAULT_COL_PENALTY_MIN; // null = réglage non posé
        const v = Number(raw);
        return Number.isFinite(v) && v >= 0 ? v : DEFAULT_COL_PENALTY_MIN;
    }

    function colsData() {
        let data = (typeof window !== "undefined" && window.EMBEDDED_COLS_FR) || null;
        if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { data = null; } }
        return data && Array.isArray(data.cols) ? data : null;
    }

    // Proximité col (km) : AppState.colProximiteKm (réglage UI, prioritaire) > proximite_km du JSON embarqué > défaut 5 km.
    function proximityKm() {
        const vApp = Number(AppState && AppState.colProximiteKm);
        if (Number.isFinite(vApp) && vApp > 0) return vApp;
        const d = colsData();
        const v = d && Number(d.proximite_km);
        return Number.isFinite(v) && v > 0 ? v : DEFAULT_PROXIMITY_KM;
    }

    function haversineKm(lon1, lat1, lon2, lat2) {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(a));
    }

    // Distance point -> segment en km (projection equirectangulaire locale, suffisante à cette échelle).
    function pointSegmentKm(p, a, b) {
        const lat0 = (a[1] + b[1]) / 2 * Math.PI / 180;
        const kx = 111.32 * Math.cos(lat0);
        const ky = 110.57;
        const ax = a[0] * kx, ay = a[1] * ky;
        const bx = b[0] * kx, by = b[1] * ky;
        const px = p[0] * kx, py = p[1] * ky;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }

    // Col le plus proche du segment a->b ([lon, lat]) ; null si au-delà de proximite_km.
    function colOnSegment(a, b) {
        const data = colsData();
        if (!data || !Array.isArray(a) || !Array.isArray(b)) return null;
        const maxKm = proximityKm();
        let best = null;
        let bestD = Infinity;
        data.cols.forEach(c => {
            const d = pointSegmentKm([c.lon, c.lat], a, b);
            if (d < bestD) { bestD = d; best = c; }
        });
        return (best && bestD <= maxKm) ? { nom: best.nom, distKm: bestD } : null;
    }

    // Le trajet a->b franchit-il un col (passage de vallée) ?
    function interValley(a, b) {
        return colOnSegment(a, b) !== null;
    }

    // Centre (bbox) d'une feature, sans dépendance turf.
    function centerOf(feature) {
        const g = feature && feature.geometry;
        if (!g || !g.coordinates) return null;
        const polys = g.type === "Polygon" ? [g.coordinates] : (g.type === "MultiPolygon" ? g.coordinates : null);
        if (!polys) return g.type === "Point" ? g.coordinates : null;
        let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
        polys.forEach(poly => poly.forEach(ring => ring.forEach(pt => {
            mnx = Math.min(mnx, pt[0]); mny = Math.min(mny, pt[1]);
            mxx = Math.max(mxx, pt[0]); mxy = Math.max(mxy, pt[1]);
        })));
        return [(mnx + mxx) / 2, (mny + mxy) / 2];
    }

    // Normalisation d'un nom de BO (même règle que le PDF : casse/accents/« BO » initial ignorés).
    function normBOname(value) {
        const strip = typeof stripAccents === "function" ? stripAccents : (x => String(x));
        return strip(String(value ?? "")).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase().replace(/^bo\s+/, "");
    }

    // Commune-siège d'une BO, RÈGLE UNIQUE (utilisée par le badge ET le PDF) :
    // la commune dont le nom correspond au nom de la BO ; à défaut, la 1ère commune de la BO.
    function seatFeatureOfBO(features, bo) {
        const nb = normBOname(bo);
        if (!nb) return null;
        let first = null;
        for (const f of features || []) {
            const p = (f && f.properties) || {};
            if (normBOname(p.bo) !== nb) continue;
            if (!first) first = f;
            const nc = normBOname(p.nom);
            if (nc && (nc === nb || nc.startsWith(nb + " "))) return f;
        }
        return first;
    }

    // Nombre de bascules inter-vallées parmi proposalMoves ({insee: nouvelleBO}).
    // Siège = seatFeatureOfBO (même règle que le PDF).
    function countInterValleyMoves(proposalMoves, communesData, boData) {
        const feats = (communesData && communesData.features) || [];
        let iv = 0;
        Object.entries(proposalMoves || {}).forEach(([id, toBo]) => {
            const f = feats.find(ft => ft.properties && String(ft.properties.insee) === String(id));
            const seatF = seatFeatureOfBO(feats, toBo);
            if (!f || !seatF) return;
            const ca = centerOf(f);
            const cb = centerOf(seatF);
            if (ca && cb && interValley(ca, cb)) iv += 1;
        });
        return iv;
    }

    const api = {
        DEFAULT_COL_PENALTY_MIN,
        DEFAULT_PROXIMITY_KM,
        colPenaltyMin,
        proximityKm,
        colsData,
        haversineKm,
        pointSegmentKm,
        colOnSegment,
        interValley,
        normBOname,
        seatFeatureOfBO,
        centerOf,
        countInterValleyMoves
    };
    if (typeof window !== "undefined") window.Vallees = api;
    if (typeof module === "object" && module.exports) module.exports = api;
})();
