const libraryData = Promise.all(["catalogue.json", "tags.json"].map(async path => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Die Datei ${path} konnte nicht geladen werden.`);
  return response.json();
}));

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

function savedVersion(script, scripts) {
  try {
    let saved = localStorage.getItem(`script-version:${script.id}`);
    if (saved === null && script.legacyId && scripts.filter(item => item.name === script.name).length === 1) {
      saved = localStorage.getItem(`script-version:${script.legacyId}`);
    }
    return script.versions.find(item => item.version === saved);
  } catch (error) {
    console.warn("Die gespeicherte Version konnte nicht gelesen werden.", error);
  }
}

function rememberVersion(script, version) {
  try {
    localStorage.setItem(`script-version:${script.id}`, version);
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

class ScriptLibrary extends HTMLElement {
  disconnectedCallback() {
    if (this.onPopState) window.removeEventListener("popstate", this.onPopState);
  }

  async connectedCallback() {
    try {
      const [scripts, tagConfig] = await libraryData;
      const selected = new Map(scripts.map(script => [script.id, savedVersion(script, scripts) || defaultVersion(script)]));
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
      scripts.flatMap(script => script.versions.flatMap(version => version.characters)).forEach(character => {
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
          const version = selected.get(script.id);
          return [script.name, script.author, version.version]
            .some(value => String(value).toLocaleLowerCase().includes(query)) &&
            (!tag.value || script.tags.includes(tag.value)) &&
            (!role.value || version.characters.some(character => (character.id || character.name) === role.value));
        });
        count.textContent = `${matches.length} ${matches.length === 1 ? "Skript gefunden" : "Skripte gefunden"}`;
        list.replaceChildren();
        if (!matches.length) list.append(element("p", scripts.length ? "Keine Skripte entsprechen den Filtern." : "Es wurden noch keine Skripte hinzugefügt.", "empty"));
        for (const script of matches) {
          const version = selected.get(script.id);
          const card = element("article", null, "script-card");
          const content = element("div", null, "card-content");
          const heading = element("div", null, "card-heading");
          const link = element("a", script.name, "card-link");
          link.href = version.viewerUrl;
          link.target = "scriptview";
          heading.append(link, element("span", "von", "muted"), element("span", script.author),
            versionSelect(script, version, next => {
            selected.set(script.id, next);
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
