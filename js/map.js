/* ==========================================================================
   CartoBasOp - Rendu cartographique Leaflet & interactions (js/map.js)
   ========================================================================== */

let leafletMap = null;
let communesGeoLayer = null;

function initMap() {
    if (leafletMap) {
        return leafletMap;
    }

    leafletMap = L.map("map", {
        zoomControl: true,
        attributionControl: false,
        preferCanvas: false
    });

    leafletMap.setView([43.5, -0.3], 8);

    leafletMap.on("resize", () => {
        leafletMap.invalidateSize();
    });

    return leafletMap;
}

function getChantierRangeObject(value) {
    if (value === null || value === undefined || value === "" || Number.isNaN(Number(value))) {
        return DEFAULT_RANGES_CHANTIER.find(r => r.key === "nodata");
    }

    const num = Number(value);
    if (num <= 5) return DEFAULT_RANGES_CHANTIER.find(r => r.key === "0-5");
    if (num <= 10) return DEFAULT_RANGES_CHANTIER.find(r => r.key === "6-10");
    if (num <= 100) return DEFAULT_RANGES_CHANTIER.find(r => r.key === "11-100");
    if (num <= 250) return DEFAULT_RANGES_CHANTIER.find(r => r.key === "101-250");
    if (num <= 500) return DEFAULT_RANGES_CHANTIER.find(r => r.key === "251-500");
    return DEFAULT_RANGES_CHANTIER.find(r => r.key === "500+");
}

function getChantierRangeKey(value) {
    const rangeObj = getChantierRangeObject(value);
    return rangeObj ? rangeObj.key : "nodata";
}

function getChantierFillColor(value) {
    const rangeObj = getChantierRangeObject(value);
    return rangeObj ? rangeObj.color : "#1e3a8a";
}

function getBOStrokeColor(boName) {
    const bo = boName || DEFAULT_BO;
    return AppState.boColors[bo] || "#64748b";
}

function isCommuneVisible(props) {
    const metricVal = AppState.currentMetric ? props[AppState.currentMetric] : null;
    const rangeKey = getChantierRangeKey(metricVal);

    const chantierOk = !AppState.chantierData || AppState.visibleRangesChantier.has(rangeKey);
    const boName = props.bo || DEFAULT_BO;
    const boOk = !AppState.boData || AppState.visibleBOs.has(boName);

    return chantierOk && boOk;
}

function getCommuneStyle(feature) {
    const p = (feature && feature.properties) || {};
    const visible = isCommuneVisible(p);

    if (!visible) {
        return {
            fillColor: "transparent",
            color: "transparent",
            weight: 0,
            opacity: 0,
            fillOpacity: 0
        };
    }

    const metricVal = AppState.currentMetric ? p[AppState.currentMetric] : null;
    const fillColor = AppState.chantierData
        ? getChantierFillColor(metricVal)
        : "#1e293b";

    const strokeColor = getBOStrokeColor(p.bo);
    const isSelected = Array.isArray(AppState.selectedInsees)
        ? AppState.selectedInsees.includes(p.insee)
        : (AppState.selectedInsee && p.insee === AppState.selectedInsee);
    const isModified = p.originalBO && p.bo !== p.originalBO;

    return {
        fillColor,
        color: isSelected ? "#ffffff" : strokeColor,
        weight: isSelected ? 4 : (isModified ? 3.5 : 2.2),
        opacity: 1,
        fillOpacity: isSelected ? 0.96 : 0.85,
        dashArray: isModified && !isSelected ? "5, 3" : null
    };
}

function buildCommunePopupHtml(feature) {
    const p = (feature && feature.properties) || {};
    const insee = getCommuneInsee(p);
    const nom = getCommuneName(p);
    const currentBO = p.bo || DEFAULT_BO;

    let metricsHtml = "";
    if (AppState.chantierData && AppState.chantierData.length > 0) {
        const cols = Object.keys(AppState.chantierData[0]).filter(
            col => !["INSEE", "Commune", "Code Commune"].includes(col)
        );
        metricsHtml = cols
            .map(col => {
                const raw = p[col];
                const formatted = (raw !== undefined && raw !== null && raw !== "" && !Number.isNaN(Number(raw)))
                    ? Math.round(Number(raw))
                    : "—";
                const highlight = col === AppState.currentMetric ? ' style="color:#38bdf8;"' : "";
                return `<div${highlight}><b>${col} :</b> ${formatted}</div>`;
            })
            .join("");
    }

    const accidents = p.accidents || {};
    const years = Object.keys(accidents).sort();
    const incidentsHtml = years.length > 0
        ? years.map(yr => `<div>${yr} : <b>${accidents[yr]}</b> incident(s)</div>`).join("")
        : `<div style="color:#94a3b8;">Aucun incident localisé</div>`;

    const optionsHtml = AppState.boList
        .map(bo => `<option value="${bo}" ${bo === currentBO ? "selected" : ""}>${bo}</option>`)
        .join("");

    return `
        <div style="min-width: 210px;">
            <h3>${nom}</h3>
            <div><b>INSEE :</b> ${insee || "—"}</div>
            <div><b>Base Opérationnelle :</b> ${currentBO}</div>
            ${metricsHtml ? `<hr style="border-color:rgba(148,163,184,0.2);margin:8px 0;">${metricsHtml}` : ""}
            <hr style="border-color:rgba(148,163,184,0.2);margin:8px 0;">
            <div><b>Incidents</b></div>
            ${incidentsHtml}
            <hr style="border-color:rgba(148,163,184,0.2);margin:8px 0;">
            <label for="popup-bo-${insee}" style="display:block;margin-bottom:4px;font-weight:600;">Affecter une BO :</label>
            <div style="display:flex;gap:6px;">
                <select id="popup-bo-${insee}" style="flex:1;padding:4px 6px;border-radius:6px;background:#0b1220;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);">
                    ${optionsHtml}
                </select>
                <button type="button" onclick="window.applyBOFromPopup && window.applyBOFromPopup('${insee}')" style="padding:4px 10px;border-radius:6px;background:#38bdf8;color:#061322;font-weight:700;border:none;">
                    OK
                </button>
            </div>
        </div>
    `;
}

function refreshCommunePopup(feature, layer) {
    if (!layer || !feature) return;
    layer.bindPopup(buildCommunePopupHtml(feature));
}

function renderGeoJSONOnMap(geojson, { fitBounds = true } = {}) {
    const map = initMap();
    const normalized = normalizeCommunesGeoJSON(geojson);
    AppState.communesData = normalized;

    if (communesGeoLayer) {
        map.removeLayer(communesGeoLayer);
        communesGeoLayer = null;
    }

    communesGeoLayer = L.geoJSON(normalized, {
        style: getCommuneStyle,
        onEachFeature(feature, layer) {
            refreshCommunePopup(feature, layer);

            layer.on("mouseover", () => {
                if (!isCommuneVisible(feature.properties || {})) return;
                layer.setStyle({
                    fillOpacity: 0.65,
                    weight: 3.5
                });
            });

            layer.on("mouseout", () => {
                layer.setStyle(getCommuneStyle(feature));
            });

            layer.on("click", event => {
                const insee = getCommuneInsee(feature.properties || {});

                if (!Array.isArray(AppState.selectedInsees)) {
                    AppState.selectedInsees = [];
                }

                if (event.originalEvent && event.originalEvent.ctrlKey) {
                    if (AppState.selectedInsees.includes(insee)) {
                        AppState.selectedInsees = AppState.selectedInsees.filter(value => value !== insee);
                    } else {
                        AppState.selectedInsees.push(insee);
                    }
                    AppState.selectedInsee = insee;
                } else {
                    AppState.selectedInsees = [insee];
                    AppState.selectedInsee = insee;
                }

                saveStateToSession();
                updateMapStyles({ bringSelectedToFront: true });

                if (typeof window.onCommuneSelected === "function") {
                    window.onCommuneSelected(feature);
                }

                if (typeof window.renderSelectedCommunesList === "function") {
                    window.renderSelectedCommunesList();
                }
            });
        }
    });

    communesGeoLayer.addTo(map);

    setTimeout(() => {
        map.invalidateSize();
        if (fitBounds && communesGeoLayer && communesGeoLayer.getBounds().isValid()) {
            map.fitBounds(communesGeoLayer.getBounds(), { padding: [20, 20] });
        }
    }, 80);
}

function updateMapStyles({ bringSelectedToFront = false } = {}) {
    if (!communesGeoLayer) return;

    communesGeoLayer.eachLayer(layer => {
        const feature = layer.feature;
        layer.setStyle(getCommuneStyle(feature));
        refreshCommunePopup(feature, layer);

        if (
            bringSelectedToFront &&
            AppState.selectedInsee &&
            getCommuneInsee(feature.properties || {}) === AppState.selectedInsee
        ) {
            layer.bringToFront();
        }
    });
}

function focusCommuneByInsee(insee, { openPopup = true } = {}) {
    if (!communesGeoLayer || !leafletMap || !insee) return null;

    let targetFeature = null;
    let targetLayer = null;

    communesGeoLayer.eachLayer(layer => {
        const fInsee = getCommuneInsee(layer.feature.properties || {});
        if (fInsee === String(insee)) {
            targetFeature = layer.feature;
            targetLayer = layer;
        }
    });

    if (!targetFeature || !targetLayer) return null;

    AppState.selectedInsee = String(insee);
    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });

    if (targetLayer.getBounds && targetLayer.getBounds().isValid()) {
        leafletMap.fitBounds(targetLayer.getBounds(), { maxZoom: 12, padding: [30, 30] });
    }

    if (openPopup) {
        targetLayer.openPopup();
    }

    if (typeof window.onCommuneSelected === "function") {
        window.onCommuneSelected(targetFeature);
    }

    return targetFeature;
}

window.initMap = initMap;
window.getChantierRangeObject = getChantierRangeObject;
window.getChantierRangeKey = getChantierRangeKey;
window.getChantierFillColor = getChantierFillColor;
window.getBOStrokeColor = getBOStrokeColor;
window.isCommuneVisible = isCommuneVisible;
window.getCommuneStyle = getCommuneStyle;
window.refreshCommunePopup = refreshCommunePopup;
window.renderGeoJSONOnMap = renderGeoJSONOnMap;
window.updateMapStyles = updateMapStyles;
window.focusCommuneByInsee = focusCommuneByInsee;