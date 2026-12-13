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
  const entries = [new URL(`/${query}`, "http://localhost")];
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
    document: {createElement: tag => new Node(tag)},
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
      pushState: (_state, _title, url) => {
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

const version = (number, character) => ({
  version: number, json: [number],
  viewerUrl: `https://botc-script-viewer.sthom.kiwi/json/${number}/`,
  characters: character ? [{id: character, name: character}] : [],
});
const script = {
  id: "example", name: "Beispiel", author: "Ordnerautor", tags: ["Grün", "Test"],
  versions: [version("1.9", "old"), version("1.10", "new"),
    version("1.10.0.1"), version("beta")],
};

test("groups versions, links to the selected external viewer and persists manual selections", async () => {
  const storage = new Map();
  const {classes, clipboard} = setup([script], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  assert.equal(all(library, node => node.className === "script-card").length, 1);
  let select = find(library, node => node.className === "version-select");
  assert.equal(select.value, "1.10");
  assert.equal(find(library, node => node.className === "card-link").href, script.versions[1].viewerUrl);
  assert.equal(find(library, node => node.className === "card-link").target, "scriptview");
  const heading = find(library, node => node.className === "card-heading");
  assert.deepEqual(heading.children.slice(0, 3).map(node => node.textContent), ["Beispiel", "von", "Ordnerautor"]);
  assert.equal(heading.children[3].children[0].textContent, "v");
  assert.equal(heading.children[3].className, "version-control muted");
  assert.deepEqual(select.children.map(option => option.value), ["1.10", "1.9", "beta", "1.10.0.1"]);
  select.value = "beta";
  select.dispatch("change");
  assert.equal(storage.get("script-version:example"), "beta");
  assert.equal(find(library, node => node.className === "card-link").href, script.versions[3].viewerUrl);
  assert.equal(find(library, node => node.className === "card-link").target, "scriptview");
  await find(library, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], ["beta"]);
  const next = new (setup([script], storage).classes["script-library"])();
  await next.connectedCallback();
  assert.equal(find(next, node => node.className === "version-select").value, "beta");
  assert.equal(find(next, node => node.className === "card-link").href, script.versions[3].viewerUrl);
  storage.set("script-version:example", "removed");
  const fallback = new (setup([script], storage).classes["script-library"])();
  await fallback.connectedCallback();
  assert.equal(find(fallback, node => node.className === "version-select").value, "1.10");
});

test("list metadata and search use only folder values regardless of selected version", async () => {
  const old = {...version("1"), json: [
    {id: "_meta", name: "Alter Name", author: "Alter Autor",
      logo: "https://raw.githubusercontent.com/IIIMADDINIII/botc-scripts/HEAD/image-archive/logo.png"},
    {id: "custom", image: ["https://raw.githubusercontent.com/IIIMADDINIII/botc-scripts/HEAD/image-archive/icon.png"]},
  ]};
  const current = {...version("2"), json: [{id: "_meta", name: "Neuer Name", author: "Neuer Autor"}]};
  const named = {...script, versions: [old, current]};
  const storage = new Map([["script-version:example", "1"]]);
  const {classes, clipboard} = setup([named], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const heading = find(library, node => node.className === "card-heading");
  assert.deepEqual(heading.children.slice(0, 3).map(node => node.textContent), ["Beispiel", "von", "Ordnerautor"]);
  const select = find(library, node => node.className === "version-select");
  assert.equal(select.value, "1");
  assert.equal(find(library, node => node.className === "card-link").href, old.viewerUrl);
  await find(library, node => node.className === "copy").dispatch("click");
  assert.deepEqual(clipboard[0], old.json);
  select.value = "2";
  select.dispatch("change");
  assert.equal(find(library, node => node.className === "card-link").href, current.viewerUrl);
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
});

test("same-named scripts retain independent viewer links and version preferences", async () => {
  const first = {...script, id: "first", legacyId: "old", author: "Autor A"};
  const second = {...script, id: "second", legacyId: "old", author: "Autor B",
    versions: script.versions.map(item => ({...item, viewerUrl: `${item.viewerUrl}?other`}))};
  const storage = new Map([["script-version:old", "beta"]]);
  const {classes} = setup([first, second], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  let selects = all(library, node => node.className === "version-select");
  assert.deepEqual(selects.map(select => select.value), ["1.10", "1.10"]);
  selects[0].value = "1.9";
  selects[0].dispatch("change");
  selects = all(library, node => node.className === "version-select");
  assert.deepEqual(selects.map(select => select.value), ["1.9", "1.10"]);
  const links = all(library, node => node.className === "card-link");
  assert.deepEqual(links.map(link => link.href), [first.versions[0].viewerUrl, second.versions[1].viewerUrl]);
  assert.deepEqual(links.map(link => link.target), ["scriptview", "scriptview"]);
  assert.equal(storage.get("script-version:first"), "1.9");
  assert.equal(storage.has("script-version:second"), false);
});

test("unique legacy stored preferences migrate to the author-specific identity", async () => {
  const migrated = {...script, id: "new", legacyId: "old"};
  const storage = new Map([["script-version:old", "beta"]]);
  const {classes} = setup([migrated], storage);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const select = find(library, node => node.className === "version-select");
  assert.equal(select.value, "beta");
  select.value = "1.9";
  select.dispatch("change");
  assert.equal(storage.get("script-version:new"), "1.9");
});

test("tag mappings apply in the library and filters while unmapped tags stay white", async () => {
  const tags = {"Grün": {label: "🍏Grün", color: "#65b96e"}};
  const {classes} = setup([script], new Map(), "", tags);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const badges = all(library, node => node.className === "badge");
  assert.equal(badges[0].textContent, "🍏Grün");
  assert.equal(badges[0].style["--tag-color"], "#65b96e");
  assert.equal(badges[1].textContent, "Test");
  assert.equal(badges[1].style["--tag-color"], "#fff");
  const title = find(library, node => node.className === "card-content");
  assert.equal(title.children[1].className, "badges");
  const option = find(library, node => node.tag === "option" && node.value === "Grün");
  assert.equal(option.textContent, "🍏Grün");
});

test("numeric versions sort by components with missing components treated as zero", async () => {
  const numbers = {...script, versions: ["2.0.1", "10", "2.1", "2", "1.99.99"].map(v => version(v))};
  const {classes} = setup([numbers]);
  const library = new classes["script-library"]();
  await library.connectedCallback();
  const select = find(library, node => node.className === "version-select");
  assert.deepEqual(select.children.map(option => option.value), ["10", "2.1", "2.0.1", "2", "1.99.99"]);
  assert.equal(select.value, "10");
});

test("non-numeric versions remain selectable, and tags and roles filter the selected version", async () => {
  const other = {id: "other", name: "Andere", tags: [], versions: [version("alpha")]};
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
