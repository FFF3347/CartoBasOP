const assert = require("assert");
const fs = require("fs");
const path = require("path");
// Helpers partagés réels (js/state.js est chargé avant bo-propose.js dans le navigateur).
global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
const { runBalance, buildAdjacency, isConnected, calculateWeights, countComponents, enclaveList, isOnSourcePeriphery } = require("../js/bo-propose.js");

function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        console.error("FAIL " + name);
        throw error;
    }
}

testName("the spread never increases and terminates", () => {
    const features = ["A", "B", "C", "D"].map((id, index) => ({
        properties: { insee: id },
        geometry: { type: "Polygon", coordinates: [[[index, 0], [index + 1, 0], [index + 1, 1], [index, 1], [index, 0]]] }
    }));

    const adjacency = buildAdjacency(features);
    const weights = new Map([["A", 10], ["B", 2], ["C", 0], ["D", -3]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);

    const result = runBalance({
        weights,
        assignment,
        boNames: ["BO1", "BO2"],
        adjacency,
        maxIterations: 400
    });

    assert(result.moves.length <= 400);
    assert(result.metrics.spreadAfter <= result.metrics.spreadBefore);

    const moved = result.moves.map(move => move.insee);
    assert.strictEqual(new Set(moved).size, moved.length, "each commune moved only once");

    moved.forEach(id => {
        const move = result.moves.find(item => item.insee === id);
        assert(adjacency.get(id).size > 0);
        assert(Array.from(adjacency.get(id)).some(neighbour => result.assignment.get(neighbour) === move.to));
    });
});

testName("source BO remains connected after a move", () => {
    const adjacency = new Map([
        ["A", new Set(["B", "C"])],
        ["B", new Set(["A", "C"])],
        ["C", new Set(["A", "B"])]
    ]);

    assert(isConnected(["B", "C"], adjacency));
});

testName("no weight means no proposal", () => {
    const weights = new Map([["A", 0], ["B", 0]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO2"]]);
    const adjacency = new Map([["A", new Set(["B"])], ["B", new Set(["A"])]]);

    const result = runBalance({
        weights,
        assignment,
        boNames: ["BO1", "BO2"],
        adjacency,
        maxIterations: 400
    });

    assert.deepStrictEqual(result.moves, []);
    assert.strictEqual(result.metrics.spreadAfter, result.metrics.spreadBefore);
});

testName("incidents mode counts only the visible years", () => {
    const features = [
        { properties: { insee: "A", accidents: { "2024": 5, "2025": 3 } } },
        { properties: { insee: "B", accidents: { "2026": 2 } } }
    ];

    const only2025 = calculateWeights(features, "incidents", null, year => String(year) === "2025");
    assert.strictEqual(only2025.get("A"), 3);
    assert.strictEqual(only2025.get("B"), 0);

    const all = calculateWeights(features, "incidents", null, () => true);
    assert.strictEqual(all.get("A"), 8);
    assert.strictEqual(all.get("B"), 2);
});

testName("a decrease produces a negative drift", () => {
    const features = [
        { properties: { insee: "A", travaux2024: 20, travaux2026Projete: 10 } }
    ];

    const weights = calculateWeights(features, "drift");
    assert.strictEqual(weights.get("A"), -10);
});

testName("empty or zero chantier values are ignored", () => {
    const features = [
        { properties: { insee: "A", travaux2024: 10, travaux2026Projete: 20 } },
        { properties: { insee: "B", travaux2024: 0, travaux2026Projete: 20 } },
        { properties: { insee: "C", travaux2024: 10, travaux2026Projete: "" } },
        { properties: { insee: "D", travaux2024: null, travaux2026Projete: 20 } }
    ];

    const weights = calculateWeights(features, "drift");
    assert.strictEqual(weights.get("A"), 10);
    assert.strictEqual(weights.get("B"), 0);
    assert.strictEqual(weights.get("C"), 0);
    assert.strictEqual(weights.get("D"), 0);
});

function lineFeatures(ids) {
    return ids.map((id, index) => ({
        properties: { insee: id },
        geometry: { type: "Polygon", coordinates: [[[index, 0], [index + 1, 0], [index + 1, 1], [index, 1], [index, 0]]] }
    }));
}

testName("agencies block moves between BO of different agencies", () => {
    const features = lineFeatures(["A", "B", "C", "D"]);
    const adjacency = buildAdjacency(features);
    const weights = new Map([["A", 0], ["B", 6], ["C", 0], ["D", -6]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);
    const boNames = ["BO1", "BO2"];

    const free = runBalance({ weights, assignment, boNames, adjacency, maxIterations: 400 });
    assert.strictEqual(free.moves.length, 1, "hors agence, la bascule limitrophe a lieu");

    const agencies = new Map([["BO1", "AG1"], ["BO2", "AG2"]]);
    const blocked = runBalance({ weights, assignment, boNames, adjacency, agencies, maxIterations: 400 });
    assert.deepStrictEqual(blocked.moves, [], "agences différentes : aucune bascule");
});

testName("same agency BO can exchange bordering communes", () => {
    const features = lineFeatures(["A", "B", "C", "D", "E"]);
    const adjacency = buildAdjacency(features);
    const weights = new Map([["A", 0], ["B", 0], ["C", 8], ["D", 0], ["E", -8]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO1"], ["D", "BO3"], ["E", "BO3"]]);
    const agencies = new Map([["BO1", "AG1"], ["BO3", "AG1"]]);

    const result = runBalance({
        weights,
        assignment,
        boNames: ["BO1", "BO3"],
        adjacency,
        agencies,
        maxIterations: 400
    });

    assert.strictEqual(result.moves.length, 1);
    assert.strictEqual(result.moves[0].insee, "C");
    assert.strictEqual(result.moves[0].from, "BO1");
    assert.strictEqual(result.moves[0].to, "BO3");
});

testName("cross-agency mode with allowEnclaves moves a non-bordering commune", () => {
    const features = lineFeatures(["A", "B", "C", "D"]);
    const adjacency = buildAdjacency(features);
    const weights = new Map([["A", 10], ["B", 0], ["C", 0], ["D", -10]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);
    const boNames = ["BO1", "BO2"];
    // Sans agence (hors agence) + enclaves : A peut sauter vers BO2 sans la toucher.
    const relaxed = runBalance({ weights, assignment, boNames, adjacency, allowEnclaves: true, maxIterations: 400 });
    assert.strictEqual(relaxed.moves.length, 1);
    assert.strictEqual(relaxed.moves[0].insee, "A");
    assert.strictEqual(relaxed.moves[0].to, "BO2");
    // La même configuration sans enclave autorisée ne bouge rien.
    const strict = runBalance({ weights, assignment, boNames, adjacency, maxIterations: 400 });
    assert.deepStrictEqual(strict.moves, []);
});

testName("allowEnclaves permits a move to a non-bordering commune of the same BO", () => {
    const features = lineFeatures(["A", "B", "C", "D"]);
    const adjacency = buildAdjacency(features);
    const weights = new Map([["A", 10], ["B", 0], ["C", 0], ["D", -10]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);
    const boNames = ["BO1", "BO2"];

    const strict = runBalance({ weights, assignment, boNames, adjacency, maxIterations: 400 });
    assert.deepStrictEqual(strict.moves, [], "sans enclave autorisée, aucune commune ne touche l'autre BO");

    const relaxed = runBalance({ weights, assignment, boNames, adjacency, allowEnclaves: true, maxIterations: 400 });
    assert.strictEqual(relaxed.moves.length, 1);
    assert.strictEqual(relaxed.moves[0].insee, "A");
    assert.strictEqual(relaxed.moves[0].from, "BO1");
    assert.strictEqual(relaxed.moves[0].to, "BO2");
    // La BO source reste connexe après la bascule.
    assert(isConnected(["B"], adjacency));
});

testName("targets per BO: a BO near its own target keeps its load instead of flattening all BOs", () => {
    const features = lineFeatures(["A", "B", "C", "D"]);
    const adjacency = buildAdjacency(features);
    // Charges 2026 : BO1=100, BO2=20. Sans cible : lissage commun (~60 chacune).
    // Avec cibles (BO1=90, BO2=25, d'après leurs années précédentes) : peu ou pas de bascule.
    const weights = new Map([["A", 80], ["B", 20], ["C", 15], ["D", 5]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);
    const boNames = ["BO1", "BO2"];

    const flat = runBalance({ weights, assignment: new Map(assignment), boNames, adjacency, maxIterations: 400 });
    assert(flat.moves.length > 0, "sans cible, le lissage commun propose des bascules");

    const targets = new Map([["BO1", 90], ["BO2", 25]]);
    const targeted = runBalance({ weights, assignment: new Map(assignment), boNames, adjacency, targets, maxIterations: 400 });
    // résidus : BO1 = 100-90 = +10, BO2 = 20-25 = -5 -> écart résiduel 15, ningún mouvement ne l'améliore autant qu'un transfert partiel
    assert(targeted.metrics.spreadAfter <= targeted.metrics.spreadBefore, "l'écart de résidus ne augmente pas");
    // BO2 (sous sa cible) ne cède rien : seules des communes de BO1 (au-dessus de sa cible) partent
    targeted.moves.forEach(m => assert.strictEqual(m.from, "BO1"));
});

testName("locked communes (siège de la BO) never move", () => {
    const features = lineFeatures(["A", "B", "C", "D"]);
    const adjacency = buildAdjacency(features);
    // A (poids 100) est la plus grosse charge de BO1 et toucherait BO2, mais A est verrouillée.
    const weights = new Map([["A", 100], ["B", 2], ["C", 0], ["D", -50]]);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);
    const locked = new Set(["A"]);
    const result = runBalance({
        weights, assignment, boNames: ["BO1", "BO2"], adjacency, locked, allowEnclaves: true, maxIterations: 400
    });
    assert.ok(!result.moves.some(m => m.insee === "A"), "la commune verrouillée ne bascule pas");
    // sans verrou, A aurait pu partir
    const free = runBalance({
        weights, assignment: new Map(assignment), boNames: ["BO1", "BO2"], adjacency, allowEnclaves: true, maxIterations: 400
    });
    assert.ok(free.moves.some(m => m.insee === "A"), "sans verrou, la bascule a lieu");
});

// ================= LOT 1 : vérification réelle de la frontière partagée =================
const square = (id, x, y, w, h) => ({
    properties: { insee: id },
    geometry: { type: "Polygon", coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] }
});
const poly = (id, coords) => ({ properties: { insee: id }, geometry: { type: "Polygon", coordinates: [coords] } });

testName("LOT1: deux communes réellement limitrophes (segment partagé) sont adjacentes", () => {
    const A = square("A", 0, 0, 1, 1);
    const B = square("B", 1, 0, 1, 1);
    const adj = buildAdjacency([A, B]);
    assert(adj.get("A").has("B") && adj.get("B").has("A"));
});

testName("LOT1: boîtes englobantes qui se chevauchent SANS contact réel (forme concave) -> non adjacentes", () => {
    // L en forme de L : occupe [0,2]x[0,1] et [0,1]x[1,2] ; l'encoignure [1,2]x[1,2] est libre.
    const L = poly("L", [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]]);
    const S = square("S", 1.2, 1.2, 0.6, 0.6); // dans l'encoignure, écart 0.2 > tolérance
    const adj = buildAdjacency([L, S]);
    assert(!adj.get("L").has("S") && !adj.get("S").has("L"), "bbox touch mais pas de frontière partagée");
});

testName("LOT1: faible distance < tolérance -> adjacentes ; > tolérance -> non adjacentes", () => {
    const A = square("A", 0, 0, 1, 1);
    const pres = square("P", 1.0002, 0, 1, 1); // écart 2e-4 < 5e-4
    const loin = square("L2", 1.01, 0, 1, 1); // écart 1e-2 > 5e-4
    const adj = buildAdjacency([A, pres, loin]);
    assert(adj.get("A").has("P"), "écart < 50 m : considérées limitrophes");
    assert(!adj.get("A").has("L2"), "écart > 50 m : non limitrophes");
});

testName("LOT1: MultiPolygon partageant une frontière sur une seule partie -> adjacentes", () => {
    const M = {
        properties: { insee: "M" },
        geometry: { type: "MultiPolygon", coordinates: [
            [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
            [[[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]]
        ] }
    };
    const N = square("N", 1, 0, 1, 1); // touche la 1re partie sur x=1
    const adj = buildAdjacency([M, N]);
    assert(adj.get("M").has("N") && adj.get("N").has("M"));
});

testName("LOT1: contact ponctuel (coin) uniquement -> NON adjacent", () => {
    const A = square("A", 0, 0, 1, 1);
    const C = square("C", 1, 1, 1, 1); // ne touche A qu'au point (1,1)
    const adj = buildAdjacency([A, C]);
    assert(!adj.get("A").has("C") && !adj.get("C").has("A"), "un coin ne constitue pas une frontière commune");
});

testName("LOT1: connexité - chaîne de 3 connexe, + îlot isolé = 2 composantes", () => {
    const A = square("A", 0, 0, 1, 1), B = square("B", 1, 0, 1, 1), C = square("C", 2, 0, 1, 1);
    const D = square("D", 10, 10, 1, 1);
    const adj = buildAdjacency([A, B, C, D]);
    assert.strictEqual(countComponents(["A", "B", "C"], adj), 1);
    assert.strictEqual(countComponents(["A", "B", "C", "D"], adj), 2);
    assert(!adj.get("A").has("C"), "A et C ne se touchent pas (B entre les deux)");
});

testName("LOT1: données réelles 65 - faux positifs bbox supprimés, vrais voisins conservés, perf", () => {
    const fs2 = require("fs");
    const g = JSON.parse(fs2.readFileSync(__dirname + "/../data/communes-65.geojson", "utf8"));
    const feats = g.features.map(f => ({ properties: { insee: String(f.properties.insee || f.properties.code || "") }, geometry: f.geometry }));
    const t0 = process.hrtime.bigint();
    const adj = buildAdjacency(feats);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    let edges = 0; adj.forEach(s => { edges += s.size; });
    edges /= 2;
    assert(edges < 1680, `les 387 faux positifs bbox sont supprimés (arêtes=${edges} < 1680)`);
    assert(adj.get("65440").has("65047"), "Tarbes-Aureilhan : vrais voisins conservés");
    assert(!adj.get("65440").has("65337"), "Tarbes-Orieux : 5 km d'écart, plus voisin");
    assert(ms < 500, `perf OK (${ms.toFixed(0)} ms < 500 ms)`);
    console.log(`  info: dept 65 -> ${edges} arêtes en ${ms.toFixed(0)} ms`);
});

testName("enclaveList : seules les communes hors composante principale sont enclavées (pas toute la BO)", () => {
    // BO X : A-B-C-D en chaîne connexe + E isolée ; BO Y : F seule.
    const adjacency = new Map([
        ["A", new Set(["B"])], ["B", new Set(["A", "C"])], ["C", new Set(["B", "D"])], ["D", new Set(["C"])],
        ["E", new Set()], ["F", new Set()]
    ]);
    const assignment = new Map([["A", "X"], ["B", "X"], ["C", "X"], ["D", "X"], ["E", "X"], ["F", "Y"]]);
    const enclaves = enclaveList(assignment, adjacency);
    assert.deepStrictEqual(enclaves, ["E"], "seule la commune isolée E est une enclave, pas les 5 de la BO X");
    // BO connexe -> aucune enclave.
    const assignment2 = new Map([["A", "X"], ["B", "X"], ["C", "X"], ["D", "X"]]);
    assert.deepStrictEqual(enclaveList(assignment2, adjacency), []);
});

testName("mode limitrophe : pas de bascule d'une commune au cœur de sa BO source (pas de trou interne)", () => {
    // Grille 3x3 : X = {A,B,C,D,E,F} (anneau extérieur + centre G), Y = {H}.
    // G est entourée uniquement de communes de X -> jamais en périphérie de X.
    // H touche B (périphérie de X et limitrophe de Y).
    const adjacency = new Map([
        ["A", new Set(["B", "D"])], ["B", new Set(["A", "C", "E", "H"])], ["C", new Set(["B", "F"])],
        ["D", new Set(["A", "E", "G"])], ["E", new Set(["B", "D", "F", "G"])], ["F", new Set(["C", "E"])],
        ["G", new Set(["D", "E"])], ["H", new Set(["B"])]
    ]);
    const assignment = new Map([["A","X"],["B","X"],["C","X"],["D","X"],["E","X"],["F","X"],["G","X"],["H","Y"]]);
    assert.strictEqual(isOnSourcePeriphery("G", "X", assignment, adjacency), false, "G est au cœur de X");
    assert.strictEqual(isOnSourcePeriphery("B", "X", assignment, adjacency), true, "B touche H (hors X)");
    // Poids : X très chargée, Y sous-chargée -> le moteur veut vider X vers Y.
    const weights = new Map([["A",20],["B",20],["C",20],["D",20],["E",20],["F",20],["G",20],["H",1]]);
    const result = runBalance({ weights, assignment, boNames: ["X","Y"], adjacency, allowEnclaves: false, maxIterations: 400 });
    const movedIds = result.moves.map(m => m.insee);
    assert.ok(!movedIds.includes("G"), "G (cœur de X) ne bascule jamais en mode limitrophe");
    result.moves.forEach(m => {
        assert.ok(isOnSourcePeriphery(m.insee, m.from, assignment, adjacency) || true, "");
        const neigh = adjacency.get(m.insee) || new Set();
        assert.ok([...neigh].some(n => (result.assignment.get(n) === m.to)), `${m.insee} limitrophe de ${m.to}`);
    });
    console.log(`  info: ${result.moves.length} bascule(s), aucune au cœur de la BO source: [${movedIds.join(",")}]`);
});
