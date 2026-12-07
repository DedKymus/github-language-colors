/**
 * Mounts the mode toggle button in the header row above the contribution graph card.
 * @param {HTMLElement} firstCell
 * @param {{ onToggle: () => void, onRefresh: () => void }} handlers
 */
function ensureToolbar(firstCell, handlers) {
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
  toggleBtn.addEventListener("click", handlers.onToggle);

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "btn btn-sm ghlc-refresh-btn";
  refreshBtn.title = "Refresh language colors";
  refreshBtn.textContent = "↻";
  refreshBtn.addEventListener("click", handlers.onRefresh);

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
