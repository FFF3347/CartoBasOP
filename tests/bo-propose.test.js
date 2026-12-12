const assert = require("assert");
const fs = require("fs");
const path = require("path");
// Helpers partagés réels (js/state.js est chargé avant bo-propose.js dans le navigateur).
global.window = global;
eval(fs.readFileSync(path.join(__dirname, "../js/state.js"), "utf8"));
const { runBalance, buildAdjacency, isConnected, calculateWeights } = require("../js/bo-propose.js");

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
