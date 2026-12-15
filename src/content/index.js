init();

/**
 * Bootstraps initial preferences, DOM observers, and storage listeners.
 */
async function init() {
  const stored = await ext.storage.local.get(["colorModeEnabled", "splitMultiLang"]);
  state.enabled = Boolean(stored.colorModeEnabled);
  state.splitMultiLang = stored.splitMultiLang !== false;
  state.initialized = true;

  ext.storage.onChanged.addListener((changes, areaName) => {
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

  for (const eventName of ["turbo:load", "turbo:render", "turbo:frame-load"]) {
    document.addEventListener(eventName, () => {
      scheduleSync();
    });
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (
        mutation.target instanceof Element &&
        (mutation.target.closest(`#${TOOLBAR_ID}`) || mutation.target.closest("tool-tip"))
      ) {
        continue;
      }
      if (mutation.addedNodes.length > 0) {
        scheduleSync();
        break;
      }
    }
  });

  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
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

  ensureToolbar(context.firstCell, {
    onToggle: async () => {
      state.enabled = !state.enabled;
      await ext.storage.local.set({ colorModeEnabled: state.enabled });
      handleModeTransition(false);
    },
    onRefresh: () => {
      if (state.enabled) {
        syncCalendar(true);
      }
    }
  });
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

  const response = await ext.runtime.sendMessage({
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
