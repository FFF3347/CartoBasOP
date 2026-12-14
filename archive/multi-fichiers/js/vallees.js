/* ==========================================================================
   CartoBasOp - Vallées & cols (js/vallees.js)
   --------------------------------------------------------------------------
   Passage des vallées (départements montagneux, ex. 65) :
   - chaque commune / siège est rattaché à la vallée dont l'ancre est la plus
     proche (haversine) -> valleyOf(lat, lon, dept) ;
   - un trajet est « inter-vallées » si les deux vallées diffèrent
     -> interValley(a, b, dept), a/b = [lon, lat] ;
   - pénalité forfaitaire en minutes par trajet inter-vallées (estimation
     hors-ligne) : +20 min par défaut, ajustable (AppState.colPenaltyMin) ;
   - avec OSRM, on garde le temps réel et on tague juste « (vallée) ».
   ========================================================================== */
(function () {
    "use strict";

    // Pénalité par défaut (minutes) pour un trajet inter-vallées en estimation.
    const DEFAULT_COL_PENALTY_MIN = 20;

    function colPenaltyMin() {
        const v = Number(AppState && AppState.colPenaltyMin);
        return Number.isFinite(v) && v >= 0 ? v : DEFAULT_COL_PENALTY_MIN;
    }

    function valleyData(dept) {
        const byDept = (typeof window !== "undefined" && window.EMBEDDED_COLS_BY_DEPT) || {};
        const key = String(dept || (AppState && AppState.deptCode) || "").split(",")[0].trim();
        let data = byDept[key] || null;
        if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { data = null; } }
        return data;
    }

    function haversineKm(lon1, lat1, lon2, lat2) {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(a));
    }

    // Vallée la plus proche d'un point (ancres de data/cols-<dept>.json).
    function valleyOf(lat, lon, dept) {
        const data = valleyData(dept);
        if (!data || !Array.isArray(data.vallees) || !data.vallees.length) return null;
        let best = null;
        let bestD = Infinity;
        data.vallees.forEach(v => {
            const d = haversineKm(lon, lat, v.lon, v.lat);
            if (d < bestD) { bestD = d; best = v.nom; }
        });
        return best;
    }

    // Le trajet a->b ([lon, lat]) franchit-il une vallée ?
    function interValley(a, b, dept) {
        if (!Array.isArray(a) || !Array.isArray(b)) return false;
        const va = valleyOf(a[1], a[0], dept);
        const vb = valleyOf(b[1], b[0], dept);
        if (!va || !vb) return false;
        return va !== vb;
    }

    // Nom du col le plus proche du milieu du segment (pour l'affichage).
    function colNear(a, b, dept) {
        const data = valleyData(dept);
        if (!data || !Array.isArray(data.cols) || !data.cols.length) return null;
        if (!Array.isArray(a) || !Array.isArray(b)) return null;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let best = null;
        let bestD = Infinity;
        data.cols.forEach(c => {
            const d = haversineKm(mid[0], mid[1], c.lon, c.lat);
            if (d < bestD) { bestD = d; best = c.nom; }
        });
        return best;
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

    // Nombre de bascules inter-vallées parmi proposalMoves ({insee: nouvelleBO}).
    // Proxy siège = première commune de la BO cible (même convention que le PDF).
    function countInterValleyMoves(proposalMoves, communesData, boData) {
        const deptKey = String((typeof AppState !== "undefined" && AppState.deptCode) || "").split(",")[0].trim();
        const feats = (communesData && communesData.features) || [];
        const byBo = new Map();
        feats.forEach(f => {
            const bo = (f.properties && f.properties.bo) || "Hors périmètre BO";
            if (!byBo.has(bo)) byBo.set(bo, f);
        });
        let iv = 0;
        Object.entries(proposalMoves || {}).forEach(([id, toBo]) => {
            const f = feats.find(ft => ft.properties && String(ft.properties.insee) === String(id));
            const seatF = byBo.get(toBo);
            if (!f || !seatF) return;
            const ca = centerOf(f);
            const cb = centerOf(seatF);
            if (ca && cb && interValley(ca, cb, deptKey)) iv += 1;
        });
        return iv;
    }

    const api = {
        DEFAULT_COL_PENALTY_MIN,
        colPenaltyMin,
        valleyData,
        valleyOf,
        interValley,
        colNear,
        centerOf,
        countInterValleyMoves,
        haversineKm
    };
    if (typeof window !== "undefined") window.Vallees = api;
    if (typeof module === "object" && module.exports) module.exports = api;
})();
