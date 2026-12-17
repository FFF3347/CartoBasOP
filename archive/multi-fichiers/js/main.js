const DEPT_NAMES = {
    "40": "Landes",
    "64": "Pyrénées-Atlantiques",
    "65": "Hautes-Pyrénées"
};

function resolveDepartmentCode() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("dep");
    if (fromQuery && fromQuery.trim()) return fromQuery.trim();

    try {
        const fromSession = sessionStorage.getItem("selectedDeptCode");
        if (fromSession && fromSession.trim()) return fromSession.trim();
    } catch (err) {
        console.warn("Lecture selectedDeptCode impossible :", err);
    }
    return "65";
}

function updateDepartmentHeader(source = AppState.geoSource) {
    const codes = typeof splitDeptCodes === "function" ? splitDeptCodes(AppState.deptCode) : [];
    const codeLabel = codes.length ? codes.join(" + ") : (AppState.deptCode || "65");
    const nameLabel = codes.length
        ? codes.map(c => DEPT_NAMES[c] || `Département ${c}`).join(" + ")
        : (DEPT_NAMES[AppState.deptCode] || `Département ${AppState.deptCode || "65"}`);
    const titleEl = document.getElementById("deptTitle");
    const subtitleEl = document.getElementById("deptSubtitle");
    const badgeEl = document.getElementById("communeCountBadge");

    if (titleEl) titleEl.textContent = `${codeLabel} — ${nameLabel}`;

    if (badgeEl) {
        const count = AppState.communesData && Array.isArray(AppState.communesData.features)
            ? AppState.communesData.features.length
            : 0;
        badgeEl.textContent = `${count} communes`;
    }

    if (subtitleEl) {
        const sourceLabel = source === "api"
            ? "Source : API geo.api.gouv.fr"
            : source === "fallback"
                ? "Source : secours local hors-ligne"
                : source === "imported"
                    ? "Source : GeoJSON importé"
                    : "Source : session active";
        subtitleEl.textContent = sourceLabel;
    }
}

function refreshImportStatusBadges() {
    const chantierPill = document.getElementById("statusChantier");
    const boPill = document.getElementById("statusBO");
    const incidentPill = document.getElementById("statusIncident");

    if (chantierPill) {
        if (Array.isArray(AppState.chantierData)) {
            chantierPill.textContent = `Chantiers : ${AppState.chantierData.length} ligne(s)`;
            chantierPill.classList.add("is-ready");
        } else {
            chantierPill.textContent = "Chantiers : non chargés";
            chantierPill.classList.remove("is-ready");
        }
    }

    if (boPill) {
        if (Array.isArray(AppState.boData)) {
            boPill.textContent = `Bases Op. : ${AppState.boData.length} ligne(s)`;
            boPill.classList.add("is-ready");
        } else {
            boPill.textContent = "Bases Op. : non chargées";
            boPill.classList.remove("is-ready");
        }
    }

    if (incidentPill) {
        if (Array.isArray(AppState.incidentData)) {
            const matched = AppState.matchedIncidentsCount ?? 0;
            incidentPill.textContent = `Incidents : ${matched} sur carte`;
            incidentPill.classList.add("is-ready");
        } else {
            incidentPill.textContent = "Incidents : non chargés";
            incidentPill.classList.remove("is-ready");
        }
    }
}

function refreshDriftColumnSelects() {
    const historicalEl = document.getElementById("driftHistoricalSelect");
    const projectedEl = document.getElementById("driftProjectedSelect");
    if (!historicalEl || !projectedEl) return;

    const cols = typeof getChantierMetricColumns === "function" ? getChantierMetricColumns() : [];
    const enabled = Array.isArray(AppState.chantierData) && cols.length > 0;

    if (enabled && typeof window.detectDriftColumns === "function") {
        const detected = window.detectDriftColumns(cols);
        const chosen = AppState.driftColumns || {};
        AppState.driftColumns = {
            historical: cols.includes(chosen.historical) ? chosen.historical : detected.historical,
            projected: cols.includes(chosen.projected) ? chosen.projected : detected.projected
        };
    }

    [[historicalEl, "historical"], [projectedEl, "projected"]].forEach(([el, key]) => {
        el.innerHTML = "";
        const none = document.createElement("option");
        none.value = "";
        none.textContent = enabled ? "— Détection auto —" : "Importez un fichier Chantiers";
        el.appendChild(none);
        if (enabled) {
            cols.forEach(col => {
                const opt = document.createElement("option");
                opt.value = col;
                opt.textContent = col;
                el.appendChild(opt);
            });
        }
        el.disabled = !enabled;
        el.value = enabled && AppState.driftColumns && AppState.driftColumns[key] ? AppState.driftColumns[key] : "";
    });
}

function onDriftColumnChange(key, value) {
    AppState.driftColumns = { ...(AppState.driftColumns || {}), [key]: value || null };
    // « Détection auto » : on retrouve la colonne d'après l'en-tête et on la réaffiche dans la liste.
    if (!value) refreshDriftColumnSelects();
    saveStateToSession();
    const { historical, projected } = AppState.driftColumns;
    showSidebarToast(historical && projected
        ? `Dérive = « ${projected} » − « ${historical} ». Relancez « Proposer » pour recalculer.`
        : "Choisissez les deux colonnes pour calculer la dérive.");
}

function refreshMetricSelect() {
    refreshDriftColumnSelects();
    const selectEl = document.getElementById("metricSelect");
    if (!selectEl) return;

    const metricCols = typeof getChantierMetricColumns === "function"
        ? getChantierMetricColumns()
        : [];

    selectEl.innerHTML = "";

    if (!Array.isArray(AppState.chantierData) || metricCols.length === 0) {
        selectEl.disabled = true;
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Importez un fichier Chantiers pour choisir";
        selectEl.appendChild(opt);
        return;
    }

    selectEl.disabled = false;
    // Les moyennes de chantiers ne sont pas affichées par défaut.
    const selectableCols = metricCols.filter(col => !(typeof isMoyenneColumn === "function" && isMoyenneColumn(col)));
    selectableCols.forEach(col => {
        const opt = document.createElement("option");
        opt.value = col;
        opt.textContent = col;
        if (col === AppState.currentMetric) opt.selected = true;
        selectEl.appendChild(opt);
    });

    if (!AppState.currentMetric) {
        // Défaut : année la plus récente (hors moyenne) quand des colonnes d'années existent.
        AppState.currentMetric = typeof pickDefaultMetricColumn === "function"
            ? pickDefaultMetricColumn(metricCols)
            : metricCols[0];
        selectEl.value = metricCols[0];
    }
}

function getSelectedCommuneFeature() {
    if (!AppState.selectedInsee || !AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        return null;
    }
    return AppState.communesData.features.find(
        f => getCommuneInsee(f.properties || {}) === String(AppState.selectedInsee)
    ) || null;
}

function updateSelectedCommunesBO(newBO) {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return 0;

    const targetBO = String(newBO || DEFAULT_BO).trim() || DEFAULT_BO;
    const selectedInsees = Array.isArray(AppState.selectedInsees)
        ? [...AppState.selectedInsees]
        : (AppState.selectedInsee ? [AppState.selectedInsee] : []);

    let updatedCount = 0;

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || (feature.properties = {});
        const insee = getCommuneInsee(p);
        if (!selectedInsees.includes(insee)) return;

        if (!p.originalBO) {
            p.originalBO = p.bo || DEFAULT_BO;
        }
        p.bo = targetBO;
        updatedCount += 1;
    });

    if (updatedCount === 0) return 0;

    if (!AppState.boList.includes(targetBO)) {
        AppState.boList.push(targetBO);
        AppState.boColors[targetBO] = BO_PALETTE[AppState.boList.length % BO_PALETTE.length];
        AppState.visibleBOs.add(targetBO);
        if (typeof renderBOLegendFilters === "function") renderBOLegendFilters();
    }

    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    renderCommuneDetail(getSelectedCommuneFeature());
    updateStatsPanelAndChart();
    showSidebarToast(`${updatedCount} commune(s) affectée(s) à ${targetBO}.`);

    return updatedCount;
}

const PANEL_WIDTHS_KEY = "cartobasop-panel-widths";

function persistPanelWidths() {
    try {
        const sidebar = document.getElementById("sidebar");
        const panel = document.getElementById("analysisPanel");
        sessionStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify({
            sidebar: sidebar ? sidebar.style.getPropertyValue("--sidebar-width") || null : null,
            analysis: panel ? panel.style.getPropertyValue("--analysis-width") || null : null
        }));
    } catch (error) { /* stockage indisponible : largeurs non mémorisées */ }
}

// Séparateurs permettant de régler manuellement la largeur des deux bandeaux (gauche / droite).
function initPanelSplitters() {
    const sidebar = document.getElementById("sidebar");
    const panel = document.getElementById("analysisPanel");
    const sidebarSplitter = document.getElementById("sidebarSplitter");
    const analysisSplitter = document.getElementById("analysisSplitter");
    if (!sidebar || !sidebarSplitter) return;

    const invalidateMap = () => {
        try { if (typeof initMap === "function") initMap().invalidateSize(); } catch (error) { /* carte pas prête */ }
    };

    try {
        const saved = JSON.parse(sessionStorage.getItem(PANEL_WIDTHS_KEY) || "null");
        if (saved && saved.sidebar) sidebar.style.setProperty("--sidebar-width", saved.sidebar);
        if (saved && panel && saved.analysis) panel.style.setProperty("--analysis-width", saved.analysis);
    } catch (error) { /* ignore */ }

    function dragSplitter(splitter, apply) {
        splitter.addEventListener("mousedown", event => {
            event.preventDefault();
            document.body.classList.add("is-resizing-panel");
            const onMove = moveEvent => {
                apply(moveEvent.clientX);
                invalidateMap();
            };
            const onUp = () => {
                document.removeEventListener("mousemove", onMove);
                document.removeEventListener("mouseup", onUp);
                document.body.classList.remove("is-resizing-panel");
                invalidateMap();
                persistPanelWidths();
                // Les graphiques suivent la nouvelle largeur du panneau.
                if (typeof updateStatsPanelAndChart === "function") updateStatsPanelAndChart();
            };
            document.addEventListener("mousemove", onMove);
            document.addEventListener("mouseup", onUp);
        });
    }

    dragSplitter(sidebarSplitter, x => {
        const w = Math.min(600, Math.max(280, Math.round(x)));
        sidebar.style.setProperty("--sidebar-width", `${w}px`);
    });

    if (panel && analysisSplitter) {
        dragSplitter(analysisSplitter, x => {
            const w = Math.min(640, Math.max(320, Math.round(window.innerWidth - x)));
            panel.style.setProperty("--analysis-width", `${w}px`);
        });
    }
}

async function bootstrapCartePage() {
    const depCode = resolveDepartmentCode();
    initMap();
    if (typeof initOSMPower === "function") initOSMPower();
    bindSidebarAndImportEvents();
    initPanelSplitters();
    renderChantierLegendFilters();
    renderBOLegendFilters();

    try {
        // Ouverture sur un écran neuf : la session précédente est toujours vidée
        // (données importées ET étude/bascules) avant le chargement du département.
        await clearSessionState(depCode);
        const result = await initDepartmentState(depCode);
        updateDepartmentHeader(result.source);

        if (result.restored && Array.isArray(AppState.incidentData) && typeof window.mergeIncidentsIntoCommunes === "function") {
            window.mergeIncidentsIntoCommunes();
            saveStateToSession();
        }

        renderGeoJSONOnMap(result.data, { fitBounds: true });
        refreshImportStatusBadges();
        refreshMetricSelect();
        renderChantierLegendFilters();
        renderBOLegendFilters();
        if (typeof window.updateIncidentMarkers === "function") {
            window.updateIncidentMarkers();
            setTimeout(window.updateIncidentMarkers, 120);
        }
        updateStatsPanelAndChart();
        renderCommuneDetail(getSelectedCommuneFeature());

        if (result.source === "fallback") {
            showSidebarToast("Hors ligne ou API indisponible : secours local chargé.");
        } else if (result.restored) {
            showSidebarToast("Session restaurée pour le département " + depCode + ".");
        }
    } catch (err) {
        console.error(err);
        updateDepartmentHeader();
        showSidebarToast("Impossible de charger les contours communaux.");
    }
}

function updateCommuneBO(insee, newBO) {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;

    const cleanInsee = String(insee || "").trim();
    const targetBO = String(newBO || DEFAULT_BO).trim() || DEFAULT_BO;
    const feature = AppState.communesData.features.find(
        f => getCommuneInsee(f.properties || {}) === cleanInsee
    );

    if (!feature) return;

    feature.properties = feature.properties || {};
    if (!feature.properties.originalBO) {
        feature.properties.originalBO = feature.properties.bo || DEFAULT_BO;
    }
    feature.properties.bo = targetBO;
    feature.properties.proposalMoved = false;

    if (AppState.proposalMoves && Object.prototype.hasOwnProperty.call(AppState.proposalMoves, cleanInsee)) {
        delete AppState.proposalMoves[cleanInsee];
    }
    if (targetBO === feature.properties.originalBO) {
        delete AppState.moves[cleanInsee];
    } else {
        AppState.moves[cleanInsee] = targetBO;
    }
    AppState.selectedInsee = cleanInsee;

    if (!AppState.boList.includes(targetBO)) {
        AppState.boList.push(targetBO);
        AppState.boColors[targetBO] = BO_PALETTE[AppState.boList.length % BO_PALETTE.length];
        AppState.visibleBOs.add(targetBO);
        if (typeof renderBOLegendFilters === "function") renderBOLegendFilters();
    }

    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    renderCommuneDetail(feature);
    updateStatsPanelAndChart();
    showSidebarToast(`${getCommuneName(feature.properties)} affectée à ${targetBO}.`);
}

function resetBOAssignmentsOnly() {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;

    let restoredCount = 0;
    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        if (p.originalBO && p.bo !== p.originalBO) {
            p.bo = p.originalBO;
            p.proposalMoved = false;
            restoredCount += 1;
        }
    });

    AppState.moves = {};
    AppState.proposalMoves = {};
    AppState.proposalEnclaves = [];
    const proposalSummaryEl = document.getElementById("proposalSummary");
    if (proposalSummaryEl) proposalSummaryEl.textContent = "";
    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    renderCommuneDetail(getSelectedCommuneFeature());
    updateStatsPanelAndChart();
    updateProposeCta();

    showSidebarToast(restoredCount > 0
        ? `${restoredCount} affectation(s) BO restaurée(s) à l'état initial.`
        : "Aucune modification BO à réinitialiser.");
}

function onCommuneSelected(feature) {
    renderCommuneDetail(feature);
}

function onFiltersUpdated() {
    updateMapStyles({ bringSelectedToFront: true });
    updateStatsPanelAndChart();
}


// Les propositions « Proposer » ne portent que sur les chantiers :
// base de calcul = nombre de chantiers de l'année affichée (objectif : l'aplatir par BO).
function getProposalWeightMode() {
    return "chantiers";
}

function proposalWeightColumns() {
    return { ...(AppState.driftColumns || {}), metric: AppState.currentMetric || null };
}

// Communes "siège" verrouillées : la commune qui héberge la BO (nom de la commune = nom de la BO,
// ex. Tarbes / TARBES, Argelès-Gazost / ARGELES) ne peut pas changer de BO.
function computeLockedCommunes(features) {
    const norm = s => stripAccents(s ?? "")
        .replace(/[-_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    const locked = new Set();
    (features || []).forEach(feature => {
        const p = feature.properties || {};
        const insee = getCommuneInsee(p);
        const bo = p.bo || DEFAULT_BO;
        if (!insee || !bo) return;
        const nb = norm(bo);
        const nc = norm(p.nom || "");
        if (nc && nb && (nc === nb || nc.startsWith(nb + " "))) locked.add(String(insee));
    });
    return locked;
}

// Cible de chaque BO = moyenne de ses années précédentes (toutes les colonnes chantiers
// hors année affichée et hors moyennes), calculée sur l'affectation d'origine.
// Le lissage vise chaque BO par rapport à sa propre histoire, pas un niveau commun.
function computeBOTargetsFromHistory() {
    if (typeof getChantierMetricColumns !== "function" || typeof isMoyenneColumn !== "function") return null;
    if (!AppState.currentMetric || !AppState.communesData || !Array.isArray(AppState.communesData.features)) return null;
    const hist = getChantierMetricColumns().filter(col => col !== AppState.currentMetric && !isMoyenneColumn(col));
    if (!hist.length) return null;

    const totals = new Map();
    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        const bo = p.originalBO || p.bo || DEFAULT_BO;
        if (!totals.has(bo)) totals.set(bo, new Map());
        const byCol = totals.get(bo);
        hist.forEach(col => {
            const num = Number(p[col]);
            if (Number.isFinite(num)) byCol.set(col, (byCol.get(col) || 0) + num);
        });
    });

    const targets = new Map();
    totals.forEach((byCol, bo) => {
        const yearlyTotals = hist.map(col => byCol.get(col) || 0);
        // Moyenne rognée : on exclut la valeur min et la valeur max des années précédentes.
        let target;
        if (yearlyTotals.length > 2) {
            const sorted = [...yearlyTotals].sort((a, b) => a - b);
            const trimmed = sorted.slice(1, -1);
            target = trimmed.reduce((sum, v) => sum + v, 0) / trimmed.length;
        } else {
            target = yearlyTotals.reduce((sum, v) => sum + v, 0) / yearlyTotals.length;
        }
        targets.set(bo, target);
    });
    return targets;
}

const PROPOSAL_MODE_LABELS = {
    cross: "toute destination (y compris hors AI), enclaves possibles",
    sameAgency: "même AI (Agence Interventions), communes limitrophes de la BO cible et en périphérie de leur BO d'origine (pas de trou interne)",
    sameAgencyEnclaves: "même AI (Agence Interventions), enclaves possibles"
};

function getProposalSummaryText(mode, metrics, moveCount, proposalMode) {
    const scope = PROPOSAL_MODE_LABELS[proposalMode] || PROPOSAL_MODE_LABELS.cross;
    if (!moveCount) {
        return `Aucune bascule proposée (${scope}) : aucune commune ne réduit l’écart.`;
    }
    const source = `chantiers « ${AppState.currentMetric || "?"} » (année affichée), cible par BO = moyenne de ses années précédentes`;
    const enclaves = Array.isArray(AppState.proposalEnclaves) ? AppState.proposalEnclaves.length : 0;
    const enclaveNote = enclaves > 0 ? ` · enclaves : ${enclaves}` : "";
    return `Écart global : ${Math.round(metrics.spreadBefore)} → ${Math.round(metrics.spreadAfter)} · ` +
        `charge min : ${Math.round(metrics.minBefore)} → ${Math.round(metrics.minAfter)} · ` +
        `${moveCount} bascule(s) · périmètre : ${scope}${enclaveNote} · poids : ${source}`;
}

let proposalRunning = false;

// CTA « Proposer » : pulsation + pastille 🚀 tant qu'aucune proposition n'est active.
function updateProposeCta() {
    const has = Object.keys(AppState.proposalMoves || {}).length > 0;
    const btn = document.getElementById("proposeStudyBtn");
    const dot = document.getElementById("proposeTabDot");
    if (btn) btn.classList.toggle("is-pulsing", !has);
    if (dot) dot.hidden = has;
}

function proposeBOAssignments(proposalMode, button) {
    if (!window.BOPropose || !AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        showSidebarToast("Le module de proposition BO n'est pas disponible.");
        return;
    }
    // Garde anti-réentrance : une seconde étude ne démarre pas tant que la première tourne
    // (sinon « Calcul en cours… » serait capturé comme libellé à restaurer et resterait bloqué).
    if (proposalRunning) return;
    proposalRunning = true;

    AppState.proposalMode = proposalMode || "cross";

    // Libellé d'origine mémorisé (dataset) : jamais repris depuis textContent courant.
    const originalLabel = button ? (button.dataset.originalLabel || button.textContent) : "";
    if (button) {
        button.dataset.originalLabel = originalLabel;
        button.disabled = true;
        button.textContent = "Calcul en cours…";
    }

    // Laisse le navigateur afficher l'état « Calcul en cours » avant le calcul (buildAdjacency est coûteux).
    setTimeout(() => {
        try {
            runProposalCalculation(AppState.proposalMode);
        } catch (error) {
            console.error("Échec du rééquilibrage BO :", error);
            showSidebarToast("Erreur pendant la proposition : " + (error.message || error));
        } finally {
            proposalRunning = false;
            if (button) {
                button.disabled = false;
                button.textContent = button.dataset.originalLabel || originalLabel;
                delete button.dataset.originalLabel;
            }
            updateProposeCta();
        }
    }, 20);
}

function runProposalCalculation(proposalMode = "cross") {
    const features = AppState.communesData.features;
    const summaryEl = document.getElementById("proposalSummary");
    // Propositions = chantiers uniquement : on équilibre le nombre de chantiers de l'année affichée.
    const mode = getProposalWeightMode();
    const weights = window.BOPropose.calculateWeights(features, mode, proposalWeightColumns());

    if (!Array.from(weights.values()).some(value => value !== 0)) {
        const message = `Aucune donnée de chantiers pour l'année affichée « ${AppState.currentMetric || "?"} » : importez un fichier Chantiers.`;
        if (summaryEl) summaryEl.textContent = message;
        showSidebarToast(message);
        return;
    }

    // Modes « même AI » : il faut connaître l'Agence Interventions de chaque BO
    // (colonne « Agence » / « AI » / « Agence Interventions » du fichier BO).
    // Approches :
    //  - cross              : toute destination (y compris hors AI), enclaves / non limitrophes acceptées ;
    //  - sameAgency         : même AI uniquement, commune limitrophe de la BO cible obligatoire ;
    //  - sameAgencyEnclaves : même AI, enclaves (non limitrophes) acceptées.
    let agencies = null;
    let allowEnclaves = proposalMode !== "sameAgency";
    if (proposalMode === "sameAgency" || proposalMode === "sameAgencyEnclaves") {
        agencies = typeof window.getBOAgencies === "function" ? window.getBOAgencies() : new Map();
        if (!agencies.size) {
            const message = "Mode « même AI » : ajoutez une colonne « Agence Interventions » (ou « AI ») dans votre fichier Bases Op., puis réimportez-le.";
            if (summaryEl) summaryEl.textContent = message;
            showSidebarToast(message);
            return;
        }
    }

    // Une nouvelle proposition repart de l'affectation d'origine : on annule l'ancienne AVANT de calculer.
    cancelBOProposals({ silent: true });

    const adjacency = AppState.proposalAdjacency instanceof Map
        ? AppState.proposalAdjacency
        : window.BOPropose.buildAdjacency(features);
    AppState.proposalAdjacency = adjacency;

    const assignment = new Map();
    const featureByInsee = new Map();
    features.forEach(feature => {
        const p = feature.properties || {};
        const insee = getCommuneInsee(p);
        if (!insee) return;
        assignment.set(insee, p.bo || DEFAULT_BO);
        featureByInsee.set(insee, feature);
    });

    const result = window.BOPropose.runBalance({
        weights,
        assignment,
        // « Hors périmètre BO » n'est pas une vraie BO : on ne l'équilibre pas.
        boNames: AppState.boList.filter(bo => bo !== DEFAULT_BO),
        adjacency,
        agencies,
        allowEnclaves,
        targets: computeBOTargetsFromHistory(),
        locked: computeLockedCommunes(features),
        maxIterations: 400
    });

    result.moves.forEach(move => {
        const feature = featureByInsee.get(move.insee);
        if (!feature) return;
        const p = feature.properties || (feature.properties = {});
        if (!p.originalBO) p.originalBO = move.from;
        p.bo = move.to;
        p.proposalMoved = p.originalBO !== move.to;
        if (p.proposalMoved) {
            AppState.moves[move.insee] = move.to;
            AppState.proposalMoves[move.insee] = move.to;
        } else {
            delete AppState.moves[move.insee];
        }
    });

    AppState.proposalEnclaves = window.BOPropose.enclaveList(result.assignment, adjacency);
    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true, refreshIncidents: true });
    updateStatsPanelAndChart();
    renderCommuneDetail(getSelectedCommuneFeature());

    const summaryText = getProposalSummaryText(mode, result.metrics, result.moves.length, proposalMode);
    // Quand il y a des bascules, le panneau d'analyse affiche déjà les chiffres : on ne les répète pas.
    if (summaryEl) summaryEl.textContent = result.moves.length ? "" : summaryText;
    if (typeof window.BOSpread === "object") window.BOSpread.refresh();
    showSidebarToast(summaryText, 5200);
}

function cancelProposalForCommune(insee) {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;
    const feature = AppState.communesData.features.find(f => getCommuneInsee(f.properties || {}) === String(insee));
    const p = feature && feature.properties;
    if (!p || !p.proposalMoved) return;

    p.bo = p.originalBO || p.bo;
    p.proposalMoved = false;
    delete AppState.moves[insee];
    delete AppState.proposalMoves[insee];

    if (window.BOPropose && AppState.proposalAdjacency instanceof Map) {
        const assignment = new Map();
        AppState.communesData.features.forEach(f => {
            const id = getCommuneInsee(f.properties || {});
            if (id) assignment.set(id, (f.properties && f.properties.bo) || DEFAULT_BO);
        });
        AppState.proposalEnclaves = window.BOPropose.enclaveList(assignment, AppState.proposalAdjacency);
    }

    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    updateStatsPanelAndChart();
    renderCommuneDetail(getSelectedCommuneFeature());
    if (typeof window.BOSpread === "object") window.BOSpread.refresh();
    showSidebarToast(`Bascule annulée : ${getCommuneName(p)} revient en ${p.bo}.`);
}
window.cancelProposalForCommune = cancelProposalForCommune;
window.computeBOTargetsFromHistory = computeBOTargetsFromHistory;

function cancelBOProposals(options = {}) {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;
    const silent = options && options.silent === true;

    let restored = 0;
    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        if (p.proposalMoved) {
            p.bo = p.originalBO || p.bo;
            p.proposalMoved = false;
            delete AppState.moves[getCommuneInsee(p)];
            restored += 1;
        }
    });

    AppState.proposalMoves = {};
    AppState.proposalEnclaves = [];
    updateProposeCta();
    if (silent) return;

    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    updateStatsPanelAndChart();
    renderCommuneDetail(getSelectedCommuneFeature());

    const summaryEl = document.getElementById("proposalSummary");
    if (summaryEl) summaryEl.textContent = "";
    showSidebarToast(restored ? `${restored} proposition(s) annulée(s).` : "Aucune proposition à annuler.");
}

function bindSidebarAndImportEvents() {
    const homeBtn = document.getElementById("homeBtn");
    const collapseBtn = document.getElementById("collapseSidebarBtn");
    const openBtn = document.getElementById("openSidebarBtn");
    const sidebar = document.getElementById("sidebar");

    if (homeBtn) homeBtn.addEventListener("click", () => {
        // Build mono-fichier (SPA) : retour à la vue accueil dans la même page.
        if (window.__cartoSPA && typeof window.showHomeView === "function") {
            window.showHomeView();
            return;
        }
        window.location.href = "index.html";
    });

    if (collapseBtn && openBtn && sidebar) {
        collapseBtn.addEventListener("click", () => {
            sidebar.classList.add("is-collapsed");
            openBtn.style.display = "inline-flex";
            setTimeout(() => { if (typeof initMap === "function") initMap().invalidateSize(); }, 260);
        });
        openBtn.addEventListener("click", () => {
            sidebar.classList.remove("is-collapsed");
            openBtn.style.display = "none";
            setTimeout(() => { if (typeof initMap === "function") initMap().invalidateSize(); }, 260);
        });
    }

    // Accordéon : une seule section ouverte à la fois dans la sidebar.
    if (sidebar) {
        const sections = Array.from(sidebar.querySelectorAll(".sidebar-content .collapsible-section"));
        sections.forEach(section => {
            section.addEventListener("toggle", () => {
                if (!section.open) return;
                sections.forEach(other => {
                    if (other !== section && other.open) other.open = false;
                });
            });
        });
        // Tablette / petit écran : sidebar repliée par défaut, la carte occupe tout l'écran.
        if (window.innerWidth < 900 && openBtn && !sidebar.classList.contains("is-collapsed")) {
            sidebar.classList.add("is-collapsed");
            openBtn.style.display = "inline-flex";
        }
    }

    async function importChantiers(file) {
        const rows = await handleChantierFileImport(file);
        refreshImportStatusBadges(); refreshMetricSelect(); renderChantierLegendFilters();
        updateMapStyles(); updateStatsPanelAndChart(); renderCommuneDetail(getSelectedCommuneFeature());
        return `${rows.length} ligne(s) de chantiers importée(s).`;
    }

    async function importBasesOperationnelles(file) {
        const rows = await handleBOFileImport(file);
        refreshImportStatusBadges(); renderBOLegendFilters(); updateMapStyles();
        updateStatsPanelAndChart(); renderCommuneDetail(getSelectedCommuneFeature());
        return `${rows.length} ligne(s) de bases opérationnelles importée(s).`;
    }

    async function importIncidents(file) {
        const rows = await handleIncidentFileImport(file);
        refreshImportStatusBadges(); renderIncidentDisplay(); updateMapStyles({ refreshIncidents: true });
        updateStatsPanelAndChart(); renderCommuneDetail(getSelectedCommuneFeature());
        return `${rows.length} incident(s) traité(s), ${AppState.matchedIncidentsCount || 0} point(s) placé(s) sur la carte.`;
    }

    async function importScenario(file) {
        const json = await handleGeoJSONFileImport(file);
        updateDepartmentHeader("imported"); refreshImportStatusBadges(); refreshMetricSelect();
        renderChantierLegendFilters(); renderBOLegendFilters(); renderGeoJSONOnMap(json, { fitBounds: true });
        if (typeof window.updateIncidentMarkers === "function") window.updateIncidentMarkers();
        updateStatsPanelAndChart(); renderCommuneDetail(getSelectedCommuneFeature());
        return `Scénario chargé : ${json.features.length} commune(s).`;
    }

    // Une seule zone de glisser-déposer : le type de fichier est détecté automatiquement
    // (Chantiers / Bases Op. / Incidents / GeoJSON) d'après le contenu, puis importé.
    const dropLabels = {
        chantiers: "Chantiers",
        bo: "Bases Opérationnelles",
        incidents: "Incidents",
        geojson: "Scénario GeoJSON"
    };

    async function handleDetectedFile(file) {
        let detected = null;
        try {
            detected = typeof window.detectImportFileType === "function" ? await window.detectImportFileType(file) : null;
        } catch (err) {
            console.warn("Détection du type de fichier :", err);
        }
        const type = detected && detected.type;
        if (!type || !dropLabels[type]) {
            const headers = detected && detected.headers && detected.headers.length
                ? ` En-têtes lus : ${detected.headers.slice(0, 8).join(", ")}${detected.headers.length > 8 ? "…" : ""}.`
                : "";
            showSidebarToast(`Type de fichier non reconnu (attendu : Chantiers / Bases Op. / Incidents .xlsx/.csv, ou .geojson).${headers}`);
            return;
        }
        showSidebarToast(`Fichier détecté : ${dropLabels[type]} — import en cours…`);
        try {
            if (type === "chantiers") await importChantiers(file);
            else if (type === "bo") await importBasesOperationnelles(file);
            else if (type === "incidents") await importIncidents(file);
            else if (type === "geojson") await importScenario(file);
        } catch (err) {
            console.error("Import :", err);
            showSidebarToast(err.message || "Import impossible.");
        }
    }

    const globalDropZone = document.getElementById("globalDropZone");
    const globalFileInput = document.getElementById("globalFileInput");
    if (globalDropZone && globalFileInput) {
        globalDropZone.addEventListener("click", () => globalFileInput.click());
        globalDropZone.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                globalFileInput.click();
            }
        });
        globalDropZone.addEventListener("dragover", event => {
            event.preventDefault();
            globalDropZone.classList.add("is-dragover");
        });
        globalDropZone.addEventListener("dragleave", event => {
            event.preventDefault();
            globalDropZone.classList.remove("is-dragover");
        });
        globalDropZone.addEventListener("drop", event => {
            event.preventDefault();
            globalDropZone.classList.remove("is-dragover");
            const files = event.dataTransfer && event.dataTransfer.files;
            if (files && files.length) handleDetectedFiles(Array.from(files));
        });
        globalFileInput.addEventListener("change", () => {
            const files = globalFileInput.files ? Array.from(globalFileInput.files) : [];
            if (files.length) handleDetectedFiles(files);
            globalFileInput.value = "";
        });
    }

    // Plusieurs fichiers déposés d'un coup : détection + import séquentiel de chacun.
    async function handleDetectedFiles(files) {
        for (const file of files) {
            await handleDetectedFile(file);
        }
    }

    const metricSelect = document.getElementById("metricSelect");
    if (metricSelect) metricSelect.addEventListener("change", () => {
        AppState.currentMetric = metricSelect.value || null;
        saveStateToSession(); updateMapStyles(); updateStatsPanelAndChart(); renderCommuneDetail(getSelectedCommuneFeature());
    });

    const searchInput = document.getElementById("communeSearchInput");
    if (searchInput) {
        searchInput.addEventListener("input", () => handleCommuneSearchInput(searchInput.value));
        searchInput.addEventListener("focus", () => handleCommuneSearchInput(searchInput.value));
    }

    const resetRangesBtn = document.getElementById("resetRangesBtn");
    // Réglages vallées/cols (pénalité min + proximité km) : persistés en session, badge inter-vallées rafraîchi.
    const colPenaltyInput = document.getElementById("colPenaltyInput");
    const colProximityInput = document.getElementById("colProximityInput");
    if (colPenaltyInput && window.Vallees) {
        colPenaltyInput.value = String(window.Vallees.colPenaltyMin());
        // Valeur par défaut affichée en placeholder (20 min) pour la rendre explicite.
        colPenaltyInput.placeholder = String(window.Vallees.colPenaltyMin());
    }
    if (colProximityInput && window.Vallees) {
        colProximityInput.value = String(window.Vallees.proximityKm());
        // Valeur par défaut affichée en placeholder (5 km) pour la rendre explicite.
        colProximityInput.placeholder = String(window.Vallees.proximityKm());
    }
    const applyColSettings = () => {
        if (colPenaltyInput) {
            const v = Number(colPenaltyInput.value);
            AppState.colPenaltyMin = Number.isFinite(v) && v >= 0 ? v : null;
        }
        if (colProximityInput) {
            const v = Number(colProximityInput.value);
            AppState.colProximiteKm = Number.isFinite(v) && v > 0 ? v : null;
        }
        if (typeof saveStateToSession === "function") saveStateToSession();
        if (Object.keys(AppState.proposalMoves || {}).length && typeof updateStatsPanelAndChart === "function") {
            updateStatsPanelAndChart();
        }
    };
    if (colPenaltyInput) colPenaltyInput.addEventListener("change", applyColSettings);
    if (colProximityInput) colProximityInput.addEventListener("change", applyColSettings);

    if (resetRangesBtn) resetRangesBtn.addEventListener("click", () => {
        AppState.visibleRangesChantier = new Set(DEFAULT_RANGES_CHANTIER.map(r => r.key));
        AppState.visibleBOs = new Set(AppState.boList);
        saveStateToSession(); renderChantierLegendFilters(); renderBOLegendFilters(); onFiltersUpdated();
    });

    const exportBOBtn = document.getElementById("exportBOExcelBtn");
    if (exportBOBtn) exportBOBtn.addEventListener("click", () => {
        try { exportNewBOsExcel(); showSidebarToast("Export Excel des nouvelles BO téléchargé."); }
        catch (err) { showSidebarToast(err.message || "Export Excel impossible."); }
    });

    const driftHistoricalSelect = document.getElementById("driftHistoricalSelect");
    if (driftHistoricalSelect) driftHistoricalSelect.addEventListener("change", () => onDriftColumnChange("historical", driftHistoricalSelect.value));
    const driftProjectedSelect = document.getElementById("driftProjectedSelect");
    if (driftProjectedSelect) driftProjectedSelect.addEventListener("change", () => onDriftColumnChange("projected", driftProjectedSelect.value));

    const resetBoBtn = document.getElementById("resetChangesBtn");
    if (resetBoBtn) resetBoBtn.addEventListener("click", resetBOAssignmentsOnly);

    const exportMovesCsvBtn = document.getElementById("exportMovesCsvBtn");
    if (exportMovesCsvBtn) exportMovesCsvBtn.addEventListener("click", () => {
        try { exportMovedCommunesCSV(); showSidebarToast("Export CSV des bascules téléchargé."); }
        catch (err) { showSidebarToast(err.message || "Export CSV impossible."); }
    });

    const exportPdfBtn = document.getElementById("exportPdfBtn");
    if (exportPdfBtn) exportPdfBtn.addEventListener("click", async () => {
        if (!window.PDFExport || typeof window.PDFExport.exportDossier !== "function") {
            showSidebarToast("Module d'export PDF indisponible dans cette version.");
            return;
        }
        exportPdfBtn.disabled = true;
        try {
            const contentSel = document.getElementById("exportPdfContent");
            const count = await window.PDFExport.exportDossier({ content: contentSel ? contentSel.value : "integral" });
            showSidebarToast(`Dossier PDF prêt (${count} bascule(s)) : cliquez sur « Enregistrer » dans le bandeau en haut de page.`, 6000);
        } catch (err) {
            console.error("Export PDF :", err);
            showSidebarToast(err.message || "Export PDF impossible.");
        } finally {
            exportPdfBtn.disabled = false;
            const overlay = document.getElementById("pdfProgressOverlay");
            if (overlay) overlay.remove();
        }
    });

    const spreadBOBtn = document.getElementById("spreadBOBtn");
    if (spreadBOBtn) spreadBOBtn.addEventListener("click", () => {
        if (typeof window.BOSpread === "object") window.BOSpread.toggle();
    });

    const proposalModeSelect = document.getElementById("proposalModeSelect");
    const proposeStudyBtn = document.getElementById("proposeStudyBtn");
    if (proposeStudyBtn) {
        proposeStudyBtn.addEventListener("click", () => {
            const mode = proposalModeSelect && proposalModeSelect.value ? proposalModeSelect.value : "cross";
            proposeBOAssignments(mode, proposeStudyBtn);
        });
    }

    const cancelProposalsBtn = document.getElementById("cancelProposalsBtn");
    if (cancelProposalsBtn) cancelProposalsBtn.addEventListener("click", cancelBOProposals);
    updateProposeCta();
}

document.addEventListener("DOMContentLoaded", () => {
    // En build mono-fichier, la vue carte n'est lancée qu'à la navigation (voir showCarteView).
    if (window.__cartoSPA) return;
    bootstrapCartePage();
});