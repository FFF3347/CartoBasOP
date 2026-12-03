const assert = require("assert");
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

testName("commune with 2024 or 2026 has zero weight", () => {
    const features = ["A", "B", "C", "D"].map((id, index) => ({
        properties: { insee: id },
        geometry: { type: "Polygon", coordinates: [[[index, 0], [index + 1, 0], [index + 1, 1], [index, 1], [index, 0]]] }
    }));

    const adjacency = buildAdjacency(features);
    const assignment = new Map([["A", "BO1"], ["B", "BO1"], ["C", "BO2"], ["D", "BO2"]]);

    let weights = calculateWeights({
        assignment,
        features,
        year: 2024
    });
    assert.strictEqual(weights.get("A"), 0);
    assert.strictEqual(weights.get("B"), 0);
    assert.strictEqual(weights.get("C"), 0);
    assert.strictEqual(weights.get("D"), 0);

    weights = calculateWeights({
        assignment,
        features,
        year: 2026
    });
    assert.strictEqual(weights.get("A"), 0);
    assert.strictEqual(weights.get("B"), 0);
    assert.strictEqual(weights.get("C"), 0);
    assert.strictEqual(weights.get("D"), 0);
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
