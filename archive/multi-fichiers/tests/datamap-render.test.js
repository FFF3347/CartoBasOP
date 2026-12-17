/* Non-régression data-map : docs/data-map/index.html doit se rendre sans erreur
   (harnais DOM minimal). Bug corrigé : layout() plantait sur le nœud racine
   (positions.get("__root__") undefined) -> page vide sauf les filtres. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "../../../docs/data-map/index.html"), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

let failures = 0;
function testName(name, fn) {
    try {
        fn();
        console.log("PASS " + name);
    } catch (error) {
        failures += 1;
        console.error("FAIL " + name);
        console.error(error);
    }
}

function runHarness() {
    let created = 0, circles = 0, paths = 0;
    function el(tag) {
        created++; if (tag === "circle") circles++; if (tag === "path") paths++;
        const o = {
            style: {}, dataset: {}, textContent: "",
            setAttribute() {}, appendChild() {}, addEventListener() {},
            querySelector() { return el("input"); }, querySelectorAll() { return []; },
            insertAdjacentHTML() {}, removeChild() {}, focus() {},
            classList: { add() {}, toggle() {}, remove() {} },
            getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800 }; }
        };
        let _h = "";
        Object.defineProperty(o, "innerHTML", { set(v) { _h = v; }, get() { return _h; } });
        o.firstChild = null;
        return o;
    }
    const sandbox = {
        window: null,
        document: {
            querySelector: () => el("div"),
            getElementById: () => el("div"),
            createElementNS: (ns, tag) => el(tag),
            createElement: tag => el(tag),
            addEventListener() {},
            fullscreenElement: null,
            documentElement: { requestFullscreen() {} }
        },
        console
    };
    sandbox.window = sandbox;
    sandbox.window.addEventListener = () => {};
    const fn = new Function("window", "document", "console", script);
    fn(sandbox.window, sandbox.document, console);
    return { created, circles, paths };
}

testName("data-map index.html : rendu sans erreur, tous les nœuds et arêtes dessinés", () => {
    const r = runHarness();
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../docs/data-map/data-map.json"), "utf8"));
    const families = new Set(data.nodes.map(n => n.family)).size;
    assert.ok(r.created > 0, "éléments SVG créés");
    assert.strictEqual(r.circles, families + data.nodes.length + 1, "cercles = familles + nœuds + racine");
    assert.strictEqual(r.paths, data.edges.length, "toutes les arêtes dessinées");
});

if (failures > 0) {
    console.error(failures + " test(s) en échec");
    process.exit(1);
}
console.log("Tous les tests data-map passent.");
