/* ==========================================================================
   CartoBasOp - Logique page d'accueil & pop-up missions (js/home.js)
   ========================================================================== */

const DEPARTMENTS_CONFIG = [
    { code: "40", name: "Landes", communes: 327 },
    { code: "64", name: "Pyrénées-Atlantiques", communes: 545 },
    { code: "65", name: "Hautes-Pyrénées", communes: 469 }
];

function openMissionsModal() {
    const modal = document.getElementById("missionsModal");
    if (!modal) return;
    modal.classList.add("is-open");
}

function closeMissionsModal() {
    const modal = document.getElementById("missionsModal");
    if (!modal) return;
    modal.classList.remove("is-open");
}

function selectDepartmentAndNavigate(depCode) {
    const normalizedCode = String(depCode).trim();
    if (!normalizedCode) return;

    try {
        sessionStorage.setItem("selectedDeptCode", normalizedCode);
    } catch (err) {
        console.warn("Impossible d'enregistrer selectedDeptCode dans sessionStorage :", err);
    }

    // Build mono-fichier (SPA) : on affiche la vue carte dans la même page.
    if (window.__cartoSPA && typeof window.showCarteView === "function") {
        // Synchronise l'URL : sinon l'ancien ?dep=... masquerait la nouvelle sélection.
        try {
            history.replaceState(null, "", `?dep=${encodeURIComponent(normalizedCode)}`);
        } catch (err) { /* navigation sans history : on garde sessionStorage */ }
        window.showCarteView();
        return;
    }

    window.location.href = `carte.html?dep=${encodeURIComponent(normalizedCode)}`;
}

function renderDepartmentCards() {
    const grid = document.getElementById("departmentGrid");
    if (!grid) return;

    grid.innerHTML = "";

    DEPARTMENTS_CONFIG.forEach(dep => {
        const card = document.createElement("div");
        card.className = "department-card";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-label", `Ouvrir la carte du département ${dep.code} - ${dep.name}`);

        card.innerHTML = `
            <div class="dep-number">${dep.code}</div>
            <div class="dep-name">${dep.name}</div>
            <div class="dep-count">${dep.communes} communes</div>
        `;

        card.addEventListener("click", () => selectDepartmentAndNavigate(dep.code));
        card.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectDepartmentAndNavigate(dep.code);
            }
        });

        grid.appendChild(card);
    });
}

// Charge une sélection libre de départements (séparés par virgules), y compris hors 40/64/65.
function loadCustomDepartments() {
    const input = document.getElementById("otherDeptsInput");
    const errorEl = document.getElementById("otherDeptsError");
    if (!input) return;

    const raw = input.value;
    const entered = raw.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
    const codes = (typeof splitDeptCodes === "function" ? splitDeptCodes(raw) : [])
        .map(c => c.toUpperCase());
    const ignored = entered.filter(c => !codes.includes(c.toUpperCase()));

    if (!codes.length) {
        if (errorEl) errorEl.textContent = "Aucun code département valide (2 chiffres, ex. 40, 64, 31 ; 2A/2B acceptés).";
        return;
    }
    if (errorEl) {
        errorEl.textContent = ignored.length
            ? `Codes ignorés (format invalide) : ${ignored.join(", ")}.`
            : "";
    }

    selectDepartmentAndNavigate(codes.join(","));
}

function fillChangelogContent() {
    const el = document.getElementById("changelogContent");
    if (!el) return;
    if (window.__CHANGELOG_HTML__) {
        el.innerHTML = window.__CHANGELOG_HTML__;
        return;
    }
    // Version multi-fichiers (développement) : le changelog n'est pas embarqué -> lien vers le fichier.
    el.innerHTML = '<p>Historique des versions : <a href="docs/CHANGELOG.md" target="_blank" rel="noopener">docs/CHANGELOG.md</a> (dans le fichier autonome, le changelog est embarqué et affiché ici).</p>';
}

function openChangelogModal() {
    fillChangelogContent();
    const modal = document.getElementById("changelogModal");
    if (modal) modal.classList.add("is-open");
}

function closeChangelogModal() {
    const modal = document.getElementById("changelogModal");
    if (modal) modal.classList.remove("is-open");
}

function bindHomeEvents() {
    const openBtn = document.getElementById("openMissionsBtn");
    const closeBtn = document.getElementById("closeMissionsBtn");
    const modal = document.getElementById("missionsModal");

    const loadBtn = document.getElementById("loadOtherDeptsBtn");
    const otherInput = document.getElementById("otherDeptsInput");
    if (loadBtn) loadBtn.addEventListener("click", loadCustomDepartments);
    if (otherInput) otherInput.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            loadCustomDepartments();
        }
    });

    if (openBtn) {
        openBtn.addEventListener("click", openMissionsModal);
    }

    const openChangelogBtn = document.getElementById("openChangelogBtn");
    const closeChangelogBtn = document.getElementById("closeChangelogBtn");
    const changelogModal = document.getElementById("changelogModal");
    if (openChangelogBtn) openChangelogBtn.addEventListener("click", openChangelogModal);
    if (closeChangelogBtn) closeChangelogBtn.addEventListener("click", closeChangelogModal);
    if (changelogModal) {
        changelogModal.addEventListener("click", event => {
            if (event.target === changelogModal) closeChangelogModal();
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener("click", closeMissionsModal);
    }

    if (modal) {
        modal.addEventListener("click", event => {
            if (event.target === modal) {
                closeMissionsModal();
            }
        });
    }

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            closeMissionsModal();
            closeChangelogModal();
        }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    renderDepartmentCards();
    bindHomeEvents();
});

window.DEPARTMENTS_CONFIG = DEPARTMENTS_CONFIG;
window.openMissionsModal = openMissionsModal;
window.openChangelogModal = openChangelogModal;
window.closeChangelogModal = closeChangelogModal;
window.closeMissionsModal = closeMissionsModal;
window.selectDepartmentAndNavigate = selectDepartmentAndNavigate;