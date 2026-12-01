/* ==========================================================================
   CartoBasOp - Logique page d'accueil & pop-up missions (js/home.js)
   ========================================================================== */

const DEPARTMENTS_CONFIG = [
    { code: "40", name: "Landes", communes: 330 },
    { code: "64", name: "Pyrénées-Atlantiques", communes: 546 },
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

function bindHomeEvents() {
    const openBtn = document.getElementById("openMissionsBtn");
    const closeBtn = document.getElementById("closeMissionsBtn");
    const modal = document.getElementById("missionsModal");

    if (openBtn) {
        openBtn.addEventListener("click", openMissionsModal);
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
        }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    renderDepartmentCards();
    bindHomeEvents();
});

window.DEPARTMENTS_CONFIG = DEPARTMENTS_CONFIG;
window.openMissionsModal = openMissionsModal;
window.closeMissionsModal = closeMissionsModal;
window.selectDepartmentAndNavigate = selectDepartmentAndNavigate;