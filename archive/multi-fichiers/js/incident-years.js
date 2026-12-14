/* ==========================================================================
   CartoBasOp - Incidents par année (js/incident-years.js)
   Source unique pour : l'année d'un incident, sa couleur sur la carte et le
   mode d'affichage choisi (rien / une seule année / tout cumulé).
   La carte, les compteurs et « Proposer » s'appuient tous sur ce module.
   ========================================================================== */
(function () {
    // Du plus récent au plus ancien. Les deux premières couleurs sont volontairement
    // très différentes (jaune / bleu ciel) : ce sont les plus utilisées côte à côte.
    const YEAR_COLORS = [
        "#facc15", "#38bdf8", "#f472b6", "#4ade80",
        "#fb923c", "#c084fc", "#f87171", "#a3e635"
    ];
    const FALLBACK_COLOR = "#facc15";

    const MODE_NONE = "none";
    const MODE_ALL = "all";

    // Année d'une ligne d'incident (colonne « Date-heure »), ou null si elle est illisible.
    function getYear(row) {
        const raw = row ? row["Date-heure"] : null;
        if (raw === null || raw === undefined || raw === "") return null;

        if (raw instanceof Date) {
            return Number.isNaN(raw.getTime()) ? null : String(raw.getFullYear());
        }

        if (typeof raw === "number") {
            // Numéro de série Excel (jours depuis le 30/12/1899).
            if (!Number.isFinite(raw) || raw < 60) return null;
            const date = new Date(Math.round((raw - 25569) * 86400 * 1000));
            return Number.isNaN(date.getTime()) ? null : String(date.getUTCFullYear());
        }

        const text = String(raw).trim();

        const dayFirst = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})(?:\D|$)/);
        if (dayFirst) {
            return dayFirst[3].length === 2 ? `20${dayFirst[3]}` : dayFirst[3];
        }

        const yearFirst = text.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})/);
        if (yearFirst) return yearFirst[1];

        const parsed = new Date(text);
        return Number.isNaN(parsed.getTime()) ? null : String(parsed.getFullYear());
    }

    let yearsCache = { data: null, years: null };

    // Années présentes dans les données, de la plus récente à la plus ancienne.
    function getYears() {
        if (Array.isArray(AppState.incidentData) && yearsCache.data === AppState.incidentData) {
            return yearsCache.years;
        }

        const years = new Set();

        if (Array.isArray(AppState.incidentData)) {
            AppState.incidentData.forEach(row => {
                const year = getYear(row);
                if (year) years.add(year);
            });
        }

        // Repli : années déjà rattachées aux communes (ex. données restaurées sans les lignes brutes).
        if (!years.size && AppState.communesData && Array.isArray(AppState.communesData.features)) {
            AppState.communesData.features.forEach(feature => {
                Object.keys((feature.properties && feature.properties.accidents) || {}).forEach(year => years.add(String(year)));
            });
        }

        const sorted = Array.from(years).sort((a, b) => Number(b) - Number(a));
        if (Array.isArray(AppState.incidentData)) yearsCache = { data: AppState.incidentData, years: sorted };
        return sorted;
    }

    // Table année -> couleur (calculée une fois par rendu : évite de relire les données pour chaque marqueur).
    function getColorMap() {
        const map = {};
        getYears().forEach((year, index) => { map[year] = YEAR_COLORS[index % YEAR_COLORS.length]; });
        return map;
    }

    function getColor(year) {
        return getColorMap()[String(year)] || FALLBACK_COLOR;
    }

    // Mode d'affichage : "none" (rien), "all" (tout cumulé) ou une année ("2025").
    function getMode() {
        const mode = AppState.incidentDisplay;
        return typeof mode === "string" && mode ? mode : MODE_ALL;
    }

    function setMode(mode) {
        const wanted = String(mode);
        const valid = wanted === MODE_NONE || wanted === MODE_ALL || getYears().includes(wanted);
        AppState.incidentDisplay = valid ? wanted : MODE_ALL;
    }

    // Après un import ou une restauration : une année qui n'existe plus ramène à « tout cumulé ».
    function normalizeMode() {
        setMode(getMode());
    }

    function isVisible(year) {
        const mode = getMode();
        if (mode === MODE_NONE) return false;
        if (mode === MODE_ALL) return true;
        return String(year) === mode;
    }

    function visibleAccidents(accidents) {
        const result = {};
        Object.entries(accidents || {}).forEach(([year, count]) => {
            if (isVisible(year)) result[year] = count;
        });
        return result;
    }

    // Cumul de toutes les années, INDÉPENDAMMENT du filtre d'affichage (pour les tableaux de résultat).
    function countAll(accidents) {
        return Object.values(accidents || {}).reduce((sum, count) => sum + (Number(count) || 0), 0);
    }

    function countVisible(accidents) {
        return Object.entries(accidents || {}).reduce(
            (sum, [year, count]) => sum + (isVisible(year) ? (Number(count) || 0) : 0),
            0
        );
    }

    // Nombre d'incidents rattachés à une commune, par année (affichage ignoré).
    function getYearCounts() {
        const counts = {};
        if (AppState.communesData && Array.isArray(AppState.communesData.features)) {
            AppState.communesData.features.forEach(feature => {
                Object.entries((feature.properties && feature.properties.accidents) || {}).forEach(([year, count]) => {
                    counts[year] = (counts[year] || 0) + (Number(count) || 0);
                });
            });
        }
        return counts;
    }

    function visibleYearsLabel() {
        const years = getYears().filter(isVisible);
        return years.length ? years.join(", ") : "aucune";
    }

    window.IncidentYears = {
        MODE_NONE,
        MODE_ALL,
        getYear,
        getYears,
        getColor,
        getColorMap,
        getMode,
        setMode,
        normalizeMode,
        isVisible,
        visibleAccidents,
        countVisible,
        countAll,
        getYearCounts,
        visibleYearsLabel
    };
})();