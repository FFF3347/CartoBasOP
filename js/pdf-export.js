/* ==========================================================================
   CartoBasOp - Export PDF du dossier (js/pdf-export.js)
   Dossier PDF : cartes globales avant/après, cartes par BO avant/après,
   liste des communes basculées, nb de communes et de chantiers par BO (avant/après).
   ========================================================================== */
(function () {
    "use strict";

    // Partie pure (testable sans DOM) : agrégats avant/après + liste des bascules.
    function computeDossierData() {
        const features = (AppState.communesData && AppState.communesData.features) || [];
        const agencies = typeof getBOAgencies === "function" ? getBOAgencies() : new Map();
        const none = typeof DEFAULT_BO === "string" ? DEFAULT_BO : "Hors périmètre BO";
        const metric = AppState.currentMetric || null;

        const moves = [];
        const communesBefore = {};
        const communesAfter = {};
        const chantiersBefore = {};
        const chantiersAfter = {};

        features.forEach(feature => {
            const p = feature.properties || {};
            const insee = getCommuneInsee(p);
            const boAfter = p.bo || none;
            const boBefore = p.originalBO || boAfter;

            communesBefore[boBefore] = (communesBefore[boBefore] || 0) + 1;
            communesAfter[boAfter] = (communesAfter[boAfter] || 0) + 1;

            if (metric) {
                const num = Number(p[metric]);
                if (Number.isFinite(num)) {
                    chantiersBefore[boBefore] = (chantiersBefore[boBefore] || 0) + num;
                    chantiersAfter[boAfter] = (chantiersAfter[boAfter] || 0) + num;
                }
            }

            if (boBefore !== boAfter) {
                moves.push({
                    insee,
                    commune: getCommuneName(p),
                    boBefore,
                    boAfter,
                    aiBefore: agencies.get(boBefore) || "",
                    aiAfter: agencies.get(boAfter) || "",
                    enclave: Array.isArray(AppState.proposalEnclaves) && AppState.proposalEnclaves.includes(insee) ? "oui" : "non"
                });
            }
        });

        return { moves, communesBefore, communesAfter, chantiersBefore, chantiersAfter, metric };
    }

    function wait(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    async function captureMapImage() {
        const el = document.getElementById("map");
        if (!el || typeof html2canvas === "undefined") throw new Error("html2canvas non disponible.");
        const canvas = await html2canvas(el, {
            useCORS: true,
            backgroundColor: "#0f172a",
            scale: 1.5,
            logging: false
        });
        return { dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
    }

    // Exécute fn avec les communes affichées dans l'état demandé (true = BO d'origine),
    // puis restaure l'état courant.
    async function withState(useOriginal, fn) {
        const features = AppState.communesData.features;
        const saved = features.map(f => (f.properties || {}).bo);
        if (useOriginal) {
            features.forEach(f => {
                const p = f.properties || (f.properties = {});
                p.bo = p.originalBO || p.bo;
            });
        }
        if (typeof updateMapStyles === "function") updateMapStyles({ refreshIncidents: true });
        await wait(400);
        try {
            return await fn();
        } finally {
            features.forEach((f, i) => { if (f.properties) f.properties.bo = saved[i]; });
            if (typeof updateMapStyles === "function") updateMapStyles({ refreshIncidents: true });
            await wait(200);
        }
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

    function addTable(doc, title, head, body, startY) {
        doc.setFontSize(12);
        doc.text(title, 12, startY);
        doc.autoTable({
            head: [head],
            body,
            startY: startY + 4,
            styles: { fontSize: 8, cellPadding: 1.5 },
            headStyles: { fillColor: [3, 105, 161] }
        });
        return doc.lastAutoTable.finalY;
    }

    async function exportDossier() {
        const JsPDF = window.jspdf && window.jspdf.jsPDF;
        if (!JsPDF) throw new Error("jsPDF n'est pas disponible.");
        if (typeof html2canvas === "undefined") throw new Error("html2canvas n'est pas disponible.");
        if (!AppState.communesData || !Array.isArray(AppState.communesData.features) || !AppState.communesData.features.length) {
            throw new Error("Aucune donnée de communes à exporter.");
        }

        const data = computeDossierData();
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

        // Histogrammes état initial / état modifié
        const cBefore = document.getElementById("statsChartBefore");
        const cAfter = document.getElementById("statsChart");
        if (cBefore && cAfter) {
            doc.setFontSize(12);
            doc.text("Chantiers par BO — état initial vs état modifié", margin, 52);
            const half = (contentW - 6) / 2;
            const imgB = { dataUrl: cBefore.toDataURL("image/png"), width: cBefore.width, height: cBefore.height };
            const imgA = { dataUrl: cAfter.toDataURL("image/png"), width: cAfter.width, height: cAfter.height };
            addImageFit(doc, imgB, margin, 56, half, 70);
            addImageFit(doc, imgA, margin + half + 6, 56, half, 70);
        }

        // Cartes globales avant / après
        doc.addPage();
        doc.setFontSize(14);
        doc.text("Carte globale", margin, 18);
        const imgAfter = await withState(false, captureMapImage);
        const imgBefore = await withState(true, captureMapImage);
        doc.setFontSize(11);
        doc.text("État initial", margin, 28);
        let y = 32 + addImageFit(doc, imgBefore, margin, 32, contentW, pageH - 40 - 32);
        doc.text("État modifié", margin, y + 6);
        addImageFit(doc, imgAfter, margin, y + 10, contentW, pageH - (y + 10) - margin);

        // Cartes par BO avant/après
        const bos = Array.from(new Set([...Object.keys(data.communesBefore), ...Object.keys(data.communesAfter)]))
            .filter(bo => bo !== none)
            .sort((a, b) => a.localeCompare(b, "fr"));
        const map = typeof initMap === "function" ? initMap() : null;
        for (const bo of bos) {
            const bBefore = boundsForBO(bo, true);
            const bAfter = boundsForBO(bo, false);
            if (!bBefore && !bAfter) continue;
            const bounds = L.latLngBounds([]);
            [bBefore, bAfter].forEach(b => { if (b) bounds.extend(b); });
            if (map) {
                map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
                await wait(450);
            }
            const imgB = await withState(true, captureMapImage);
            const imgA = await withState(false, captureMapImage);
            doc.addPage();
            doc.setFontSize(14);
            doc.text(`BO : ${bo}`, margin, 18);
            doc.setFontSize(10);
            const half = (contentW - 6) / 2;
            doc.text("Avant", margin, 26);
            doc.text("Après", margin + half + 6, 26);
            addImageFit(doc, imgB, margin, 30, half, pageH - 30 - margin);
            addImageFit(doc, imgA, margin + half + 6, 30, half, pageH - 30 - margin);
        }

        // Liste des communes qui basculent
        doc.addPage();
        let cursor = addTable(
            doc,
            `Communes basculées (${data.moves.length})`,
            ["INSEE", "Commune", "Ancienne BO", "Nouvelle BO", "Ancienne AI", "Nouvelle AI", "Enclave"],
            data.moves.map(m => [m.insee, m.commune, m.boBefore, m.boAfter, m.aiBefore, m.aiAfter, m.enclave]),
            20
        );

        // Nb de communes par BO avant/après
        const allBOs = Array.from(new Set([...Object.keys(data.communesBefore), ...Object.keys(data.communesAfter)])).sort((a, b) => a.localeCompare(b, "fr"));
        cursor = addTable(
            doc,
            "Nombre de communes par BO — avant / après",
            ["BO", "Avant", "Après"],
            allBOs.map(bo => [bo, String(data.communesBefore[bo] || 0), String(data.communesAfter[bo] || 0)]),
            cursor + 10
        );

        // Nb de chantiers par BO avant/après
        if (data.metric) {
            const allBOs2 = Array.from(new Set([...Object.keys(data.chantiersBefore), ...Object.keys(data.chantiersAfter)])).sort((a, b) => a.localeCompare(b, "fr"));
            addTable(
                doc,
                `Nombre de chantiers (${data.metric}) par BO — avant / après`,
                ["BO", "Avant", "Après"],
                allBOs2.map(bo => [bo, String(Math.round(data.chantiersBefore[bo] || 0)), String(Math.round(data.chantiersAfter[bo] || 0))]),
                cursor + 10
            );
        }

        const depSuffix = AppState.deptCode ? `_${AppState.deptCode}` : "";
        doc.save(`dossier_cartobasop${depSuffix}.pdf`);
        return data.moves.length;
    }

    window.PDFExport = { exportDossier, computeDossierData };
})();
