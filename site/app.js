const catalogue = fetch("catalogue.json").then(response => {
  if (!response.ok) throw new Error("Could not load the script catalogue.");
  return response.json();
});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function copyButton(script) {
  const button = element("button", "Copy JSON", "copy");
  button.type = "button";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(script.json, null, 2));
      button.textContent = "Copied!";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => { button.textContent = "Copy JSON"; }, 2500);
  });
  return button;
}

function label(text, control) {
  const wrapper = element("label");
  wrapper.append(element("span", text), control);
  return wrapper;
}

class ScriptLibrary extends HTMLElement {
  async connectedCallback() {
    try {
      const scripts = await catalogue;
      const search = element("input");
      search.type = "search";
      search.placeholder = "Name, version, or author";
      const difficulty = element("select");
      difficulty.append(new Option("All difficulties", ""));
      for (const value of ["Junior", "Grün", "Gelb", "Rot", "Homebrew", "changed rules", "playtest", "Uncategorized"]) {
        difficulty.append(new Option(value, value));
      }
      const role = element("select");
      role.append(new Option("All roles", ""));
      const names = new Map();
      scripts.flatMap(script => script.characters).forEach(character => {
        const id = character.id || character.name;
        if (id) names.set(id, character.name || id);
      });
      [...names].sort((a, b) => a[1].localeCompare(b[1])).forEach(([id, name]) => role.append(new Option(name, id)));
      const filters = element("div", null, "filters");
      filters.append(label("Search", search), label("Difficulty", difficulty), label("Included role", role));
      const count = element("p", null, "result-count");
      count.setAttribute("aria-live", "polite");
      const list = element("div", null, "script-list");
      this.append(filters, count, list);
      const render = () => {
        const query = search.value.trim().toLocaleLowerCase();
        const matches = scripts.filter(script =>
          [script.name, script.version, script.author].some(value => String(value).toLocaleLowerCase().includes(query)) &&
          (!difficulty.value || script.difficulty === difficulty.value) &&
          (!role.value || script.characters.some(character => (character.id || character.name) === role.value)));
        count.textContent = `${matches.length} ${matches.length === 1 ? "script" : "scripts"} found`;
        list.replaceChildren();
        if (!matches.length) list.append(element("p", scripts.length ? "No scripts match your filters." : "No scripts have been added yet.", "empty"));
        for (const script of matches) {
          const card = element("article", null, "script-card");
          const link = element("a", null, "card-link");
          link.href = `script.html?id=${encodeURIComponent(script.id)}`;
          link.append(element("span", script.difficulty, "badge"), element("h2", script.name),
            element("p", `Version ${script.version} · ${script.author}`, "muted"));
          card.append(link, copyButton(script));
          list.append(card);
        }
      };
      [search, difficulty, role].forEach(input => input.addEventListener("input", render));
      render();
    } catch (error) {
      this.textContent = error.message;
    }
  }
}

class ScriptSheet extends HTMLElement {
  async connectedCallback() {
    try {
      const id = new URLSearchParams(location.search).get("id");
      const script = (await catalogue).find(item => item.id === id);
      if (!script) {
        this.append(element("p", "Script not found. Return to the library to choose a script."));
        return;
      }
      document.title = `${script.name} | Clocktower Scripts`;
      const toolbar = element("div", null, "sheet-toolbar");
      toolbar.append(element("span", script.difficulty, "badge"), copyButton(script));
      const sheet = element("article", null, "sheet");
      const heading = element("div", null, "sheet-heading");
      const logoImage = Array.isArray(script.meta.logo) ? script.meta.logo[0] : script.meta.logo;
      if (logoImage) {
        const logo = element("img", null, "logo");
        logo.src = logoImage;
        logo.alt = "";
        heading.append(logo);
      }
      heading.append(element("h2", script.name), element("p", `Version ${script.version} · ${script.author}`, "muted"));
      sheet.append(heading);
      const groups = new Map();
      for (const character of script.characters) {
        const team = character.team || "other";
        if (!groups.has(team)) groups.set(team, []);
        groups.get(team).push(character);
      }
      const order = ["townsfolk", "outsider", "minion", "demon", "traveller", "fabled", "loric", "other"];
      for (const team of [...groups.keys()].sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)))) {
        const section = element("section", null, "team");
        section.append(element("h3", team));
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
          description.append(element("h4", character.name || character.id || "Unknown character"),
            element("p", character.ability || "Character details unavailable."));
          row.append(description);
          section.append(row);
        }
        sheet.append(section);
      }
      if (Array.isArray(script.meta.bootlegger) && script.meta.bootlegger.length) {
        const section = element("section", null, "team");
        section.append(element("h3", "Special rules"));
        const list = element("ul");
        script.meta.bootlegger.forEach(rule => list.append(element("li", rule)));
        section.append(list);
        sheet.append(section);
      }
      this.append(toolbar, sheet);
    } catch (error) {
      this.textContent = error.message;
    }
  }
}

customElements.define("script-library", ScriptLibrary);
customElements.define("script-sheet", ScriptSheet);
