/* Hub interactions: index filter, URL sync, theme, keyboard shortcuts and the
   command palette. No framework and no external requests. */

const THEME_KEY = "tc-portfolio-theme";
const themeMeta = document.querySelector('meta[name="theme-color"]');
const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

function setTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch (error) {
    /* storage can be unavailable in strict contexts */
  }
  document.querySelectorAll("[data-theme-label]").forEach((label) => {
    label.textContent = next.toUpperCase();
  });
  themeMeta?.setAttribute("content", next === "light" ? "#f8f9fa" : "#0b0d10");
}

function initTheme() {
  setTheme(currentTheme());
  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => setTheme(currentTheme() === "dark" ? "light" : "dark"));
  });
}

function initCaseIndex() {
  const cards = [...document.querySelectorAll("[data-case-card]")];
  const search = document.querySelector("#case-search");
  const filterButtons = [...document.querySelectorAll(".filter-chip[data-filter-track]")];
  const filterStatus = document.querySelector("#filter-status");
  const noResults = document.querySelector("#no-results");
  const clearButton = document.querySelector("[data-clear-filters]");
  if (!search || !cards.length) return;

  const params = new URLSearchParams(window.location.search);
  const queryTrack = params.get("track");
  const state = {
    track: ["1", "2", "3"].includes(queryTrack) ? queryTrack : "all",
    query: params.get("q") || "",
  };
  search.value = state.query;

  function matchesTrack(card) {
    return state.track === "all" || (card.dataset.tracks || "").split(",").includes(state.track);
  }

  function matchesQuery(card) {
    const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const haystack = (card.dataset.search || "").toLowerCase();
    return terms.every((term) => haystack.includes(term));
  }

  function syncUrl() {
    try {
      const url = new URL(window.location.href);
      if (state.track === "all") url.searchParams.delete("track");
      else url.searchParams.set("track", state.track);
      if (state.query.trim()) url.searchParams.set("q", state.query.trim());
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url);
    } catch (error) {
      /* history replacement is best-effort */
    }
  }

  function renderFilter(updateUrl = true) {
    let shown = 0;
    for (const card of cards) {
      const visible = matchesTrack(card) && matchesQuery(card);
      card.hidden = !visible;
      if (visible) shown += 1;
    }
    filterButtons.forEach((button) => {
      const active = button.dataset.filterTrack === state.track;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (noResults) noResults.hidden = shown !== 0;
    if (filterStatus) {
      const trackLabel = state.track === "all" ? "all tracks" : `Track ${state.track.padStart(2, "0")}`;
      if (state.query.trim()) {
        filterStatus.textContent = `Showing ${shown} of ${cards.length} cases for “${state.query.trim()}” · ${trackLabel}`;
      } else {
        filterStatus.textContent = `Showing ${shown === cards.length ? "all" : shown} of ${cards.length} cases · ${trackLabel}`;
      }
    }
    if (updateUrl) syncUrl();
  }

  function setTrack(track, options = {}) {
    state.track = ["1", "2", "3"].includes(String(track)) ? String(track) : "all";
    renderFilter();
    if (options.scroll) {
      document.querySelector("#work")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
  }

  search.addEventListener("input", () => {
    state.query = search.value;
    renderFilter();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && search.value) {
      state.query = "";
      search.value = "";
      renderFilter();
    }
  });
  filterButtons.forEach((button) => {
    button.addEventListener("click", () => setTrack(button.dataset.filterTrack));
  });
  document.querySelectorAll("[data-filter-track]").forEach((button) => {
    if (button.classList.contains("filter-chip")) return;
    button.addEventListener("click", () => setTrack(button.dataset.filterTrack, { scroll: true }));
  });
  clearButton?.addEventListener("click", () => {
    state.track = "all";
    state.query = "";
    search.value = "";
    renderFilter();
    search.focus();
  });

  window.addEventListener("keydown", (event) => {
    const target = event.target;
    const typing = target instanceof HTMLElement && (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable
    );
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (typing) return;
    if (document.querySelector("#command-palette")?.open) return;
    if (["1", "2", "3", "4"].includes(event.key)) {
      event.preventDefault();
      setTrack(event.key === "4" ? "all" : event.key, { scroll: true });
    }
  });

  renderFilter(false);
  initPalette(cards);
}

function paletteCaseFromCard(card) {
  return {
    href: `cases/${card.dataset.slug}/`,
    title: card.querySelector("h3")?.textContent?.trim() || card.dataset.slug,
    detail: card.querySelector(".case-card-sub")?.textContent?.trim() || "",
    tag: card.querySelector(".track-code")?.textContent?.trim() || "CASE",
    search: card.dataset.search || "",
  };
}

async function loadPaletteCases(cards) {
  try {
    const url = new URL("../../data/cases.json", import.meta.url);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (Array.isArray(data.cases) && data.cases.length) {
      const trackTitles = Object.fromEntries(
        (data.tracks || []).map((track) => [track.number, track.title]),
      );
      return data.cases.map((item, index) => ({
        href: `cases/${item.slug}/`,
        title: item.title,
        detail: item.outcome || item.subtitle || "",
        tag: `C${String(index + 1).padStart(2, "0")} · T0${item.track}`,
        search: [
          item.slug,
          item.title,
          item.subtitle,
          item.kicker || "",
          item.outcome,
          ...(item.stack || []),
          ...(item.capabilities || []),
          ...(item.tracks || []).map((number) => trackTitles[number] || ""),
        ].join(" ").toLowerCase(),
      }));
    }
  } catch (error) {
    /* DOM fallback below keeps the palette useful when fetch is blocked */
  }
  return cards.map((card, index) => ({
    ...paletteCaseFromCard(card),
    tag: `C${String(index + 1).padStart(2, "0")} · CASE`,
  }));
}

function initPalette(cards) {
  const dialog = document.querySelector("#command-palette");
  const input = document.querySelector("#palette-input");
  const results = document.querySelector("#palette-results");
  const hint = document.querySelector("#palette-hint");
  if (!dialog || !input || !results) return;

  let cases = [];
  let items = [];
  let activeIndex = 0;
  let lastFocus = null;
  let loading = false;
  const caseCount = cards.length;

  const actions = [
    {
      kind: "action",
      title: "Go to case index",
      detail: `Jump to the searchable list of all ${caseCount} cases.`,
      tag: "NAV",
      search: "case index work all cases filter search",
      run: () => document.querySelector("#work")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }),
    },
    {
      kind: "action",
      title: "Go to engineering tracks",
      detail: "Security & governance, multi-site infrastructure, tooling & agent governance.",
      tag: "NAV",
      search: "tracks security telemetry multi-site tooling agent governance",
      run: () => document.querySelector("#tracks")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }),
    },
    {
      kind: "action",
      title: "Go to capability matrix",
      detail: "Capability counts by track and total.",
      tag: "NAV",
      search: "capability matrix skills evidence coverage",
      run: () => document.querySelector("#matrix")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }),
    },
    {
      kind: "action",
      title: "Switch dark / paper theme",
      detail: "Toggle the blueprint palette.",
      tag: "VIEW",
      search: "theme dark light paper contrast toggle",
      run: () => setTheme(currentTheme() === "dark" ? "light" : "dark"),
    },
  ];

  async function ensureCases() {
    if (cases.length || loading) return;
    loading = true;
    cases = await loadPaletteCases(cards);
    loading = false;
  }

  function actionEntries() {
    return actions.map((action) => ({ ...action, href: null }));
  }

  function caseEntries() {
    return cases.map((item) => ({ ...item, kind: "case" }));
  }

  function filterItems() {
    const query = input.value.trim().toLowerCase();
    const terms = query.split(/\s+/).filter(Boolean);
    const all = [...actionEntries(), ...caseEntries()];
    if (!terms.length) return all;
    return all.filter((item) => {
      const haystack = `${item.title} ${item.detail || ""} ${item.search || ""} ${item.tag || ""}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }

  function setActive(index) {
    if (!items.length) return;
    activeIndex = (index + items.length) % items.length;
    [...results.querySelectorAll(".palette-result")].forEach((button, buttonIndex) => {
      const active = buttonIndex === activeIndex;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      if (active) button.scrollIntoView({ block: "nearest" });
    });
    input.setAttribute("aria-activedescendant", `palette-option-${activeIndex}`);
  }

  function renderResults() {
    items = filterItems();
    activeIndex = 0;
    const query = input.value.trim();
    if (hint) {
      hint.textContent = query
        ? `${items.length} result${items.length === 1 ? "" : "s"} for “${query}”`
        : `All ${cases.length || cards.length} cases and quick actions`;
    }
    if (!items.length) {
      results.innerHTML = '<p class="palette-empty">No case or action matches that phrase. Try a stack, a failure mode or a track.</p>';
      input.removeAttribute("aria-activedescendant");
      return;
    }
    results.innerHTML = items
      .map(
        (item, index) => `
          <button type="button" class="palette-result${index === 0 ? " is-active" : ""}" role="option" id="palette-option-${index}" aria-selected="${index === 0}" data-palette-index="${index}">
            <span class="palette-result-code">${escapeHtml(item.tag || "ITEM")}</span>
            <span class="palette-result-body">
              <span class="palette-result-title">${escapeHtml(item.title)}</span>
              <span class="palette-result-detail">${escapeHtml(item.detail || "")}</span>
            </span>
            <span class="palette-result-tag">${item.kind === "case" ? "OPEN" : "RUN"}</span>
          </button>
        `,
      )
      .join("");
    input.setAttribute("aria-activedescendant", "palette-option-0");
  }

  function activateItem(index) {
    const item = items[index];
    if (!item) return;
    if (item.kind === "action") {
      closePalette();
      item.run?.();
    } else if (item.href) {
      window.location.href = item.href;
    }
  }

  function openPalette() {
    lastFocus = document.activeElement;
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    input.value = "";
    renderResults();
    ensureCases().then(() => {
      if (dialog.open) renderResults();
    });
    input.focus();
  }

  function closePalette() {
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
    if (lastFocus instanceof HTMLElement) lastFocus.focus({ preventScroll: true });
  }

  document.querySelectorAll("[data-open-palette]").forEach((button) => {
    button.addEventListener("click", openPalette);
  });
  dialog.querySelectorAll("[data-close-palette]").forEach((button) => {
    button.addEventListener("click", closePalette);
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closePalette();
  });
  dialog.addEventListener("close", () => {
    input.removeAttribute("aria-activedescendant");
  });
  input.addEventListener("input", renderResults);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      activateItem(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
    }
  });
  results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-palette-index]");
    if (button) activateItem(Number(button.dataset.paletteIndex));
  });
  results.addEventListener("mousemove", (event) => {
    const button = event.target.closest("[data-palette-index]");
    if (!button) return;
    const index = Number(button.dataset.paletteIndex);
    if (index !== activeIndex) setActive(index);
  });
  window.addEventListener("keydown", (event) => {
    const target = event.target;
    const typing = target instanceof HTMLElement && (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable
    );
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) closePalette();
      else openPalette();
      return;
    }
    if (event.key === "/" && !typing && !dialog.open) {
      event.preventDefault();
      openPalette();
    }
  });
}

initTheme();
initCaseIndex();
