const SVG_NS = "http://www.w3.org/2000/svg";

const ICON_CELLS = [
  { x: 16, y: 16, fill: "#21262d" },
  { x: 50, y: 16, fill: "#3178c6" },
  { x: 84, y: 16, fill: "#00ADD8" },
  { x: 16, y: 50, fill: "#3fb950" },
  { x: 84, y: 50, fill: "#f1e05a" },
  { x: 16, y: 84, fill: "#A97BFF" },
  { x: 50, y: 84, fill: "#e34c26" },
  { x: 84, y: 84, fill: "#265f9e" }
];

/**
 * Mounts the mode toggle button in the header row above the contribution graph card.
 * @param {HTMLElement} firstCell
 * @param {{ onToggle: () => void, onRefresh: () => void }} handlers
 */
function ensureToolbar(firstCell, handlers) {
  const yearlyRoot = firstCell.closest(".js-yearly-contributions");
  const existing = document.getElementById(TOOLBAR_ID);
  if (existing) {
    if (!yearlyRoot || yearlyRoot.contains(existing)) {
      return;
    }
    existing.remove();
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
  toggleBtn.addEventListener("click", handlers.onToggle);

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "btn btn-sm ghlc-refresh-btn";
  refreshBtn.title = "Refresh language colors";
  refreshBtn.textContent = "↻";
  refreshBtn.addEventListener("click", handlers.onRefresh);

  controls.append(toggleBtn, refreshBtn);
  toolbar.append(status, controls);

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

    const icon = createBrandIconSvg();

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
 * Builds an inline SVG vector icon matching the extension's 3x3 contribution grid logo.
 * @returns {SVGSVGElement}
 */
function createBrandIconSvg() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ghlc-swatch-icon");
  svg.setAttribute("viewBox", "0 0 128 128");
  svg.setAttribute("aria-hidden", "true");

  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("x", "2");
  bg.setAttribute("y", "2");
  bg.setAttribute("width", "124");
  bg.setAttribute("height", "124");
  bg.setAttribute("rx", "26");
  bg.setAttribute("fill", "#12161e");
  bg.setAttribute("stroke", "#30363d");
  bg.setAttribute("stroke-width", "4");
  svg.append(bg);

  for (const cellInfo of ICON_CELLS) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(cellInfo.x));
    rect.setAttribute("y", String(cellInfo.y));
    rect.setAttribute("width", "28");
    rect.setAttribute("height", "28");
    rect.setAttribute("rx", "6.5");
    rect.setAttribute("fill", cellInfo.fill);
    svg.append(rect);
  }

  const defs = document.createElementNS(SVG_NS, "defs");
  const clip = document.createElementNS(SVG_NS, "clipPath");
  clip.setAttribute("id", "ghlc-center-cell-clip");
  const clipRect = document.createElementNS(SVG_NS, "rect");
  clipRect.setAttribute("x", "50");
  clipRect.setAttribute("y", "50");
  clipRect.setAttribute("width", "28");
  clipRect.setAttribute("height", "28");
  clipRect.setAttribute("rx", "6.5");
  clip.append(clipRect);
  defs.append(clip);
  svg.append(defs);

  const centerGroup = document.createElementNS(SVG_NS, "g");
  centerGroup.setAttribute("clip-path", "url(#ghlc-center-cell-clip)");

  const baseHalf = document.createElementNS(SVG_NS, "rect");
  baseHalf.setAttribute("x", "50");
  baseHalf.setAttribute("y", "50");
  baseHalf.setAttribute("width", "28");
  baseHalf.setAttribute("height", "28");
  baseHalf.setAttribute("fill", "#f1e05a");

  const topHalf = document.createElementNS(SVG_NS, "polygon");
  topHalf.setAttribute("points", "50,50 78,50 50,78");
  topHalf.setAttribute("fill", "#3178c6");

  centerGroup.append(baseHalf, topHalf);
  svg.append(centerGroup);

  return svg;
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
