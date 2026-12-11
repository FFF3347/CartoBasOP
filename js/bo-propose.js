(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BOPropose = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    function buildAdjacency(features) {
        const result = new Map();
        const geometries = features.map(feature => {
            const rings = boundarySegments(feature.geometry);
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            rings.forEach(segment => {
                segment.forEach(point => {
                    minX = Math.min(minX, point[0]);
                    minY = Math.min(minY, point[1]);
                    maxX = Math.max(maxX, point[0]);
                    maxY = Math.max(maxY, point[1]);
                });
            });
            return {
                id: String(feature.properties && (feature.properties.insee || feature.properties.code || feature.properties.CODE_INSEE) || ""),
                rings,
                bbox: [minX, minY, maxX, maxY]
            };
        }).filter(item => item.id);

        geometries.forEach(item => result.set(item.id, new Set()));

        for (let i = 0; i < geometries.length; i += 1) {
            for (let j = i + 1; j < geometries.length; j += 1) {
                const a = geometries[i].bbox;
                const b = geometries[j].bbox;
                if (a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]) continue;
                if (segmentsTouchArea(geometries[i].rings, geometries[j].rings)) {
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

    function segmentsTouchArea(aSegments, bSegments) {
        for (const a of aSegments) {
            for (const b of bSegments) {
                if (segmentOverlapLength(a, b) > 1e-9) return true;
            }
        }
        return false;
    }

    function cross(a, b, c) {
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    }

    function segmentOverlapLength(a, b) {
        const r = [a[1][0] - a[0][0], a[1][1] - a[0][1]];
        const s = [b[1][0] - b[0][0], b[1][1] - b[0][1]];
        const crossRS = cross([0, 0], r, s);
        const qp = [b[0][0] - a[0][0], b[0][1] - a[0][1]];

        if (Math.abs(crossRS) < 1e-10) {
            if (Math.abs(cross([0, 0], r, qp)) >= 1e-10) return 0;
            const rr = r[0] * r[0] + r[1] * r[1];
            if (rr < 1e-18) return 0;
            const t0 = ((b[0][0] - a[0][0]) * r[0] + (b[0][1] - a[0][1]) * r[1]) / rr;
            const t1 = ((b[1][0] - a[0][0]) * r[0] + (b[1][1] - a[0][1]) * r[1]) / rr;
            const lo = Math.max(0, Math.min(t0, t1));
            const hi = Math.min(1, Math.max(t0, t1));
            if (hi <= lo) return 0;
            return Math.sqrt(rr) * (hi - lo);
        }
        return 0;
    }

    function isConnected(members, adjacency) {
        if (!members || members.length === 0) return true;
        const allowed = new Set(members);
        const start = members[0];
        const seen = new Set([start]);
        const queue = [start];
        while (queue.length) {
            const id = queue.shift();
            const neighbours = adjacency.get(id) || new Set();
            neighbours.forEach(neighbour => {
                if (allowed.has(neighbour) && !seen.has(neighbour)) {
                    seen.add(neighbour);
                    queue.push(neighbour);
                }
            });
        }
        return seen.size === members.length;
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
            if (bo === sourceBO && commune !== id) sourceMembers.push(commune);
        });
        return isConnected(sourceMembers, adjacency);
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

                    const gap = (loads.get(h) || 0) - (loads.get(l) || 0);
                    if (gap <= 0) continue;

                    let best = null;
                    for (const id of (members.get(h) || [])) {
                        if (moved.has(id)) continue;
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
                        if (moved.has(id)) continue;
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

        return {
            assignment: working,
            moves,
            metrics: proposalMetrics(loadsBefore, loadsAfter, boNames, activeMembersBefore, activeMembersAfter)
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
            const id = getId(p);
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

    function getId(properties) {
        return String(properties.insee || properties.code || properties.CODE_INSEE || "").trim();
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

    return { buildAdjacency, runBalance, calculateWeights, calculateDrift, isConnected, isSafeMove, enclaveList, boundarySegments };
});