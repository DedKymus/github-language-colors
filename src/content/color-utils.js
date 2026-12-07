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
