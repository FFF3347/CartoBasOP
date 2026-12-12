(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BOPropose = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    // Tolérance d'adjacence (~50 m) : absorbe les écarts introduits par la simplification
    // des contours (deux communes voisines peuvent ne plus partager de segment exact).
    const ADJACENCY_EPSILON = 5e-4;

    function bboxesTouch(a, b) {
        return a[2] >= b[0] - ADJACENCY_EPSILON
            && b[2] >= a[0] - ADJACENCY_EPSILON
            && a[3] >= b[1] - ADJACENCY_EPSILON
            && b[3] >= a[1] - ADJACENCY_EPSILON;
    }

    function buildAdjacency(features) {
        const result = new Map();
        const geometries = features.map(feature => {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            const walk = coords => {
                if (typeof coords[0] === "number") {
                    if (coords[0] < minX) minX = coords[0];
                    if (coords[0] > maxX) maxX = coords[0];
                    if (coords[1] < minY) minY = coords[1];
                    if (coords[1] > maxY) maxY = coords[1];
                } else {
                    coords.forEach(walk);
                }
            };
            try {
                walk(feature.geometry && feature.geometry.coordinates);
            } catch (err) {}
            return {
                id: String(feature.properties && (feature.properties.insee || feature.properties.code || feature.properties.CODE_INSEE) || ""),
                bbox: [minX, minY, maxX, maxY]
            };
        }).filter(item => item.id);

        geometries.forEach(item => result.set(item.id, new Set()));

        for (let i = 0; i < geometries.length; i += 1) {
            for (let j = i + 1; j < geometries.length; j += 1) {
                // Limitrophe = boîtes englobantes qui se touchent (robuste aux contours simplifiés).
                if (!bboxesTouch(geometries[i].bbox, geometries[j].bbox)) continue;
                result.get(geometries[i].id).add(geometries[j].id);
                result.get(geometries[j].id).add(geometries[i].id);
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
                            if (!touchesL) continue;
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
            if (members.length > 1 && !isConnected(members, adjacency)) {
                members.forEach(id => result.push(id));
            }
        });
        return Array.from(new Set(result));
    }

    return { buildAdjacency, runBalance, calculateWeights, calculateDrift, isConnected, countComponents, isSafeMove, enclaveList, boundarySegments };
});