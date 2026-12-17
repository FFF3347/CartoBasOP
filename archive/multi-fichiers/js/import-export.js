/* ==========================================================================
   CartoBasOp - Import & Export des données (js/import-export.js)
   ========================================================================== */

if (typeof proj4 !== "undefined") {
    proj4.defs(
        "EPSG:27572",
        "+proj=lcc +lat_1=45.89891888888889 +lat_2=47.69601444444444 +lat_0=46.8 +lon_0=0 +x_0=600000 +y_0=2200000 +ellps=clrk80ign +pm=paris +units=m +no_defs"
    );
    proj4.defs(
        "EPSG:4326",
        "+proj=longlat +datum=WGS84 +no_defs"
    );
}


// Détection pure du type de fichier à partir des en-têtes d'un tableau (xlsx/csv).
// L'union des clés des premières lignes est scannée (tolère une ligne de titre avant les en-têtes).
function detectTypeFromRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const headerSet = new Set();
    rows.slice(0, 10).forEach(row => {
        if (row && typeof row === "object") Object.keys(row).forEach(k => headerSet.add(normalizeHeaderKey(k)));
    });
    if (!headerSet.size) return null;
    const headers = Array.from(headerSet);
    const has = (...keys) => keys.some(k => headers.includes(k));

    if (has("coordonnees x/y renseignees", "longitude x", "latitude y", "date-heure", "numero bie", "n bie", "bie", "depart hta", "regime d'incident", "nb clients coupes au declenchement")) return "incidents";
    if (has("base operationnelle", "libelle bo") || (has("bo") && has("departement"))) return "bo";
    if (has("insee", "code insee", "code commune", "codeinsee", "codecommune")) return "chantiers";
    return null;
}

// En-têtes effectivement lus (pour le message d'erreur en cas de type non reconnu).
function detectHeadersFromRows(rows) {
    const headerSet = new Set();
    if (Array.isArray(rows)) {
        rows.slice(0, 10).forEach(row => {
            if (row && typeof row === "object") Object.keys(row).forEach(k => headerSet.add(String(k)));
        });
    }
    return Array.from(headerSet);
}

function detectTypeFromGeoJSON(json) {
    return json && Array.isArray(json.features) ? "geojson" : null;
}

// Lecture brute (tableau de tableaux) pour la détection : tolère préambules et fichiers sans en-têtes.
function readSpreadsheetFileRaw(file, maxRows = 100) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error("Aucun fichier sélectionné."));
            return;
        }
        const reader = new FileReader();
        reader.onload = event => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, { type: "array" });
                const sheet = workbook.Sheets[workbook.SheetNames[0]];
                // NB : ne PAS passer range:<nombre> à sheet_to_json (cela SAUTE des lignes chez SheetJS).
                const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
                resolve(maxRows > 0 ? rows.slice(0, maxRows) : rows);
            } catch (err) {
                reject(err);
            }
        };
        reader.onerror = () => reject(new Error("Erreur de lecture du fichier."));
        reader.readAsArrayBuffer(file);
    });
}

// En-têtes caractéristiques par type (normalisés).
const KNOWN_HEADER_SETS = {
    incidents: ["coordonnees x/y renseignees", "longitude x", "latitude y", "date-heure", "numero bie", "depart hta", "regime d'incident", "nb clients coupes au declenchement"],
    bo: ["base operationnelle", "libelle bo"],
    chantiers: ["insee", "code insee", "code commune", "codeinsee", "codecommune"]
};

// Cherche la ligne d'en-têtes dans les premières lignes (fichiers ETARESO avec préambule, etc.).
function findHeaderRowIndex(rawRows) {
    const limit = Math.min(rawRows.length, 25);
    for (let i = 0; i < limit; i++) {
        const row = rawRows[i];
        if (!Array.isArray(row)) continue;
        const norm = row.map(c => normalizeHeaderKey(c));
        const counts = {
            incidents: KNOWN_HEADER_SETS.incidents.filter(k => norm.includes(k)).length,
            bo: KNOWN_HEADER_SETS.bo.filter(k => norm.includes(k)).length,
            chantiers: KNOWN_HEADER_SETS.chantiers.filter(k => norm.includes(k)).length
        };
        const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        // Un seul en-tête caractéristique suffit (« INSEE », « Base Opérationnelle », « Numéro BIE »…) ;
        // en cas d'égalité, l'ordre incidents > bo > chantiers départage (ex. un fichier BO a aussi « INSEE »).
        if (best[1] >= 1) return { index: i, type: best[0] };
    }
    return null;
}

// Détection depuis des lignes brutes : en-têtes d'abord, sinon structure positionnelle.
//  - BO sans en-têtes : [Département(2 chiffres), INSEE(5 chiffres), Commune, Concession, AI, BO, ...]
//  - Chantiers sans en-têtes : [INSEE(5 chiffres), valeurs numériques par année..., moyenne]
function detectFromRawRows(rawRows) {
    const header = findHeaderRowIndex(rawRows);
    if (header) return { type: header.type, headerIndex: header.index };

    const first = rawRows.find(r => Array.isArray(r) && r.some(c => c !== null && String(c).trim() !== ""));
    if (first) {
        const c0 = String(first[0]).trim();
        const c1 = String(first[1] ?? "").trim();
        if (/^\d{2}$/.test(c0) && /^\d{5}$/.test(c1) && first.length >= 6) {
            return { type: "bo", headerIndex: -1 };
        }
        if (/^\d{5}$/.test(c0) && first.slice(1).filter(c => typeof c === "number").length >= 2) {
            return { type: "chantiers", headerIndex: -1 };
        }
    }
    return { type: null, headerIndex: -1 };
}

// Lignes brutes -> objets clés par la ligne d'en-têtes d'index donné.
function rawRowsToObjects(rawRows, headerIndex) {
    const headers = rawRows[headerIndex] || [];
    return rawRows.slice(headerIndex + 1)
        .filter(r => Array.isArray(r) && r.some(c => c !== null && String(c).trim() !== ""))
        .map(r => {
            const obj = {};
            headers.forEach((h, i) => {
                const key = (h === null || h === undefined || String(h).trim() === "") ? `Colonne ${i + 1}` : String(h);
                obj[key] = r[i];
            });
            return obj;
        });
}

// Mapping positionnel du fichier « Frontières AI BO » (sans en-têtes) :
// A=Département, B=INSEE, C=Commune, D=Libellé Concession, E=Agence Intervention (AI),
// F=Base Opérationnelle (BO), G=Couleur, H=Libellé EPCI, I=Libellé Unité Urbaine.
const BO_POSITIONAL_HEADERS = [
    "Département", "INSEE", "Commune", "Libellé Concession", "Agence Intervention",
    "Base Opérationnelle", "Couleur", "Libellé EPCI", "Libellé Unité Urbaine"
];

// Adaptation des lignes brutes au type détecté, pour l'import effectif.
function adaptRowsForImport(rawRows, detected) {
    const type = detected && detected.type;
    const headerIndex = detected ? detected.headerIndex : -1;
    const nonEmpty = r => Array.isArray(r) && r.some(c => c !== null && String(c).trim() !== "");

    if (type === "incidents") {
        return headerIndex >= 0 ? rawRowsToObjects(rawRows, headerIndex) : rawRows.filter(nonEmpty);
    }

    if (type === "bo") {
        if (headerIndex >= 0) return rawRowsToObjects(rawRows, headerIndex);
        return rawRows.filter(nonEmpty).map(r => {
            const obj = {};
            BO_POSITIONAL_HEADERS.forEach((h, i) => { obj[h] = r[i]; });
            return obj;
        });
    }

    if (type === "chantiers") {
        if (headerIndex >= 0) return rawRowsToObjects(rawRows, headerIndex);
        // Sans en-têtes : A=INSEE, colonnes suivantes = valeurs par année ; la dernière colonne,
        // si elle vaut la moyenne des autres, est nommée « Moyenne ».
        const dataRows = rawRows.filter(r => nonEmpty(r) && /^\d{5}$/.test(String(r[0]).trim()));
        const width = dataRows.length ? Math.max(...dataRows.map(r => r.length)) : 0;
        const valueCount = Math.max(0, width - 1);
        // détection de la moyenne en dernière colonne (échantillon de 30 lignes)
        let moyenneLast = false;
        if (valueCount >= 3) {
            const sample = dataRows.slice(0, 30);
            let matches = 0;
            sample.forEach(r => {
                const vals = r.slice(1, 1 + valueCount).filter(c => typeof c === "number");
                if (vals.length < 2) return;
                const last = r[1 + valueCount - 1];
                if (typeof last !== "number") return;
                const rest = vals.slice(0, -1);
                const mean = rest.reduce((s, v) => s + v, 0) / rest.length;
                if (Math.abs(last - mean) <= Math.max(0.01, Math.abs(mean) * 0.01)) matches++;
            });
            moyenneLast = sample.length > 0 && matches / sample.length > 0.8;
        }
        const yearCount = moyenneLast ? valueCount - 1 : valueCount;
        return dataRows.map(r => {
            const obj = { INSEE: String(r[0]).trim() };
            for (let i = 0; i < yearCount; i++) obj[`Année ${i + 1}`] = r[i + 1];
            if (moyenneLast) obj["Moyenne"] = r[valueCount];
            return obj;
        });
    }

    return rawRows.filter(nonEmpty);
}

// Détection automatique complète d'un fichier déposé.
// Retourne { type, headers, headerIndex } : type ∈ chantiers | bo | incidents | geojson | null.
async function detectImportFileType(file) {
    const name = String(file && file.name || "").toLowerCase();
    if (name.endsWith(".geojson") || name.endsWith(".json")) {
        try {
            const json = JSON.parse(await file.text());
            return { type: detectTypeFromGeoJSON(json), headers: [], headerIndex: -1 };
        } catch (err) {
            return { type: null, headers: [], headerIndex: -1 };
        }
    }
    if (!/\.(xlsx?|csv)$/.test(name)) return { type: null, headers: [], headerIndex: -1 };
    const rawRows = await readSpreadsheetFileRaw(file, 100);
    const detected = detectFromRawRows(rawRows);
    return {
        type: detected.type,
        headers: detectHeadersFromRows(rawRows),
        headerIndex: detected.headerIndex
    };
}

function readSpreadsheetFile(file, sheetOptions = {}) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error("Aucun fichier sélectionné."));
            return;
        }

        const reader = new FileReader();
        reader.onload = event => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, { type: "array" });
                const firstSheetName = workbook.SheetNames[0];
                const sheet = workbook.Sheets[firstSheetName];
                const rows = XLSX.utils.sheet_to_json(sheet, sheetOptions);
                resolve(rows);
            } catch (err) {
                reject(err);
            }
        };
        reader.onerror = () => reject(new Error("Erreur de lecture du fichier."));
        reader.readAsArrayBuffer(file);
    });
}

function deptFilter() {
    const codes = typeof splitDeptCodes === "function"
        ? splitDeptCodes(AppState.deptCode)
        : [String(AppState.deptCode || "").trim()];
    return row => codes.includes(String(row["Département"] ?? "").trim());
}

function rebuildBOListFromData() {
    const boSet = new Set([DEFAULT_BO]);

    if (Array.isArray(AppState.boData) && AppState.deptCode) {
        AppState.boData
            .filter(deptFilter())
            .forEach(row => {
                const boName = String(row["Base Opérationnelle"] ?? "").trim();
                if (boName) {
                    boSet.add(boName);
                }
            });
    }

    if (AppState.communesData && Array.isArray(AppState.communesData.features)) {
        AppState.communesData.features.forEach(feature => {
            const boName = feature.properties && feature.properties.bo;
            if (boName) {
                boSet.add(String(boName));
            }
        });
    }

    AppState.boList = Array.from(boSet).sort((a, b) => {
        if (a === DEFAULT_BO) return 1;
        if (b === DEFAULT_BO) return -1;
        return a.localeCompare(b, "fr");
    });

    const newColors = {};
    AppState.boList.forEach((bo, idx) => {
        newColors[bo] = bo === DEFAULT_BO
            ? "#64748b"
            : BO_PALETTE[idx % BO_PALETTE.length];
    });
    AppState.boColors = newColors;

    AppState.visibleBOs = new Set(AppState.boList);
}

// Agence Interventions (AI) de chaque BO, d'après la colonne facultative du fichier
// Bases Op. : « Agence », « AI » ou « Agence Interventions » (insensible à la casse/accents).
// Map(BO -> AI) : ne contient que les BO dont l'AI est renseignée.
function getBOAgencies() {
    const agencies = new Map();
    if (!Array.isArray(AppState.boData)) return agencies;

    const normalizeHeader = normalizeHeaderLoose;
    const isAgencyHeader = key => ["agence", "ai", "agence intervention", "agence interventions", "agenceintervention", "agenceinterventions"].includes(key);

    AppState.boData.forEach(row => {
        const header = Object.keys(row).find(key => isAgencyHeader(normalizeHeader(key)));
        if (!header) return;
        const boName = String(row["Base Opérationnelle"] ?? "").trim();
        const agency = String(row[header] ?? "").trim();
        if (boName && agency && !agencies.has(boName)) {
            agencies.set(boName, agency);
        }
    });

    return agencies;
}
window.getBOAgencies = getBOAgencies;

// Colonne « Type » facultative du fichier chantiers (TCD par INSEE × type × année) :
// en-têtes acceptés : « Type », « Types », « Type chantier(s) », « Type de chantier(s) »…
function getChantierTypeColumn(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const keys = Object.keys(rows[0]);
    return keys.find(k => /^types?( de)?( chantier(s)?)?$/.test(normalizeHeaderLoose(k))) || null;
}
window.getChantierTypeColumn = getChantierTypeColumn;

// Types de chantier distincts présents dans le fichier importé
// (triés par fréquence décroissante, puis alphabétique).
function getChantierTypes() {
    const counts = new Map();
    const typeCol = getChantierTypeColumn(AppState.chantierData);
    if (!typeCol || !Array.isArray(AppState.chantierData)) return [];
    AppState.chantierData.forEach(row => {
        const t = String(row[typeCol] ?? "").trim();
        if (t) counts.set(t, (counts.get(t) || 0) + 1);
    });
    return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))
        .map(([t]) => t);
}
window.getChantierTypes = getChantierTypes;

// Un type est visible si aucune case n'est décochée (défaut : tout voir) ou s'il est coché.
function isChantierTypeVisible(type) {
    const vis = AppState.visibleChantierTypes;
    if (!vis || vis.size === 0) return true;
    return vis.has(String(type ?? "").trim());
}
window.isChantierTypeVisible = isChantierTypeVisible;

function getChantierMetricColumns() {
    if (!Array.isArray(AppState.chantierData) || AppState.chantierData.length === 0) {
        return [];
    }

    const normalize = normalizeCompactKey;
    const exactExcluded = new Set([
        "insee", "commune", "codecommune", "codeinsee",
        "departement", "region", "regionadministrative"
    ]);
    const typeCol = getChantierTypeColumn(AppState.chantierData);

    return Object.keys(AppState.chantierData[0]).filter(col => {
        if (typeCol && col === typeCol) return false; // la colonne Type n'est pas une métrique
        const key = normalize(col);
        if (exactExcluded.has(key)) return false;
        if (key.startsWith("code") || key.includes("departement") || key.includes("region")) return false;
        return true;
    });
}

// Détection automatique des colonnes de dérive d'après leurs en-têtes (valeur par défaut des listes).
function detectDriftColumns(metricCols) {
    const cols = Array.isArray(metricCols) ? metricCols : [];
    const historical = cols.find(col => String(col).trim().toLowerCase() === "2024")
        || cols.find(col => String(col).toLowerCase().includes("2024"))
        || null;
    const projected = cols.find(col => String(col).trim().toLowerCase().includes("2026") && String(col).toLowerCase().includes("projet"))
        || cols.find(col => String(col).trim().toLowerCase() === "2026")
        || null;
    return { historical, projected };
}
window.detectDriftColumns = detectDriftColumns;

// Colonne d'indicateur par défaut : l'année la plus récente (colonne contenant une année 19xx/20xx),
// en excluant les moyennes ; repli sur la première colonne sinon.
function pickDefaultMetricColumn(cols) {
    if (!Array.isArray(cols) || cols.length === 0) return null;
    const yearOf = col => {
        const match = String(col).match(/(?:19|20)\d{2}/);
        return match ? Number(match[0]) : null;
    };
    const candidates = cols.filter(col => yearOf(col) !== null && !/moy/i.test(String(col)));
    if (candidates.length) {
        const isProjected = col => /projet/i.test(String(col)) ? 1 : 0;
        candidates.sort((a, b) => (yearOf(b) - yearOf(a)) || (isProjected(b) - isProjected(a)));
        return candidates[0];
    }
    // Colonnes nommées « Année N » (fichier sans en-têtes) : la plus récente = N max.
    const numbered = cols.filter(col => !/moy/i.test(String(col)) && /année\s*(\d+)/i.test(String(col)));
    if (numbered.length) {
        numbered.sort((a, b) => Number(String(b).match(/année\s*(\d+)/i)[1]) - Number(String(a).match(/année\s*(\d+)/i)[1]));
        return numbered[0];
    }
    // Sinon : dernière colonne non « moyenne » (la plus récente en position).
    const nonMoyenne = cols.filter(col => !/moy/i.test(String(col)));
    return nonMoyenne.length ? nonMoyenne[nonMoyenne.length - 1] : cols[0];
}
window.pickDefaultMetricColumn = pickDefaultMetricColumn;

// Colonnes « moyenne » de chantiers : masquées par défaut (sélecteur d'indicateur et graphiques).
function isMoyenneColumn(col) {
    return /moy/i.test(String(col));
}
window.isMoyenneColumn = isMoyenneColumn;

function mergeChantiersIntoCommunes() {
    if (!AppState.communesData || !Array.isArray(AppState.chantierData)) return;

    const typeCol = getChantierTypeColumn(AppState.chantierData);

    // Plusieurs lignes possibles par INSEE (une par type) : on regroupe par INSEE.
    const chantierMap = {};
    AppState.chantierData.forEach(row => {
        const rawInsee = getRowInsee(row);
        if (rawInsee !== undefined && rawInsee !== null) {
            const key = String(rawInsee).trim();
            (chantierMap[key] = chantierMap[key] || []).push(row);
        }
    });

    // Registre des types + visibilité : conserve le choix utilisateur pour les types encore présents.
    const allTypes = getChantierTypes();
    AppState.chantierTypes = allTypes;
    if (!AppState.visibleChantierTypes || AppState.visibleChantierTypes.size === 0) {
        AppState.visibleChantierTypes = new Set(allTypes);
    } else {
        AppState.visibleChantierTypes = new Set(allTypes.filter(t => AppState.visibleChantierTypes.has(t)));
    }

    // Valeur d'une colonne pour une commune : somme des lignes dont le type est visible.
    // Sans colonne Type : comportement historique (ligne unique, valeur telle quelle).
    const aggregate = (rows, col) => {
        if (!rows.length) return null;
        if (!typeCol) return rows[0][col];
        const visible = rows.filter(r => isChantierTypeVisible(r[typeCol]));
        if (!visible.length) return null;
        const vals = visible.map(r => Number(r[col])).filter(Number.isFinite);
        return vals.length ? vals.reduce((s, v) => s + v, 0) : null;
    };

    const metricCols = getChantierMetricColumns();

    // Colonnes de dérive : on garde le choix de l'utilisateur s'il existe dans ce fichier, sinon détection auto.
    const detectedDrift = detectDriftColumns(metricCols);
    const chosenDrift = AppState.driftColumns || {};
    const historicalCol = metricCols.includes(chosenDrift.historical) ? chosenDrift.historical : detectedDrift.historical;
    const projectedCol = metricCols.includes(chosenDrift.projected) ? chosenDrift.projected : detectedDrift.projected;
    AppState.driftColumns = { historical: historicalCol, projected: projectedCol };

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || (feature.properties = {});
        const insee = getCommuneInsee(p);
        const rows = chantierMap[insee] || [];

        metricCols.forEach(col => {
            p[col] = aggregate(rows, col);
        });

        p.travaux2024 = historicalCol !== null ? aggregate(rows, historicalCol) : null;
        p.travaux2026Projete = projectedCol !== null ? aggregate(rows, projectedCol) : null;

        if (typeCol && rows.length) {
            const types = [...new Set(rows.map(r => String(r[typeCol] ?? "").trim()).filter(Boolean))];
            p.typesChantier = types;
            p.typeChantier = types[0] || "";
        } else {
            p.typesChantier = [];
            p.typeChantier = "";
        }
    });

    if (!AppState.currentMetric || !metricCols.includes(AppState.currentMetric)) {
        AppState.currentMetric = (typeof pickDefaultMetricColumn === "function"
            ? pickDefaultMetricColumn(metricCols)
            : metricCols[0]) || null;
    }
}

// Lecture robuste de la colonne INSEE d'une ligne (insensible à la casse, aux accents,
// aux espaces/underscores : « INSEE », « code_insee », « Code Commune »…).
function getRowInsee(row) {
    const normalizeHeader = value => stripAccents(value ?? "")
        .replace(/[\s_]+/g, " ")
        .trim()
        .toLowerCase();
    const entry = Object.entries(row).find(([header]) => {
        const key = normalizeHeader(header);
        return key === "insee" || key === "code insee" || key === "codeinsee"
            || key === "code commune" || key === "codecommune";
    });
    return entry ? entry[1] : undefined;
}

function mergeBOsIntoCommunes() {
    if (!AppState.communesData || !Array.isArray(AppState.boData)) return;

    const filteredBO = AppState.boData.filter(deptFilter());

    const boMap = {};
    filteredBO.forEach(row => {
        const rawInsee = getRowInsee(row);
        if (rawInsee !== undefined && rawInsee !== null) {
            boMap[String(rawInsee).trim()] = String(row["Base Opérationnelle"] ?? DEFAULT_BO).trim() || DEFAULT_BO;
        }
    });

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || (feature.properties = {});
        const insee = getCommuneInsee(p);
        const assignedBO = boMap[insee] || DEFAULT_BO;
        p.bo = assignedBO;
        p.originalBO = assignedBO;
    });
}

function mergeIncidentsIntoCommunes() {
    if (!AppState.communesData || !Array.isArray(AppState.incidentData)) return;

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || (feature.properties = {});
        p.accidents = {};
    });

    // Reset systématique des statuts de rattachement AVANT tout recalcul
    // (évite qu'un ancien __matchedPerimeter survive à un nouveau calcul).
    AppState.incidentData.forEach(row => {
        delete row.__matchedPerimeter;
        delete row.__match;
    });

    let matchedCount = 0;
    let proximityCount = 0;

    if (typeof proj4 === "undefined") {
        console.warn("proj4 non disponible pour le croisement spatial des incidents.");
        AppState.matchedIncidentsCount = 0;
        AppState.matchedProximityCount = 0;
        return;
    }

    AppState.incidentData.forEach(row => {
        const rawLon = String(row["Longitude X"] ?? "").replace(/\s/g, "").replace(",", ".");
        const rawLat = String(row["Latitude Y"] ?? "").replace(/\s/g, "").replace(",", ".");

        const lonVal = Number(rawLon);
        const latVal = Number(rawLat);

        if (!Number.isFinite(lonVal) || !Number.isFinite(latVal) || lonVal === 0 || latVal === 0) {
            return;
        }

        const wgsCoords = lambertToWgs84(lonVal, latVal);
        if (!wgsCoords) return;

        const [wgsLon, wgsLat] = wgsCoords;
        if (!Number.isFinite(wgsLon) || !Number.isFinite(wgsLat)) return;

        const year = window.IncidentYears.getYear(row);
        if (!year) return;

        // Source unique de vérité géographique (polygone, sinon proximité frontière < 2 km, sinon non rattaché).
        const match = matchIncidentToCommune(wgsLon, wgsLat);
        row.__match = match;
        if (match.feature) {
            const p = match.feature.properties || (match.feature.properties = {});
            if (!p.accidents) p.accidents = {};
            p.accidents[year] = (p.accidents[year] || 0) + 1;
            row.__matchedPerimeter = true; // incident rattaché au périmètre affiché (filtre les exports)
            matchedCount += 1;
            if (match.method === "proximity") proximityCount += 1;
        } else {
            row.__matchedPerimeter = false;
        }
    });

    AppState.matchedIncidentsCount = matchedCount;
    AppState.matchedProximityCount = proximityCount; // rattachements de secours identifiables
}

function compactIncidentRow(row) {
    const normalizeHeader = normalizeHeaderLoose;

    const wantedHeaders = [
        "Longitude X",
        "Latitude Y",
        "Date-heure",
        "Numéro BIE",
        "Départ HTA",
        "Régime d'incident",
        "Siege",
        "Cause",
        "Nb clients coupés au déclenchement"
    ];

    const compact = {};
    wantedHeaders.forEach(wanted => {
        const normalizedWanted = normalizeHeader(wanted);
        const entry = Object.entries(row).find(([header]) => normalizeHeader(header) === normalizedWanted);
        compact[wanted] = entry ? entry[1] : "";
    });

    return compact;
}

async function handleChantierFileImport(file) {
    const rawRows = await readSpreadsheetFileRaw(file, 0); // 0 = feuille complète
    const rows = adaptRowsForImport(rawRows, detectFromRawRows(rawRows));
    AppState.chantierData = rows;
    mergeChantiersIntoCommunes();
    saveStateToSession();
    return rows;
}

// Lit toutes les feuilles d'un classeur -> { nomFeuille: lignes brutes (header:1) }.
function readSpreadsheetAllSheetsRaw(file) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error("Aucun fichier sélectionné."));
            return;
        }
        const reader = new FileReader();
        reader.onload = event => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, { type: "array" });
                const sheets = {};
                workbook.SheetNames.forEach(name => {
                    sheets[name] = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 });
                });
                resolve(sheets);
            } catch (err) {
                reject(err);
            }
        };
        reader.onerror = () => reject(new Error("Erreur de lecture du fichier."));
        reader.readAsArrayBuffer(file);
    });
}

// Sépare un classeur multi-onglets « AI BO » en :
//  - onglet APOR (frontières) : en-têtes avec INSEE + Base Opérationnelle -> lignes BO classiques ;
//  - onglet EFFECTIFS : en-têtes avec « Nb de techniciens » -> { BO normalisé: effectif }.
// Fonction pure (testable) : sheets = { nomFeuille: rawRows }.
function extractBoSheets(sheets) {
    const norm = h => normalizeHeaderKey(h);
    let boRaw = null;
    let staffRaw = null;
    Object.entries(sheets || {}).forEach(([name, rawRows]) => {
        if (!Array.isArray(rawRows)) return;
        const hi = rawRows.findIndex(r => Array.isArray(r) && r.some(c => {
            const n = norm(c);
            return n === "insee" || n === "base operationnelle" || n === "nb de techniciens" || n.includes("effectif");
        }));
        if (hi < 0) return;
        const headers = rawRows[hi].map(norm);
        if (headers.includes("nb de techniciens") || headers.some(h => h.includes("effectif"))) {
            if (!staffRaw) staffRaw = { name, rows: rawRows, headerIndex: hi };
        } else if (headers.includes("insee") && headers.some(h => h.includes("base operationnelle"))) {
            if (!boRaw) boRaw = { name, rows: rawRows, headerIndex: hi };
        }
    });
    const boRows = boRaw ? rawRowsToObjects(boRaw.rows, boRaw.headerIndex) : [];
    // Effectifs : colonne BO + colonne « Nb de techniciens » (tolérant sur le libellé).
    const staff = {};
    if (staffRaw) {
        const headers = staffRaw.rows[staffRaw.headerIndex].map(norm);
        const boCol = headers.findIndex(h => h.includes("base operationnelle") || h === "bo" || h === "libelle bo");
        const nbCol = headers.findIndex(h => h.includes("nb de techniciens") || h.includes("effectif"));
        if (boCol >= 0 && nbCol >= 0) {
            staffRaw.rows.slice(staffRaw.headerIndex + 1).forEach(r => {
                if (!Array.isArray(r)) return;
                const bo = normalizeBOName(r[boCol]);
                const nb = Number(String(r[nbCol] ?? "").replace(",", ".").trim());
                if (bo && Number.isFinite(nb) && nb > 0) staff[bo] = nb;
            });
        }
    }
    return { boRows, staff };
}

async function handleBOFileImport(file) {
    const sheets = await readSpreadsheetAllSheetsRaw(file);
    const { boRows, staff } = extractBoSheets(sheets);
    // Rétrocompat : si aucun onglet APOR détecté, retombe sur l'ancienne lecture (feuille 0).
    const rows = boRows.length ? boRows : adaptRowsForImport(sheets[Object.keys(sheets)[0]] || [], detectFromRawRows(sheets[Object.keys(sheets)[0]] || []));
    AppState.boData = rows;
    AppState.boStaff = staff;
    rebuildBOListFromData();
    mergeBOsIntoCommunes();
    // Diagnostic périmètre : communes du périmètre chargées mais absentes du fichier BO (dept filtré).
    const horsBO = AppState.communesData && Array.isArray(AppState.communesData.features)
        ? AppState.communesData.features.filter(f => ((f.properties || {}).bo || DEFAULT_BO) === DEFAULT_BO).length
        : 0;
    if (horsBO > 0 && typeof window.showSidebarToast === "function") {
        window.showSidebarToast(`Périmètre : ${horsBO} commune(s) sans BO dans le fichier pour le département ${AppState.deptCode} -> « ${DEFAULT_BO} » (chantiers/incidents rattachés à cette ligne).`, 8000);
    }
    saveStateToSession();
    return rows;
}

async function handleIncidentFileImport(file) {
    const rawRows = await readSpreadsheetFileRaw(file, 0);
    let rows = adaptRowsForImport(rawRows, detectFromRawRows(rawRows));
    rows = rows.filter(
        row => String(row["Coordonnées X/Y renseignées"] ?? "").trim().toLowerCase() === "oui"
    );
    AppState.incidentData = rows.map(compactIncidentRow);
    mergeIncidentsIntoCommunes();
    window.IncidentYears.normalizeMode();
    saveStateToSession();
    return AppState.incidentData;
}

function handleGeoJSONFileImport(file) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error("Aucun fichier GeoJSON sélectionné."));
            return;
        }

        const reader = new FileReader();
        reader.onload = event => {
            try {
                const json = JSON.parse(event.target.result);
                const report = typeof validateCommunesGeoJSON === "function" ? validateCommunesGeoJSON(json) : { ok: true, dropped: 0, errors: [] };
                if (!report.ok) {
                    reject(new Error("GeoJSON invalide : " + report.errors.join(" ; ")));
                    return;
                }
                if (report.dropped) {
                    console.warn(report.dropped + " feature(s) du GeoJSON ignorée(s) (géométrie invalide).");
                }
                const normalized = normalizeCommunesGeoJSON(json);
                AppState.communesData = normalized;
                AppState.geoSource = "imported";
                rebuildBOListFromData();

                // Invalidation centralisée : caches géo + propositions obsolètes + recalcul des rattachements.
                const invalidation = (typeof invalidateAfterGeoJSONChange === "function") ? invalidateAfterGeoJSONChange() : null;
                if (invalidation && invalidation.proposalsReset && typeof showSidebarToast === "function") {
                    showSidebarToast("Nouveau fond GeoJSON importé : les propositions de bascules existantes ont été réinitialisées (géométrie modifiée).");
                }

                const detectedCols = new Set();
                normalized.features.forEach(f => {
                    Object.keys(f.properties || {}).forEach(k => {
                        if (
                            !["insee", "code", "nom", "commune", "bo", "originalBO", "accidents", "population", "codesPostaux", "departement", "region", "siren", "contour"].includes(k) &&
                            typeof f.properties[k] === "number"
                        ) {
                            detectedCols.add(k);
                        }
                    });
                });

                if (detectedCols.size > 0 && !AppState.chantierData) {
                    const colsArr = Array.from(detectedCols);
                    AppState.chantierData = normalized.features.map(f => {
                        const obj = { INSEE: getCommuneInsee(f.properties) };
                        colsArr.forEach(c => { obj[c] = f.properties[c] ?? 0; });
                        return obj;
                    });
                    if (!AppState.currentMetric) {
                        AppState.currentMetric = typeof pickDefaultMetricColumn === "function"
                            ? pickDefaultMetricColumn(colsArr)
                            : colsArr[0];
                    }
                }

                saveStateToSession();
                resolve(normalized);
            } catch (err) {
                reject(err);
            }
        };
        reader.onerror = () => reject(new Error("Erreur de lecture du fichier GeoJSON."));
        reader.readAsText(file);
    });
}

function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// Colonnes du fichier APOR retirées de l'export (peu utiles côté portail).
const EXCLUDED_EXPORT_HEADERS = new Set([
    "libelle concession",
    "couleur",
    "libelle epci",
    "libelle unite urbaine"
]);

function normalizeExportHeader(header) {
    return normalizeHeaderLoose(header);
}
const NEW_EXPORT_COLS = ["Ancienne BO", "Nouvelle BO", "Ancienne AI", "Nouvelle AI"];

// Réordonne les clés pour insérer les 4 nouvelles colonnes juste après « Base Opérationnelle ».
function orderExportRow(row) {
    const keys = Object.keys(row).filter(k => !NEW_EXPORT_COLS.includes(k));
    const out = {};
    keys.forEach(k => { out[k] = row[k]; });
    const at = keys.indexOf("Base Opérationnelle");
    const ordered = {};
    keys.forEach((k, i) => {
        ordered[k] = out[k];
        if (i === at) NEW_EXPORT_COLS.forEach(c => { ordered[c] = row[c]; });
    });
    if (at === -1) NEW_EXPORT_COLS.forEach(c => { ordered[c] = row[c]; });
    return ordered;
}

// Construit les lignes de l'export Excel (testable sans XLSX) :
// UNIQUEMENT les communes basculées, avec structure explicite origine -> destination
// (Ancienne/Nouvelle BO, Ancienne/Nouvelle AI). Les colonnes « Base Opérationnelle » et
// « Agence Intervention » du fichier source ne sont pas reprises (doublon avec Nouvelle BO/AI).
function buildBOExportRows() {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        throw new Error("Aucune donnée de communes à exporter.");
    }

    const agencies = getBOAgencies();
    const sourceRowByInsee = new Map();
    if (Array.isArray(AppState.boData)) {
        AppState.boData.forEach(row => {
            const insee = String(getRowInsee(row) ?? "").trim();
            if (insee) sourceRowByInsee.set(insee, row);
        });
    }

    const rows = [];

    AppState.communesData.features.forEach(feature => {
        const p = feature.properties || {};
        const insee = getCommuneInsee(p);
        const newBO = p.bo || DEFAULT_BO;
        const oldBO = p.originalBO || newBO;

        // Seules les communes basculées sont exportées.
        if (!insee || newBO === oldBO) return;

        const src = sourceRowByInsee.get(insee) || {};
        const row = {};
        Object.entries(src).forEach(([key, value]) => {
            const norm = normalizeExportHeader(key);
            if (EXCLUDED_EXPORT_HEADERS.has(norm)) return;
            if (norm === "base operationnelle" || norm === "agence intervention" || norm === "ai") return;
            row[key] = value;
        });
        if (getRowInsee(row) === undefined || getRowInsee(row) === null || String(getRowInsee(row)).trim() === "") {
            row.INSEE = insee;
        }
        if (!row.Commune) row.Commune = getCommuneName(p);
        if (!row["Département"]) row["Département"] = AppState.deptCode || "";

        row["Ancienne BO"] = oldBO;
        row["Nouvelle BO"] = newBO;
        row["Ancienne AI"] = agencies.get(oldBO) || "";
        row["Nouvelle AI"] = agencies.get(newBO) || "";

        rows.push(orderExportRow(row));
    });

    // Tri par Ancienne BO, puis par commune.
    rows.sort((a, b) => String(a["Ancienne BO"] || "").localeCompare(String(b["Ancienne BO"] || ""), "fr")
        || String(a.Commune || a.INSEE || "").localeCompare(String(b.Commune || b.INSEE || ""), "fr"));

    return { rows, modifiedCount: rows.length };
}

function exportNewBOsExcel() {
    if (typeof XLSX === "undefined") {
        throw new Error("La bibliothèque Excel n'est pas disponible.");
    }

    const { rows: orderedRows, modifiedCount } = buildBOExportRows();

    if (orderedRows.length === 0) {
        throw new Error("Aucune ligne BO à exporter.");
    }

    if (modifiedCount === 0) {
        throw new Error("Aucune nouvelle affectation BO à exporter.");
    }

    const worksheet = XLSX.utils.json_to_sheet(orderedRows);
    worksheet["!cols"] = Object.keys(orderedRows[0]).map(key => ({
        wch: Math.max(key.length + 2, 18)
    }));

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Affectations BO");

    const depSuffix = AppState.deptCode ? `_${AppState.deptCode}` : "";
    XLSX.writeFile(workbook, `affectations_bo${depSuffix}.xlsx`);
}

function exportMovedCommunesCSV() {
    if (!AppState.communesData || !Array.isArray(AppState.communesData.features)) {
        throw new Error("Aucune donnée de communes à exporter.");
    }

    const rows = AppState.communesData.features
        .filter(feature => {
            const p = feature.properties || {};
            return p.originalBO && p.bo && p.bo !== p.originalBO;
        })
        .map(feature => {
            const p = feature.properties || {};
            const insee = getCommuneInsee(p);
            const drift = window.BOPropose ? window.BOPropose.calculateDrift(p, AppState.driftColumns) : 0;
            const incidents = window.IncidentYears.countVisible(p.accidents);
            const agencies = getBOAgencies();
            return {
                INSEE: insee,
                Commune: getCommuneName(p),
                "BO origine": p.originalBO,
                "BO cible": p.bo,
                "AI origine": agencies.get(p.originalBO) || "",
                "AI cible": agencies.get(p.bo) || "",
                "Dérive": Array.isArray(AppState.incidentData) ? incidents : drift,
                Enclave: Array.isArray(AppState.proposalEnclaves) && AppState.proposalEnclaves.includes(insee) ? "oui" : "non"
            };
        })
        // Tri par BO origine (Ancienne BO), puis par commune.
        .sort((a, b) => String(a["BO origine"] || "").localeCompare(String(b["BO origine"] || ""), "fr")
            || String(a.Commune || "").localeCompare(String(b.Commune || ""), "fr"));

    if (rows.length === 0) throw new Error("Aucune commune basculée à exporter.");

    const headers = ["INSEE", "Commune", "BO origine", "BO cible", "AI origine", "AI cible", "Dérive", "Enclave"];
    const escapeCsv = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csvRows = [headers.map(escapeCsv).join(";")];
    rows.forEach(row => csvRows.push(headers.map(header => escapeCsv(row[header])).join(";")));

    const depSuffix = AppState.deptCode ? `_${AppState.deptCode}` : "";
    triggerDownload("\ufeff" + csvRows.join("\r\n"), `bascules_bo${depSuffix}.csv`, "text/csv;charset=utf-8");
}

window.readSpreadsheetFile = readSpreadsheetFile;
window.rebuildBOListFromData = rebuildBOListFromData;
window.getChantierMetricColumns = getChantierMetricColumns;
window.mergeChantiersIntoCommunes = mergeChantiersIntoCommunes;
window.mergeBOsIntoCommunes = mergeBOsIntoCommunes;
window.mergeIncidentsIntoCommunes = mergeIncidentsIntoCommunes;
window.extractBoSheets = extractBoSheets;
window.handleChantierFileImport = handleChantierFileImport;
window.handleBOFileImport = handleBOFileImport;
window.handleIncidentFileImport = handleIncidentFileImport;
window.handleGeoJSONFileImport = handleGeoJSONFileImport;
window.exportNewBOsExcel = exportNewBOsExcel;
window.exportMovedCommunesCSV = exportMovedCommunesCSV;
window.buildBOExportRows = buildBOExportRows;
window.detectImportFileType = detectImportFileType;
window.detectTypeFromRows = detectTypeFromRows;
window.detectTypeFromGeoJSON = detectTypeFromGeoJSON;
window.detectHeadersFromRows = detectHeadersFromRows;
window.detectFromRawRows = detectFromRawRows;
window.adaptRowsForImport = adaptRowsForImport;
window.findHeaderRowIndex = findHeaderRowIndex;
window.importChantiers = handleChantierFileImport;
window.importBasesOperationnelles = handleBOFileImport;
window.importIncidents = handleIncidentFileImport;
window.importScenario = handleGeoJSONFileImport;