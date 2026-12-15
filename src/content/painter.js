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
      cell.style.backgroundColor = "transparent";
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
