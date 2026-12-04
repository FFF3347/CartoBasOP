/* ==========================================================================
   CartoBasOp - Point d'entrée de la page carte & coordination (js/main.js)
   ========================================================================== */

const DEPT_NAMES = {
    "40": "Landes",
    "64": "Pyrénées-Atlantiques",
    "65": "Hautes-Pyrénées"
};

function resolveDepartmentCode() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("dep");
    if (fromQuery && fromQuery.trim()) {
        return fromQuery.trim();
    }

    try {
        const fromSession = sessionStorage.getItem("selectedDeptCode");
        if (fromSession && fromSession.trim()) {
            return fromSession.trim();
        }
    } catch (err) {
        console.warn("Lecture selectedDeptCode impossible :", err);
    }

    return "65";
}

function updateDepartmentHeader(source = AppState.geoSource) {
    const code = AppState.deptCode || "65";
    const depName = DEPT_NAMES[code] || `Département ${code}`;
    const titleEl = document.getElementById("deptTitle");
    const subtitleEl = document.getElementById("deptSubtitle");
    const badgeEl = document.getElementById("communeCountBadge");

    if (titleEl) {
        titleEl.textContent = `${code} — ${depName}`;
    }

    const count = (AppState.communesData && Array.isArray(AppState.communesData.features))
        ? AppState.communesData.features.length
        : 0;

    if (badgeEl) {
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

function refreshMetricSelect() {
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
    metricCols.forEach(col => {
        const opt = document.createElement("option");
        opt.value = col;
        opt.textContent = col;
        if (col === AppState.currentMetric) {
            opt.selected = true;
        }
        selectEl.appendChild(opt);
    });

    if (!AppState.currentMetric) {
        AppState.currentMetric = metricCols[0];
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
    delete AppState.proposalMoves[cleanInsee];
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
        renderBOLegendFilters();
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
    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    renderCommuneDetail(getSelectedCommuneFeature());
    updateStatsPanelAndChart();

    showSidebarToast(
        restoredCount > 0
            ? `${restoredCount} affectation(s) BO restaurée(s) à l'état initial.`
            : "Aucune modification BO à réinitialiser."
    );
}

function getProposalWeightMode() {
    if (Array.isArray(AppState.incidentData) && (AppState.matchedIncidentsCount || 0) > 0) {
        return "incidents";
    }
    return "drift";
}

function getProposalSummaryHtml(mode, metrics, moveCount) {
    if (!moveCount) {
        return "Aucune bascule proposée : aucune commune limitrophe ne réduit l’écart.";
    }
    const source = mode === "incidents" ? "incidents" : "dérive 2026 projetée − 2024";
    return `Écart global : ${Math.round(metrics.spreadBefore)} → ${Math.round(metrics.spreadAfter)} · ` +
        `charge min : ${Math.round(metrics.minBefore)} → ${Math.round(metrics.minAfter)} · ` +
        `${moveCount} bascule(s) · poids : ${source}`;
}

function proposeBOAssignments() {
    const button = document.getElementById("proposeBOBtn");
    if (button) {
        button.disabled = true;
        button.textContent = "Calcul en cours…";
    }

    setTimeout(() => {
        try {
            runProposalCalculation();
        } catch (err) {
            console.error("Échec du rééquilibrage BO:", err);
            showSidebarToast("Erreur pendant la proposition : " + (err.message || err));
        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = "✨ Proposer";
            }
        }
    }, 20);
}

function runProposalCalculation() {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        showSidebarToast("Aucune donnée communale disponible.");
        return;
    }

    const mode = getProposalWeightMode();
    const weights = window.BOPropose.calculateWeights(AppState.communesData.features, mode);
    const hasWeightData = Array.from(weights.values()).some(value => value !== 0);

    if (!hasWeightData) {
        const message = mode === "incidents"
            ? "Aucune donnée d’incidents n’est disponible."
            : "Aucune donnée de dérive n’est chargée (travaux2026Projete / travaux2024).";
        const summary = document.getElementById("proposalSummary");
        if (summary) summary.textContent = message;
        showSidebarToast(message);
        return;
    }

    const adjacency = AppState.proposalAdjacency instanceof Map
        ? AppState.proposalAdjacency
        : window.BOPropose.buildAdjacency(AppState.communesData.features);
    AppState.proposalAdjacency = adjacency;

    const assignment = new Map();
    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        const insee = getCommuneInsee(p);
        if (insee) assignment.set(insee, p.bo || DEFAULT_BO);
    });

    const result = window.BOPropose.runBalance({
        weights,
        assignment,
        boNames: AppState.boList,
        adjacency,
        maxIterations: 400
    });

    result.moves.forEach(move => {
        const feature = AppState.communesData.features.find(f => getCommuneInsee(f.properties || {}) === move.insee);
        if (!feature) return;
        const p = feature.properties || (feature.properties = {});
        p.originalBO = p.originalBO || move.from;
        p.bo = move.to;
        p.proposalMoved = true;
        AppState.moves[move.insee] = move.to;
        AppState.proposalMoves[move.insee] = move.to;
    });

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        const insee = getCommuneInsee(p);
        if (AppState.moves[insee] === p.originalBO) {
            delete AppState.moves[insee];
            p.proposalMoved = false;
        }
    });

    AppState.proposalEnclaves = window.BOPropose.enclaveList(result.assignment, adjacency);
    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    updateStatsPanelAndChart();
    renderCommuneDetail(getSelectedCommuneFeature());

    const summary = document.getElementById("proposalSummary");
    const summaryText = getProposalSummaryHtml(mode, result.metrics, result.moves.length);
    if (summary) summary.textContent = summaryText;

    if (typeof window.BOSpread === "object") window.BOSpread.refresh();
    showSidebarToast(summaryText, 5200);
}

function cancelBOProposals() {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) return;
    let restored = 0;

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        const insee = getCommuneInsee(p);
        if (Object.prototype.hasOwnProperty.call(AppState.proposalMoves, insee)) {
            p.bo = p.originalBO || p.bo;
            p.proposalMoved = false;
            restored += 1;
            delete AppState.moves[insee];
        }
    });

    Object.keys(AppState.proposalMoves).forEach(insee => {
        delete AppState.moves[insee];
    });
    AppState.proposalMoves = {};
    AppState.proposalEnclaves = [];
    const summary = document.getElementById("proposalSummary");
    if (summary) summary.textContent = "";
    saveStateToSession();
    updateMapStyles({ bringSelectedToFront: true });
    updateStatsPanelAndChart();
    renderCommuneDetail(getSelectedCommuneFeature());
    if (typeof window.BOSpread === "object") window.BOSpread.refresh();
    showSidebarToast(restored ? `${restored} proposition(s) annulée(s).` : "Aucune proposition à annuler.");
}

function onCommuneSelected(feature) {
    renderCommuneDetail(feature);
}

function onFiltersUpdated() {
    updateMapStyles({ bringSelectedToFront: true });
    updateStatsPanelAndChart();
}

function applyBOFromPopup(insee) {
    const selectEl = document.getElementById(`popup-bo-${insee}`);
    if (!selectEl) return;
    updateCommuneBO(insee, selectEl.value);
}

function bindSidebarAndImportEvents() {
    const homeBtn = document.getElementById("homeBtn");
    const collapseBtn = document.getElementById("collapseSidebarBtn");
    const openBtn = document.getElementById("openSidebarBtn");
    const sidebar = document.getElementById("sidebar");

    if (homeBtn) {
        homeBtn.addEventListener("click", () => {
            window.location.href = "index.html";
        });
    }

    if (collapseBtn && openBtn && sidebar) {
        collapseBtn.addEventListener("click", () => {
            sidebar.classList.add("is-collapsed");
            openBtn.style.display = "inline-flex";
            setTimeout(() => {
                if (typeof initMap === "function") initMap().invalidateSize();
            }, 260);
        });

        openBtn.addEventListener("click", () => {
            sidebar.classList.remove("is-collapsed");
            openBtn.style.display = "none";
            setTimeout(() => {
                if (typeof initMap === "function") initMap().invalidateSize();
            }, 260);
        });
    }

    const fileBindings = [
        {
            btnId: "importChantierBtn",
            inputId: "chantierFile",
            handler: async file => {
                await handleChantierFileImport(file);
                refreshImportStatusBadges();
                refreshMetricSelect();
                renderChantierLegendFilters();
                updateMapStyles();
                updateStatsPanelAndChart();
                renderCommuneDetail(getSelectedCommuneFeature());
                showSidebarToast("Fichier Chantiers importé avec succès.");
            }
        },
        {
            btnId: "importBOBtn",
            inputId: "boFile",
            handler: async file => {
                await handleBOFileImport(file);
                refreshImportStatusBadges();
                renderBOLegendFilters();
                updateMapStyles();
                updateStatsPanelAndChart();
                renderCommuneDetail(getSelectedCommuneFeature());
                showSidebarToast("Fichier Bases Opérationnelles importé.");
            }
        },
        {
            btnId: "importIncidentBtn",
            inputId: "incidentFile",
            handler: async file => {
                await handleIncidentFileImport(file);
                refreshImportStatusBadges();
                updateMapStyles();
                updateStatsPanelAndChart();
                renderCommuneDetail(getSelectedCommuneFeature());
                showSidebarToast("Fichier Incidents traité et agrégé par commune.");
            }
        },
        {
            btnId: "importGeojsonBtn",
            inputId: "geojsonFile",
            handler: async file => {
                const json = await handleGeoJSONFileImport(file);
                updateDepartmentHeader("imported");
                refreshImportStatusBadges();
                refreshMetricSelect();
                renderChantierLegendFilters();
                renderBOLegendFilters();
                renderGeoJSONOnMap(json, { fitBounds: true });
                if (typeof window.updateIncidentMarkers === "function") {
                    window.updateIncidentMarkers();
                }
                updateStatsPanelAndChart();
                renderCommuneDetail(getSelectedCommuneFeature());
                showSidebarToast("Fichier GeoJSON chargé sur la carte.");
            }
        }
    ];

    fileBindings.forEach(({ btnId, inputId, handler }) => {
        const btn = document.getElementById(btnId);
        const input = document.getElementById(inputId);
        if (!btn || !input) return;

        btn.addEventListener("click", () => input.click());
        input.addEventListener("change", async event => {
            const file = event.target.files && event.target.files[0];
            if (!file) return;
            try {
                await handler(file);
            } catch (err) {
                console.error(err);
                showSidebarToast(err.message || "Erreur lors de l'import.");
            } finally {
                input.value = "";
            }
        });
    });

    const metricSelect = document.getElementById("metricSelect");
    if (metricSelect) {
        metricSelect.addEventListener("change", () => {
            AppState.currentMetric = metricSelect.value || null;
            saveStateToSession();
            updateMapStyles();
            updateStatsPanelAndChart();
            renderCommuneDetail(getSelectedCommuneFeature());
        });
    }

    const searchInput = document.getElementById("communeSearchInput");
    if (searchInput) {
        searchInput.addEventListener("input", () => handleCommuneSearchInput(searchInput.value));
        searchInput.addEventListener("focus", () => handleCommuneSearchInput(searchInput.value));
    }

    document.addEventListener("click", event => {
        const resultsBox = document.getElementById("searchResults");
        const searchInputEl = document.getElementById("communeSearchInput");
        if (!resultsBox || !searchInputEl) return;
        if (!resultsBox.contains(event.target) && event.target !== searchInputEl) {
            resultsBox.classList.remove("is-visible");
        }
    });

    const resetRangesBtn = document.getElementById("resetRangesBtn");
    if (resetRangesBtn) {
        resetRangesBtn.addEventListener("click", () => {
            AppState.visibleRangesChantier = new Set(DEFAULT_RANGES_CHANTIER.map(r => r.key));
            AppState.visibleBOs = new Set(AppState.boList);
            saveStateToSession();
            renderChantierLegendFilters();
            renderBOLegendFilters();
            onFiltersUpdated();
        });
    }

    const exportBOBtn = document.getElementById("exportBOExcelBtn");
    if (exportBOBtn) {
        exportBOBtn.addEventListener("click", () => {
            try {
                exportNewBOsExcel();
                showSidebarToast("Export Excel des nouvelles BO téléchargé.");
            } catch (err) {
                showSidebarToast(err.message || "Export Excel impossible.");
            }
        });
    }

    const resetBoBtn = document.getElementById("resetChangesBtn");
    if (resetBoBtn) {
        resetBoBtn.addEventListener("click", resetBOAssignmentsOnly);
    }

    const exportMovesCsvBtn = document.getElementById("exportMovesCsvBtn");
    if (exportMovesCsvBtn) {
        exportMovesCsvBtn.addEventListener("click", () => {
            try {
                exportMovedCommunesCSV();
                showSidebarToast("Export CSV des bascules téléchargé.");
            } catch (err) {
                showSidebarToast(err.message || "Export CSV impossible.");
            }
        });
    }

    const spreadBOBtn = document.getElementById("spreadBOBtn");
    if (spreadBOBtn) {
        spreadBOBtn.addEventListener("click", () => {
            if (typeof window.BOSpread === "object") {
                window.BOSpread.toggle();
            }
        });
    }

    const proposeBOBtn = document.getElementById("proposeBOBtn");
    if (proposeBOBtn) proposeBOBtn.addEventListener("click", proposeBOAssignments);

    const cancelProposalsBtn = document.getElementById("cancelProposalsBtn");
    if (cancelProposalsBtn) cancelProposalsBtn.addEventListener("click", cancelBOProposals);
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

async function bootstrapCartePage() {
    const depCode = resolveDepartmentCode();
    initMap();
    bindSidebarAndImportEvents();
    renderChantierLegendFilters();
    renderBOLegendFilters();

    try {
        const result = await initDepartmentState(depCode);
        updateDepartmentHeader(result.source);

        if (result.restored && Array.isArray(AppState.incidentData) && typeof window.mergeIncidentsIntoCommunes === "function") {
            window.mergeIncidentsIntoCommunes();
            saveStateToSession();
        }

        renderGeoJSONOnMap(result.data, { fitBounds: true });
        refreshImportStatusBadges();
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

window.updateCommuneBO = updateCommuneBO;
window.resetBOAssignmentsOnly = resetBOAssignmentsOnly;
window.onCommuneSelected = onCommuneSelected;
window.onFiltersUpdated = onFiltersUpdated;
window.applyBOFromPopup = applyBOFromPopup;
window.updateSelectedCommunesBO = updateSelectedCommunesBO;
window.proposeBOAssignments = proposeBOAssignments;
window.cancelBOProposals = cancelBOProposals;

document.addEventListener("DOMContentLoaded", bootstrapCartePage);