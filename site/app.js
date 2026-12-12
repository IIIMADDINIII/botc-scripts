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
          link.href = `script.html?name=${encodeURIComponent(script.name)}&author=${encodeURIComponent(script.author)}&version=${encodeURIComponent(version.version)}`;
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

class ScriptSheet extends HTMLElement {
  async connectedCallback() {
    try {
      const params = new URLSearchParams(location.search);
      const [scripts, tagConfig] = await libraryData;
      const matches = scripts.filter(item => params.has("name")
        ? item.name === params.get("name") && (!params.has("author") || item.author === params.get("author"))
        : item.id === params.get("id") || (item.legacyId && item.legacyId === params.get("id")));
      if (matches.length > 1) {
        this.append(element("p", "Dieser Link ist nicht eindeutig. Bitte wähle das Skript mit dem gewünschten Autor aus der Bibliothek."));
        return;
      }
      const script = matches[0];
      if (!script) {
        this.append(element("p", "Skript nicht gefunden. Bitte wähle ein Skript aus der Bibliothek."));
        return;
      }
      params.set("name", script.name);
      params.set("author", script.author);
      params.delete("id");
      history.replaceState(null, "", `${location.pathname}?${params}`);
      let version = script.versions.find(item => item.version === params.get("version")) || savedVersion(script, scripts) || defaultVersion(script);
      const render = () => {
        const name = version.name || script.name;
        const author = version.author || script.author;
        document.title = `${name} | Clocktower-Skripte`;
        this.replaceChildren();
        const toolbar = element("div", null, "sheet-toolbar");
        toolbar.append(copyButton(version));
        const sheet = element("article", null, "sheet");
        const header = element("div", null, "sheet-header");
        const heading = element("div", null, "sheet-heading");
        const logoImage = Array.isArray(version.meta.logo) ? version.meta.logo[0] : version.meta.logo;
        if (logoImage) {
          const logo = element("img", null, "logo");
          logo.src = logoImage;
          logo.alt = "";
          heading.append(logo);
        }
        const title = element("div", null, "sheet-title");
        title.append(element("h2", name), element("span", "von", "muted"), element("span", author),
          versionSelect(script, version, next => {
          version = next;
          params.set("version", version.version);
          history.replaceState(null, "", `${location.pathname}?${params}`);
          render();
        }));
        heading.append(title, badges(script, tagConfig));
        header.append(heading, toolbar);
        sheet.append(header);
        const groups = new Map();
        for (const character of version.characters) {
          const team = character.team || "other";
          if (!groups.has(team)) groups.set(team, []);
          groups.get(team).push(character);
        }
        const teamNames = {townsfolk: "Dorfbewohner", outsider: "Außenseiter", minion: "Schergen",
          demon: "Dämonen", traveller: "Reisende", fabled: "Fabelwesen", loric: "Legenden", other: "Sonstige"};
        const order = Object.keys(teamNames);
        for (const team of [...groups.keys()].sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)))) {
          const section = element("section", null, "team");
          section.append(element("h3", teamNames[team] || team));
          for (const character of groups.get(team)) {
            const row = element("div", null, "character");
            const image = Array.isArray(character.image) ? character.image[0] : character.image;
            if (image) {
              const icon = element("img", null, "character-icon");
              icon.src = image;
              icon.alt = "";
              icon.loading = "lazy";
              row.append(icon);
            } else {
              row.append(element("span", "✦", "character-placeholder"));
            }
            const description = element("div");
            description.append(element("h4", character.name || character.id || "Unbekannte Rolle"),
              element("p", character.ability || "Keine Rollenbeschreibung verfügbar."));
            row.append(description);
            section.append(row);
          }
          sheet.append(section);
        }
        if (Array.isArray(version.meta.bootlegger) && version.meta.bootlegger.length) {
          const section = element("section", null, "team");
          section.append(element("h3", "Sonderregeln"));
          const list = element("ul");
          version.meta.bootlegger.forEach(rule => list.append(element("li", rule)));
          section.append(list);
          sheet.append(section);
        }
        this.append(sheet);
      };
      render();
    } catch (error) {
      this.textContent = error.message;
    }
  }
}

customElements.define("script-library", ScriptLibrary);
customElements.define("script-sheet", ScriptSheet);
