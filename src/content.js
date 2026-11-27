const TOOLBAR_ID = "ghlc-calendar-toolbar";
const LEVEL_WEIGHTS = {
  1: 0.42,
  2: 0.64,
  3: 0.84,
  4: 1.0
};

const RESERVED_PATHS = new Set([
  "settings",
  "notifications",
  "explore",
  "marketplace",
  "pulls",
  "issues",
  "codespaces",
  "sponsors",
  "orgs",
  "organizations",
  "trending",
  "collections",
  "topics",
  "events",
  "search",
  "login",
  "signup",
  "new",
  "features",
  "pricing",
  "about"
]);

const state = {
  enabled: false,
  splitMultiLang: true,
  initialized: false,
  loadingKey: "",
  activeRangeKey: "",
  daysData: {},
  dominantLanguage: null,
  cachedBaseBgRgb: null,
  hoveredLegendColor: "",
  statusText: "",
  statusTone: "muted",
  scheduledSync: false
};

init();

/**
 * Bootstraps initial preferences, DOM observers, and storage listeners.
 */
async function init() {
  const stored = await chrome.storage.local.get(["colorModeEnabled", "splitMultiLang"]);
  state.enabled = Boolean(stored.colorModeEnabled);
  state.splitMultiLang = stored.splitMultiLang !== false;
  state.initialized = true;

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") {
      return;
    }
    if (changes.colorModeEnabled) {
      const nextEnabled = Boolean(changes.colorModeEnabled.newValue);
      if (nextEnabled !== state.enabled) {
        state.enabled = nextEnabled;
        handleModeTransition(false);
      }
    }
    if (changes.splitMultiLang) {
      state.splitMultiLang = changes.splitMultiLang.newValue !== false;
      if (state.enabled) {
        const context = inspectCalendarContext();
        if (context) {
          resetCalendarCells();
          paintCalendarCells(context.cells);
        }
      }
    }
    if (changes.includeExtendedActivity && state.enabled) {
      state.activeRangeKey = "";
      syncCalendar(false);
    }
    if (changes.githubToken && state.enabled) {
      state.activeRangeKey = "";
      syncCalendar(true);
    }
  });

  document.addEventListener("turbo:load", () => {
    scheduleSync();
  });

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.target instanceof Element && mutation.target.closest(`#${TOOLBAR_ID}`)) {
        continue;
      }
      if (mutation.addedNodes.length > 0) {
        scheduleSync();
        break;
      }
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  syncCalendar(false);
}

/**
 * Coalesces rapid DOM mutations into a single animation-frame calendar sync.
 */
function scheduleSync() {
  if (state.scheduledSync) {
    return;
  }
  state.scheduledSync = true;
  requestAnimationFrame(() => {
    state.scheduledSync = false;
    syncCalendar(false);
  });
}

/**
 * Synchronizes header controls, contribution language data, and cell colors with the DOM.
 * @param {boolean} forceRefresh
 */
async function syncCalendar(forceRefresh) {
  if (!state.initialized) {
    return;
  }

  const context = inspectCalendarContext();
  if (!context) {
    return;
  }

  ensureToolbar(context.firstCell);
  bindGridHoverPreview(context.firstCell);
  updateToolbarUI();

  if (!state.enabled) {
    resetCalendarCells();
    return;
  }

  const rangeKey = `${context.username.toLowerCase()}:${context.fromDate}:${context.toDate}`;

  if (!forceRefresh && state.activeRangeKey === rangeKey) {
    paintCalendarCells(context.cells);
    return;
  }

  if (state.loadingKey === rangeKey && !forceRefresh) {
    return;
  }

  state.loadingKey = rangeKey;
  setStatus("Loading...", "muted");

  const response = await chrome.runtime.sendMessage({
    type: "GET_CONTRIBUTION_LANGUAGES",
    username: context.username,
    fromDate: context.fromDate,
    toDate: context.toDate,
    forceRefresh
  });

  if (state.loadingKey === rangeKey) {
    state.loadingKey = "";
  }

  if (!state.enabled) {
    resetCalendarCells();
    return;
  }

  state.activeRangeKey = rangeKey;

  if (!response || !response.ok) {
    state.daysData = {};
    state.dominantLanguage = null;
    setStatus(response?.message || "Failed to load languages.", response?.errorType === "RATE_LIMIT" ? "warning" : "error");
    return;
  }

  state.daysData = response.days || {};
  state.dominantLanguage = Array.isArray(response.topLanguages) && response.topLanguages.length > 0
    ? response.topLanguages[0]
    : null;

  if (response.warning) {
    setStatus(response.warning, "warning");
  } else {
    setStatus("", "muted");
  }

  const freshContext = inspectCalendarContext();
  if (freshContext) {
    resetCalendarCells();
    paintCalendarCells(freshContext.cells);
  }
  updateToolbarUI();
}

/**
 * Extracts the profile username, contribution cells, and date bounds from the active calendar.
 */
function inspectCalendarContext() {
  const nodeList = document.querySelectorAll(".ContributionCalendar-day[data-date]");
  if (nodeList.length === 0) {
    return null;
  }

  const username = resolveProfileUsername();
  if (!username) {
    return null;
  }

  const cells = Array.from(nodeList);
  let fromDate = "";
  let toDate = "";

  for (const cell of cells) {
    const date = cell.dataset.date;
    if (!date) {
      continue;
    }
    if (!fromDate || date < fromDate) {
      fromDate = date;
    }
    if (!toDate || date > toDate) {
      toDate = date;
    }
  }

  if (!fromDate || !toDate) {
    return null;
  }

  return { username, fromDate, toDate, cells, firstCell: cells[0] };
}

/**
 * Resolves the GitHub username for the currently viewed profile page.
 * @returns {string}
 */
function resolveProfileUsername() {
  const metaLogin = document.querySelector('meta[name="octolytics-dimension-user_login"]')?.getAttribute("content");
  if (metaLogin && metaLogin.trim()) {
    return metaLogin.trim();
  }

  const segments = window.location.pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    return "";
  }

  const candidate = segments[0];
  if (RESERVED_PATHS.has(candidate.toLowerCase())) {
    return "";
  }

  return candidate;
}

/**
 * Mounts the mode toggle button in the header row above the contribution graph card.
 * @param {HTMLElement} firstCell
 */
function ensureToolbar(firstCell) {
  if (document.getElementById(TOOLBAR_ID)) {
    return;
  }

  const toolbar = document.createElement("div");
  toolbar.id = TOOLBAR_ID;
  toolbar.className = "ghlc-toolbar";

  const status = document.createElement("span");
  status.className = "ghlc-status";

  const controls = document.createElement("div");
  controls.className = "ghlc-controls";

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "btn btn-sm ghlc-toggle-btn";
  toggleBtn.addEventListener("click", async () => {
    state.enabled = !state.enabled;
    await chrome.storage.local.set({ colorModeEnabled: state.enabled });
    handleModeTransition(false);
  });

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "btn btn-sm ghlc-refresh-btn";
  refreshBtn.title = "Refresh language colors";
  refreshBtn.textContent = "↻";
  refreshBtn.addEventListener("click", () => {
    if (state.enabled) {
      syncCalendar(true);
    }
  });

  controls.append(toggleBtn, refreshBtn);
  toolbar.append(status, controls);

  const yearlyRoot = firstCell.closest(".js-yearly-contributions");
  const heading = yearlyRoot?.querySelector("h2");

  if (heading && heading.parentElement) {
    const headerParent = heading.parentElement;
    const parentDisplay = window.getComputedStyle(headerParent).display;

    if (parentDisplay.includes("flex")) {
      toolbar.dataset.layout = "flex";
      heading.insertAdjacentElement("afterend", toolbar);
      return;
    }

    toolbar.dataset.layout = "float";
    heading.insertAdjacentElement("beforebegin", toolbar);
    return;
  }

  const cardBox =
    firstCell.closest(".graph-before-activity-overview") ||
    firstCell.closest(".ContributionCalendar") ||
    firstCell.closest("table");

  if (cardBox && cardBox.parentElement) {
    toolbar.dataset.layout = "block";
    cardBox.insertAdjacentElement("beforebegin", toolbar);
  }
}

/**
 * Binds delegated hover listeners so the `Less..More` legend previews hovered cube languages.
 * @param {HTMLElement} firstCell
 */
function bindGridHoverPreview(firstCell) {
  const grid = firstCell.closest("table");
  if (!(grid instanceof HTMLElement) || grid.dataset.ghlcHoverBound === "true") {
    return;
  }

  grid.dataset.ghlcHoverBound = "true";

  grid.addEventListener("mouseover", (event) => {
    if (!state.enabled || !state.cachedBaseBgRgb) {
      return;
    }
    const target = event.target instanceof Element ? event.target.closest(".ContributionCalendar-day[data-date]") : null;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const date = target.dataset.date || "";
    const entry = state.daysData[date];
    if (entry && entry.color && state.hoveredLegendColor !== entry.color) {
      state.hoveredLegendColor = entry.color;
      paintLegendScale(state.cachedBaseBgRgb, { name: entry.language, color: entry.color });
    }
  });

  grid.addEventListener("mouseleave", () => {
    if (!state.enabled || !state.cachedBaseBgRgb) {
      return;
    }
    state.hoveredLegendColor = "";
    if (state.dominantLanguage) {
      paintLegendScale(state.cachedBaseBgRgb, state.dominantLanguage);
    }
  });
}

/**
 * Handles transitioning between language color mode and GitHub's native default palette.
 * @param {boolean} forceRefresh
 */
function handleModeTransition(forceRefresh) {
  if (!state.enabled) {
    if (state.statusTone !== "muted") {
      state.activeRangeKey = "";
    }
    state.statusText = "";
    resetCalendarCells();
    updateToolbarUI();
    return;
  }
  updateToolbarUI();
  syncCalendar(forceRefresh);
}

/**
 * Updates toolbar button state and status text.
 */
function updateToolbarUI() {
  const toolbar = document.getElementById(TOOLBAR_ID);
  if (!toolbar) {
    return;
  }

  const toggleBtn = toolbar.querySelector(".ghlc-toggle-btn");
  const refreshBtn = toolbar.querySelector(".ghlc-refresh-btn");
  const status = toolbar.querySelector(".ghlc-status");

  if (toggleBtn instanceof HTMLButtonElement) {
    toggleBtn.setAttribute("aria-pressed", String(state.enabled));
    toggleBtn.replaceChildren();

    const icon = document.createElement("span");
    icon.className = "ghlc-swatch-icon";

    const label = document.createElement("span");
    label.textContent = state.enabled ? "Language Colors: ON" : "Language Colors: OFF";

    toggleBtn.append(icon, label);
  }

  if (refreshBtn instanceof HTMLButtonElement) {
    refreshBtn.hidden = !state.enabled;
  }

  if (status instanceof HTMLElement) {
    status.textContent = state.enabled ? state.statusText : "";
    status.dataset.tone = state.statusTone;
  }
}

/**
 * Updates the toolbar status message and visual tone.
 * @param {string} text
 * @param {"muted" | "warning" | "error"} tone
 */
function setStatus(text, tone) {
  state.statusText = text;
  state.statusTone = tone;
  updateToolbarUI();
}

/**
 * Applies shaded single or 50/50 split language colors, tooltips, and `Less..More` legend scale.
 * @param {HTMLElement[]} cells
 */
function paintCalendarCells(cells) {
  const baseBgRgb = readEmptyCellRgb(cells);
  state.cachedBaseBgRgb = baseBgRgb;

  for (const cell of cells) {
    if (cell.dataset.ghlcPainted === "true") {
      continue;
    }

    const level = Number(cell.dataset.level) || 0;
    const date = cell.dataset.date || "";
    cell.dataset.ghlcPainted = "true";

    if (level <= 0 || !date) {
      continue;
    }

    const dayEntry = state.daysData[date];
    if (!dayEntry || !dayEntry.color) {
      continue;
    }

    const weight = LEVEL_WEIGHTS[level] || 1.0;
    const primaryColor = shadeHexColor(baseBgRgb, dayEntry.color, weight);

    const hasSecondLanguage =
      state.splitMultiLang &&
      Array.isArray(dayEntry.breakdown) &&
      dayEntry.breakdown.length >= 2 &&
      Boolean(dayEntry.breakdown[1]?.color);

    if (hasSecondLanguage) {
      const secondaryColor = shadeHexColor(baseBgRgb, dayEntry.breakdown[1].color, weight);
      cell.style.backgroundColor = primaryColor;
      cell.style.backgroundImage = `linear-gradient(135deg, ${primaryColor} 0%, ${primaryColor} 48%, ${secondaryColor} 52%, ${secondaryColor} 100%)`;
    } else {
      cell.style.removeProperty("background-image");
      cell.style.backgroundColor = primaryColor;
    }

    annotateCellTooltip(cell, dayEntry);
  }

  if (state.dominantLanguage) {
    paintLegendScale(baseBgRgb, state.dominantLanguage);
  }
}

/**
 * Paints the `Less .. More` legend squares (`level 1..4`) using shades of the target language.
 * @param {[number, number, number]} baseBgRgb
 * @param {{ name: string, color: string }} languageInfo
 */
function paintLegendScale(baseBgRgb, languageInfo) {
  if (!languageInfo || !languageInfo.color) {
    return;
  }

  const legendCells = findLegendCells();
  for (const legendCell of legendCells) {
    const level = Number(legendCell.dataset.level) || extractLevelFromId(legendCell.id);
    if (level < 1 || level > 4) {
      continue;
    }

    const weight = LEVEL_WEIGHTS[level] || 1.0;
    legendCell.style.backgroundColor = shadeHexColor(baseBgRgb, languageInfo.color, weight);
    legendCell.dataset.ghlcLegendPainted = "true";

    if (languageInfo.name) {
      if (legendCell.dataset.ghlcOriginalTitle === undefined) {
        legendCell.dataset.ghlcOriginalTitle = legendCell.getAttribute("title") ?? "";
      }
      legendCell.setAttribute("title", `${languageInfo.name} · Level ${level}`);
    }
  }
}

/**
 * Locates the `Less .. More` legend indicator cells (`level 1..4`) inside the calendar.
 * @returns {HTMLElement[]}
 */
function findLegendCells() {
  const byId = [];
  for (let level = 1; level <= 4; level += 1) {
    const el = document.getElementById(`contribution-graph-legend-level-${level}`);
    if (el instanceof HTMLElement) {
      byId.push(el);
    }
  }
  if (byId.length > 0) {
    return byId;
  }

  const fallbackNodes = document.querySelectorAll(
    ".ContributionCalendar-day:not([data-date])[data-level], .ContributionCalendar-legend-cell[data-level]"
  );
  return Array.from(fallbackNodes).filter((el) => el instanceof HTMLElement);
}

/**
 * Extracts a numeric level (`1..4`) from a legend element ID when `data-level` is absent.
 * @param {string} id
 * @returns {number}
 */
function extractLevelFromId(id) {
  const match = String(id).match(/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

/**
 * Restores all painted contribution cells, legend squares, and tooltips back to GitHub defaults.
 */
function resetCalendarCells() {
  const paintedCells = document.querySelectorAll(".ContributionCalendar-day[data-ghlc-painted]");
  for (const cell of paintedCells) {
    if (!(cell instanceof HTMLElement)) {
      continue;
    }
    cell.style.removeProperty("background-color");
    cell.style.removeProperty("background-image");
    delete cell.dataset.ghlcPainted;

    if (cell.dataset.ghlcAddedTitle === "true") {
      cell.removeAttribute("title");
      delete cell.dataset.ghlcAddedTitle;
    }

    if (cell.id) {
      const tooltip = document.querySelector(`tool-tip[for="${CSS.escape(cell.id)}"]`);
      if (tooltip instanceof HTMLElement && tooltip.dataset.ghlcOriginalText !== undefined) {
        tooltip.textContent = tooltip.dataset.ghlcOriginalText;
        delete tooltip.dataset.ghlcOriginalText;
      }
    }
  }

  const legendCells = document.querySelectorAll("[data-ghlc-legend-painted]");
  for (const legendCell of legendCells) {
    if (!(legendCell instanceof HTMLElement)) {
      continue;
    }
    legendCell.style.removeProperty("background-color");
    delete legendCell.dataset.ghlcLegendPainted;

    if (legendCell.dataset.ghlcOriginalTitle !== undefined) {
      if (legendCell.dataset.ghlcOriginalTitle) {
        legendCell.setAttribute("title", legendCell.dataset.ghlcOriginalTitle);
      } else {
        legendCell.removeAttribute("title");
      }
      delete legendCell.dataset.ghlcOriginalTitle;
    }
  }

  state.hoveredLegendColor = "";
}

/**
 * Appends language breakdown details to GitHub's `<tool-tip>` element or cell `title`.
 * @param {HTMLElement} cell
 * @param {{ language: string, breakdown?: Array<{ name: string, count: number }> }} dayEntry
 */
function annotateCellTooltip(cell, dayEntry) {
  const summary = Array.isArray(dayEntry.breakdown) && dayEntry.breakdown.length > 1
    ? dayEntry.breakdown.map((b) => `${b.name} (${b.count})`).join(", ")
    : dayEntry.language;

  if (!summary) {
    return;
  }

  if (cell.id) {
    const tooltip = document.querySelector(`tool-tip[for="${CSS.escape(cell.id)}"]`);
    if (tooltip instanceof HTMLElement) {
      if (tooltip.dataset.ghlcOriginalText === undefined) {
        tooltip.dataset.ghlcOriginalText = tooltip.textContent || "";
      }
      const baseText = tooltip.dataset.ghlcOriginalText.trim();
      tooltip.textContent = baseText ? `${baseText} · ${summary}` : summary;
      return;
    }
  }

  if (!cell.getAttribute("title")) {
    cell.setAttribute("title", `${cell.dataset.date}: ${summary}`);
    cell.dataset.ghlcAddedTitle = "true";
  }
}

/**
 * Blends a hex language color with the base empty-cell RGB color according to `weight`.
 * @param {[number, number, number]} baseBgRgb
 * @param {string} hex
 * @param {number} weight
 * @returns {string}
 */
function shadeHexColor(baseBgRgb, hex, weight) {
  const targetRgb = parseHexColor(hex);
  return targetRgb ? mixRgb(baseBgRgb, targetRgb, weight) : hex;
}

/**
 * Samples the computed RGB background of an inactive (`data-level="0"`) cell.
 * @param {HTMLElement[]} cells
 * @returns {[number, number, number]}
 */
function readEmptyCellRgb(cells) {
  const emptyCell = cells.find((el) => el.dataset.level === "0");
  if (emptyCell) {
    const raw = window.getComputedStyle(emptyCell).backgroundColor;
    const match = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (match) {
      return [Number(match[1]), Number(match[2]), Number(match[3])];
    }
  }
  const isDark = document.documentElement.dataset.colorMode === "dark";
  return isDark ? [22, 27, 34] : [235, 237, 240];
}

/**
 * Parses a 3-digit or 6-digit hex color string into an RGB tuple.
 * @param {string} hex
 * @returns {[number, number, number] | null}
 */
function parseHexColor(hex) {
  const clean = String(hex).trim().replace(/^#/, "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16)
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }
  return null;
}

/**
 * Linearly interpolates between two RGB colors by weight `t` in `[0, 1]`.
 * @param {[number, number, number]} base
 * @param {[number, number, number]} target
 * @param {number} t
 * @returns {string}
 */
function mixRgb(base, target, t) {
  const clamp = Math.max(0, Math.min(1, t));
  const r = Math.round(base[0] + (target[0] - base[0]) * clamp);
  const g = Math.round(base[1] + (target[1] - base[1]) * clamp);
  const b = Math.round(base[2] + (target[2] - base[2]) * clamp);
  return `rgb(${r}, ${g}, ${b})`;
}
