/* ==========================================================================
   Écartement animé des Bases Opérationnelles
   ========================================================================== */
(function () {
    "use strict";

    const SPREAD_FACTOR = 0.25;
    const ANIMATION_DURATION = 600;

    let map = null;
    let communeGroup = null;
    let button = null;
    let labelGroup = null;

    let communeOriginals = new Map();
    let communesByBO = new Map();
    let offsetsByBO = new Map();
    let markerOriginals = new Map();
    let markerBO = new Map();
    let anchorsByBO = new Map();      // communes regroupées par BO d'ORIGINE (ancre stable de l'écartement)
    let boByInsee = new Map();        // BO dont la commune suit le décalage (pour suivre les incidents)
    let offsetKeyByLayer = new Map(); // BO dont la commune suit réellement le décalage
    let boundsCache = new Map();      // rectangle englobant (position d'origine) de chaque commune
    let incidentGroup = null;
    let incidentOriginals = new Map();

    let spread = false;
    let animating = false;
    let animationFrame = null;

    function cloneLatLngs(value) {
        if (Array.isArray(value)) return value.map(cloneLatLngs);
        if (value && typeof value.lat === "number" && typeof value.lng === "number") {
            return L.latLng(value.lat, value.lng);
        }
        return value;
    }

    function flattenLatLngs(value, result = []) {
        if (Array.isArray(value)) {
            value.forEach(item => flattenLatLngs(item, result));
        } else if (value && typeof value.lat === "number" && typeof value.lng === "number") {
            result.push(value);
        }
        return result;
    }

    function shiftLatLngs(value, dx, dy) {
        if (Array.isArray(value)) {
            return value.map(item => shiftLatLngs(item, dx, dy));
        }
        if (value && typeof value.lat === "number" && typeof value.lng === "number") {
            const projected = L.CRS.EPSG3857.project(value);
            return L.CRS.EPSG3857.unproject(L.point(projected.x + dx, projected.y + dy));
        }
        return value;
    }

    function escapeHTML(value) {
        const element = document.createElement("div");
        element.textContent = String(value);
        return element.innerHTML;
    }

    function getBO(feature) {
        return String((feature && feature.properties && feature.properties.bo) || DEFAULT_BO).trim() || DEFAULT_BO;
    }

    // BO d'origine : sert d'ancre à l'écartement, pour qu'un changement de BO ne déplace pas tout le groupe.
    function getAnchorBO(feature) {
        const p = (feature && feature.properties) || {};
        return String(p.originalBO || p.bo || DEFAULT_BO).trim() || DEFAULT_BO;
    }

    function getInsee(feature) {
        const p = (feature && feature.properties) || {};
        return String(p.insee || p.code || p.CODE_INSEE || "").trim();
    }

    // Point d'ancrage de l'étiquette d'une BO : la commune la plus « centrale » (médoïde) de son territoire d'origine.
    // Contrairement au centre du rectangle englobant, une commune lointaine rattachée à la BO ne tire pas
    // l'étiquette hors du territoire, et l'étiquette reste toujours posée sur une commune de la BO.
    function labelAnchorFor(bo, layers) {
        const core = layers.filter(layer => getAnchorBO(layer.feature) === bo);
        const pool = core.length ? core : layers;

        const centres = [];
        pool.forEach(layer => {
            const bounds = boundsOfLayer(layer);
            if (!bounds.isValid()) return;
            const latlng = bounds.getCenter();
            centres.push({ layer, latlng, point: L.CRS.EPSG3857.project(latlng) });
        });
        if (!centres.length) return null;

        let best = centres[0];
        let bestSum = Infinity;
        centres.forEach(a => {
            let sum = 0;
            centres.forEach(b => { sum += Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y); });
            if (sum < bestSum) { bestSum = sum; best = a; }
        });
        return { latlng: L.latLng(best.latlng.lat, best.latlng.lng), layer: best.layer };
    }

    function originalBoundsOf(layers) {
        const bounds = L.latLngBounds();
        layers.forEach(layer => {
            const original = communeOriginals.get(layer);
            if (original) flattenLatLngs(original).forEach(latlng => bounds.extend(latlng));
        });
        return bounds;
    }

    function collectCommunes(initialSnapshot) {
        if (initialSnapshot) {
            communeOriginals = new Map();
            boundsCache = new Map();
        }
        communesByBO = new Map();
        anchorsByBO = new Map();
        boByInsee = new Map();

        communeGroup.eachLayer(layer => {
            if (typeof layer.getLatLngs === "function") {
                if (initialSnapshot || !communeOriginals.has(layer)) {
                    communeOriginals.set(layer, cloneLatLngs(layer.getLatLngs()));
                }
            }

            const bo = getBO(layer.feature);
            if (!communesByBO.has(bo)) communesByBO.set(bo, []);
            communesByBO.get(bo).push(layer);

            const anchor = getAnchorBO(layer.feature);
            if (!anchorsByBO.has(anchor)) anchorsByBO.set(anchor, []);
            anchorsByBO.get(anchor).push(layer);

        });

        calculateOffsets();
        resolveOffsetKeys();

        communeGroup.eachLayer(layer => {
            const insee = getInsee(layer.feature);
            if (insee) boByInsee.set(insee, offsetKeyByLayer.get(layer) || getBO(layer.feature));
        });
    }

    function boundsOfLayer(layer) {
        let bounds = boundsCache.get(layer);
        if (!bounds) {
            bounds = originalBoundsOf([layer]);
            boundsCache.set(layer, bounds);
        }
        return bounds;
    }

    // Une commune reclassée suit le décalage de sa nouvelle BO seulement si elle lui est rattachée
    // (limitrophe d'une commune de cette BO, de proche en proche jusqu'à son territoire d'origine).
    // Sinon (enclave lointaine) elle reste avec son territoire d'origine : elle change de couleur
    // mais ne vient pas se superposer à d'autres BO.
    function resolveOffsetKeys() {
        offsetKeyByLayer = new Map();

        communesByBO.forEach((layers, bo) => {
            const hasTerritory = anchorsByBO.has(bo);
            const attached = new Set();
            const pending = [];

            layers.forEach(layer => {
                if (!hasTerritory || getAnchorBO(layer.feature) === bo) attached.add(layer);
                else pending.push(layer);
            });

            let frontier = Array.from(attached);
            while (pending.length && frontier.length) {
                const next = [];
                for (let i = pending.length - 1; i >= 0; i--) {
                    const candidate = pending[i];
                    const candidateBounds = boundsOfLayer(candidate);
                    if (!candidateBounds.isValid()) continue;
                    const area = candidateBounds.pad(0.05);
                    if (frontier.some(other => {
                        const otherBounds = boundsOfLayer(other);
                        return otherBounds.isValid() && area.intersects(otherBounds);
                    })) {
                        attached.add(candidate);
                        next.push(candidate);
                        pending.splice(i, 1);
                    }
                }
                frontier = next;
            }

            layers.forEach(layer => {
                offsetKeyByLayer.set(layer, attached.has(layer) ? bo : getAnchorBO(layer.feature));
            });
        });
    }

    function calculateOffsets() {
        const globalBounds = L.latLngBounds();

        communeOriginals.forEach(latlngs => {
            flattenLatLngs(latlngs).forEach(latlng => globalBounds.extend(latlng));
        });
        if (!globalBounds.isValid()) return;

        const globalCenter = L.CRS.EPSG3857.project(globalBounds.getCenter());
        offsetsByBO.clear();

        const addOffset = (bo, layers) => {
            const boBounds = originalBoundsOf(layers);
            if (!boBounds.isValid()) return;

            const boCenter = L.CRS.EPSG3857.project(boBounds.getCenter());
            offsetsByBO.set(bo, {
                dx: (boCenter.x - globalCenter.x) * SPREAD_FACTOR,
                dy: (boCenter.y - globalCenter.y) * SPREAD_FACTOR
            });
        };

        // Le décalage d'une BO dépend de son territoire d'origine : reclasser une commune
        // (à la main ou via « Proposer ») la fait suivre sa nouvelle BO sans bouger les autres.
        anchorsByBO.forEach((layers, bo) => addOffset(bo, layers));
        // BO créée après coup (aucun territoire d'origine) : on se base sur ses communes actuelles.
        communesByBO.forEach((layers, bo) => {
            if (!offsetsByBO.has(bo)) addOffset(bo, layers);
        });
    }

    const NO_OFFSET = { dx: 0, dy: 0 };

    function applyPosition(t) {
        communeOriginals.forEach((original, layer) => {
            const offset = offsetsByBO.get(offsetKeyByLayer.get(layer) || getBO(layer.feature)) || NO_OFFSET;
            layer.setLatLngs(shiftLatLngs(cloneLatLngs(original), offset.dx * t, offset.dy * t));
        });

        markerOriginals.forEach((original, marker) => {
            const offset = offsetsByBO.get(markerBO.get(marker)) || NO_OFFSET;
            marker.setLatLng(shiftLatLngs(original, offset.dx * t, offset.dy * t));
        });

        // Les incidents suivent la BO actuelle de leur commune.
        incidentOriginals.forEach((original, marker) => {
            const bo = boByInsee.get(marker.options && marker.options.communeInsee);
            const offset = (bo && offsetsByBO.get(bo)) || NO_OFFSET;
            marker.setLatLng(shiftLatLngs(original, offset.dx * t, offset.dy * t));
        });
    }

    function setIncidentLayer(group) {
        incidentGroup = group || null;
        incidentOriginals = new Map();
        if (incidentGroup) {
            incidentGroup.eachLayer(marker => {
                if (typeof marker.getLatLng !== "function") return;
                const position = marker.getLatLng();
                incidentOriginals.set(marker, L.latLng(position.lat, position.lng));
            });
        }
        if (communeGroup) applyPosition(spread ? 1 : 0);
    }

    function easeInOut(t) {
        return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    }

    function animate(target) {
        animating = true;
        if (button) button.disabled = true;

        const start = performance.now();

        function frame(now) {
            const elapsed = Math.min((now - start) / ANIMATION_DURATION, 1);
            const progress = easeInOut(elapsed);
            applyPosition(target === 1 ? progress : 1 - progress);

            if (elapsed < 1) {
                animationFrame = requestAnimationFrame(frame);
                return;
            }

            animationFrame = null;
            animating = false;
            spread = target === 1;

            if (button) {
                button.disabled = false;
                button.textContent = spread ? "Rassembler les BO" : "Écarter les BO";
                button.classList.toggle("is-active", spread);
            }

            if (spread) {
                const bounds = communeGroup.getBounds();
                if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 11 });
            }
        }

        animationFrame = requestAnimationFrame(frame);
    }

    function register(group, leafletMap, controlButton) {
        communeGroup = group;
        map = leafletMap;
        button = controlButton || button;
        collectCommunes(true);
        rebuildOverlays();
    }

    function refresh() {
        if (!communeGroup) return;
        collectCommunes(false);
        rebuildOverlays();
    }

    function toggle() {
        if (animating) return;
        animate(spread ? 0 : 1);
    }

    function reset() {
        if (animationFrame) cancelAnimationFrame(animationFrame);
        animationFrame = null;
        animating = false;
        spread = false;
        applyPosition(0);
        if (button) {
            button.disabled = false;
            button.textContent = "Écarter les BO";
            button.classList.remove("is-active");
        }
    }

    function rebuildOverlays() {
        if (!map) return;

        if (labelGroup) map.removeLayer(labelGroup);

        labelGroup = L.layerGroup();
        markerOriginals = new Map();
        markerBO = new Map();

        communesByBO.forEach((layers, bo) => {
            if (AppState.visibleBOs && !AppState.visibleBOs.has(bo)) return;

            const labelAnchor = labelAnchorFor(bo, layers);
            if (!labelAnchor) return;
            const anchor = labelAnchor.latlng;

            const icon = L.divIcon({
                className: "bo-label-marker",
                html: `<span>${escapeHTML(bo)}</span>`,
                iconSize: null,
                iconAnchor: [0, 0]
            });

            const marker = L.marker(anchor, {
                icon,
                interactive: false,
                zIndexOffset: 1200
            });

            markerBO.set(marker, offsetKeyByLayer.get(labelAnchor.layer) || bo);
            markerOriginals.set(marker, anchor);
            marker.addTo(labelGroup);
        });

        labelGroup.addTo(map);
        applyPosition(spread ? 1 : 0);
    }

    window.BOSpread = {
        register,
        refresh,
        toggle,
        reset,
        setIncidentLayer,
        get spread() { return spread; },
        get animating() { return animating; }
    };
})();