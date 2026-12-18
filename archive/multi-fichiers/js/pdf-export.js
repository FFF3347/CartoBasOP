/* ==========================================================================
   CartoBasOp - Export PDF du dossier (js/pdf-export.js)
   Dossier PDF : cartes globales avant/après, cartes par BO avant/après,
   liste des communes basculées, nb de communes et de chantiers par BO (avant/après).
   ========================================================================== */
(function () {
    "use strict";

    // Nombre d'incidents d'une commune (toutes les années importées — l'export n'est pas filtré par l'affichage).
    function countVisibleIncidents(p) {
        const accidents = (p && p.accidents) || {};
        let total = 0;
        Object.entries(accidents).forEach(([, value]) => {
            total += Number(value) || 0;
        });
        return total;
    }

    // Partie pure (testable sans DOM) : agrégats avant/après, bascules + indicateurs complémentaires.
    function computeDossierData() {
        const features = (AppState.communesData && AppState.communesData.features) || [];
        const agencies = typeof getBOAgencies === "function" ? getBOAgencies() : new Map();
        const none = typeof DEFAULT_BO === "string" ? DEFAULT_BO : "Hors périmètre BO";
        const metric = AppState.currentMetric || null;
        const targets = (typeof window.computeBOTargetsFromHistory === "function")
            ? window.computeBOTargetsFromHistory()
            : null;

        const moves = [];
        // Siège de chaque BO = commune dont le nom correspond à la BO (même règle que computeLockedCommunes).
        const featureCenter = feature => {
            const bb = geometryBBox(feature && feature.geometry);
            if (!Number.isFinite(bb[0])) return null;
            return [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
        };
        const featureByInsee = new Map(features.map(f => [getCommuneInsee(f.properties || {}), f]));
        const seatCoordsByBO = {};
        // RÈGLE UNIQUE partagée avec le badge « Inter-vallées » : siège de BO = commune nommée comme la BO,
        // à défaut 1ère commune de la BO (Vallees.seatFeatureOfBO). Repli inline si le module vallées est absent.
        const Vseat = (typeof window !== "undefined") ? window.Vallees : null;
        if (Vseat && typeof Vseat.seatFeatureOfBO === "function" && typeof Vseat.centerOf === "function") {
            const seenBO = new Set();
            features.forEach(f => {
                const bo = (f.properties && f.properties.bo) || "";
                if (!bo || seenBO.has(bo)) return;
                seenBO.add(bo);
                const seat = Vseat.seatFeatureOfBO(features, bo);
                if (seat) {
                    const c = Vseat.centerOf(seat);
                    if (c) seatCoordsByBO[bo] = c;
                }
            });
        } else {
            const normBO = s => stripAccents(s ?? "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase().replace(/^bo\s+/, "");
            features.forEach(feature => {
                const p = feature.properties || {};
                const nb = normBO(p.bo || "");
                const nc = normBO(p.nom || "");
                if (p.bo && nb && nc && (nc === nb || nc.startsWith(nb + " "))) {
                    if (!seatCoordsByBO[p.bo]) seatCoordsByBO[p.bo] = featureCenter(feature);
                }
            });
        }
        const communesBefore = {};
        const communesAfter = {};
        const chantiersBefore = {};
        const chantiersAfter = {};
        const incidentsBefore = {};
        const incidentsAfter = {};
        const incidentsBeforeByYear = {};
        const incidentsAfterByYear = {};
        const incidentYears = new Set();
        const aiCommunesBefore = {};
        const aiCommunesAfter = {};
        const aiChantiersBefore = {};
        const aiChantiersAfter = {};
        const moveMatrix = {};
        const enclavesByBO = {};
        const enclaveSet = Array.isArray(AppState.proposalEnclaves) ? new Set(AppState.proposalEnclaves) : new Set();
        // Règle valable pour tout l'export : seules les BO cochées (visibles) sont prises en compte.
        const visibleBOs = AppState.visibleBOs instanceof Set ? AppState.visibleBOs : null;
        const boVisible = bo => !visibleBOs || visibleBOs.has(bo);

        features.forEach(feature => {
            const p = feature.properties || {};
            const insee = getCommuneInsee(p);
            const boAfter = p.bo || none;
            const boBefore = p.originalBO || boAfter;
            const beforeVisible = boVisible(boBefore);
            const afterVisible = boVisible(boAfter);
            if (!beforeVisible && !afterVisible) return;
            const aiBefore = agencies.get(boBefore) || "—";
            const aiAfter = agencies.get(boAfter) || "—";

            if (beforeVisible) {
                communesBefore[boBefore] = (communesBefore[boBefore] || 0) + 1;
                aiCommunesBefore[aiBefore] = (aiCommunesBefore[aiBefore] || 0) + 1;
            }
            if (afterVisible) {
                communesAfter[boAfter] = (communesAfter[boAfter] || 0) + 1;
                aiCommunesAfter[aiAfter] = (aiCommunesAfter[aiAfter] || 0) + 1;
            }

            const inc = countVisibleIncidents(p);
            if (beforeVisible) incidentsBefore[boBefore] = (incidentsBefore[boBefore] || 0) + inc;
            if (afterVisible) incidentsAfter[boAfter] = (incidentsAfter[boAfter] || 0) + inc;

            // Détail par année d'incident.
            const accidents = p.accidents || {};
            Object.entries(accidents).forEach(([year, value]) => {
                const n = Number(value) || 0;
                if (!n) return;
                incidentYears.add(String(year));
                if (beforeVisible) {
                    if (!incidentsBeforeByYear[boBefore]) incidentsBeforeByYear[boBefore] = {};
                    incidentsBeforeByYear[boBefore][year] = (incidentsBeforeByYear[boBefore][year] || 0) + n;
                }
                if (afterVisible) {
                    if (!incidentsAfterByYear[boAfter]) incidentsAfterByYear[boAfter] = {};
                    incidentsAfterByYear[boAfter][year] = (incidentsAfterByYear[boAfter][year] || 0) + n;
                }
            });

            if (metric) {
                const num = Number(p[metric]);
                if (Number.isFinite(num)) {
                    if (beforeVisible) {
                        chantiersBefore[boBefore] = (chantiersBefore[boBefore] || 0) + num;
                        aiChantiersBefore[aiBefore] = (aiChantiersBefore[aiBefore] || 0) + num;
                    }
                    if (afterVisible) {
                        chantiersAfter[boAfter] = (chantiersAfter[boAfter] || 0) + num;
                        aiChantiersAfter[aiAfter] = (aiChantiersAfter[aiAfter] || 0) + num;
                    }
                }
            }

            if (boBefore !== boAfter && beforeVisible && afterVisible) {
                const fc = featureCenter(featureByInsee.get(insee));
                const V = window.Vallees;
                const seatBefore = seatCoordsByBO[boBefore] || null;
                const seatAfter = seatCoordsByBO[boAfter] || null;
                const colB = (V && fc && seatBefore) ? V.colOnSegment(fc, seatBefore) : null;
                const colA = (V && fc && seatAfter) ? V.colOnSegment(fc, seatAfter) : null;
                const ivBefore = !!colB;
                const ivAfter = !!colA;
                const penalty = V ? V.colPenaltyMin() : 0;
                let driveBefore = (fc && seatBefore) ? estimateDriveMinutes(fc, seatBefore) : null;
                let driveAfter = (fc && seatAfter) ? estimateDriveMinutes(fc, seatAfter) : null;
                if (ivBefore && driveBefore != null) driveBefore += penalty; // estimation : +X min par trajet inter-vallées
                if (ivAfter && driveAfter != null) driveAfter += penalty;
                moves.push({
                    insee,
                    commune: getCommuneName(p),
                    boBefore,
                    boAfter,
                    aiBefore: agencies.get(boBefore) || "",
                    aiAfter: agencies.get(boAfter) || "",
                    enclave: enclaveSet.has(insee) ? "oui" : "non",
                    driveBefore,
                    driveAfter,
                    driveSourceBefore: "est",
                    driveSourceAfter: "est",
                    center: fc,
                    interValleyBefore: ivBefore,
                    interValleyAfter: ivAfter,
                    colAfter: colA ? colA.nom : null
                });
                if (!moveMatrix[boBefore]) moveMatrix[boBefore] = {};
                moveMatrix[boBefore][boAfter] = (moveMatrix[boBefore][boAfter] || 0) + 1;
            }

            if (enclaveSet.has(insee) && afterVisible) {
                enclavesByBO[boAfter] = (enclavesByBO[boAfter] || 0) + 1;
            }
        });

        // Top sièges / causes des incidents importés, avec détail par année.
        const siegeByYear = {};
        const causeByYear = {};
        const rowYear = row => {
            if (window.IncidentYears && typeof window.IncidentYears.getYear === "function") {
                const y = window.IncidentYears.getYear(row);
                if (y) return String(y);
            }
            const m = String(row["Date-heure"] ?? "").match(/(\d{4})/);
            return m ? m[1] : "—";
        };
        let exportedIncidents = 0;
        if (Array.isArray(AppState.incidentData)) {
            AppState.incidentData.forEach(row => {
                // Règle valable pour tout l'export : uniquement les incidents du périmètre affiché
                // ET dont la commune rattachée appartient à une BO cochée (affichée) — avant ou après bascule.
                if (!row.__matchedPerimeter) return;
                const mp = row.__match && row.__match.feature && row.__match.feature.properties;
                if (mp) {
                    const boNow = mp.bo;
                    const boOrig = mp.originalBO || boNow;
                    if (!boVisible(boNow) && !boVisible(boOrig)) return;
                }
                exportedIncidents += 1;
                const year = rowYear(row);
                incidentYears.add(year);
                const siege = String(row["Siege"] ?? "").trim();
                const cause = String(row["Cause"] ?? "").trim();
                if (siege) {
                    if (!siegeByYear[siege]) siegeByYear[siege] = {};
                    siegeByYear[siege][year] = (siegeByYear[siege][year] || 0) + 1;
                }
                if (cause) {
                    if (!causeByYear[cause]) causeByYear[cause] = {};
                    causeByYear[cause][year] = (causeByYear[cause][year] || 0) + 1;
                }
            });
        }
        const topWithYears = (byYearMap, years) => Object.entries(byYearMap)
            .map(([label, byYear]) => {
                const total = Object.values(byYear).reduce((s, v) => s + v, 0);
                const present = years.filter(y => byYear[y]);
                const first = present.length ? byYear[present[0]] : 0;
                const last = present.length ? byYear[present[present.length - 1]] : 0;
                const variation = first > 0 ? `${(((last - first) / first) * 100).toFixed(0)} %` : "—";
                return { label, byYear, total, variation };
            })
            .sort((a, b) => b.total - a.total)
            .slice(0, 5);

        // Tri des bascules par Ancienne BO, puis par commune.
        moves.sort((a, b) => String(a.boBefore || "").localeCompare(String(b.boBefore || ""), "fr")
            || String(a.commune || "").localeCompare(String(b.commune || ""), "fr"));

        return {
            moves,
            seatCoordsByBO,
            matchedIncidents: AppState.matchedIncidentsCount ?? 0,
            matchedProximity: AppState.matchedProximityCount ?? 0,
            exportedIncidents,
            communesBefore, communesAfter, chantiersBefore, chantiersAfter,
            incidentsBefore, incidentsAfter, incidentsBeforeByYear, incidentsAfterByYear,
            incidentYears: Array.from(incidentYears).sort((a, b) => a.localeCompare(b, "fr")),
            aiCommunesBefore, aiCommunesAfter, aiChantiersBefore, aiChantiersAfter,
            moveMatrix, enclavesByBO,
            siegeTop: topWithYears(siegeByYear, Array.from(incidentYears).sort((a, b) => a.localeCompare(b, "fr"))),
            causeTop: topWithYears(causeByYear, Array.from(incidentYears).sort((a, b) => a.localeCompare(b, "fr"))),
            targets, metric
        };
    }


    // Rendu vectoriel de la carte sur un canvas (deterministe, sans dépendance aux tuiles :
    // évite les captures noires et allège le PDF). useOriginal=true affiche les BO d'origine.
    function renderMapCanvas(useOriginal, bounds, onlyBO, onlyMoved) {
        const W = 1400;
        const H = 980;
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, W, H);

        const minLng = bounds.getWest();
        const maxLng = bounds.getEast();
        const minLat = bounds.getSouth();
        const maxLat = bounds.getNorth();
        const pad = 34;
        const cosLat = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
        // Échelle unique (conservation du format) + centrage dans le canvas.
        const spanX = Math.max(1e-9, (maxLng - minLng) * cosLat);
        const spanY = Math.max(1e-9, maxLat - minLat);
        const scale = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY);
        const offsetX = (W - spanX * scale) / 2;
        const offsetY = (H - spanY * scale) / 2;
        const project = (lng, lat) => [offsetX + (lng - minLng) * cosLat * scale, H - (offsetY + (lat - minLat) * scale)];

        const features = AppState.communesData.features;
        const saved = features.map(f => (f.properties || {}).bo);
        // Mémorisé avant le swap useOriginal : une commune "basculée" reste basculée dans les deux états.
        const movedFlags = features.map(f => {
            const p = f.properties || {};
            return !!(p.originalBO && p.bo && p.bo !== p.originalBO);
        });
        if (useOriginal) {
            features.forEach(f => {
                const p = f.properties || (f.properties = {});
                p.bo = p.originalBO || p.bo;
            });
        }

        const noneBO = typeof DEFAULT_BO === "string" ? DEFAULT_BO : "Hors périmètre BO";
        features.forEach((feature, i) => {
            if (!feature.geometry) return;
            // Carte par BO : on n'affiche que et seulement la BO concernée.
            if (onlyBO && ((feature.properties || {}).bo || noneBO) !== onlyBO) return;
            // Carte des bascules : seules les communes basculées (visibles) sont dessinées.
            if (onlyMoved) {
                const id = (feature.properties || {}).insee || (feature.properties || {}).code || (feature.properties || {}).CODE_INSEE || "";
                const ok = onlyMoved === true ? movedFlags[i] : onlyMoved.has(String(id));
                if (!ok || !movedFlags[i]) return;
            }
            const style = typeof getCommuneStyle === "function" ? getCommuneStyle(feature) : { fillColor: "#334155", color: "#64748b", weight: 1, fillOpacity: 0.8 };
            const polys = feature.geometry.type === "Polygon"
                ? [feature.geometry.coordinates]
                : feature.geometry.coordinates;
            ctx.beginPath();
            polys.forEach(poly => {
                poly.forEach(ring => {
                    ring.forEach((pt, i) => {
                        const [x, y] = project(pt[0], pt[1]);
                        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                    });
                });
            });
            ctx.closePath();
            ctx.globalAlpha = style.fillOpacity ?? 0.85;
            ctx.fillStyle = style.fillColor || "#334155";
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = style.color || "#64748b";
            ctx.lineWidth = Math.max(1, (style.weight || 2) * 0.7);
            ctx.stroke();
        });

        // Étoile + nom au centre des communes basculées.
        ctx.textAlign = "center";
        features.forEach((feature, i) => {
            if (!feature.geometry || !movedFlags[i]) return;
            if (onlyBO && ((feature.properties || {}).bo || noneBO) !== onlyBO) return;
            if (onlyMoved) {
                const id = String((feature.properties || {}).insee || (feature.properties || {}).code || (feature.properties || {}).CODE_INSEE || "");
                if (!movedFlags[i] || (onlyMoved !== true && !onlyMoved.has(id))) return;
            }
            let center = null;
            try {
                center = turf.centroid(feature).geometry.coordinates;
            } catch (err) {
                try {
                    const bb = turf.bbox(feature);
                    center = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
                } catch (err2) { return; }
            }
            if (!Array.isArray(center) || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return;
            const [cx, cy] = project(center[0], center[1]);
            const R = 11;
            const r = R * 0.45;
            ctx.beginPath();
            for (let k = 0; k < 10; k++) {
                const ang = -Math.PI / 2 + (k * Math.PI) / 5;
                const rad = k % 2 === 0 ? R : r;
                const sx = cx + Math.cos(ang) * rad;
                const sy = cy + Math.sin(ang) * rad;
                if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
            }
            ctx.closePath();
            ctx.fillStyle = "#fbbf24";
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "#0f172a";
            ctx.stroke();

            const name = typeof getCommuneName === "function" ? getCommuneName(feature.properties || {}) : "";
            if (name) {
                ctx.font = "600 13px sans-serif";
                ctx.lineWidth = 3;
                ctx.strokeStyle = "rgba(2,6,23,0.9)";
                ctx.strokeText(name, cx, cy - R - 5);
                ctx.fillStyle = "#fde68a";
                ctx.fillText(name, cx, cy - R - 5);
            }
        });

        features.forEach((f, i) => { if (f.properties) f.properties.bo = saved[i]; });
        return canvas;
    }

    function captureMap(useOriginal, bounds, onlyBO, onlyMoved) {
        const canvas = renderMapCanvas(useOriginal, bounds, onlyBO, onlyMoved);
        // JPEG qualité 0.8 : drastiquement plus léger que le PNG pour les fonds de carte.
        return { dataUrl: canvas.toDataURL("image/jpeg", 0.8), width: canvas.width, height: canvas.height };
    }

    function boundsForBO(bo, useOriginal) {
        const none = typeof DEFAULT_BO === "string" ? DEFAULT_BO : "Hors périmètre BO";
        const bounds = L.latLngBounds([]);
        AppState.communesData.features.forEach(feature => {
            const p = feature.properties || {};
            const b = (useOriginal ? (p.originalBO || p.bo) : p.bo) || none;
            if (b !== bo || !feature.geometry) return;
            try {
                const bb = turf.bbox(feature);
                bounds.extend([bb[1], bb[0]]);
                bounds.extend([bb[3], bb[2]]);
            } catch (err) { /* géométrie invalide ignorée */ }
        });
        return bounds.isValid() ? bounds : null;
    }

    function allCommunesBounds() {
        const bounds = L.latLngBounds([]);
        AppState.communesData.features.forEach(feature => {
            if (!feature.geometry) return;
            try {
                const bb = turf.bbox(feature);
                bounds.extend([bb[1], bb[0]]);
                bounds.extend([bb[3], bb[2]]);
            } catch (err) { /* géométrie invalide ignorée */ }
        });
        return bounds.isValid() ? bounds : null;
    }

    function showProgressOverlay() {
        const div = document.createElement("div");
        div.id = "pdfProgressOverlay";
        div.style.cssText = "position:fixed;inset:0;z-index:5000;background:rgba(2,6,23,0.75);display:flex;align-items:center;justify-content:center;";
        div.innerHTML = `<div style="background:#0f172a;border:1.5px solid #38bdf8;border-radius:16px;padding:36px 52px;text-align:center;color:#e2e8f0;font-size:19px;font-weight:600;box-shadow:0 24px 70px rgba(0,0,0,0.55);">
            <div class="import-spinner" style="margin:0 auto 16px;width:36px;height:36px;border-width:4px;"></div>
            Génération du dossier PDF en cours…<br>
            <small style="color:#94a3b8;font-weight:400;font-size:14px;">Cela prend environ 30 s.</small>
        </div>`;
        document.body.appendChild(div);
        return div;
    }

    // URL du blob PDF courant (pour révoquer l'ancien quand un nouveau dossier est prêt).
    let currentPdfUrl = null;

    // Panneau « dossier prêt » avec un lien <a download> cliquable par l'utilisateur :
    // le clic est un vrai geste utilisateur, donc le navigateur ne bloque pas le
    // téléchargement et n'affiche pas l'invite « télécharger plusieurs fichiers ».
    function showDownloadPanel(url, filename, sizeBytes) {
        if (currentPdfUrl && currentPdfUrl !== url) {
            try { URL.revokeObjectURL(currentPdfUrl); } catch (err) { /* ignore */ }
        }
        currentPdfUrl = url;
        const old = document.getElementById("pdfDownloadPanel");
        if (old) old.remove();
        const ko = Math.max(1, Math.round((sizeBytes || 0) / 1024));
        const safeName = escapeHtml(filename);
        const panel = document.createElement("div");
        panel.id = "pdfDownloadPanel";
        panel.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:6000;display:flex;align-items:center;gap:12px;background:#0f172a;border:1.5px solid #38bdf8;border-radius:12px;padding:10px 16px;color:#e2e8f0;font-size:14px;box-shadow:0 16px 50px rgba(0,0,0,0.5);max-width:92vw;";
        panel.innerHTML = '<span style="white-space:nowrap;">Dossier PDF prêt (' + ko + ' Ko)</span>' +
            '<a id="pdfDownloadLink" href="' + url + '" download="' + safeName + '" style="background:#0369a1;color:#fff;text-decoration:none;font-weight:600;padding:7px 14px;border-radius:8px;white-space:nowrap;">Enregistrer ' + safeName + '</a>' +
            '<button id="pdfDownloadClose" type="button" title="Fermer" style="background:none;border:none;color:#94a3b8;font-size:18px;cursor:pointer;padding:2px 6px;">✕</button>';
        document.body.appendChild(panel);
        const release = () => {
            if (panel.parentNode) panel.parentNode.removeChild(panel);
            if (currentPdfUrl === url) {
                try { URL.revokeObjectURL(url); } catch (err) { /* ignore */ }
                currentPdfUrl = null;
            }
        };
        panel.querySelector("#pdfDownloadLink").addEventListener("click", () => {
            console.log("[PDF] téléchargement lancé par clic utilisateur -> " + filename);
            // Laisse le temps au téléchargement de démarrer, puis nettoie.
            setTimeout(release, 20000);
        });
        panel.querySelector("#pdfDownloadClose").addEventListener("click", release);
        // Le panneau disparaît de lui-même au bout de 5 min s'il n'est pas utilisé.
        setTimeout(() => { if (panel.parentNode) release(); }, 300000);
        return panel;
    }

    // Image d'un graphique de l'outil : fond sombre identique au panneau (le texte clair reste lisible sur le PDF).
    function chartDataUrl(canvas) {
        const tmp = document.createElement("canvas");
        tmp.width = canvas.width;
        tmp.height = canvas.height;
        const ctx = tmp.getContext("2d");
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(0, 0, tmp.width, tmp.height);
        ctx.drawImage(canvas, 0, 0);
        return { dataUrl: tmp.toDataURL("image/png"), width: canvas.width, height: canvas.height };
    }

    function addImageFit(doc, img, x, y, maxW, maxH) {
        const ratio = img.height / Math.max(1, img.width);
        let w = maxW;
        let h = w * ratio;
        if (h > maxH) {
            h = maxH;
            w = h / ratio;
        }
        doc.addImage(img.dataUrl, "PNG", x, y, w, h);
        return h;
    }

    // Couleur d'une cellule « Ch./agent » : dégradé vert (minimum) -> orange (maximum).
    // Retourne [r,g,b] pour jsPDF, ou null si la valeur n'est pas numérique.
    function chantierAgentColor(value, min, max) {
        if (value == null || !Number.isFinite(Number(value))) return null;
        const v = Number(value);
        const lo = [22, 163, 74];   // vert #16a34a (minimum)
        const hi = [249, 115, 22];  // orange #f97316 (maximum)
        const range = max - min;
        const t = range > 0 ? Math.min(1, Math.max(0, (v - min) / range)) : 0;
        return lo.map((c, i) => Math.round(c + (hi[i] - c) * t));
    }

    function addTable(doc, title, head, body, startY, extra) {
        // Titre solidaire du tableau : si le bloc titre+tableau ne tient pas dans la page,
        // on saute une page AVANT d'imprimer le titre (sinon le titre resterait seul en bas de page).
        const pageH = doc.internal.pageSize.getHeight();
        const margin = 12;
        const rowH = 5.2; // fontSize 8 + cellPadding 1.5 (mm)
        const estH = 7 + 6 + body.length * rowH + 4; // titre + en-tête + lignes + marge
        if (startY > margin + 8 && startY + estH > pageH - margin) {
            doc.addPage();
            startY = margin + 4;
        }
        doc.setFontSize(12);
        doc.text(title, 12, startY);
        doc.autoTable({
            head: [head],
            body,
            startY: startY + 4,
            // Un tableau n'est jamais scindé : s'il ne tient pas sur la page, il passe entier à la suivante.
            pageBreak: "avoid",
            rowPageBreak: "avoid",
            styles: { fontSize: 8, cellPadding: 1.5 },
            headStyles: { fillColor: [3, 105, 161] },
            ...(extra || {})
        });
        return doc.lastAutoTable.finalY;
    }

    // Enrichit data.moves en remplaçant les délais estimés par le vrai temps de conduite OSRM
    // (par lots de 4, timeout 8 s par appel). Hors ligne, les estimations restent en place.
    async function enrichDriveTimes(data, options = {}) {
        const moves = Array.isArray(data.moves) ? data.moves : [];
        const seats = data.seatCoordsByBO || {};
        const chunk = 4;
        for (let i = 0; i < moves.length; i += chunk) {
            await Promise.all(moves.slice(i, i + chunk).map(async m => {
                if (!m.center) return;
                const before = seats[m.boBefore];
                const after = seats[m.boAfter];
                const V = window.Vallees;
                const penalty = V ? V.colPenaltyMin() : 0;
                if (before) {
                    try {
                        const real = await osrmDriveMinutes(m.center, before, options.fetchImpl);
                        if (real !== null) {
                            // Pénalité col aussi sur le temps OSRM : un col franchi ajoute du temps,
                            // même quand le temps est calculé en ligne.
                            m.driveBefore = real + (m.interValleyBefore ? penalty : 0);
                            m.driveSourceBefore = "osrm";
                        }
                    } catch (err) { /* estimation conservée si OSRM indisponible */ }
                }
                if (after) {
                    try {
                        const real = await osrmDriveMinutes(m.center, after, options.fetchImpl);
                        if (real !== null) {
                            m.driveAfter = real + (m.interValleyAfter ? penalty : 0);
                            m.driveSourceAfter = "osrm";
                        }
                    } catch (err) { /* estimation conservée si OSRM indisponible */ }
                }
            }));
        }
        return data;
    }

    // Totaux avant/après du dossier (cohérence globale : somme des tableaux par BO).
    function summarizeTotals(data) {
        const sum = obj => Object.values(obj || {}).reduce((s, v) => s + (Number(v) || 0), 0);
        return {
            communesBefore: sum(data.communesBefore),
            communesAfter: sum(data.communesAfter),
            chantiersBefore: sum(data.chantiersBefore),
            chantiersAfter: sum(data.chantiersAfter),
            incidentsBefore: sum(data.incidentsBefore),
            incidentsAfter: sum(data.incidentsAfter)
        };
    }

    // Ratios par BO « par agent » (chantiers/effectif et incidents/effectif), avant ET après.
    // null si la BO n'a pas d'effectif connu. Partie pure (testable).
    function boEffectifRatios(data) {
        const round1 = v => Math.round(v * 10) / 10;
        const allBOs = Array.from(new Set([
            ...Object.keys(data.chantiersBefore || {}), ...Object.keys(data.chantiersAfter || {}),
            ...Object.keys(data.incidentsBefore || {}), ...Object.keys(data.incidentsAfter || {})
        ]));
        const chantiers = {};
        const incidents = {};
        for (const bo of allBOs) {
            const eff = (typeof getBOEffectif === "function") ? getBOEffectif(bo) : null;
            chantiers[bo] = eff ? { avant: round1((data.chantiersBefore[bo] || 0) / eff), apres: round1((data.chantiersAfter[bo] || 0) / eff) } : { avant: null, apres: null };
            incidents[bo] = eff ? { avant: round1((data.incidentsBefore[bo] || 0) / eff), apres: round1((data.incidentsAfter[bo] || 0) / eff) } : { avant: null, apres: null };
        }
        return { chantiers, incidents };
    }

    let exportInProgress = false;

    async function exportDossier(options = {}) {
        if (exportInProgress) throw new Error("Un export PDF est déjà en cours.");
        exportInProgress = true;
        try {
            return await exportDossierInner(options);
        } finally {
            exportInProgress = false;
        }
    }

    async function exportDossierInner(options = {}) {
        // Contenu du dossier choisi dans le menu d'export : "integral" (défaut) | "sans-cartes" | "cartes-seules".
        const content = (options && options.content) || "integral";
        const withSynthese = content === "integral" || content === "sans-cartes";
        const withMaps = content === "integral" || content === "cartes-seules";
        const JsPDF = window.jspdf && window.jspdf.jsPDF;
        if (!JsPDF) throw new Error("jsPDF n'est pas disponible.");
        if (!AppState.communesData || !Array.isArray(AppState.communesData.features) || !AppState.communesData.features.length) {
            throw new Error("Aucune donnée de communes à exporter.");
        }

        console.log("[PDF] exportDossier : début");
        const data = computeDossierData();
        console.log(`[PDF] données calculées : ${data.moves.length} bascule(s)`);
        // Panneau de progression AVANT toute requête réseau (OSRM) ; finally : jamais bloqué en cas d'erreur.
        const overlay = showProgressOverlay();
        try {
        await enrichDriveTimes(data);
        console.log("[PDF] délais de route enrichis (OSRM/estimations)");
        const doc = new JsPDF({ unit: "mm", format: "a4" });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const margin = 12;
        const contentW = pageW - 2 * margin;
        const none = typeof DEFAULT_BO === "string" ? DEFAULT_BO : "Hors périmètre BO";

        // Page de garde
        doc.setFontSize(18);
        doc.text("Dossier CartoBasOp — reventilation des BO", margin, 24);
        doc.setFontSize(11);
        doc.text(`Département(s) : ${AppState.deptCode || "—"}  ·  Généré le ${new Date().toLocaleString("fr-FR")}`, margin, 33);
        doc.text(`Communes basculées : ${data.moves.length}  ·  Indicateur chantiers : ${data.metric || "—"}`, margin, 40);

        // Histogrammes état initial / état modifié / variation : empilés, pleine largeur, tous à la même taille.
        const cBefore = document.getElementById("statsChartBefore");
        const cAfter = document.getElementById("statsChart");
        const cDelta = document.getElementById("statsChartDelta");
        if (withSynthese && cBefore && cAfter) {
            doc.setFontSize(12);
            doc.text(`Chantiers par BO (${data.metric || "?"}) — état initial, état modifié, variation`, margin, 48);
            const charts = [
                ["État initial", cBefore],
                ["État modifié", cAfter]
            ];
            if (cDelta) charts.push(["Variation (après − avant)", cDelta]);
            let yChart = 56;
            doc.setFontSize(10);
            charts.forEach(([label, c]) => {
                const img = chartDataUrl(c);
                // Toute la largeur de page ; nouvelle page si l'histogramme ne tient plus en hauteur.
                const fullH = contentW * (img.height / Math.max(1, img.width));
                if (yChart + 4 + fullH > pageH - margin) {
                    doc.addPage();
                    yChart = margin + 4;
                }
                doc.text(label, margin, yChart);
                yChart += 4 + addImageFit(doc, img, margin, yChart + 4, contentW, pageH - margin - yChart - 4) + 6;
            });
        }

        if (withSynthese) {
        // Synthèse en page 2 et plus : listes et tableaux AVANT les cartes.
        doc.addPage();
        let cursor = addTable(
            doc,
            `Communes basculées (${data.moves.length})`,
            ["INSEE", "Commune", "Ancienne BO", "Nouvelle BO", "Ancienne AI", "Nouvelle AI", "Enclave", "Délai route (min)"],
            data.moves.map(m => [m.insee, m.commune, m.boBefore, m.boAfter, m.aiBefore, m.aiAfter, m.enclave,
                m.driveAfter == null ? "—" : "~" + m.driveAfter + (m.driveSourceAfter === "osrm" ? " (OSRM)" : " (est.)") + (m.interValleyAfter ? " (vallée" + (m.colAfter ? " via " + m.colAfter : "") + ")" : "")]),
            20
        );
        // Info « passage des vallées » : part des bascules inter-vallées (franchissement de col).
        const ivCount = data.moves.filter(m => m.interValleyAfter).length;
        if (data.moves.length) {
            doc.setFontSize(9);
            doc.text(`Bascules inter-vallées (franchissement de col) : ${ivCount}/${data.moves.length} (${Math.round(100 * ivCount / data.moves.length)} %) — pénalité +${window.Vallees ? window.Vallees.colPenaltyMin() : 20} min par trajet (aussi sur le temps OSRM).`, margin, cursor + 4, { maxWidth: contentW });
            cursor += 8;
        }
        // Note méthodologique : délais calculés entre points géographiques représentatifs
        // (centre de la commune, commune-siège de la BO), pas entre les adresses exactes des BO.
        doc.setFontSize(8);
        doc.text(
            "Délais de route : temps de conduite calculés entre points géographiques représentatifs (centre de la commune et commune-siège de la BO), et non entre les adresses exactes des BO. (OSRM) = temps de conduite réel via le service en ligne OSRM ; (est.) = estimation hors ligne (vol d'oiseau x1,35 / 55 km/h). Si OSRM est indisponible, l'estimation est conservée et le dossier est toujours produit.",
            margin,
            cursor + 4,
            { maxWidth: contentW }
        );
        cursor += 12;

        // Nb de communes par BO avant/après
        const allBOs = Array.from(new Set([...Object.keys(data.communesBefore), ...Object.keys(data.communesAfter)])).sort((a, b) => a.localeCompare(b, "fr"));
        cursor = addTable(
            doc,
            "Nombre de communes par BO — avant / après",
            ["BO", "Avant", "Après"],
            allBOs.map(bo => [bo, String(data.communesBefore[bo] || 0), String(data.communesAfter[bo] || 0)]),
            cursor + 10
        );

        // Nb de chantiers par BO avant/après, avec chantiers par agent avant/après
        if (data.metric) {
            const ratiosC = boEffectifRatios(data).chantiers;
            const allBOs2 = Array.from(new Set([...Object.keys(data.chantiersBefore), ...Object.keys(data.chantiersAfter)])).sort((a, b) => a.localeCompare(b, "fr"));
            // Valeurs « Ch./agent » avant/après par ligne (dégradé vert -> orange sur les 2 colonnes).
            const caAvant = allBOs2.map(bo => (ratiosC[bo] || {}).avant);
            const caApres = allBOs2.map(bo => (ratiosC[bo] || {}).apres);
            const caVals = [...caAvant, ...caApres].filter(v => v != null);
            const caMin = caVals.length ? Math.min(...caVals) : 0;
            const caMax = caVals.length ? Math.max(...caVals) : 0;
            cursor = addTable(
                doc,
                `Nombre de chantiers (${data.metric}) par BO — avant / après`,
                ["BO", "Avant", "Après", "Effectif", "Ch./agent avant", "Ch./agent après"],
                allBOs2.map((bo, i) => {
                    const eff = (typeof getBOEffectif === "function") ? getBOEffectif(bo) : null;
                    return [bo, String(Math.round(data.chantiersBefore[bo] || 0)), String(Math.round(data.chantiersAfter[bo] || 0)), eff == null ? "—" : String(eff), caAvant[i] == null ? "—" : String(caAvant[i]), caApres[i] == null ? "—" : String(caApres[i])];
                }),
                cursor + 10,
                {
                    // Colonnes « Ch./agent » (index 4 et 5) : vert au minimum, orange au maximum.
                    didParseCell: hookData => {
                        if (hookData.section !== "body") return;
                        const vals = hookData.column.index === 4 ? caAvant : (hookData.column.index === 5 ? caApres : null);
                        if (!vals) return;
                        const color = chantierAgentColor(vals[hookData.row.index], caMin, caMax);
                        if (color) hookData.cell.styles.textColor = color;
                    }
                }
            );
        }

        // Incidents HTA par BO, avant/après, avec une colonne par année importée
        const incBOs = Array.from(new Set([...Object.keys(data.incidentsBefore), ...Object.keys(data.incidentsAfter)]))
            .sort((a, b) => a.localeCompare(b, "fr"));
        if (incBOs.length) {
            const years = data.incidentYears || [];
            const varPct = (before, after) => (before > 0 ? `${(((after - before) / before) * 100).toFixed(0)} %` : "—");
            const ratiosInc = boEffectifRatios(data).incidents;
            const incAvant = incBOs.map(bo => (ratiosInc[bo] || {}).avant);
            const incApres = incBOs.map(bo => (ratiosInc[bo] || {}).apres);
            const incVals = [...incAvant, ...incApres].filter(v => v != null);
            const incMin = incVals.length ? Math.min(...incVals) : 0;
            const incMax = incVals.length ? Math.max(...incVals) : 0;
            const head = ["BO", ...years.flatMap(y => [`${y} avant`, `${y} après`]), "Total avant", "Total après", "Var. %", "Inc./agent avant", "Inc./agent après"];
            const body = incBOs.map((bo, i) => [
                bo,
                ...years.flatMap(y => [
                    String((data.incidentsBeforeByYear[bo] || {})[y] || 0),
                    String((data.incidentsAfterByYear[bo] || {})[y] || 0)
                ]),
                String(data.incidentsBefore[bo] || 0),
                String(data.incidentsAfter[bo] || 0),
                varPct(data.incidentsBefore[bo] || 0, data.incidentsAfter[bo] || 0),
                incAvant[i] == null ? "—" : String(incAvant[i]),
                incApres[i] == null ? "—" : String(incApres[i])
            ]);
            cursor = addTable(
                doc,
                `Incidents HTA par BO — avant / après, par année (${years.join(", ") || "toutes années importées"})`,
                head,
                body,
                cursor + 10,
                {
                    // Colonnes « Inc./agent » (2 dernières) : vert au minimum, orange au maximum.
                    didParseCell: hookData => {
                        if (hookData.section !== "body") return;
                        const n = head.length;
                        const vals = hookData.column.index === n - 2 ? incAvant : (hookData.column.index === n - 1 ? incApres : null);
                        if (!vals) return;
                        const color = chantierAgentColor(vals[hookData.row.index], incMin, incMax);
                        if (color) hookData.cell.styles.textColor = color;
                    }
                }
            );
            doc.setFontSize(8);
            doc.text(
                `Rattachement géographique : ${data.matchedIncidents} incident(s) rattachés au périmètre affiché, dont ${data.matchedProximity} par proximité (frontière < 2 km, méthode « proximité »). Export : seuls les ${data.exportedIncidents} incident(s) situés sur une BO affichée (cochée) sont comptés dans ce dossier — les incidents hors périmètre ou hors BO affichées ne sont jamais comptés.`,
                margin,
                cursor + 4,
                { maxWidth: contentW }
            );
            cursor += 8;
        }

        // Indicateurs par AI (Agence Interventions) avant/après
        const aiNames = Array.from(new Set([...Object.keys(data.aiCommunesBefore), ...Object.keys(data.aiCommunesAfter)]))
            .sort((a, b) => a.localeCompare(b, "fr"));
        if (aiNames.length) {
            cursor = addTable(
                doc,
                `Indicateurs par AI — avant / après (chantiers ${data.metric || "—"})`,
                ["AI", "Communes avant", "Communes après", "Chantiers avant", "Chantiers après"],
                aiNames.map(ai => [
                    ai,
                    String(data.aiCommunesBefore[ai] || 0),
                    String(data.aiCommunesAfter[ai] || 0),
                    String(Math.round(data.aiChantiersBefore[ai] || 0)),
                    String(Math.round(data.aiChantiersAfter[ai] || 0))
                ]),
                cursor + 10
            );
        }

        // Enclaves par BO après bascule
        const enclaveBOs = Object.keys(data.enclavesByBO).sort((a, b) => a.localeCompare(b, "fr"));
        if (enclaveBOs.length) {
            cursor = addTable(
                doc,
                "Communes enclavées par BO (après bascule)",
                ["BO", "Nb enclavées"],
                enclaveBOs.map(bo => [bo, String(data.enclavesByBO[bo])]),
                cursor + 10
            );
        }

        // Top sièges et causes d'incidents, avec nb par année et variation
        const topYears = data.incidentYears || [];
        if (data.siegeTop.length) {
            cursor = addTable(
                doc,
                `Top 5 des sièges d'incidents (${topYears.join(", ") || "toutes années"})`,
                ["Siège", ...topYears, "Total", "Var. %"],
                data.siegeTop.map(t => [t.label, ...topYears.map(y => String(t.byYear[y] || 0)), String(t.total), t.variation]),
                cursor + 10
            );
        }
        if (data.causeTop.length) {
            cursor = addTable(
                doc,
                `Top 5 des causes d'incidents (${topYears.join(", ") || "toutes années"})`,
                ["Cause", ...topYears, "Total", "Var. %"],
                data.causeTop.map(t => [t.label, ...topYears.map(y => String(t.byYear[y] || 0)), String(t.total), t.variation]),
                cursor + 10
            );
        }

        // Part relative de chaque BO dans le total des chantiers (%)
        const totalCBefore = Object.values(data.chantiersBefore).reduce((s, v) => s + v, 0);
        const totalCAfter = Object.values(data.chantiersAfter).reduce((s, v) => s + v, 0);
        const allBOs3 = Array.from(new Set([...Object.keys(data.chantiersBefore), ...Object.keys(data.chantiersAfter)]))
            .sort((a, b) => a.localeCompare(b, "fr"));
        if (allBOs3.length && data.metric) {
            const pct = (v, t) => (t > 0 ? `${((v / t) * 100).toFixed(1)} %` : "—");
            cursor = addTable(
                doc,
                `Part de chaque BO dans le total des chantiers (${data.metric}) — avant / après`,
                ["BO", "% avant", "% après"],
                allBOs3.map(bo => [bo, pct(data.chantiersBefore[bo] || 0, totalCBefore), pct(data.chantiersAfter[bo] || 0, totalCAfter)]),
                cursor + 10
            );
        }

        }

        if (withMaps) {
        // Cartes globales avant / après (rendu vectoriel, JPEG), à la fin du dossier
        doc.addPage();
        doc.setFontSize(14);
        const firstMapPage = doc.getNumberOfPages(); // addPage() vient d'ajouter la 1ère page carte
        doc.text("Carte globale", margin, 18);
        const globalBounds = allCommunesBounds();
        // Carte globale : uniquement l'état modifié (l'état initial reste dans les cartes par BO).
        const imgAfter = globalBounds ? captureMap(false, globalBounds) : null;
        doc.setFontSize(11);
        if (imgAfter) {
            doc.text("État modifié", margin, 28);
            addImageFit(doc, imgAfter, margin, 32, contentW, pageH - 40 - 32);
        }

        // Carte des communes basculées seules (étoiles + noms), avant les cartes par BO
        if (data.moves.length && globalBounds) {
            doc.addPage();
            doc.setFontSize(14);
            doc.text(`Communes basculées (${data.moves.length}) — étoiles`, margin, 18);
            const imgMoves = captureMap(false, globalBounds, null, new Set(data.moves.map(m => m.insee)));
            addImageFit(doc, imgMoves, margin, 24, contentW, pageH - 24 - margin);
        }

        // Cartes par BO avant/après — uniquement les BO cochées (visibles)
        const bos = Array.from(new Set([...Object.keys(data.communesBefore), ...Object.keys(data.communesAfter)]))
            .filter(bo => bo !== none && AppState.visibleBOs && AppState.visibleBOs.has(bo))
            .sort((a, b) => a.localeCompare(b, "fr"));
        // Plusieurs cartes de BO par page, uniquement les BO cochées.
        // Sous chaque carte : communes sortantes / entrantes avec leurs stats (chantiers, incidents).
        const half = (contentW - 6) / 2;
        const boImgH = 95;
        const statsByInsee = new Map();
        AppState.communesData.features.forEach(feature => {
            const p = feature.properties || {};
            const id = getCommuneInsee(p);
            if (!id) return;
            const num = data.metric ? Number(p[data.metric]) : NaN;
            statsByInsee.set(id, {
                chantiers: Number.isFinite(num) ? Math.round(num) : 0,
                incidents: countVisibleIncidents(p)
            });
        });
        // Chaque ligne indique la BO de l'autre côté de la bascule (-> destination pour une sortante, <- origine pour une entrante).
        // NB : "->" et non "→" (la police standard du PDF ne contient pas la flèche).
        // "~xx min" = délai de route estimé vers le siège de la BO du bloc courant
        // (sortante : ancienne BO, entrante : nouvelle BO).
        const moveLine = (m, dir) => {
            const s = statsByInsee.get(m.insee) || { chantiers: 0, incidents: 0 };
            const stats = `(${s.chantiers} ch., ${s.incidents} inc.)`;
            const delay = dir === "out" ? m.driveBefore : m.driveAfter;
            const src = dir === "out" ? m.driveSourceBefore : m.driveSourceAfter;
            const iv = dir === "out" ? m.interValleyBefore : m.interValleyAfter;
            const col = dir === "out" ? null : m.colAfter;
            const delayTxt = delay == null ? "" : ` · ~${delay} min (${src === "osrm" ? "OSRM" : "est."})${iv ? " (vallée" + (col ? " via " + col : "") + ")" : ""}`;
            return dir === "out" ? `${m.commune} ${stats} -> ${m.boAfter}${delayTxt}` : `${m.boBefore} -> ${m.commune} ${stats}${delayTxt}`;
        };
        let yMap = 0;
        for (const bo of bos) {
            const bBefore = boundsForBO(bo, true);
            const bAfter = boundsForBO(bo, false);
            if (!bBefore && !bAfter) continue;
            const bounds = L.latLngBounds([]);
            [bBefore, bAfter].forEach(b => { if (b) bounds.extend(b); });
            const imgB = captureMap(true, bounds, bo);
            const imgA = captureMap(false, bounds, bo);

            // Liste complète (pas de troncature).
            const outLines = data.moves.filter(m => m.boBefore === bo).map(m => moveLine(m, "out"));
            const inLines = data.moves.filter(m => m.boAfter === bo).map(m => moveLine(m, "in"));
            const listH = 4 + Math.max(outLines.length, inLines.length, 1) * 3 + 2 + 3;
            const blockH = 7 + boImgH + 2 + listH + 4;

            if (yMap === 0 || yMap + blockH > pageH - margin) {
                doc.addPage();
                yMap = margin + 4;
            }
            const y = yMap;
            doc.setFontSize(13);
            doc.text(`BO : ${bo}`, margin, y);
            doc.setFontSize(9);
            doc.text("Avant", margin, y + 5);
            doc.text("Après", margin + half + 6, y + 5);
            addImageFit(doc, imgB, margin, y + 7, half, boImgH);
            addImageFit(doc, imgA, margin + half + 6, y + 7, half, boImgH);

            const listY = y + 7 + boImgH + 2;
            doc.setFontSize(8);
            doc.text("Sortantes :", margin, listY);
            doc.text("Entrantes :", margin + half + 6, listY);
            doc.setFontSize(7);
            doc.text(outLines.length ? outLines.join("\n") : "—", margin, listY + 4, { maxWidth: half - 4 });
            doc.text(inLines.length ? inLines.join("\n") : "—", margin + half + 6, listY + 4, { maxWidth: half - 10 });
            yMap = y + blockH;
            // Trait de séparation entre les BO (laissé à l'écart du titre du bloc suivant).
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.4);
            doc.line(margin, yMap - 2, pageW - margin, yMap - 2);
            yMap += 4;
        }

        // Pied de page unique sur chaque page contenant une carte : légende des délais de route.
        const noteDelai = "~min = délai de route vers le siège de cette BO : (OSRM) = temps de conduite réel en ligne, (est.) = estimation hors ligne (vol d'oiseau x1,35 / 55 km/h)";
        for (let pge = firstMapPage; pge <= doc.getNumberOfPages(); pge += 1) {
            doc.setPage(pge);
            doc.setFontSize(6);
            doc.text(noteDelai, margin, pageH - 6, { maxWidth: contentW });
        }
        }

        doc.setPage(doc.getNumberOfPages());

        const depSuffix = AppState.deptCode ? `_${AppState.deptCode}` : "";
        const filename = `dossier_cartobasop${depSuffix}.pdf`;
        // Le téléchargement n'est PAS lancé par un clic programmatique sur l'ancre : après les attentes
        // réseau (OSRM), l'activation utilisateur a expiré et Chrome affiche alors l'invite
        // « fff3347.github.io souhaite télécharger plusieurs fichiers » à chaque nouvel export.
        // À la place, on affiche un panneau avec un VRAI lien <a download> cliquable : le clic
        // est un geste utilisateur -> téléchargement normal, aucun prompt de permission.
        let blob;
        try {
            blob = doc.output("blob");
        } catch (saveErr) {
            console.error("[PDF] génération du blob impossible :", saveErr);
            throw new Error("Génération du PDF impossible : réessayez.");
        }
        const url = URL.createObjectURL(blob);
        console.log(`[PDF] dossier prêt -> ${filename} (${Math.max(1, Math.round(blob.size / 1024))} Ko)`);
        showDownloadPanel(url, filename, blob.size);
        return data.moves.length;
        } finally {
            if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        }
    }

    window.PDFExport = { exportDossier, computeDossierData, enrichDriveTimes, summarizeTotals, showDownloadPanel, chantierAgentColor, boEffectifRatios };
})();
