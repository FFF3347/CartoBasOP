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

    function collectCommunes(initialSnapshot) {
        if (initialSnapshot) communeOriginals = new Map();
        communesByBO = new Map();

        communeGroup.eachLayer(layer => {
            if (typeof layer.getLatLngs === "function") {
                if (initialSnapshot || !communeOriginals.has(layer)) {
                    communeOriginals.set(layer, cloneLatLngs(layer.getLatLngs()));
                }
            }

            const bo = getBO(layer.feature);
            if (!communesByBO.has(bo)) communesByBO.set(bo, []);
            communesByBO.get(bo).push(layer);
        });

        calculateOffsets();
    }

    function calculateOffsets() {
        const globalBounds = L.latLngBounds();

        communeOriginals.forEach(latlngs => {
            flattenLatLngs(latlngs).forEach(latlng => globalBounds.extend(latlng));
        });
        if (!globalBounds.isValid()) return;

        const globalCenter = L.CRS.EPSG3857.project(globalBounds.getCenter());
        offsetsByBO.clear();

        communesByBO.forEach((layers, bo) => {
            const boBounds = L.latLngBounds();
            layers.forEach(layer => {
                const original = communeOriginals.get(layer);
                if (original) flattenLatLngs(original).forEach(latlng => boBounds.extend(latlng));
            });
            if (!boBounds.isValid()) return;

            const boCenter = L.CRS.EPSG3857.project(boBounds.getCenter());
            offsetsByBO.set(bo, {
                dx: (boCenter.x - globalCenter.x) * SPREAD_FACTOR,
                dy: (boCenter.y - globalCenter.y) * SPREAD_FACTOR
            });
        });
    }

    function applyPosition(t) {
        communeOriginals.forEach((original, layer) => {
            const offset = offsetsByBO.get(getBO(layer.feature));
            if (!offset) return;
            layer.setLatLngs(shiftLatLngs(cloneLatLngs(original), offset.dx * t, offset.dy * t));
        });

        markerOriginals.forEach((original, marker) => {
            const offset = offsetsByBO.get(markerBO.get(marker));
            if (!offset) return;
            marker.setLatLng(shiftLatLngs(original, offset.dx * t, offset.dy * t));
        });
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

            const bounds = L.featureGroup(layers).getBounds();
            if (!bounds.isValid()) return;

            const icon = L.divIcon({
                className: "bo-label-marker",
                html: `<span>${escapeHTML(bo)}</span>`,
                iconSize: null,
                iconAnchor: [0, 0]
            });

            const marker = L.marker(bounds.getCenter(), {
                icon,
                interactive: false,
                zIndexOffset: 1200
            });

            markerBO.set(marker, bo);
            markerOriginals.set(marker, L.latLng(bounds.getCenter().lat, bounds.getCenter().lng));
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
        get spread() { return spread; },
        get animating() { return animating; }
    };
})();
