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

function setup(scripts, storage = new Map(), query = "") {
  const classes = {};
  const clipboard = [];
  const context = {
    fetch: async () => ({ok: true, json: async () => scripts}),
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
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?id=example&version=1.10");
  assert.equal(find(library, node => node.className === "card-heading").children[1].textContent, "Neu");
  select.value = "beta";
  select.dispatch("change");
  assert.equal(storage.get("script-version:example"), "beta");
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?id=example&version=beta");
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
  let select = find(sheet, node => node.className === "version-select");
  assert.equal(select.value, "1.9");
  assert.ok(find(sheet, node => node.tag === "h4" && node.textContent === "old"));
  select.value = "1.10";
  select.dispatch("change");
  assert.equal(storage.get("script-version:example"), "1.10");
  assert.equal(context.url, "/script.html?id=example&version=1.10");
  assert.ok(find(sheet, node => node.tag === "h4" && node.textContent === "new"));
  await find(sheet, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["1.10"]);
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
