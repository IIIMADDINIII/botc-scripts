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
  const listeners = new Map();
  const entries = [new URL(`/script.html${query}`, "http://localhost")];
  let position = 0;
  const location = {search: entries[0].search, pathname: entries[0].pathname, hash: entries[0].hash};
  const setLocation = url => {
    location.search = url.search;
    location.pathname = url.pathname;
    location.hash = url.hash;
  };
  const window = {
    addEventListener: (name, callback) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
    },
    removeEventListener: (name, callback) => listeners.get(name)?.delete(callback),
  };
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
    location, window,
    history: {
      state: null,
      replaceState: (_state, _title, url) => {
        context.url = url;
        entries[position] = new URL(url, entries[position]);
        setLocation(entries[position]);
      },
      pushState: (_state, _title, url) => {
        context.url = url;
        entries.splice(position + 1);
        entries.push(new URL(url, entries[position]));
        position++;
        setLocation(entries[position]);
      },
      back: () => {
        if (position === 0) return;
        setLocation(entries[--position]);
        for (const listener of listeners.get("popstate") || []) listener();
      },
      forward: () => {
        if (position === entries.length - 1) return;
        setLocation(entries[++position]);
        for (const listener of listeners.get("popstate") || []) listener();
      },
    },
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
  id: "example", name: "Beispiel", author: "Ordnerautor", tags: ["Grün", "Test"],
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
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?name=Beispiel&author=Ordnerautor&version=1.10");
  const heading = find(library, node => node.className === "card-heading");
  assert.deepEqual(heading.children.slice(0, 3).map(node => node.textContent), ["Beispiel", "von", "Ordnerautor"]);
  assert.equal(heading.children[3].children[0].textContent, "v");
  assert.equal(heading.children[3].className, "version-control muted");
  assert.deepEqual(select.children.map(option => option.value), ["1.10", "1.9", "beta", "1.10.0.1"]);
  select.value = "beta";
  select.dispatch("change");
  assert.equal(storage.get("script-version:example"), "beta");
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?name=Beispiel&author=Ordnerautor&version=beta");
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
  assert.equal(context.url, "/script.html?version=1.9&name=Beispiel&author=Ordnerautor");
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
  assert.equal(context.url, "/script.html?version=1.10&name=Beispiel&author=Ordnerautor");
  assert.ok(find(sheet, node => node.tag === "h4" && node.textContent === "new"));
  await find(sheet, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["1.10"]);
});

test("list metadata and search use only folder values regardless of selected version", async () => {
  const old = {...version("1", "Alter Autor"), name: "Alter Name"};
  const current = {...version("2", "Neuer Autor"), name: "Neuer Name"};
  const named = {...script, versions: [old, current]};
  const storage = new Map([["script-version:example", "1"]]);
  const {classes, clipboard} = setup([named], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const heading = find(library, node => node.className === "card-heading");
  assert.deepEqual(heading.children.slice(0, 3).map(node => node.textContent), ["Beispiel", "von", "Ordnerautor"]);
  const select = find(library, node => node.className === "version-select");
  assert.equal(select.value, "1");
  assert.equal(find(library, node => node.className === "card-link").href, "script.html?name=Beispiel&author=Ordnerautor&version=1");
  await find(library, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["1"]);
  select.value = "2";
  select.dispatch("change");
  const search = find(library, node => node.type === "search");
  for (const query of ["Beispiel", "Ordnerautor"]) {
    search.value = query;
    search.dispatch("input");
    assert.equal(all(library, node => node.className === "script-card").length, 1);
  }
  for (const query of ["Neuer Name", "Neuer Autor", "Alter Name", "Alter Autor"]) {
    search.value = query;
    search.dispatch("input");
    assert.equal(all(library, node => node.className === "script-card").length, 0);
  }
  const next = new (setup([named], storage).classes["script-library"])();
  await next.connectedCallback();
  const nextSelect = find(next, node => node.className === "version-select");
  nextSelect.value = "1";
  nextSelect.dispatch("change");
  assert.equal(find(next, node => node.className === "card-link").textContent, "Beispiel");
  assert.equal(find(next, node => node.className === "card-heading").children[2].textContent, "Ordnerautor");
});

test("sheet shows selected JSON metadata and falls back independently to folder values", async () => {
  const named = {...script, versions: [
    {...version("1", "JSON-Autor"), name: "JSON-Name"},
    {...version("2", "Ordnerautor"), name: "Beispiel"},
    {...version("3", "JSON-Autor"), name: "Beispiel"},
    {...version("4", "Ordnerautor"), name: "JSON-Name"},
  ]};
  const {classes, context} = setup([named], new Map(), "?name=Beispiel&version=1");
  const sheet = new classes["script-sheet"]();
  await sheet.connectedCallback();
  for (const [number, name, author] of [
    ["1", "JSON-Name", "JSON-Autor"], ["2", "Beispiel", "Ordnerautor"],
    ["3", "Beispiel", "JSON-Autor"], ["4", "JSON-Name", "Ordnerautor"],
  ]) {
    const select = find(sheet, node => node.className === "version-select");
    select.value = number;
    select.dispatch("change");
    const title = find(sheet, node => node.className === "sheet-title");
    assert.deepEqual(title.children.slice(0, 3).map(node => node.textContent), [name, "von", author]);
    assert.equal(context.document.title, `${name} | Clocktower-Skripte`);
    assert.equal(new URLSearchParams(context.url.split("?")[1]).get("name"), "Beispiel");
    assert.equal(new URLSearchParams(context.url.split("?")[1]).get("author"), "Ordnerautor");
  }
});

test("same-named scripts have author-specific links, sheets and version preferences", async () => {
  const first = {...script, id: "first", legacyId: "old", author: "Autor A"};
  const second = {...script, id: "second", legacyId: "old", author: "Autor B"};
  const scripts = [first, second];
  const storage = new Map([["script-version:old", "beta"]]);
  const {classes} = setup(scripts, storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  let selects = all(library, node => node.className === "version-select");
  assert.deepEqual(selects.map(select => select.value), ["1.10", "1.10"]);
  selects[0].value = "1.9";
  selects[0].dispatch("change");
  selects = all(library, node => node.className === "version-select");
  assert.deepEqual(selects.map(select => select.value), ["1.9", "1.10"]);
  const links = all(library, node => node.className === "card-link");
  for (const [index, author] of ["Autor A", "Autor B"].entries()) {
    const params = new URLSearchParams(links[index].href.split("?")[1]);
    assert.equal(params.get("name"), "Beispiel");
    assert.equal(params.get("author"), author);
    const {classes: sheetClasses, context} = setup(scripts, storage, `?${params}`);
    const sheet = new sheetClasses["script-sheet"]();
    await sheet.connectedCallback();
    const select = find(sheet, node => node.className === "version-select");
    select.value = "beta";
    select.dispatch("change");
    assert.equal(new URLSearchParams(context.url.split("?")[1]).get("author"), author);
    assert.equal(storage.get(`script-version:${scripts[index].id}`), "beta");
  }
});

test("ambiguous legacy links and incorrect authors do not select an arbitrary script", async () => {
  const scripts = [
    {...script, id: "first", legacyId: "old", author: "Autor A"},
    {...script, id: "second", legacyId: "old", author: "Autor B"},
  ];
  for (const query of ["?name=Beispiel", "?id=old", "?name=Beispiel&author=Unknown"]) {
    const {classes} = setup(scripts, new Map(), query);
    const sheet = new classes["script-sheet"]();
    await sheet.connectedCallback();
    assert.equal(find(sheet, node => node.className === "sheet"), undefined);
    assert.match(sheet.children[0].textContent, /nicht eindeutig|nicht gefunden/);
  }
});

test("unique legacy IDs and stored preferences migrate to the author-specific identity", async () => {
  const migrated = {...script, id: "new", legacyId: "old"};
  const storage = new Map([["script-version:old", "beta"]]);
  const {classes, context} = setup([migrated], storage, "?id=old");
  const sheet = new classes["script-sheet"]();
  await sheet.connectedCallback();
  const select = find(sheet, node => node.className === "version-select");
  assert.equal(select.value, "beta");
  const params = new URLSearchParams(context.url.split("?")[1]);
  assert.equal(params.get("name"), "Beispiel");
  assert.equal(params.get("author"), "Ordnerautor");
  assert.equal(params.has("id"), false);
  select.value = "1.9";
  select.dispatch("change");
  assert.equal(storage.get("script-version:new"), "1.9");
});

test("script names and authors with spaces, Unicode and URL delimiters round-trip in links", async () => {
  const named = {...script, name: "Grüne Geschichten & Rätsel #1?", author: "Änne & Co. #2?"};
  const librarySetup = setup([named]);
  const library = new librarySetup.classes["script-library"]();
  await library.connectedCallback();
  const href = find(library, node => node.className === "card-link").href;
  assert.equal(new URLSearchParams(href.split("?")[1]).get("name"), named.name);
  assert.equal(new URLSearchParams(href.split("?")[1]).get("author"), named.author);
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
  assert.equal(params.get("author"), named.author);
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

test("filter URLs restore search, tag and role through back and forward navigation", async () => {
  const {classes, context} = setup([script], new Map(), "?extra=kept#section");
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const filters = find(library, node => node.className === "filters");
  const search = filters.children[0].children[1];
  const tag = filters.children[1].children[1];
  const role = filters.children[2].children[1];
  search.value = "Beispiel";
  search.dispatch("input");
  tag.value = "Grün";
  tag.dispatch("input");
  role.value = "new";
  role.dispatch("input");
  let params = new URLSearchParams(context.location.search);
  assert.equal(params.get("search"), "Beispiel");
  assert.equal(params.get("tag"), "Grün");
  assert.equal(params.get("role"), "new");
  assert.equal(params.get("extra"), "kept");
  assert.equal(context.location.hash, "#section");
  assert.equal(all(library, node => node.className === "script-card").length, 1);
  role.value = "old";
  role.dispatch("input");
  assert.equal(all(library, node => node.className === "script-card").length, 0);
  context.history.back();
  assert.equal(role.value, "new");
  assert.equal(all(library, node => node.className === "script-card").length, 1);
  context.history.back();
  assert.equal(role.value, "");
  assert.equal(tag.value, "Grün");
  context.history.back();
  assert.equal(tag.value, "");
  assert.equal(search.value, "Beispiel");
  context.history.back();
  assert.equal(search.value, "");
  context.history.forward();
  context.history.forward();
  context.history.forward();
  assert.deepEqual([search.value, tag.value, role.value], ["Beispiel", "Grün", "new"]);
  tag.value = "";
  tag.dispatch("input");
  params = new URLSearchParams(context.location.search);
  assert.equal(params.has("tag"), false);
  assert.equal(params.get("role"), "new");
  context.history.back();
  assert.equal(tag.value, "Grün");
  library.disconnectedCallback();
  context.history.back();
  assert.equal(role.value, "new");
});

test("library initializes filters and results from a shared URL", async () => {
  const query = "?search=Ordnerautor&tag=Gr%C3%BCn&role=old";
  const storage = new Map([["script-version:example", "1.9"]]);
  const {classes, context} = setup([script], storage, query);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const filters = find(library, node => node.className === "filters");
  assert.deepEqual(filters.children.map(label => label.children[1].value), ["Ordnerautor", "Grün", "old"]);
  assert.equal(all(library, node => node.className === "script-card").length, 1);
  context.history.back();
  assert.equal(context.location.search, query);
});
