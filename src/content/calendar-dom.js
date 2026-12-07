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
