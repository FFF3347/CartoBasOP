/* ==========================================================================
   CartoBasOp - Barre latérale, recherche, filtres & graphiques (js/sidebar.js)
   ========================================================================== */

let sidebarStatsChart = null;
let sidebarStatsChartBefore = null;
let sidebarStatsChartMoves = null;
let sidebarStatsChartDelta = null;
let chartStackedMode = false;

if (typeof Chart !== "undefined" && window.ChartDataLabels) {
    Chart.register(window.ChartDataLabels);
}

function showSidebarToast(message, duration = 3200) {
    const toast = document.getElementById("toastBanner");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");

    clearTimeout(showSidebarToast._timer);
    showSidebarToast._timer = setTimeout(() => {
        toast.classList.remove("is-visible");
    }, duration);
}

function renderChantierLegendFilters() {
    const container = document.getElementById("chantierLegendList");
    if (!container) return;

    container.innerHTML = "";

    DEFAULT_RANGES_CHANTIER.forEach(range => {
        const isChecked = AppState.visibleRangesChantier.has(range.key);
        const label = document.createElement("label");
        label.className = "filter-item";

        label.innerHTML = `
            <span class="filter-item-left">
                <input type="checkbox" class="chantier-range-cb" data-range="${range.key}" ${isChecked ? "checked" : ""}>
                <span class="color-swatch" style="background:${range.color};"></span>
                <span>${range.label}</span>
            </span>
        `;

        const checkbox = label.querySelector("input");
        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                AppState.visibleRangesChantier.add(range.key);
            } else {
                AppState.visibleRangesChantier.delete(range.key);
            }
            saveStateToSession();
            if (typeof window.onFiltersUpdated === "function") {
                window.onFiltersUpdated();
            }
        });

        container.appendChild(label);
    });

    renderChantierTypeFilters();
}

// Filtre par type de chantier (colonne « Type » facultative du fichier chantiers) :
// une case par type, avec le nombre de communes concernées. Le décochage re-agrège
// les métriques des communes (carte, stats, « Proposer », PDF suivent le filtre).
function renderChantierTypeFilters() {
    const container = document.getElementById("chantierTypeList");
    const row = document.getElementById("chantierTypeRow");
    if (!container) return;

    const types = Array.isArray(AppState.chantierTypes) ? AppState.chantierTypes : [];
    if (row) row.style.display = types.length ? "" : "none";
    container.innerHTML = "";
    if (!types.length) return;

    const counts = {};
    if (AppState.communesData && Array.isArray(AppState.communesData.features)) {
        AppState.communesData.features.forEach(f => {
            ((f.properties && f.properties.typesChantier) || []).forEach(t => { counts[t] = (counts[t] || 0) + 1; });
        });
    }

    types.forEach(type => {
        const isChecked = isChantierTypeVisible(type);
        const label = document.createElement("label");
        label.className = "filter-item";
        label.innerHTML = `
            <span class="filter-item-left">
                <input type="checkbox" class="chantier-type-cb" data-type="${String(type).replace(/"/g, "&quot;")}" ${isChecked ? "checked" : ""}>
                <span>${type}</span>
            </span>
            <span class="filter-item-count" title="Communes concernées">${counts[type] || 0}</span>
        `;
        const checkbox = label.querySelector("input");
        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                AppState.visibleChantierTypes.add(type);
            } else {
                AppState.visibleChantierTypes.delete(type);
                // On interdit de tout décocher : liste vide = tous les types visibles.
                if (AppState.visibleChantierTypes.size === 0) AppState.visibleChantierTypes.add(type);
            }
            if (typeof mergeChantiersIntoCommunes === "function") mergeChantiersIntoCommunes();
            saveStateToSession();
            renderChantierLegendFilters();
            if (typeof window.onFiltersUpdated === "function") window.onFiltersUpdated();
            if (typeof updateStatsPanelAndChart === "function") updateStatsPanelAndChart();
            if (typeof renderCommuneDetail === "function" && typeof getSelectedCommuneFeature === "function") {
                renderCommuneDetail(getSelectedCommuneFeature());
            }
        });
        container.appendChild(label);
    });
}

// Sélecteur d'affichage des incidents : Rien / une année / Tout cumulé, et légende des couleurs par année.
function renderIncidentDisplay() {
    const group = document.getElementById("incidentDisplayGroup");
    const legend = document.getElementById("incidentYearList");
    if (!group || !window.IncidentYears) return;

    const IY = window.IncidentYears;
    const years = IY.getYears();

    if (!years.length) {
        group.innerHTML = `
            <span class="helper-text" style="margin:0;">
                Importez un fichier Incidents pour choisir l’affichage.
            </span>
        `;
        if (legend) legend.innerHTML = "";
        return;
    }

    const mode = IY.getMode();
    const options = [
        { value: IY.MODE_NONE, label: "Rien", title: "Ne pas afficher les incidents" },
        ...years.slice().sort((a, b) => Number(a) - Number(b)).map(year => ({
            value: year, label: year, title: `Afficher que ${year}`
        })),
        { value: IY.MODE_ALL, label: "Tout cumulé", title: "Afficher toutes les années, une couleur par année" }
    ];

    group.innerHTML = "";
    options.forEach(option => {
        const label = document.createElement("label");
        label.className = "segment";
        label.title = option.title;
        label.innerHTML = `
            <input type="radio" name="incidentDisplay" value="${option.value}" ${option.value === mode ? "checked" : ""}>
            <span>${option.label}</span>
        `;
        label.querySelector("input").addEventListener("change", event => {
            IY.setMode(event.target.value);
            onIncidentDisplayChanged();
        });
        group.appendChild(label);
    });

    if (!legend) return;
    const colors = IY.getColorMap();
    const counts = IY.getYearCounts();
    legend.innerHTML = "";
    years.forEach(year => {
        const row = document.createElement("div");
        row.className = "filter-item incident-year-row" + (IY.isVisible(year) ? "" : " is-dimmed");
        row.innerHTML = `
            <span class="filter-item-left">
                <span class="color-swatch is-circle" style="background:${colors[year]};"></span>
                <span>${year}</span>
            </span>
            <span class="filter-item-count" title="Incidents rattachés à une commune">${counts[year] || 0}</span>
        `;
        legend.appendChild(row);
    });
}

function onIncidentDisplayChanged() {
    saveStateToSession();
    renderIncidentDisplay();
    const group = document.getElementById("incidentDisplayGroup");
    const checked = group ? group.querySelector("input:checked") : null;
    if (checked) checked.focus({ preventScroll: true });

    if (typeof updateMapStyles === "function") updateMapStyles({ refreshIncidents: true });
    updateStatsPanelAndChart();
    if (typeof renderCommuneDetail === "function" && typeof getSelectedCommuneFeature === "function") {
        renderCommuneDetail(getSelectedCommuneFeature());
    }
}

function renderBOLegendFilters() {
    renderIncidentDisplay();
    const container = document.getElementById("boLegendList");
    if (!container) return;

    if (!AppState.boData && (!AppState.boList || AppState.boList.length <= 1)) {
        container.innerHTML = `
            <span class="helper-text" style="margin:0;">
                Importez un fichier Bases Op. pour filtrer par BO.
            </span>
        `;
        return;
    }

    container.innerHTML = "";

    AppState.boList.forEach(bo => {
        const isChecked = AppState.visibleBOs.has(bo);
        const color = (AppState.boColors && AppState.boColors[bo]) || "#64748b";

        const label = document.createElement("label");
        label.className = "filter-item";

                label.innerHTML = `
            <span class="filter-item-left">
                <input type="checkbox" class="bo-filter-cb" data-bo="${escapeHtml(bo)}" ${isChecked ? "checked" : ""}>
                <span class="color-swatch is-circle" style="background:${color};"></span>
                <span>${escapeHtml(bo)}</span>
            </span>
        `;

        const checkbox = label.querySelector("input");
        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                AppState.visibleBOs.add(bo);
            } else {
                AppState.visibleBOs.delete(bo);
            }
            saveStateToSession();
            if (typeof window.onFiltersUpdated === "function") {
                window.onFiltersUpdated();
            }
        });

        container.appendChild(label);
    });
}

function renderCommuneDetail(feature) {
    const box = document.getElementById("communeDetailBox");
    if (!box) return;

    if (!feature || !feature.properties) {
        box.innerHTML = `
            <span class="helper-text" style="margin:0;">
                Aucune commune sélectionnée. Cliquez sur un territoire sur la carte ou lancez une recherche.
            </span>
        `;
        return;
    }

    const p = feature.properties;
        const insee = getCommuneInsee(p);
    const nom = getCommuneName(p);
    const currentBO = p.bo || DEFAULT_BO;
    const isModified = p.originalBO && currentBO !== p.originalBO;

    let metricsLines = "";
    if (AppState.chantierData && AppState.chantierData.length > 0) {
        const cols = Object.keys(AppState.chantierData[0]).filter(
            col => !["INSEE", "Commune", "Code Commune", "Code INSEE"].includes(col)
        );
        metricsLines = cols
            .map(col => {
                const raw = p[col];
                const val = (raw !== undefined && raw !== null && raw !== "" && !Number.isNaN(Number(raw)))
                    ? Math.round(Number(raw))
                    : "—";
                const activeStyle = col === AppState.currentMetric ? ' style="color:var(--accent-primary);font-weight:600;"' : "";
                return `<div${activeStyle}>${escapeHtml(col)} : <b>${escapeHtml(val)}</b></div>`;
            })
            .join("");
    }

    const accidents = window.IncidentYears ? window.IncidentYears.visibleAccidents(p.accidents) : (p.accidents || {});
    const years = Object.keys(accidents).sort();
    const totalInc = years.reduce((sum, y) => sum + Number(accidents[y] || 0), 0);
    const incDetail = years.length > 0
        ? years.map(y => `${escapeHtml(y)} (${Number(accidents[y]) || 0})`).join(", ")
        : "Aucun";

    const boOptions = AppState.boList
        .map(bo => `<option value="${escapeHtml(bo)}" ${bo === currentBO ? "selected" : ""}>${escapeHtml(bo)}</option>`)
        .join("");

    const selectedCount = Array.isArray(AppState.selectedInsees)
        ? AppState.selectedInsees.length
        : 0;

    let selectedCommunesHtml = "";

    if (selectedCount > 1 && AppState.communesData && Array.isArray(AppState.communesData.features)) {
        const selectedFeatures = AppState.communesData.features.filter(feature => {
            const selectedInsee = getCommuneInsee(feature.properties || {});
            return AppState.selectedInsees.includes(selectedInsee);
        });

        selectedCommunesHtml = `
            <div style="margin-top:10px;padding:8px;border:1px solid var(--border-subtle);border-radius:8px;">
                <div style="font-size:11px;font-weight:700;color:var(--accent-primary);margin-bottom:6px;">
                    Communes sélectionnées
                </div>
                <div style="max-height:150px;overflow:auto;display:flex;flex-direction:column;gap:4px;">
                    ${selectedFeatures.map(selectedFeature => {
                        const selectedProps = selectedFeature.properties || {};
                        const selectedInsee = getCommuneInsee(selectedProps);
                        const selectedName = getCommuneName(selectedProps);
                        return `
                            <button type="button" data-remove-insee="${escapeHtml(selectedInsee)}" style="text-align:left;padding:5px 7px;border:1px solid var(--border-subtle);border-radius:6px;background:var(--bg-tertiary);color:var(--text-primary);cursor:pointer;">
                                ${escapeHtml(selectedName)} <span style="color:var(--text-muted);">(${escapeHtml(selectedInsee)})</span>
                            </button>
                        `;
                    }).join("")}
                </div>
            </div>
        `;
    }

    box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;">
            <div>
                <div style="font-size:14px;font-weight:700;color:var(--text-primary);">${escapeHtml(nom)}</div>
                <div style="font-size:11px;color:var(--text-muted);">Code INSEE : ${escapeHtml(insee) || "—"}</div>
            </div>
            ${isModified ? `<span class="badge" style="color:#fbbf24;border-color:rgba(245,158,11,0.4);">Modifiée</span>` : ""}
        </div>

        <div class="commune-meta">
            <span class="badge">BO : ${escapeHtml(currentBO)}</span>
            <span class="badge">Incidents : ${totalInc}</span>
        </div>

        ${metricsLines ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:3px;">${metricsLines}</div>` : ""}

        <div style="margin-top:6px;font-size:11px;color:var(--text-secondary);">
            Détail incidents : ${incDetail}
        </div>

        ${p.proposalMoved ? `
        <div style="margin-top:8px;padding:6px 8px;border:1px solid var(--border-subtle);border-radius:6px;font-size:11px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span>✨ Bascule proposée : <b>${escapeHtml(p.originalBO)}</b> → <b>${escapeHtml(currentBO)}</b></span>
            <button type="button" id="undoProposalBtn" title="Annuler cette bascule proposée">↺ Annuler</button>
        </div>` : ""}

        <div class="commune-bo-editor">
            <label for="sidebarBoSelect" style="font-size:11px;font-weight:600;color:var(--text-secondary);">
                Réaffecter la Base Opérationnelle :
            </label>
            <div class="commune-bo-editor-row">
                <select id="sidebarBoSelect">${boOptions}</select>
                <button type="button" class="btn-primary" id="applySidebarBoBtn">Appliquer</button>
            </div>
        </div>
    `;

    const undoProposalBtn = document.getElementById("undoProposalBtn");
    if (undoProposalBtn) {
        undoProposalBtn.addEventListener("click", () => {
            if (typeof window.cancelProposalForCommune === "function") window.cancelProposalForCommune(insee);
        });
    }

    const applyBtn = document.getElementById("applySidebarBoBtn");
    if (applyBtn) {
        applyBtn.addEventListener("click", () => {
            const selectEl = document.getElementById("sidebarBoSelect");
            if (!selectEl) return;

            const selectedCount = Array.isArray(AppState.selectedInsees)
                ? AppState.selectedInsees.length
                : 0;

            if (selectedCount > 1 && typeof window.updateSelectedCommunesBO === "function") {
                window.updateSelectedCommunesBO(selectEl.value);
            } else if (typeof window.updateCommuneBO === "function") {
                window.updateCommuneBO(insee, selectEl.value);
            }
        });
    }

    box.querySelectorAll("[data-remove-insee]").forEach(button => {
        button.addEventListener("click", () => {
            const removeInsee = button.dataset.removeInsee;
            AppState.selectedInsees = AppState.selectedInsees.filter(value => value !== removeInsee);

            if (AppState.selectedInsees.length === 1) {
                AppState.selectedInsee = AppState.selectedInsees[0];
                const remainingFeature = AppState.communesData.features.find(feature =>
                    getCommuneInsee(feature.properties || {}) === AppState.selectedInsee
                );
                saveStateToSession();
                updateMapStyles({ bringSelectedToFront: true });
                renderCommuneDetail(remainingFeature || null);
            } else if (AppState.selectedInsees.length === 0) {
                AppState.selectedInsee = null;
                saveStateToSession();
                updateMapStyles();
                renderCommuneDetail(null);
            } else {
                saveStateToSession();
                updateMapStyles({ bringSelectedToFront: true });
                renderCommuneDetail(feature);
            }
        });
    });
}

function handleCommuneSearchInput(query) {
    const resultsBox = document.getElementById("searchResults");
    if (!resultsBox) return;

    const cleanQuery = String(query || "").trim().toLowerCase();
    if (!cleanQuery || !AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        resultsBox.innerHTML = "";
        resultsBox.classList.remove("is-visible");
        return;
    }

    const matches = AppState.communesData.features
        .filter(f => {
            const p = f.properties || {};
            const nom = getCommuneName(p).toLowerCase();
            const insee = getCommuneInsee(p).toLowerCase();
            return nom.includes(cleanQuery) || insee.includes(cleanQuery);
        })
        .slice(0, 12);

    if (matches.length === 0) {
        resultsBox.innerHTML = `<div class="search-result-item" style="color:var(--text-muted);">Aucune commune trouvée</div>`;
        resultsBox.classList.add("is-visible");
        return;
    }

    resultsBox.innerHTML = "";
    matches.forEach(feature => {
        const p = feature.properties || {};
        const nom = getCommuneName(p);
        const insee = getCommuneInsee(p);
        const bo = p.bo || DEFAULT_BO;

        const item = document.createElement("div");
        item.className = "search-result-item";
                item.innerHTML = `
            <span><b>${escapeHtml(nom)}</b> <span style="color:var(--text-muted);">(${escapeHtml(insee)})</span></span>
            <span style="color:var(--accent-primary);font-size:11px;">${escapeHtml(bo)}</span>
        `;
        item.addEventListener("click", () => {
            resultsBox.classList.remove("is-visible");
            const searchInput = document.getElementById("communeSearchInput");
            if (searchInput) searchInput.value = `${nom} (${insee})`;

            if (typeof window.focusCommuneByInsee === "function") {
                window.focusCommuneByInsee(insee, { openPopup: true });
            }
        });
        resultsBox.appendChild(item);
    });

    resultsBox.classList.add("is-visible");
}

function updateStatsPanelAndChart() {
    // Le panneau d'analyse (tableau par BO, résultat de « Proposer ») se met à jour avec le graphique.
    if (window.AnalysisPanel) window.AnalysisPanel.scheduleRefresh();

    const summaryEl = document.getElementById("statsSummary");
    const canvas = document.getElementById("statsChart");
    if (!canvas || typeof Chart === "undefined") return;

    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        if (summaryEl) summaryEl.innerHTML = "";
        return;
    }

    const visibleFeatures = AppState.communesData.features.filter(f =>
        typeof window.isCommuneVisible === "function" ? window.isCommuneVisible(f.properties || {}) : true
    );

    // Cumul de toutes les années, même si le filtre d'affichage des incidents est « Rien ».
    const totalIncidentsVisible = visibleFeatures.reduce((sum, f) => {
        const acc = (f.properties && f.properties.accidents) || {};
        return sum + window.IncidentYears.countAll(acc);
    }, 0);

    const activeMetric = AppState.currentMetric;
    const totalActiveMetric = activeMetric
        ? visibleFeatures.reduce((sum, f) => {
            const val = f.properties ? f.properties[activeMetric] : 0;
            const num = Number(val);
            return sum + (Number.isFinite(num) ? num : 0);
        }, 0)
        : null;

    const modifiedCount = AppState.communesData.features.filter(f => {
            const p = f.properties || {};
            return p.originalBO && p.bo && p.bo !== p.originalBO;
        }).length;

    if (summaryEl) {
        summaryEl.innerHTML = `
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-top:6px;">
                <div class="badge">Communes visibles : ${visibleFeatures.length}</div>
                <div class="badge" title="Cumul de toutes les années importées, indépendamment du filtre d'affichage">Incidents (cumul) : ${totalIncidentsVisible}</div>
                <div class="badge">${activeMetric ? `${activeMetric} : ${Math.round(totalActiveMetric)}` : "Indicateur : —"}</div>
                <div class="badge">Communes modifiées : ${modifiedCount}</div>
                ${window.Vallees && typeof window.Vallees.countInterValleyMoves === "function" && Object.keys(AppState.proposalMoves || {}).length ? `<div class="badge" title="Bascules inter-vallées (franchissement de col) : pénalité +${window.Vallees.colPenaltyMin()} min en estimation">Inter-vallées : ${window.Vallees.countInterValleyMoves(AppState.proposalMoves, AppState.communesData, AppState.boData)}/${Object.keys(AppState.proposalMoves).length}</div>` : ""}
            </div>
        `;
    }

    // Les moyennes de chantiers ne sont pas affichées par défaut dans les graphiques.
    const metricCols = (typeof window.getChantierMetricColumns === "function"
        ? window.getChantierMetricColumns()
        : []).filter(col => !(typeof window.isMoyenneColumn === "function" && window.isMoyenneColumn(col)));

    if (!AppState.chantierData || metricCols.length === 0) {
        if (sidebarStatsChart) {
            sidebarStatsChart.destroy();
            sidebarStatsChart = null;
        }
        if (sidebarStatsChartBefore) {
            sidebarStatsChartBefore.destroy();
            sidebarStatsChartBefore = null;
        }
        if (sidebarStatsChartMoves) {
            sidebarStatsChartMoves.destroy();
            sidebarStatsChartMoves = null;
        }
        if (sidebarStatsChartDelta) {
            sidebarStatsChartDelta.destroy();
            sidebarStatsChartDelta = null;
        }
        return;
    }

    // Deux histogrammes : état initial (BO d'origine) et état modifié (BO courante).
    const statsByKey = { before: {}, after: {} };
    visibleFeatures.forEach(feature => {
        const p = feature.properties || {};
        ["before", "after"].forEach(mode => {
            const bo = mode === "before"
                ? (p.originalBO || p.bo || DEFAULT_BO)
                : (p.bo || DEFAULT_BO);
            const stats = statsByKey[mode];
            if (!stats[bo]) {
                stats[bo] = {};
                metricCols.forEach(col => { stats[bo][col] = 0; });
            }
            metricCols.forEach(col => {
                const num = Number(p[col]);
                if (Number.isFinite(num)) {
                    stats[bo][col] += num;
                }
            });
        });
    });

    // commonMax : échelle verticale commune (état initial / état modifié comparables, aussi dans le PDF).
    const buildBarChart = (targetCanvas, stats, commonMax) => {
        if (!targetCanvas || typeof Chart === "undefined") return null;
        const labels = Object.keys(stats);
        const datasets = metricCols.map((col, idx) => ({
            label: col,
            data: labels.map(bo => Math.round(stats[bo][col] || 0)),
            backgroundColor: BO_PALETTE[idx % BO_PALETTE.length],
            borderRadius: 4
        }));
        const availableWidth = targetCanvas.parentElement ? targetCanvas.parentElement.clientWidth : 0;
        // Haute résolution via devicePixelRatio (le backing store est x3, la mise en page reste en taille CSS).
        const CHART_H = 260;
        const cssW = Math.max(labels.length * 72, 240, availableWidth - 8);
        targetCanvas.width = Math.round(cssW);
        targetCanvas.height = CHART_H;
        targetCanvas.style.width = `${cssW}px`;
        targetCanvas.style.height = `${CHART_H}px`;
        return new Chart(targetCanvas.getContext("2d"), {
            type: "bar",
            data: { labels, datasets },
            options: {
                responsive: false,
                maintainAspectRatio: false,
                devicePixelRatio: 3,
                plugins: {
                    title: {
                        display: true,
                        text: "Nombre de chantiers par BO",
                        color: "#e2e8f0",
                        font: { size: 13, weight: "600" }
                    },
                    legend: {
                        position: "top",
                        labels: {
                            color: "#e2e8f0",
                            boxWidth: 14,
                            font: { size: 12 }
                        }
                    },
                    datalabels: {
                        anchor: "end",
                        align: "top",
                        color: "#f1f5f9",
                        font: { size: 10 },
                        formatter: value => value
                    }
                },
                scales: {
                    x: {
                        stacked: chartStackedMode,
                        ticks: { color: "#cbd5e1", font: { size: 11 } },
                        grid: { color: "rgba(148, 163, 184, 0.12)" }
                    },
                    y: {
                        stacked: chartStackedMode,
                        beginAtZero: true,
                        ...(commonMax > 0 ? { max: commonMax } : {}),
                        ticks: { color: "#cbd5e1", font: { size: 11 }, precision: 0 },
                        grid: { color: "rgba(148, 163, 184, 0.12)" }
                    }
                }
            }
        });
    };

    if (sidebarStatsChart) {
        sidebarStatsChart.destroy();
        sidebarStatsChart = null;
    }
    if (sidebarStatsChartBefore) {
        sidebarStatsChartBefore.destroy();
        sidebarStatsChartBefore = null;
    }

    // Échelle verticale commune aux deux histogrammes (max commun, pour comparaison et export PDF).
    const allChartValues = [];
    ["before", "after"].forEach(mode => {
        Object.values(statsByKey[mode]).forEach(byCol => {
            Object.values(byCol).forEach(v => allChartValues.push(v));
        });
    });
    const commonMax = allChartValues.length ? Math.ceil(Math.max(...allChartValues) * 1.05) : 0;

    const canvasBefore = document.getElementById("statsChartBefore");
    sidebarStatsChartBefore = buildBarChart(canvasBefore, statsByKey.before, commonMax);
    sidebarStatsChart = buildBarChart(canvas, statsByKey.after, commonMax);

    // Histogramme des flux : variation par BO (après − avant) pour l'année affichée,
    // en barres divergentes (vert = hausse, rouge = baisse), échelle symétrique autour de 0.
    if (sidebarStatsChartDelta) {
        sidebarStatsChartDelta.destroy();
        sidebarStatsChartDelta = null;
    }
    const canvasDelta = document.getElementById("statsChartDelta");
    if (canvasDelta && typeof Chart !== "undefined" && activeMetric) {
        const boSet = new Set([...Object.keys(statsByKey.before), ...Object.keys(statsByKey.after)]);
        const deltaLabels = Array.from(boSet).sort((a, b) => a.localeCompare(b, "fr"));
        const deltas = deltaLabels.map(bo => Math.round(
            ((statsByKey.after[bo] && statsByKey.after[bo][activeMetric]) || 0)
            - ((statsByKey.before[bo] && statsByKey.before[bo][activeMetric]) || 0)
        ));
        const maxAbs = Math.max(1, ...deltas.map(d => Math.abs(d))) * 1.05;
        const deltaCssW = Math.max(deltaLabels.length * 60, 240, (canvasDelta.parentElement ? canvasDelta.parentElement.clientWidth : 0) - 8);
        canvasDelta.width = Math.round(deltaCssW);
        canvasDelta.height = 260;
        canvasDelta.style.width = `${deltaCssW}px`;
        canvasDelta.style.height = "260px";
        sidebarStatsChartDelta = new Chart(canvasDelta.getContext("2d"), {
            type: "bar",
            data: {
                labels: deltaLabels,
                datasets: [{
                    label: `Variation chantiers ${activeMetric} (après − avant)`,
                    data: deltas,
                    backgroundColor: deltas.map(d => (d >= 0 ? "#22c55e" : "#ef4444")),
                    borderRadius: 4
                }]
            },
            options: {
                responsive: false,
                maintainAspectRatio: false,
                devicePixelRatio: 3,
                plugins: {
                    title: {
                        display: true,
                        text: `Variation du nombre de chantiers par BO (${activeMetric}) — après − avant`,
                        color: "#e2e8f0",
                        font: { size: 13, weight: "600" }
                    },
                    legend: { display: false },
                    datalabels: {
                        anchor: "end",
                        align: d => (d >= 0 ? "top" : "bottom"),
                        color: "#f1f5f9",
                        font: { size: 10 },
                        formatter: v => (v > 0 ? `+${v}` : String(v))
                    }
                },
                scales: {
                    x: { ticks: { color: "#cbd5e1", font: { size: 11 } }, grid: { color: "rgba(148,163,184,0.12)" } },
                    y: {
                        min: -maxAbs,
                        max: maxAbs,
                        ticks: { color: "#cbd5e1", font: { size: 11 }, precision: 0 },
                        grid: { color: "rgba(148,163,184,0.12)" }
                    }
                }
            }
        });
    }

    // Histogramme des communes basculées, par BO de destination.
    if (sidebarStatsChartMoves) {
        sidebarStatsChartMoves.destroy();
        sidebarStatsChartMoves = null;
    }
    const canvasMoves = document.getElementById("statsChartMoves");
    if (canvasMoves && typeof Chart !== "undefined") {
        const movesByBO = {};
        visibleFeatures.forEach(feature => {
            const p = feature.properties || {};
            if (p.originalBO && p.bo && p.bo !== p.originalBO) {
                movesByBO[p.bo] = (movesByBO[p.bo] || 0) + 1;
            }
        });
        const moveLabels = Object.keys(movesByBO).sort((a, b) => a.localeCompare(b, "fr"));
        if (moveLabels.length) {
            const availableWidth = canvasMoves.parentElement ? canvasMoves.parentElement.clientWidth : 0;
            canvasMoves.width = Math.max(moveLabels.length * 60, 240, availableWidth - 8);
            canvasMoves.height = 240;
            sidebarStatsChartMoves = new Chart(canvasMoves.getContext("2d"), {
                type: "bar",
                data: {
                    labels: moveLabels,
                    datasets: [{
                        label: "Communes basculées",
                        data: moveLabels.map(bo => movesByBO[bo]),
                        backgroundColor: moveLabels.map(bo => (AppState.boColors && AppState.boColors[bo]) || "#38bdf8"),
                        borderRadius: 4
                    }]
                },
                options: {
                    responsive: false,
                    maintainAspectRatio: false,
                    devicePixelRatio: 3,
                    plugins: {
                        legend: { display: false },
                        datalabels: {
                            anchor: "end",
                            align: "top",
                            color: "#f1f5f9",
                            font: { size: 10 },
                            formatter: value => value
                        }
                    },
                    scales: {
                        x: { ticks: { color: "#cbd5e1", font: { size: 11 } }, grid: { color: "rgba(148,163,184,0.12)" } },
                        y: { beginAtZero: true, ticks: { color: "#cbd5e1", font: { size: 11 }, precision: 0 }, grid: { color: "rgba(148,163,184,0.12)" } }
                    }
                }
            });
        }
    }
}

function renderSelectedCommunesList() {
        const box = document.getElementById("selectedCommunesBox");
    if (!box) return;

    const selectedInsees = Array.isArray(AppState.selectedInsees)
        ? AppState.selectedInsees
        : [];

    if (selectedInsees.length === 0) {
        box.style.display = "none";
        box.innerHTML = "";
        return;
    }

    const selectedFeatures = (AppState.communesData?.features || []).filter(feature =>
        selectedInsees.includes(getCommuneInsee(feature.properties || {}))
    );

    box.style.display = "block";
    box.innerHTML = `
        <div style="font-size:11px;font-weight:700;color:var(--accent-primary);margin-bottom:6px;">
            Communes sélectionnées (${selectedFeatures.length})
        </div>
        <div style="max-height:150px;overflow:auto;display:flex;flex-direction:column;gap:4px;">
            ${selectedFeatures.map(selectedFeature => {
                const p = selectedFeature.properties || {};
                const insee = getCommuneInsee(p);
                const name = getCommuneName(p);
                return `
                    <button type="button" data-remove-selected-insee="${escapeHtml(insee)}" style="text-align:left;padding:5px 7px;border:1px solid var(--border-subtle);border-radius:6px;background:var(--bg-tertiary);color:var(--text-primary);cursor:pointer;">
                        ${escapeHtml(name)} <span style="color:var(--text-muted);">(${escapeHtml(insee)})</span>
                    </button>
                `;
            }).join("")}
        </div>
    `;

    box.querySelectorAll("[data-remove-selected-insee]").forEach(button => {
        button.addEventListener("click", () => {
            const removeInsee = button.dataset.removeSelectedInsee;
            AppState.selectedInsees = AppState.selectedInsees.filter(value => value !== removeInsee);

            if (AppState.selectedInsees.length === 1) {
                AppState.selectedInsee = AppState.selectedInsees[0];
            } else if (AppState.selectedInsees.length === 0) {
                AppState.selectedInsee = null;
            } else {
                AppState.selectedInsee = AppState.selectedInsees[AppState.selectedInsees.length - 1];
            }

            saveStateToSession();
            updateMapStyles({ bringSelectedToFront: true });

            const selectedFeature = (AppState.communesData?.features || []).find(feature =>
                getCommuneInsee(feature.properties || {}) === AppState.selectedInSee
            );
            renderSelectedCommunesList();
            renderCommuneDetail(selectedFeature || null);
        });
    });
}

window.showSidebarToast = showSidebarToast;
window.renderChantierLegendFilters = renderChantierLegendFilters;
window.renderBOLegendFilters = renderBOLegendFilters;
window.renderIncidentDisplay = renderIncidentDisplay;
window.renderCommuneDetail = renderCommuneDetail;
window.handleCommuneSearchInput = handleCommuneSearchInput;
window.updateStatsPanelAndChart = updateStatsPanelAndChart;
window.renderSelectedCommunesList = renderSelectedCommunesList;