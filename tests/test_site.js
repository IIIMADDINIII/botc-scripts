const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

class Node {
  constructor(tag = "") {
    this.tag = tag;
    this.children = [];
    this.listeners = {};
    this.value = "";
    this.textContent = "";
    this.style = {setProperty: (name, value) => { this.style[name] = value; }};
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  dispatch(name) { return this.listeners[name]?.(); }
}

function find(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.children) {
    const result = find(child, predicate);
    if (result) return result;
  }
}

function all(node, predicate) {
  return [node, ...node.children.flatMap(child => all(child, predicate))].filter(predicate);
}

function setup(scripts, storage = new Map(), query = "", tags = {}) {
  const classes = {};
  const clipboard = [];
  const context = {
    fetch: async path => ({ok: true, json: async () => path === "tags.json" ? tags : scripts}),
    HTMLElement: Node,
    document: {createElement: tag => new Node(tag), title: ""},
    customElements: {define: (name, value) => { classes[name] = value; }},
    Option: class extends Node {
      constructor(text, value) { super("option"); this.textContent = text; this.value = value; }
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    navigator: {clipboard: {writeText: async text => clipboard.push(JSON.parse(text))}},
    location: {search: query, pathname: "/script.html"},
    history: {replaceState: (_state, _title, url) => { context.url = url; }},
    URLSearchParams, console, setTimeout: () => {},
  };
  vm.runInNewContext(fs.readFileSync("site/app.js", "utf8"), context);
  return {classes, clipboard, context};
}

const version = (number, author, character) => ({
  version: number, author, meta: {}, json: [number],
  characters: character ? [{id: character, name: character}] : [],
});
const script = {
  id: "example", name: "Beispiel", tags: ["Grün", "Test"],
  versions: [version("1.9", "Alt", "old"), version("1.10", "Neu", "new"),
    version("1.10.0.1", "Ungültig"), version("beta", "Beta")],
};

test("groups versions, chooses the largest numeric version and persists manual selections", async () => {
  const storage = new Map();
  const {classes, clipboard} = setup([script], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  assert.equal(all(library, node => node.className === "script-card").length, 1);
  let select = find(library, node => node.className === "version-select");
  assert.equal(select.value, "1.10");
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?name=Beispiel&version=1.10");
  const heading = find(library, node => node.className === "card-heading");
  assert.deepEqual(heading.children.slice(0, 3).map(node => node.textContent), ["Beispiel", "von", "Neu"]);
  assert.equal(heading.children[3].children[0].textContent, "v");
  assert.equal(heading.children[3].className, "version-control muted");
  assert.deepEqual(select.children.map(option => option.value), ["1.10", "1.9", "beta", "1.10.0.1"]);
  select.value = "beta";
  select.dispatch("change");
  assert.equal(storage.get("script-version:example"), "beta");
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?name=Beispiel&version=beta");
  await find(library, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["beta"]);
  const next = new (setup([script], storage).classes["script-library"])();
  await next.connectedCallback();
  assert.equal(find(next, node => node.className === "version-select").value, "beta");
  storage.set("script-version:example", "removed");
  const fallback = new (setup([script], storage).classes["script-library"])();
  await fallback.connectedCallback();
  assert.equal(find(fallback, node => node.className === "version-select").value, "1.10");
});

test("sheet links select the requested version and changes update storage and content", async () => {
  const storage = new Map([["script-version:example", "beta"]]);
  const {classes, context, clipboard} = setup([script], storage, "?id=example&version=1.9");
  const sheet = new classes["script-sheet"]();
  await sheet.connectedCallback();
  assert.equal(context.url, "/script.html?version=1.9&name=Beispiel");
  assert.equal(sheet.children.length, 1);
  assert.equal(sheet.children[0].className, "sheet");
  const header = find(sheet, node => node.className === "sheet-header");
  assert.ok(find(header.children[1], node => node.className === "copy"));
  let select = find(sheet, node => node.className === "version-select");
  assert.equal(select.value, "1.9");
  const title = find(sheet, node => node.className === "sheet-title");
  assert.deepEqual(title.children.slice(0, 3).map(node => node.textContent), ["Beispiel", "von", "Alt"]);
  assert.equal(title.children[3].children[0].textContent, "v");
  assert.equal(title.children[3].className, "version-control muted");
  assert.deepEqual(select.children.map(option => option.value), ["1.10", "1.9", "beta", "1.10.0.1"]);
  assert.ok(find(sheet, node => node.tag === "h4" && node.textContent === "old"));
  select.value = "1.10";
  select.dispatch("change");
  assert.equal(storage.get("script-version:example"), "1.10");
  assert.equal(context.url, "/script.html?version=1.10&name=Beispiel");
  assert.ok(find(sheet, node => node.tag === "h4" && node.textContent === "new"));
  await find(sheet, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["1.10"]);
});

test("list metadata stays on the latest version when older versions are selected", async () => {
  const old = {...version("1", "Alter Autor"), meta: {name: "Alter Name"}};
  const current = {...version("2", "Neuer Autor"), meta: {name: "Neuer Name"}};
  const named = {...script, versions: [old, current]};
  const storage = new Map([["script-version:example", "1"]]);
  const {classes, clipboard} = setup([named], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const heading = find(library, node => node.className === "card-heading");
  assert.deepEqual(heading.children.slice(0, 3).map(node => node.textContent), ["Neuer Name", "von", "Neuer Autor"]);
  const select = find(library, node => node.className === "version-select");
  assert.equal(select.value, "1");
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?name=Beispiel&version=1");
  await find(library, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["1"]);
  select.value = "2";
  select.dispatch("change");
  const search = find(library, node => node.type === "search");
  for (const query of ["Neuer Name", "Neuer Autor"]) {
    search.value = query;
    search.dispatch("input");
    assert.equal(all(library, node => node.className === "script-card").length, 1);
  }
  const next = new (setup([named], storage).classes["script-library"])();
  await next.connectedCallback();
  const nextSelect = find(next, node => node.className === "version-select");
  nextSelect.value = "1";
  nextSelect.dispatch("change");
  assert.equal(find(next, node => node.className === "card-link").textContent, "Neuer Name");
  assert.equal(find(next, node => node.className === "card-heading").children[2].textContent, "Neuer Autor");
});

test("script names with spaces, Unicode and URL delimiters round-trip in links", async () => {
  const named = {...script, name: "Grüne Geschichten & Rätsel #1?"};
  const librarySetup = setup([named]);
  const library = new librarySetup.classes["script-library"]();
  await library.connectedCallback();
  const href = find(library, node => node.className === "card-link").href;
  assert.equal(new URLSearchParams(href.split("?")[1]).get("name"), named.name);
  assert.ok(!href.includes("id="));
  const {classes, context} = setup([named], new Map(), href.slice(href.indexOf("?")));
  const sheet = new classes["script-sheet"]();
  await sheet.connectedCallback();
  assert.equal(find(sheet, node => node.tag === "h2").textContent, named.name);
  const select = find(sheet, node => node.className === "version-select");
  select.value = "beta";
  select.dispatch("change");
  const params = new URLSearchParams(context.url.split("?")[1]);
  assert.equal(params.get("name"), named.name);
  assert.equal(params.get("version"), "beta");
  assert.equal(params.has("id"), false);
});

test("tag mappings apply in both views and filters while unmapped tags stay white", async () => {
  const tags = {"Grün": {label: "🍏Grün", color: "#65b96e"}};
  const {classes} = setup([script], new Map(), "?id=example", tags);
  for (const name of ["script-library", "script-sheet"]) {
    const view = new classes[name]();
    await view.connectedCallback();
    const badges = all(view, node => node.className === "badge");
    assert.equal(badges[0].textContent, "🍏Grün");
    assert.equal(badges[0].style["--tag-color"], "#65b96e");
    assert.equal(badges[1].textContent, "Test");
    assert.equal(badges[1].style["--tag-color"], "#fff");
    const title = find(view, node => node.className === (name === "script-library" ? "card-content" : "sheet-heading"));
    assert.equal(title.children[1].className, "badges");
    if (name === "script-library") {
      const option = find(view, node => node.tag === "option" && node.value === "Grün");
      assert.equal(option.textContent, "🍏Grün");
    }
  }
});

test("numeric versions sort by components with missing components treated as zero", async () => {
  const numbers = {...script, versions: ["2.0.1", "10", "2.1", "2", "1.99.99"].map(v => version(v, "A"))};
  const {classes} = setup([numbers]);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const select = find(library, node => node.className === "version-select");
  assert.deepEqual(select.children.map(option => option.value), ["10", "2.1", "2.0.1", "2", "1.99.99"]);
  assert.equal(select.value, "10");
});

test("non-numeric versions remain selectable, and tags and roles filter the selected version", async () => {
  const other = {id: "other", name: "Andere", tags: [], versions: [version("alpha", "A")]};
  const {classes} = setup([script, other]);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  assert.equal(all(library, node => node.className === "version-select")[1].value, "alpha");
  const filters = find(library, node => node.className === "filters");
  const tag = filters.children[1].children[1];
  const role = filters.children[2].children[1];
  tag.value = "Test";
  tag.dispatch("input");
  assert.equal(all(library, node => node.className === "script-card").length, 1);
  role.value = "old";
  role.dispatch("input");
  assert.equal(all(library, node => node.className === "script-card").length, 0);
});
