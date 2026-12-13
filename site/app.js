const libraryData = fetch("catalogue.json").then(response => {
  if (!response.ok) throw new Error("Die Datei catalogue.json konnte nicht geladen werden.");
  return response.json();
});

async function scriptViewerUrl(script) {
  const stream = new Blob([JSON.stringify(script)]).stream()
    .pipeThrough(new CompressionStream("deflate-raw"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  const encoded = btoa(Array.from(compressed, byte => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_");
  return `https://botc-script-viewer.sthom.kiwi/json/${encoded}/`;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function isNumericVersion(version) {
  return /^\d+(?:\.\d+){0,2}$/.test(version);
}

function sortedVersions(script) {
  return [...script.versions].sort((a, b) => {
    const aNumeric = isNumericVersion(a.version);
    const bNumeric = isNumericVersion(b.version);
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    if (!aNumeric) return b.version.localeCompare(a.version, "de", {numeric: true});
    const left = a.version.split(".").map(BigInt);
    const right = b.version.split(".").map(BigInt);
    for (let i = 0; i < 3; i++) {
      const x = left[i] ?? 0n;
      const y = right[i] ?? 0n;
      if (x !== y) return x > y ? -1 : 1;
    }
    return 0;
  });
}

function defaultVersion(script) {
  return sortedVersions(script).find(item => isNumericVersion(item.version)) || script.versions[0];
}

function versionKey(script) {
  return `script-version:${JSON.stringify([script.name, script.author])}`;
}

function savedVersion(script) {
  try {
    const saved = localStorage.getItem(versionKey(script));
    return script.versions.find(item => item.version === saved);
  } catch (error) {
    console.warn("Die gespeicherte Version konnte nicht gelesen werden.", error);
  }
}

function rememberVersion(script, version) {
  try {
    localStorage.setItem(versionKey(script), version);
  } catch (error) {
    console.warn("Die gewählte Version konnte nicht gespeichert werden.", error);
  }
}

function versionSelect(script, selected, onChange) {
  const select = element("select", null, "version-select");
  select.setAttribute("aria-label", `Version von ${script.name}`);
  for (const version of sortedVersions(script)) {
    select.append(new Option(version.version, version.version));
  }
  select.value = selected.version;
  select.addEventListener("change", () => {
    rememberVersion(script, select.value);
    onChange(script.versions.find(item => item.version === select.value));
  });
  const wrapper = element("span", null, "version-control muted");
  wrapper.append(element("span", "v"), select);
  return wrapper;
}

function copyButton(version) {
  const button = element("button", "JSON kopieren", "copy");
  button.type = "button";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(version.json, null, 2));
      button.textContent = "Kopiert!";
    } catch {
      button.textContent = "Kopieren fehlgeschlagen";
    }
    setTimeout(() => { button.textContent = "JSON kopieren"; }, 2500);
  });
  return button;
}

function label(text, control) {
  const wrapper = element("label");
  wrapper.append(element("span", text), control);
  return wrapper;
}

function tagLabel(tag, config) {
  return Object.hasOwn(config, tag) ? config[tag].label || tag : tag;
}

function badges(script, config) {
  const container = element("div", null, "badges");
  for (const tag of script.tags) {
    const badge = element("span", tagLabel(tag, config), "badge");
    const color = Object.hasOwn(config, tag) && config[tag].color;
    badge.style.setProperty("--tag-color", color || "#fff");
    container.append(badge);
  }
  return container;
}

function scriptRoles(version, roleNames) {
  const officialName = id => Object.hasOwn(roleNames, id) ? roleNames[id] : undefined;
  return version.json.flatMap(item => {
    if (typeof item === "string") {
      return [{id: item, name: officialName(item) || item}];
    }
    if (!item || typeof item !== "object" || Array.isArray(item) || item.id === "_meta") return [];
    const id = item.id || item.name;
    if (!id) return [];
    const name = Object.hasOwn(item, "name") ? item.name : officialName(item.id);
    return [{id, name: name || id}];
  });
}

class ScriptLibrary extends HTMLElement {
  disconnectedCallback() {
    if (this.onPopState) window.removeEventListener("popstate", this.onPopState);
  }

  async connectedCallback() {
    try {
      const {scripts, tags: tagConfig, roleNames} = await libraryData;
      const viewerUrls = new Map(await Promise.all(scripts.flatMap(script =>
        script.versions.map(async version => [version, await scriptViewerUrl(version.json)]))));
      const rolesByVersion = new Map(scripts.flatMap(script => script.versions.map(version =>
        [version, scriptRoles(version, roleNames)])));
      const selected = new Map(scripts.map(script => [script, savedVersion(script) || defaultVersion(script)]));
      const search = element("input");
      search.type = "search";
      search.placeholder = "Name, Version oder Autor";
      const tag = element("select");
      tag.append(new Option("Alle Tags", ""));
      [...new Set(scripts.flatMap(script => script.tags))].sort((a, b) => a.localeCompare(b, "de"))
        .forEach(value => tag.append(new Option(tagLabel(value, tagConfig), value)));
      const role = element("select");
      role.append(new Option("Alle Rollen", ""));
      const names = new Map();
      scripts.flatMap(script => script.versions.flatMap(version => rolesByVersion.get(version))).forEach(character => {
        const id = character.id || character.name;
        if (id) names.set(id, character.name || id);
      });
      [...names].sort((a, b) => a[1].localeCompare(b[1], "de"))
        .forEach(([id, name]) => role.append(new Option(name, id)));
      const filters = element("div", null, "filters");
      filters.append(label("Suche", search), label("Tag", tag), label("Enthaltene Rolle", role));
      const count = element("p", null, "result-count");
      count.setAttribute("aria-live", "polite");
      const list = element("div", null, "script-list");
      this.append(filters, count, list);
      const render = () => {
        const query = search.value.trim().toLocaleLowerCase();
        const matches = scripts.filter(script => {
          const version = selected.get(script);
          return [script.name, script.author, version.version]
            .some(value => String(value).toLocaleLowerCase().includes(query)) &&
            (!tag.value || script.tags.includes(tag.value)) &&
            (!role.value || rolesByVersion.get(version).some(character => character.id === role.value));
        });
        count.textContent = `${matches.length} ${matches.length === 1 ? "Skript gefunden" : "Skripte gefunden"}`;
        list.replaceChildren();
        if (!matches.length) list.append(element("p", scripts.length ? "Keine Skripte entsprechen den Filtern." : "Es wurden noch keine Skripte hinzugefügt.", "empty"));
        for (const script of matches) {
          const version = selected.get(script);
          const card = element("article", null, "script-card");
          const content = element("div", null, "card-content");
          const heading = element("div", null, "card-heading");
          const link = element("a", script.name, "card-link");
          link.href = viewerUrls.get(version);
          link.target = "scriptview";
          heading.append(link, element("span", "von", "muted"), element("span", script.author),
            versionSelect(script, version, next => {
            selected.set(script, next);
            render();
          }));
          content.append(heading, badges(script, tagConfig));
          card.append(content, copyButton(version));
          list.append(card);
        }
      };
      const controls = {search, tag, role};
      const restoreFilters = () => {
        const params = new URLSearchParams(location.search);
        for (const [name, control] of Object.entries(controls)) {
          control.value = params.get(name) || "";
        }
        render();
      };
      this.onPopState = restoreFilters;
      window.addEventListener("popstate", this.onPopState);
      for (const control of Object.values(controls)) {
        control.addEventListener("input", () => {
          const params = new URLSearchParams(location.search);
          const changed = Object.entries(controls).some(([name, input]) => (params.get(name) || "") !== input.value);
          if (changed) {
            for (const [name, input] of Object.entries(controls)) {
              if (input.value) params.set(name, input.value);
              else params.delete(name);
            }
            const query = params.toString();
            history.pushState(history.state, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
          }
          render();
        });
      }
      restoreFilters();
    } catch (error) {
      this.textContent = error.message;
    }
  }
}

customElements.define("script-library", ScriptLibrary);
