/* ==========================================================================
   CartoBasOp - Rendu cartographique Leaflet & interactions (js/map.js)
   ========================================================================== */

let leafletMap = null;
let communesGeoLayer = null;
let incidentMarkerLayer = null;
let movedStarLayer = null;
let incidentPointCache = new Map();
let incidentHighlightedMarker = null;

// Fonds de carte sélectionnables (contrôle en haut à droite de la carte).
// Les tuiles nécessitent une connexion : hors ligne, seul « Sans fond » fonctionne.
// NB : pas de fond « Plan (OSM) » pour le moment - tile.openstreetmap.org bloque (403) les tuiles
// demandées depuis un fichier ouvert en local (file://, sans en-tête Referer).
// Les fonds Esri / CARTO n'ont pas cette restriction et fonctionnent en file://.
const BASEMAPS = {
    none: null,
    planEsri: {
        label: "Plan (Esri)",
        // MapServer Esri : l'ordre des tuiles est {z}/{y}/{x}
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
        attribution: "Esri, HERE, Garmin, FAO, NOAA, USGS"
    },
    reliefEsri: {
        label: "Relief (Esri)",
        // World Shaded Relief : même infra MapServer Esri ({z}/{y}/{x}), OK en file:// et en HTTPS.
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}",
        attribution: "Esri, HERE, Garmin, FAO, NOAA, USGS"
    },
    planDarkEsri: {
        label: "Plan sombre (Esri)",
        // MapServer Esri (même infra que le satellite, sans clé API, OK en file://) :
        // l'ordre des tuiles est {z}/{y}/{x}
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        attribution: "Esri, HERE, Garmin, FAO, NOAA, USGS"
    },
    contour: {
        label: "Courbes de niveau (OpenTopoMap)",
        // OpenTopoMap : carte topographique AVEC courbes de niveau. Ordre des tuiles {z}/{x}/{y}.
        // Peut être bloqué en file:// (politique tuiles comme OSM) -> secours : "Altitude (Esri)".
        url: "https://tile.opentopomap.org/{z}/{x}/{y}.png",
        attribution: "OpenTopoMap (CC-BY-SA), OpenStreetMap"
    },
    hillshade: {
        label: "Altitude (Esri hillshade)",
        // Hillshade Esri : relief en ombré, même infra MapServer ({z}/{y}/{x}), OK en file:// et HTTPS.
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
        attribution: "Esri, HERE, Garmin, FAO, NOAA, USGS"
    },
    satellite: {
        label: "🛰️ Satellite (Esri)",
        // MapServer Esri : l'ordre des tuiles est {z}/{y}/{x}
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        attribution: "Esri, Maxar, Earthstar Geographics"
    }
};

// Rend un contrôle Leaflet déplaçable (souris + tactile). Au premier drag (> 4 px), le panneau est
// reparenté dans le conteneur de contrôles de la carte et ancré en left/top absolu : un simple clic
// ne change rien (le sélecteur de fonds reste cliquable et visible).
function makeLeafletControlDraggable(control, map) {
    const el = control.getContainer && control.getContainer();
    if (!el || typeof L === "undefined" || !L.DomEvent || typeof document === "undefined") return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
    el.style.cursor = "grab";
    el.title = "Déplacer ce panneau";
    let dragging = false;
    let pending = false;
    let startX = 0, startY = 0, startLeft = 0, startTop = 0;
    const begin = (clientX, clientY) => {
        pending = true;
        dragging = false;
        startX = clientX;
        startY = clientY;
    };
    const anchor = () => {
        // Reparente dans le conteneur de contrôles de la carte pour ancrer en absolu par rapport à la carte.
        const mapCont = map.getContainer();
        const cc = mapCont.querySelector(".leaflet-control-container") || mapCont;
        const rect = el.getBoundingClientRect();
        const mapRect = mapCont.getBoundingClientRect();
        if (el.parentElement !== cc) cc.appendChild(el);
        el.style.position = "absolute";
        el.style.margin = "0";
        el.style.left = (rect.left - mapRect.left) + "px";
        el.style.top = (rect.top - mapRect.top) + "px";
        el.style.right = "auto";
        el.style.bottom = "auto";
        startLeft = rect.left - mapRect.left;
        startTop = rect.top - mapRect.top;
        dragging = true;
        el.style.cursor = "grabbing";
    };
    const move = (clientX, clientY) => {
        if (pending && !dragging) {
            if (Math.abs(clientX - startX) < 4 && Math.abs(clientY - startY) < 4) return;
            anchor();
        }
        if (!dragging) return;
        el.style.left = (startLeft + clientX - startX) + "px";
        el.style.top = (startTop + clientY - startY) + "px";
    };
    const end = () => { pending = false; dragging = false; el.style.cursor = "grab"; };
    L.DomEvent.on(el, "mousedown", e => { begin(e.clientX, e.clientY); });
    L.DomEvent.on(document, "mousemove", e => move(e.clientX, e.clientY));
    L.DomEvent.on(document, "mouseup", end);
    L.DomEvent.on(el, "touchstart", e => { if (e.touches.length) begin(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
    L.DomEvent.on(document, "touchmove", e => { if (e.touches.length) move(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
    L.DomEvent.on(document, "touchend", end);
}

function initMap() {
    if (leafletMap) {
        return leafletMap;
    }

    leafletMap = L.map("map", {
        zoomControl: true,
        attributionControl: true,
        preferCanvas: false
    });

    leafletMap.setView([43.5, -0.3], 8);

    const baseLayers = { "Sans fond (sombre)": L.layerGroup() };
    Object.keys(BASEMAPS).forEach(key => {
        if (!BASEMAPS[key]) return;
        const opts = {
            maxZoom: 19,
            attribution: BASEMAPS[key].attribution
        };
        if (BASEMAPS[key].subdomains) opts.subdomains = BASEMAPS[key].subdomains;
        baseLayers[BASEMAPS[key].label] = L.tileLayer(BASEMAPS[key].url, opts);
    });
    // collapsed: false - le contrôle replié n'utilise qu'une image (layers.png) que la version
    // autonome hors ligne ne peut pas charger : on garde la liste toujours visible (texte seul).
    // Position bas droite par défaut : le coin haut droit est réservé au bouton flottant
    // « Analyse » (sinon il passe derrière le sélecteur et devient inaccessible).
    // Le contrôle est déplaçable à la souris (drag) pour l'adapter à l'écran.
    const layersControl = L.control.layers(baseLayers, null, { position: "bottomright", collapsed: false }).addTo(leafletMap);
    makeLeafletControlDraggable(layersControl, leafletMap);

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
        : (AppState.selectedInsee && p.insee === AppState.selectedInSee);
    const isModified = p.originalBO && p.bo !== p.originalBO;
    const isMoved = p.proposalMoved === true;

    return {
        fillColor,
        color: isSelected ? "#ffffff" : (isMoved ? "#fbbf24" : strokeColor),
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

        let metricHtml = "";
    if (AppState.currentMetric) {
        const raw = p[AppState.currentMetric];
        const formatted = (raw !== undefined && raw !== null && raw !== "" && !Number.isNaN(Number(raw)))
            ? Math.round(Number(raw))
            : "—";
        metricHtml = `<div style="color:#38bdf8;"><b>${escapeHtml(AppState.currentMetric)} :</b> ${escapeHtml(formatted)}</div>`;
    }

    return `
        <div style="min-width:210px;">
            <h3>${escapeHtml(nom)}</h3>
            <div><b>INSEE :</b> ${escapeHtml(insee) || "—"}</div>
            <div><b>Base Opérationnelle :</b> ${escapeHtml(currentBO)}</div>
            ${p.originalBO && p.originalBO !== currentBO ? `<div><b>BO d’origine :</b> ${escapeHtml(p.originalBO)}</div>` : ""}
            ${metricHtml ? `<hr style="border-color:rgba(148,163,184,0.2);margin:8px 0;">${metricHtml}` : ""}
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

                if (typeof window.scheduleStateSave === "function") {
                    window.scheduleStateSave();
                } else {
                    saveStateToSession();
                }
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
    updateIncidentMarkers();
    updateMovedCommuneStars();

    const spreadButton = document.getElementById("spreadBOBtn");
    if (typeof window.BOSpread === "object") {
        window.BOSpread.register(communesGeoLayer, map, spreadButton);
    }

    setTimeout(() => {
        map.invalidateSize();
        if (fitBounds && communesGeoLayer && communesGeoLayer.getBounds().isValid()) {
            map.fitBounds(communesGeoLayer.getBounds(), { padding: [20, 20] });
        }
    }, 80);
}

function updateMapStyles({ bringSelectedToFront = false, refreshIncidents = false } = {}) {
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

    if (typeof window.BOSpread === "object") {
        window.BOSpread.refresh();
    }

    if (refreshIncidents) {
        updateIncidentMarkers();
    }

    updateMovedCommuneStars();
}

// Étoile + nom au centre des communes basculées (originalBO != BO courante).
function updateMovedCommuneStars() {
    const map = initMap();

    if (movedStarLayer) {
        map.removeLayer(movedStarLayer);
        movedStarLayer = null;
    }

    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;

    movedStarLayer = L.layerGroup();

    AppState.communesData.features.forEach(feature => {
        const p = (feature && feature.properties) || {};
        if (!(p.originalBO && p.bo && p.bo !== p.originalBO)) return;
        if (!feature.geometry || typeof turf === "undefined") return;

        let center = null;
        try {
            center = turf.centroid(feature).geometry.coordinates;
        } catch (err) {
            try {
                const bb = turf.bbox(feature);
                center = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
            } catch (err2) {
                return;
            }
        }
        if (!Array.isArray(center) || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return;

        const name = typeof getCommuneName === "function" ? getCommuneName(p) : "";
        
        const marker = L.marker([center[1], center[0]], {
            interactive: false,
            keyboard: false,
            icon: L.divIcon({
                className: "moved-commune-star",
                html: `<span class="moved-star-symbol" aria-hidden="true">\u2605</span><span class="moved-star-name">${escapeHtml(name)}</span>`,
                iconSize: null,
                iconAnchor: [10, 10]
            })
        });
        marker.options.communeInsee = getCommuneInsee(p);
        movedStarLayer.addLayer(marker);
    });

    movedStarLayer.addTo(map);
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


function escapeIncidentHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function getIncidentField(incident, patterns) {
    const keys = Object.keys(incident || {});
    const key = keys.find(candidate => patterns.some(pattern => pattern.test(candidate)));
    return key ? incident[key] : "";
}

function formatIncidentDate(value) {
    if (!value) return "—";
    const text = String(value).trim();
    const slashMatch = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})(?:\s|$)/);
    if (slashMatch) {
        const day = slashMatch[1].padStart(2, "0");
        const month = slashMatch[2].padStart(2, "0");
        const year = slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
        return `${day}/${month}/${year}`;
    }
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
        return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
    }
    return text;
}

function formatIncidentRegime(value) {
    const text = String(value ?? "").trim().toUpperCase();
    const labels = { I: "I — Isolé", E: "E — Exceptionnel", S: "S — Simultané" };
    return labels[text] || (text || "—");
}

function formatIncidentClients(value) {
    if (value === null || value === undefined || String(value).trim() === "") return "—";

    const normalized = String(value).replace(/\s/g, "").replace(",", ".");
    const number = Number(normalized);
    return Number.isFinite(number) ? String(number) : String(value).trim();
}

function incidentTooltipHtml(incident, boName, insee) {
    const bie = getIncidentField(incident, [/^numéro bie$/i, /^numero bie$/i]);
    const date = getIncidentField(incident, [/^date-heure$/i]);
    const depart = getIncidentField(incident, [/^départ hta$/i, /^depart hta$/i]);
    const regime = getIncidentField(incident, [/^régime d['’]incident$/i, /^regime d['’]incident$/i]);
    const clients = getIncidentField(incident, [/^Nb clients coupés au déclenchement$/i, /^nb clients coupes au declenchement$/i]);
    // « Siege » dans le fichier source (sans accent) ; « Cause » exact (évite « CauseIndispoProd »).
    const siege = getIncidentField(incident, [/^si[eè]ge$/i]);
    const cause = getIncidentField(incident, [/^cause$/i]);

    const fields = [
        ["Numéro BIE", bie || "—"],
        ["Date", formatIncidentDate(date)],
        ["Départ HTA", depart || "—"],
        ["Régime", formatIncidentRegime(regime)],
        ["Siège", siege || "—"],
        ["Cause", cause || "—"],
        ["Clients coupés", formatIncidentClients(clients)],
        ["INSEE", insee || "—"]
    ];

    const boLine = boName
        ? `<div style="margin:2px 0 5px;"><span style="color:#94a3b8;">BO :</span> <span style="color:#cbd5e1;">${escapeIncidentHtml(boName)}</span></div>`
        : "";

    const rows = fields.map(([label, value]) =>
        `<div style="margin:2px 0;"><span style="color:#94a3b8;">${escapeIncidentHtml(label)} :</span> <span style="color:#cbd5e1;">${escapeIncidentHtml(value)}</span></div>`
    ).join("");

    return `<div style="font-size:12px;line-height:1.45;"><div style="font-weight:800;color:#67e8f9;margin-bottom:4px;">Incident HTA</div>${boLine}${rows}</div>`;
}

// Commune contenant chaque incident : calculée une seule fois (changer l'affichage relance souvent le dessin des marqueurs).
let incidentFeatureCache = { data: null, byRow: new WeakMap() };

function findIncidentCandidates(row, point) {
    if (incidentFeatureCache.data !== AppState.communesData) {
        incidentFeatureCache = { data: AppState.communesData, byRow: new WeakMap() };
    }
    if (incidentFeatureCache.byRow.has(row)) return incidentFeatureCache.byRow.get(row);

    // Même rattachement que les statistiques/exports (source unique matchIncidentToCommune).
    let found = [];
    const coords = point.geometry.coordinates;
    const match = (typeof matchIncidentToCommune === "function")
        ? matchIncidentToCommune(coords[0], coords[1])
        : null;
    if (match && match.feature) found = [match.feature];
    incidentFeatureCache.byRow.set(row, found);
    return found;
}

function updateIncidentMarkers() {
    const map = initMap();

    if (incidentMarkerLayer) {
        map.removeLayer(incidentMarkerLayer);
        incidentMarkerLayer = null;
    }

    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;

    incidentMarkerLayer = L.layerGroup();

    if (!Array.isArray(AppState.incidentData) || typeof proj4 === "undefined" || typeof turf === "undefined") {
        incidentMarkerLayer.addTo(map);
        if (typeof window.BOSpread === "object") window.BOSpread.setIncidentLayer(incidentMarkerLayer);
        return;
    }

    const placedCoordinates = new Map();
    const yearColors = window.IncidentYears.getColorMap();

    AppState.incidentData.forEach(row => {
        const rawLon = String(row["Longitude X"] ?? "").replace(/\s/g, "").replace(",", ".");
        const rawLat = String(row["Latitude Y"] ?? "").replace(/\s/g, "").replace(",", ".");
        const lonVal = Number(rawLon);
        const latVal = Number(rawLat);

        if (!Number.isFinite(lonVal) || !Number.isFinite(latVal) || lonVal === 0 || latVal === 0) return;

        const cacheKey = `${lonVal}|${latVal}`;
        let wgsCoords = incidentPointCache.get(cacheKey);
        if (!wgsCoords) {
            wgsCoords = lambertToWgs84(lonVal, latVal);
            if (!wgsCoords) return;
            incidentPointCache.set(cacheKey, wgsCoords);
        }

        const [wgsLon, wgsLat] = wgsCoords;
        if (!Number.isFinite(wgsLon) || !Number.isFinite(wgsLat)) return;

        const year = window.IncidentYears.getYear(row);
        if (!year || !window.IncidentYears.isVisible(year)) return;

        const point = turf.point([wgsLon, wgsLat]);

        for (const feature of findIncidentCandidates(row, point)) {
            try {

                const props = feature.properties || {};
                if (!isCommuneVisible(props)) break;

                const coordinateKey = `${wgsLat.toFixed(7)}|${wgsLon.toFixed(7)}|${getCommuneInsee(props)}`;
                const coordinateIndex = placedCoordinates.get(coordinateKey) || 0;
                placedCoordinates.set(coordinateKey, coordinateIndex + 1);

                const centerPoint = map.latLngToContainerPoint([wgsLat, wgsLon]);
                const angle = coordinateIndex * 2.399;
                const ring = Math.floor(coordinateIndex / 6);
                const radius = 16 + ring * 12;
                const offsetPoint = coordinateIndex === 0
                    ? centerPoint
                    : L.point(
                        centerPoint.x + Math.cos(angle) * radius,
                        centerPoint.y + Math.sin(angle) * radius
                    );
                const markerLatLng = map.containerPointToLatLng(offsetPoint);

                const marker = L.marker(markerLatLng, {
                    incidentYear: year,
                    interactive: true,
                    keyboard: true,
                    bubblingMouseEvents: false,
                    icon: L.divIcon({
                        className: "incident-bolt-marker",
                        // U+FE0E : éclair en présentation texte, sombre et lisible sur toutes les couleurs.
                        html: `<span aria-hidden="true" style="--incident-color:${yearColors[year] || "#facc15"}">⚡&#xFE0E;</span>`,
                        iconSize: [18, 18],
                        iconAnchor: [9, 9]
                    })
                });

                const insee = getCommuneInsee(props);
                // Permet à l'écartement des BO de savoir de quelle commune (donc de quelle BO) dépend ce marqueur.
                marker.options.communeInsee = insee;

                // BO lue à l'ouverture de l'infobulle : elle reste juste après un changement de BO.
                const resolveCurrentBO = () => {
                    const currentFeature = AppState.communesData.features.find(item => getCommuneInsee(item.properties || {}) === insee);
                    return currentFeature ? (currentFeature.properties.bo || DEFAULT_BO) : (props.bo || DEFAULT_BO);
                };

                marker.bindTooltip(() => incidentTooltipHtml(row, resolveCurrentBO(), insee), {
                    sticky: false,
                    direction: "top",
                    offset: [10, -10],
                    opacity: 1,
                    className: "incident-tip"
                });

                const highlightMarker = () => {
                    closeAllIncidentTooltips();

                    incidentHighlightedMarker = marker;
                    marker.getElement()?.classList.add("is-highlighted");
                    marker.openTooltip();

                    if (communesGeoLayer) {
                        communesGeoLayer.eachLayer(layer => {
                            if (layer.getTooltip && layer.getTooltip()) layer.closeTooltip();
                        });
                    }
                };


                marker.on("mouseover", highlightMarker);
                marker.on("mouseout", () => {
                    setTimeout(() => {
                        if (!incidentMarkerLayer) return;
                        const activeMarker = incidentMarkerLayer.getLayers().find(item => {
                            const element = item.getElement?.();
                            return element?.matches(":hover");
                        });
                        if (!activeMarker) closeAllIncidentTooltips();
                    }, 40);
                });
                marker.on("click", () => {
                    highlightMarker();
                    marker.openTooltip();
                });

                marker.addTo(incidentMarkerLayer);
                break;
            } catch (err) {
                // Ignore une géométrie invalide.
            }
        }
    });

    incidentMarkerLayer.addTo(map);
    if (typeof window.BOSpread === "object") window.BOSpread.setIncidentLayer(incidentMarkerLayer);
}

function closeAllIncidentTooltips() {
    if (incidentMarkerLayer) {
        incidentMarkerLayer.eachLayer(marker => {
            if (marker.closeTooltip) marker.closeTooltip();
            if (marker.getElement) marker.getElement()?.classList.remove("is-highlighted");
        });
    }

    if (incidentHighlightedMarker) {
        incidentHighlightedMarker = null;
    }
}

window.initMap = initMap;
window.BASEMAPS = BASEMAPS;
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
window.updateIncidentMarkers = updateIncidentMarkers;
window.updateMovedCommuneStars = updateMovedCommuneStars;
window.incidentTooltipHtml = incidentTooltipHtml;