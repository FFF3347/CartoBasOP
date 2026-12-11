/* ==========================================================================
   CartoBasOp - Panneau d'analyse (js/analysis-panel.js)
   Onglets « Synthèse » (graphique + tableau par BO) et « Proposer »
   (rééquilibrage proposé, avant/après, liste des bascules annulables).
   Le graphique, les boutons et les listes déroulantes gardent leurs identifiants :
   sidebar.js et main.js continuent de les piloter.
   ========================================================================== */
(function () {
    const STORAGE_KEY = "cartobasop-analysis-panel";
    const TABS = ["synthese", "proposer"];

    let panel = null;
    let openBtn = null;
    let refreshQueued = false;
    let activeTab = "synthese";

    function byId(id) {
        return document.getElementById(id);
    }

    function esc(value) {
        return String(value ?? "").replace(/[&<>"']/g, ch => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        }[ch]));
    }

    function formatNumber(value) {
        const rounded = Math.round(Number(value) || 0);
        return rounded.toLocaleString("fr-FR");
    }

    function formatSigned(value) {
        const rounded = Math.round(Number(value) || 0);
        if (rounded === 0) return "0";
        return (rounded > 0 ? "+" : "−") + Math.abs(rounded).toLocaleString("fr-FR");
    }

    function defaultBO() {
        return typeof DEFAULT_BO === "string" ? DEFAULT_BO : "Hors périmètre BO";
    }

    function getFeatures() {
        return AppState && AppState.communesData && Array.isArray(AppState.communesData.features)
            ? AppState.communesData.features
            : [];
    }

    function boColor(bo) {
        return (AppState.boColors && AppState.boColors[bo]) || "#64748b";
    }

    // Propositions = chantiers uniquement : la base de calcul est toujours la dérive annuelle.
    function currentMode() {
        return "drift";
    }

    function currentWeights(features, mode) {
        if (!window.BOPropose) return new Map();
        return window.BOPropose.calculateWeights(features, mode, AppState.driftColumns);
    }

    function insee(properties) {
        return typeof getCommuneInsee === "function" ? getCommuneInsee(properties) : String(properties.insee || "");
    }

    function isVisible(properties) {
        return typeof window.isCommuneVisible === "function" ? window.isCommuneVisible(properties) : true;
    }

    function sumWeights(entries, weights) {
        // entries : [{ bo, insee }] -> Map(bo -> charge)
        const loads = new Map();
        entries.forEach(entry => {
            loads.set(entry.bo, (loads.get(entry.bo) || 0) + (weights.get(entry.insee) || 0));
        });
        return loads;
    }

    function hasAnyWeight(weights) {
        return Array.from(weights.values()).some(value => value !== 0);
    }

    function modeLabel() {
        const columns = AppState.driftColumns || {};
        return columns.projected && columns.historical
            ? `Dérive chantiers (${columns.projected} − ${columns.historical})`
            : "Dérive chantiers";
    }

    /* ---------------------------------------------------------------------
       Synthèse : tableau par BO
       --------------------------------------------------------------------- */
    function renderSummaryTable() {
        const wrap = byId("boSummaryWrap");
        if (!wrap) return;

        const features = getFeatures();
        if (!features.length) {
            wrap.innerHTML = "";
            return;
        }

        const none = defaultBO();
        const rows = new Map();
        const row = bo => {
            if (!rows.has(bo)) rows.set(bo, { bo, communes: 0, gained: 0, lost: 0, incidents: 0 });
            return rows.get(bo);
        };

        features.forEach(feature => {
            const p = feature.properties || {};
            if (!isVisible(p)) return;

            const bo = p.bo || none;
            const target = row(bo);
            target.communes += 1;
            target.incidents += window.IncidentYears ? window.IncidentYears.countVisible(p.accidents) : 0;

            if (p.originalBO && p.originalBO !== bo) {
                target.gained += 1;
                row(p.originalBO).lost += 1;
            }
        });

        const ordered = Array.from(rows.values()).sort((a, b) => {
            if (a.bo === none) return 1;
            if (b.bo === none) return -1;
            return a.bo.localeCompare(b.bo, "fr");
        });

        const body = ordered.map(entry => {
            const delta = entry.gained - entry.lost;
            const deltaClass = delta > 0 ? "delta-up" : delta < 0 ? "delta-down" : "";
            return `
                <tr>
                    <td><span class="bo-cell"><span class="bo-dot" style="background:${esc(boColor(entry.bo))}"></span>${esc(entry.bo)}</span></td>
                    <td>${formatNumber(entry.communes)}</td>
                    <td class="${deltaClass}">${delta === 0 ? "—" : formatSigned(delta)}</td>
                    <td>${formatNumber(entry.incidents)}</td>
                </tr>`;
        }).join("");

        wrap.innerHTML = `
            <table class="analysis-table">
                <thead>
                    <tr><th scope="col">BO</th><th scope="col">Communes</th><th scope="col" title="Communes gagnées moins communes perdues par rapport à l’affectation d’origine">Écart</th><th scope="col">Incidents</th></tr>
                </thead>
                <tbody>${body}</tbody>
            </table>`;
    }

    /* ---------------------------------------------------------------------
       Proposer : avant / après et liste des bascules
       --------------------------------------------------------------------- */
    function renderProposer() {
        const resultEl = byId("proposalResult");
        const modeLine = byId("proposalModeLine");
        if (!resultEl) return;

        const features = getFeatures();
        const mode = currentMode();
        const weights = currentWeights(features, mode);
        const weighted = hasAnyWeight(weights);
        const none = defaultBO();

        if (modeLine) {
            const columns = AppState.driftColumns || {};
            modeLine.textContent = `Base de calcul : dérive annuelle des chantiers (${columns.projected || "?"} − ${columns.historical || "?"}). L’étude automatique ne porte que sur les chantiers.`;
        }

        if (!features.length) {
            resultEl.innerHTML = "";
            return;
        }

        const moved = features.filter(feature => feature.properties && feature.properties.proposalMoved);

        if (!moved.length) {
            const scope = (AppState.proposalMode === "sameAgencyEnclaves")
                ? "même AI (Agence Interventions), communes enclavées autorisées"
                : (AppState.proposalMode === "sameAgency")
                    ? "même AI (Agence Interventions), communes limitrophes uniquement"
                    : "toute destination, y compris hors AI, enclaves possibles";
            resultEl.innerHTML = weighted
                ? `<p class="analysis-empty">Aucune proposition pour le moment. « Lancer l’étude automatique » cherche des communes à basculer d’une BO à l’autre pour réduire l’écart de charge (${scope}).</p>`
                : `<p class="analysis-empty">Il n’y a pas encore de données pour calculer une proposition. Importez un fichier Chantiers puis vérifiez les colonnes ci-dessus.</p>`;
            return;
        }

        const boNames = (AppState.boList || []).filter(bo => bo !== none);
        const afterEntries = [];
        const beforeEntries = [];
        features.forEach(feature => {
            const p = feature.properties || {};
            const id = insee(p);
            if (!id) return;
            const current = p.bo || none;
            afterEntries.push({ bo: current, insee: id });
            beforeEntries.push({ bo: p.proposalMoved ? (p.originalBO || current) : current, insee: id });
        });

        const after = sumWeights(afterEntries, weights);
        const before = sumWeights(beforeEntries, weights);

        const spread = loads => {
            const values = boNames.map(bo => loads.get(bo) || 0);
            return values.length > 1 ? Math.max(...values) - Math.min(...values) : 0;
        };
        const spreadBefore = spread(before);
        const spreadAfter = spread(after);

        const maxAbs = Math.max(1, ...boNames.map(bo => Math.max(Math.abs(before.get(bo) || 0), Math.abs(after.get(bo) || 0))));
        const bar = value => `${Math.round(Math.abs(value) / maxAbs * 100)}%`;

        const balanceRows = boNames.map(bo => {
            const b = before.get(bo) || 0;
            const a = after.get(bo) || 0;
            return `
                <div class="balance-row">
                    <span class="balance-name"><span class="bo-dot" style="background:${esc(boColor(bo))}"></span><span title="${esc(bo)}">${esc(bo)}</span></span>
                    <span class="balance-track" aria-hidden="true">
                        <span class="balance-before" style="width:${bar(b)}"></span>
                        <span class="balance-after ${a < 0 ? "is-negative" : ""}" style="width:${bar(a)}"></span>
                    </span>
                    <span class="balance-values">${formatNumber(b)} → ${formatNumber(a)}</span>
                </div>`;
        }).join("");

        const moveRows = moved
            .map(feature => {
                const p = feature.properties || {};
                return { feature, p, id: insee(p), weight: weights.get(insee(p)) || 0 };
            })
            .sort((x, y) => Math.abs(y.weight) - Math.abs(x.weight))
            .map(({ p, id, weight }) => {
                const name = typeof getCommuneName === "function" ? getCommuneName(p) : (p.nom || id);
                const from = p.originalBO || none;
                const to = p.bo || none;
                return `
                    <li class="move-item">
                        <button type="button" class="move-name" data-focus="${esc(id)}" title="Voir ${esc(name)} sur la carte">${esc(name)}</button>
                        <span class="move-route">
                            <span class="bo-dot" style="background:${esc(boColor(from))}"></span>${esc(from)}
                            <span aria-hidden="true">→</span>
                            <span class="bo-dot" style="background:${esc(boColor(to))}"></span>${esc(to)}
                        </span>
                        <span class="move-weight" title="Poids de la commune">${formatSigned(weight)}</span>
                        <button type="button" class="move-undo" data-undo="${esc(id)}" title="Annuler cette bascule" aria-label="Annuler la bascule de ${esc(name)}">↺</button>
                    </li>`;
            }).join("");

        // Le rendu remplace toute la liste : on garde la position de défilement et le focus clavier.
        const previousList = resultEl.querySelector(".move-list");
        const previousScroll = previousList ? previousList.scrollTop : 0;
        const hadFocusInList = !!previousList && previousList.contains(document.activeElement);

        resultEl.innerHTML = `
            <div class="proposal-kpis">
                <div class="proposal-kpi">
                    <span class="proposal-kpi-label">Bascules</span>
                    <span class="proposal-kpi-value">${formatNumber(moved.length)}</span>
                </div>
                <div class="proposal-kpi">
                    <span class="proposal-kpi-label">Écart entre BO</span>
                    <span class="proposal-kpi-value">${formatNumber(spreadBefore)} <small>→</small> ${formatNumber(spreadAfter)}</span>
                </div>
            </div>

            <h3 class="analysis-heading">Charge par BO (${esc(modeLabel())})</h3>
            ${balanceRows}
            <div class="balance-legend"><span class="is-before">Avant</span><span class="is-after">Après</span></div>

            <h3 class="analysis-heading">Communes à basculer (${formatNumber(moved.length)})</h3>
            <ul class="move-list" tabindex="0" aria-label="Communes à basculer, liste défilante">${moveRows}</ul>`;

        const list = resultEl.querySelector(".move-list");
        if (list) {
            if (previousScroll) list.scrollTop = previousScroll;
            if (hadFocusInList) list.focus({ preventScroll: true });
        }
    }

    /* ---------------------------------------------------------------------
       Pastille sur le bouton d'ouverture
       --------------------------------------------------------------------- */
    function renderBadge() {
        const badge = byId("analysisBadge");
        if (!badge) return;
        const modified = getFeatures().filter(feature => {
            const p = feature.properties || {};
            return p.originalBO && p.bo && p.bo !== p.originalBO;
        }).length;
        badge.hidden = modified === 0;
        badge.textContent = String(modified);
        badge.title = modified ? `${modified} commune(s) modifiée(s)` : "";
    }

    function refresh() {
        refreshQueued = false;
        if (!panel) return;
        try {
            renderSummaryTable();
            renderProposer();
            renderBadge();
        } catch (error) {
            console.error("Panneau d'analyse : échec de l'affichage", error);
        }
    }

    // Plusieurs mises à jour d'affilée ne déclenchent qu'un seul rendu, une fois l'état à jour.
    function scheduleRefresh() {
        if (refreshQueued) return;
        refreshQueued = true;
        const defer = typeof window.requestAnimationFrame === "function"
            ? window.requestAnimationFrame.bind(window)
            : callback => setTimeout(callback, 16);
        defer(refresh);
    }

    /* ---------------------------------------------------------------------
       Onglets, ouverture et fermeture
       --------------------------------------------------------------------- */
    function setTab(name, { focus = false } = {}) {
        if (!TABS.includes(name)) name = "synthese";
        activeTab = name;

        TABS.forEach(tab => {
            const button = byId(tab === "synthese" ? "analysisTabSynthese" : "analysisTabProposer");
            const pane = byId(tab === "synthese" ? "analysisPaneSynthese" : "analysisPaneProposer");
            const selected = tab === name;
            if (button) {
                button.classList.toggle("is-active", selected);
                button.setAttribute("aria-selected", selected ? "true" : "false");
                button.tabIndex = selected ? 0 : -1;
                if (selected && focus) button.focus();
            }
            if (pane) {
                pane.hidden = !selected;
                pane.classList.toggle("is-active", selected);
            }
        });
        saveState();
    }

    function resizeMapSoon() {
        setTimeout(() => {
            try {
                if (typeof initMap === "function") initMap().invalidateSize();
            } catch (error) {
                /* la carte n'est pas encore prête : rien à redimensionner */
            }
        }, 260);
    }

    function isOpen() {
        return !!panel && !panel.classList.contains("is-collapsed");
    }

    function open(tab) {
        if (!panel) return;
        if (tab) setTab(tab);
        panel.classList.remove("is-collapsed");
        panel.setAttribute("aria-hidden", "false");
        if (openBtn) {
            openBtn.hidden = true;
            openBtn.setAttribute("aria-expanded", "true");
        }
        refresh();
        saveState();
        resizeMapSoon();
    }

    function close({ returnFocus = true } = {}) {
        if (!panel) return;
        panel.classList.add("is-collapsed");
        panel.setAttribute("aria-hidden", "true");
        if (openBtn) {
            openBtn.hidden = false;
            openBtn.setAttribute("aria-expanded", "false");
            if (returnFocus) openBtn.focus();
        }
        saveState();
        resizeMapSoon();
    }

    function toggle(tab) {
        if (isOpen()) close();
        else open(tab);
    }

    function saveState() {
        try {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ open: isOpen(), tab: activeTab }));
        } catch (error) {
            /* stockage indisponible : l'état n'est simplement pas mémorisé */
        }
    }

    function loadState() {
        try {
            const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
            return saved && typeof saved === "object" ? saved : null;
        } catch (error) {
            return null;
        }
    }

    function bindEvents() {
        if (openBtn) openBtn.addEventListener("click", () => open());

        const closeBtn = byId("closeAnalysisBtn");
        if (closeBtn) closeBtn.addEventListener("click", () => close());

        const tabButtons = Array.from(panel.querySelectorAll(".analysis-tab"));
        tabButtons.forEach(button => {
            button.addEventListener("click", () => setTab(button.dataset.tab));
            button.addEventListener("keydown", event => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                event.preventDefault();
                const index = TABS.indexOf(activeTab);
                const step = event.key === "ArrowRight" ? 1 : -1;
                setTab(TABS[(index + step + TABS.length) % TABS.length], { focus: true });
            });
        });

        panel.addEventListener("keydown", event => {
            if (event.key === "Escape" && isOpen()) close();
        });

        // Redimensionnement des colonnes : drag sur le bord droit d'un <th> des tableaux redimensionnables.
        const isResizableTable = table => !!table && table.matches(".analysis-table, #guideView table");
        document.addEventListener("mousedown", event => {
            const th = event.target instanceof Element ? event.target.closest("th") : null;
            if (!th) return;
            const table = th.closest("table");
            if (!isResizableTable(table)) return;
            const rect = th.getBoundingClientRect();
            if (event.clientX < rect.right - 12) return;
            const colIndex = Array.from(th.parentElement.children).indexOf(th);
            const startX = event.clientX;
            const startWidth = th.offsetWidth;
            event.preventDefault();
            document.body.classList.add("col-resizing");

            const onMove = moveEvent => {
                const width = Math.max(48, startWidth + moveEvent.clientX - startX);
                table.style.tableLayout = "fixed";
                th.style.width = `${width}px`;
                table.querySelectorAll("tr").forEach(row => {
                    const cell = row.children[colIndex];
                    if (cell) cell.style.width = `${width}px`;
                });
            };
            const onUp = () => {
                document.removeEventListener("mousemove", onMove);
                document.removeEventListener("mouseup", onUp);
                document.body.classList.remove("col-resizing");
            };
            document.addEventListener("mousemove", onMove);
            document.addEventListener("mouseup", onUp);
        });

        // Double-clic sur le bord droit d'un <th> : r\u00e9initialise les largeurs de colonnes du tableau.
        document.addEventListener("dblclick", event => {
            const th = event.target instanceof Element ? event.target.closest("th") : null;
            if (!th) return;
            const table = th.closest("table");
            if (!isResizableTable(table)) return;
            const rect = th.getBoundingClientRect();
            if (event.clientX < rect.right - 12) return;
            table.style.tableLayout = "";
            table.querySelectorAll("th, td").forEach(cell => {
                cell.style.width = "";
            });
        });

        // Liste des bascules : voir la commune sur la carte, ou annuler sa bascule.
        const resultEl = byId("proposalResult");
        if (resultEl) {
            resultEl.addEventListener("click", event => {
                const target = event.target instanceof Element ? event.target : null;
                if (!target) return;

                const undo = target.closest("[data-undo]");
                if (undo) {
                    if (typeof window.cancelProposalForCommune === "function") {
                        window.cancelProposalForCommune(undo.dataset.undo);
                    }
                    return;
                }

                const focusBtn = target.closest("[data-focus]");
                if (focusBtn && typeof focusCommuneByInsee === "function") {
                    focusCommuneByInsee(focusBtn.dataset.focus);
                }
            });
        }
    }

    function init() {
        panel = byId("analysisPanel");
        openBtn = byId("openAnalysisBtn");
        if (!panel) return;

        bindEvents();

        const saved = loadState();
        setTab(saved && saved.tab ? saved.tab : "synthese");
        // Panneau « Synthèse / Proposer » visible par défaut, sauf préférence de session contraire.
        if (saved ? saved.open : true) open();
        else refresh();
    }

    window.AnalysisPanel = { open, close, toggle, setTab, refresh, scheduleRefresh, isOpen };

    init();
})();