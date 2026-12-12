(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BOPropose = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    // Tolérance géographique unique pour l'adjacence : 5e-4 degré ≈ 50 m.
    // Utilisée pour (a) le préfiltre par boîtes englobantes, (b) la distance latérale
    // entre segments, (c) la longueur minimale de frontière partagée requise.
    // Un simple contact ponctuel (coin) ne compte PAS comme une frontière commune.
    const ADJACENCY_EPSILON = 5e-4;
    const COLLINEAR_SIN_TOL = 0.01; // ~0,57° de tolérance angulaire entre segments

    function bboxesTouch(a, b) {
        return a[2] >= b[0] - ADJACENCY_EPSILON
            && b[2] >= a[0] - ADJACENCY_EPSILON
            && a[3] >= b[1] - ADJACENCY_EPSILON
            && b[3] >= a[1] - ADJACENCY_EPSILON;
    }

    // Longueur de chevauchement de deux segments quasi colinéaires (0 si sécants en un point
    // ou si l'écart latéral dépasse tol). tol en degrés.
    function collinearOverlapLength(a, b, tol) {
        const d1x = a[1][0] - a[0][0], d1y = a[1][1] - a[0][1];
        const d2x = b[1][0] - b[0][0], d2y = b[1][1] - b[0][1];
        const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
        if (l1 === 0 || l2 === 0) return 0;
        const cross = Math.abs(d1x * d2y - d1y * d2x) / (l1 * l2);
        if (cross > COLLINEAR_SIN_TOL) return 0; // sécants en un point -> pas de frontière
        const lateral = Math.abs(d1x * (b[0][1] - a[0][1]) - d1y * (b[0][0] - a[0][0])) / l1;
        if (lateral > tol) return 0;
        const ux = d1x / l1, uy = d1y / l1;
        const tb0 = (b[0][0] - a[0][0]) * ux + (b[0][1] - a[0][1]) * uy;
        const tb1 = (b[1][0] - a[0][0]) * ux + (b[1][1] - a[0][1]) * uy;
        const lo = Math.max(0, Math.min(tb0, tb1));
        const hi = Math.min(l1, Math.max(tb0, tb1));
        return Math.max(0, hi - lo);
    }

    // Longueur totale de frontière partagée entre deux ensembles de segments,
    // avec hash spatial des segments (évite le O(n*m) complet).
    function sharedBorderLength(segmentsA, segmentsB, tol) {
        if (!segmentsA.length || !segmentsB.length) return 0;
        const cell = Math.max(tol * 4, 0.005);
        const grid = new Map();
        const cellRange = seg => {
            const x0 = Math.floor((Math.min(seg[0][0], seg[1][0]) - tol) / cell);
            const x1 = Math.floor((Math.max(seg[0][0], seg[1][0]) + tol) / cell);
            const y0 = Math.floor((Math.min(seg[0][1], seg[1][1]) - tol) / cell);
            const y1 = Math.floor((Math.max(seg[0][1], seg[1][1]) + tol) / cell);
            return [x0, x1, y0, y1];
        };
        segmentsA.forEach((seg, idx) => {
            const [x0, x1, y0, y1] = cellRange(seg);
            for (let cx = x0; cx <= x1; cx += 1) {
                for (let cy = y0; cy <= y1; cy += 1) {
                    const k = cx + ":" + cy;
                    let arr = grid.get(k);
                    if (!arr) { arr = []; grid.set(k, arr); }
                    arr.push(idx);
                }
            }
        });
        let total = 0;
        const seen = new Set();
        segmentsB.forEach((segB, idxB) => {
            const [x0, x1, y0, y1] = cellRange(segB);
            for (let cx = x0; cx <= x1; cx += 1) {
                for (let cy = y0; cy <= y1; cy += 1) {
                    const arr = grid.get(cx + ":" + cy);
                    if (!arr) continue;
                    for (const idx of arr) {
                        const key = idx + ":" + idxB;
                        if (seen.has(key)) continue;
                        seen.add(key);
                        total += collinearOverlapLength(segmentsA[idx], segB, tol);
                    }
                }
            }
        });
        return total;
    }

    function buildAdjacency(features) {
        const result = new Map();
        const geometries = features.map(feature => {
            const bbox = (typeof geometryBBox === "function")
                ? geometryBBox(feature.geometry)
                : [Infinity, Infinity, -Infinity, -Infinity];
            return {
                id: String(feature.properties && (feature.properties.insee || feature.properties.code || feature.properties.CODE_INSEE) || ""),
                bbox,
                segments: boundarySegments(feature.geometry)
            };
        }).filter(item => item.id && item.segments.length);

        geometries.forEach(item => result.set(item.id, new Set()));

        for (let i = 0; i < geometries.length; i += 1) {
            for (let j = i + 1; j < geometries.length; j += 1) {
                // Préfiltre perf : boîtes englobantes qui se touchent (tolérance ADJACENCY_EPSILON).
                if (!bboxesTouch(geometries[i].bbox, geometries[j].bbox)) continue;
                // Vérification géométrique réelle : frontière partagée de longueur > tolérance.
                // (évite les faux positifs des polygones concaves ; un contact ponctuel ne suffit pas.)
                if (sharedBorderLength(geometries[i].segments, geometries[j].segments, ADJACENCY_EPSILON) > ADJACENCY_EPSILON) {
                    result.get(geometries[i].id).add(geometries[j].id);
                    result.get(geometries[j].id).add(geometries[i].id);
                }
            }
        }
        return result;
    }

    function boundarySegments(geometry) {
        const segments = [];
        function addPolygon(polygon) {
            if (!Array.isArray(polygon)) return;
            polygon.forEach(ring => {
                if (!Array.isArray(ring)) return;
                for (let i = 0; i < ring.length - 1; i += 1) {
                    if (Array.isArray(ring[i]) && Array.isArray(ring[i + 1])) {
                        segments.push([[ring[i][0], ring[i][1]], [ring[i + 1][0], ring[i + 1][1]]]);
                    }
                }
            });
        }
        if (!geometry) return segments;
        if (geometry.type === "Polygon") addPolygon(geometry.coordinates);
        if (geometry.type === "MultiPolygon") geometry.coordinates.forEach(addPolygon);
        return segments;
    }

    function countComponents(members, adjacency) {
        if (!members || members.length === 0) return 0;
        const allowed = new Set(members);
        const seen = new Set();
        let count = 0;
        for (const start of members) {
            if (seen.has(start)) continue;
            count += 1;
            seen.add(start);
            const queue = [start];
            while (queue.length) {
                const id = queue.shift();
                (adjacency.get(id) || new Set()).forEach(neighbour => {
                    if (allowed.has(neighbour) && !seen.has(neighbour)) {
                        seen.add(neighbour);
                        queue.push(neighbour);
                    }
                });
            }
        }
        return count;
    }

    function isConnected(members, adjacency) {
        return countComponents(members, adjacency) <= 1;
    }

    // En mode limitrophe (requireTargetNeighbour), la commune doit AUSSI être en périphérie
    // de sa BO source : elle touche au moins une commune hors de cette BO (sinon la bascule
    // laisserait un « trou » au cœur du territoire de la BO d'origine).
    function isOnSourcePeriphery(id, sourceBO, assignment, adjacency) {
        const neighbours = adjacency.get(id) || new Set();
        for (const neighbour of neighbours) {
            if (assignment.get(neighbour) !== sourceBO) return true;
        }
        return false;
    }

    // requireTargetNeighbour = false autorise les enclaves : la commune basculée
    // n'a pas besoin de toucher la BO cible (la BO source doit rester connexe).
    function isSafeMove(id, targetBO, sourceBO, assignment, adjacency, requireTargetNeighbour = true) {
        if (requireTargetNeighbour) {
            const neighbours = adjacency.get(id) || new Set();
            let hasTargetNeighbour = false;
            neighbours.forEach(neighbour => {
                if (assignment.get(neighbour) === targetBO) hasTargetNeighbour = true;
            });
            if (!hasTargetNeighbour) return false;
        }

        const sourceMembers = [];
        assignment.forEach((bo, commune) => {
            if (bo === sourceBO) sourceMembers.push(commune);
        });
        // La BO source peut déjà contenir des enclaves (non connexe au départ) :
        // la bascule est sûre si elle n'augmente pas le nombre de composantes connexes
        // (la commune retirée n'est pas un point d'articulation).
        const without = sourceMembers.filter(commune => commune !== id);
        return countComponents(without, adjacency) <= countComponents(sourceMembers, adjacency);
    }

    function snapshotLoads(assignment, weights, boNames) {
        const loads = new Map();
        boNames.forEach(bo => loads.set(bo, 0));
        assignment.forEach((bo, id) => {
            loads.set(bo, (loads.get(bo) || 0) + (weights.get(id) || 0));
        });
        return loads;
    }

    function proposalMetrics(loadsBefore, loadsAfter, boNames, activeMembersBefore, activeMembersAfter) {
        const activeBefore = boNames.filter(bo => (activeMembersBefore.get(bo) || 0) > 0);
        const activeAfter = boNames.filter(bo => (activeMembersAfter.get(bo) || 0) > 0);
        const beforeValues = activeBefore.map(bo => loadsBefore.get(bo) || 0);
        const afterValues = activeAfter.map(bo => loadsAfter.get(bo) || 0);
        return {
            spreadBefore: beforeValues.length ? Math.max(...beforeValues) - Math.min(...beforeValues) : 0,
            spreadAfter: afterValues.length ? Math.max(...afterValues) - Math.min(...afterValues) : 0,
            minBefore: beforeValues.length ? Math.min(...beforeValues) : 0,
            maxBefore: beforeValues.length ? Math.max(...beforeValues) : 0,
            minAfter: afterValues.length ? Math.min(...afterValues) : 0,
            maxAfter: afterValues.length ? Math.max(...afterValues) : 0
        };
    }

    function runBalance(options) {
        const weights = options.weights instanceof Map ? options.weights : new Map(Object.entries(options.weights || {}));
        const assignment = options.assignment instanceof Map ? options.assignment : new Map(Object.entries(options.assignment || {}));
        let boNames = Array.isArray(options.boNames) ? [...options.boNames] : Array.from(new Set(Array.from(assignment.values())));
        const adjacency = options.adjacency instanceof Map ? options.adjacency : new Map();
        const agencies = options.agencies instanceof Map ? options.agencies : null;
        // Communes verrouillées (siège de la BO) : elles ne peuvent pas changer de BO.
        const locked = options.locked instanceof Set ? options.locked : new Set();
        // Cibles par BO (ex. moyenne des années précédentes de chaque BO) : le lissage vise
        // chaque BO par rapport à sa propre cible, pas un niveau commun à toutes les BO.
        const targets = options.targets instanceof Map ? options.targets : null;
        const residual = (loads, bo) => (loads.get(bo) || 0) - (targets ? (targets.get(bo) || 0) : 0);
        // allowEnclaves : la commune basculée peut ne pas être limitrophe de la BO cible.
        const allowEnclaves = options.allowEnclaves === true;
        const maxIterations = Math.min(Number(options.maxIterations) || 400, 400);

        const working = new Map(assignment);
        const moved = new Set();
        const blockedPairs = new Set();
        const moves = [];

        const boMembers = () => {
            const result = new Map();
            boNames.forEach(bo => result.set(bo, []));
            working.forEach((bo, id) => {
                if (!result.has(bo)) result.set(bo, []);
                result.get(bo).push(id);
            });
            return result;
        };

        const activeMembersBefore = new Map();
        boNames.forEach(bo => activeMembersBefore.set(bo, 0));
        working.forEach(bo => activeMembersBefore.set(bo, (activeMembersBefore.get(bo) || 0) + 1));
        const loadsBefore = snapshotLoads(working, weights, boNames);

        for (let iteration = 0; iteration < maxIterations; iteration += 1) {
            const loads = snapshotLoads(working, weights, boNames);
            const members = boMembers();
            const candidates = [];

            for (const h of boNames) {
                if ((members.get(h) || []).length === 0) continue;
                for (const l of boNames) {
                    if (h === l || (members.get(l) || []).length === 0) continue;
                    // Agence connue des deux côtés et identique : sinon la paire est exclue.
                    if (agencies) {
                        const agencyH = agencies.get(h);
                        const agencyL = agencies.get(l);
                        if (agencyH === undefined || agencyL === undefined || agencyH !== agencyL) continue;
                    }

                    const pairKey = [h, l].sort().join("\u0001");
                    if (blockedPairs.has(pairKey)) continue;

                    const gap = residual(loads, h) - residual(loads, l);
                    if (gap <= 0) continue;

                    let best = null;
                    for (const id of (members.get(h) || [])) {
                        if (moved.has(id) || locked.has(id)) continue;
                        const w = weights.get(id) || 0;
                        if (!(w > 0 && w < gap)) continue;
                        if (!isSafeMove(id, l, h, working, adjacency, !allowEnclaves)) continue;
                        if (!allowEnclaves) {
                            const neighbours = adjacency.get(id) || new Set();
                            let touchesL = false;
                            neighbours.forEach(neighbour => { if (working.get(neighbour) === l) touchesL = true; });
                            if (!touchesL) continue; // limitrophe de la BO cible
                            if (!isOnSourcePeriphery(id, h, working, adjacency)) continue; // pas de trou au cœur de la BO source
                        }
                        const fit = Math.abs(gap - 2 * w);
                        if (!best || fit < best.fit || (fit === best.fit && Math.abs(w) > Math.abs(weights.get(best.id) || 0))) {
                            best = { id, w, fit, from: h, to: l, gap };
                        }
                    }

                    for (const id of (members.get(l) || [])) {
                        if (moved.has(id) || locked.has(id)) continue;
                        const w = weights.get(id) || 0;
                        if (!(w < 0 && -w < gap)) continue;
                        if (!isSafeMove(id, h, l, working, adjacency, !allowEnclaves)) continue;
                        if (!allowEnclaves) {
                            let touchesH = false;
                            (adjacency.get(id) || new Set()).forEach(neighbour => { if (working.get(neighbour) === h) touchesH = true; });
                            if (!touchesH) continue;
                        }
                        const fit = Math.abs(gap - 2 * Math.abs(w));
                        if (!best || fit < best.fit || (fit === best.fit && Math.abs(w) > Math.abs(weights.get(best.id) || 0))) {
                            best = { id, w, fit, from: l, to: h, gap };
                        }
                    }

                    if (!best) blockedPairs.add(pairKey);
                    else candidates.push(best);
                }
            }

            if (candidates.length === 0) break;

            candidates.sort((a, b) => b.gap - a.gap || a.fit - b.fit);
            const chosen = candidates[0];
            working.set(chosen.id, chosen.to);
            moved.add(chosen.id);
            moves.push({
                insee: chosen.id,
                from: chosen.from,
                to: chosen.to,
                weight: chosen.w,
                gapBefore: chosen.gap,
                value: Math.abs(chosen.w)
            });
        }

        const activeMembersAfter = new Map();
        boNames.forEach(bo => activeMembersAfter.set(bo, 0));
        working.forEach(bo => activeMembersAfter.set(bo, (activeMembersAfter.get(bo) || 0) + 1));
        const loadsAfter = snapshotLoads(working, weights, boNames);

        // Avec des cibles par BO, les métriques portent sur les résidus (charge − cible).
        const metricsBefore = targets
            ? new Map(Array.from(loadsBefore, ([bo, v]) => [bo, v - (targets.get(bo) || 0)]))
            : loadsBefore;
        const metricsAfter = targets
            ? new Map(Array.from(loadsAfter, ([bo, v]) => [bo, v - (targets.get(bo) || 0)]))
            : loadsAfter;

        return {
            assignment: working,
            moves,
            metrics: proposalMetrics(metricsBefore, metricsAfter, boNames, activeMembersBefore, activeMembersAfter)
        };
    }

    function parseChantierValue(value) {
        // Zéro ou vide signifie qu'il n'y a pas de charge exploitable.
        // Les sources doivent être positives, mais leur différence peut être négative.
        if (value === null || value === undefined || value === "") return null;
        const normalized = String(value).trim().replace(/\s/g, "").replace(",", ".");
        if (!normalized) return null;
        const number = Number(normalized);
        return Number.isFinite(number) && number > 0 ? number : null;
    }

    // Dérive d'une commune = colonne « projetée » − colonne « historique ».
    // `columns` = { historical, projected } (noms de colonnes choisis). Sans colonnes, on retombe
    // sur la détection historique par propriétés connues (travaux2024, "2026 projeté", etc.).
    function calculateDrift(p, columns) {
        let projectedValue;
        let historicalValue;
        if (columns && (columns.projected || columns.historical)) {
            projectedValue = columns.projected ? p[columns.projected] : null;
            historicalValue = columns.historical ? p[columns.historical] : null;
        } else {
            projectedValue = p.travaux2026Projete
                ?? p["2026 projeté"]
                ?? p["2026 projetée"]
                ?? p["2026 projete"]
                ?? p["2026Projete"]
                ?? p["2026"];
            historicalValue = p.travaux2024
                ?? p["2024"];
        }
        const projected = parseChantierValue(projectedValue);
        const historical = parseChantierValue(historicalValue);
        return projected !== null && historical !== null ? projected - historical : 0;
    }

    // isYearVisible (facultatif) : en mode incidents, ne compte que les années affichées.
    function calculateWeights(features, mode, columns, isYearVisible) {
        const weights = new Map();
        features.forEach(feature => {
            const p = feature.properties || {};
            const id = getCommuneInsee(p);
            if (!id) return;
            let weight = 0;
            if (mode === "incidents") {
                const accidents = p.accidents || {};
                Object.entries(accidents).forEach(([year, value]) => {
                    if (typeof isYearVisible === "function" && !isYearVisible(year)) return;
                    weight += Number(value) || 0;
                });
            } else if (mode === "chantiers") {
                // Nombre de chantiers de l'année affichée (columns.metric) :
                // objectif = aplatir ce nombre par BO, sans se soucier de la dérive.
                const metric = columns && columns.metric;
                const parsed = metric ? parseChantierValue(p[metric]) : null;
                weight = parsed !== null ? parsed : 0;
            } else {
                weight = calculateDrift(p, columns);
            }
            weights.set(id, Number.isFinite(weight) ? weight : 0);
        });
        return weights;
    }


    function enclaveList(assignment, adjacency) {
        const result = [];
        const boGroups = new Map();
        assignment.forEach((bo, id) => {
            if (!boGroups.has(bo)) boGroups.set(bo, []);
            boGroups.get(bo).push(id);
        });
        boGroups.forEach(members => {
            if (members.length <= 1) return;
            // Composantes connexes de la BO ; la principale = la plus grande.
            // Seules les communes HORS de la composante principale sont des enclaves
            // (et non toutes les communes de la BO dès qu'elle est non connexe).
            const allowed = new Set(members);
            const seen = new Set();
            const components = [];
            for (const start of members) {
                if (seen.has(start)) continue;
                const comp = [];
                const queue = [start];
                seen.add(start);
                while (queue.length) {
                    const id = queue.shift();
                    comp.push(id);
                    (adjacency.get(id) || new Set()).forEach(neighbour => {
                        if (allowed.has(neighbour) && !seen.has(neighbour)) {
                            seen.add(neighbour);
                            queue.push(neighbour);
                        }
                    });
                }
                components.push(comp);
            }
            if (components.length <= 1) return;
            let main = components[0];
            components.forEach(c => { if (c.length > main.length) main = c; });
            const mainSet = new Set(main);
            members.forEach(id => { if (!mainSet.has(id)) result.push(id); });
        });
        return Array.from(new Set(result));
    }

    return { buildAdjacency, runBalance, calculateWeights, calculateDrift, isConnected, countComponents, isSafeMove, isOnSourcePeriphery, enclaveList, boundarySegments, sharedBorderLength, collinearOverlapLength, ADJACENCY_EPSILON };
});