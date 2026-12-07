/**
 * Creates a mutable accumulator for daily and total language counts.
 */
export function createDayAccumulator() {
  return {
    byDate: {},
    totals: {}
  };
}

/**
 * Records contribution activity for a specific date and language.
 * @param {object} accumulator
 * @param {string} date
 * @param {string} language
 * @param {string} color
 * @param {number} count
 */
export function addContributionRecord(accumulator, date, language, color, count) {
  if (!accumulator.byDate[date]) {
    accumulator.byDate[date] = {};
  }
  if (!accumulator.byDate[date][language]) {
    accumulator.byDate[date][language] = { color, count: 0 };
  }
  accumulator.byDate[date][language].count += count;

  if (!accumulator.totals[language]) {
    accumulator.totals[language] = { color, count: 0 };
  }
  accumulator.totals[language].count += count;
}

/**
 * Sorts accumulated daily and overall language counts by volume.
 * @param {object} accumulator
 */
export function finalizeAccumulator(accumulator) {
  const days = {};

  for (const [date, langMap] of Object.entries(accumulator.byDate)) {
    const breakdown = Object.entries(langMap)
      .map(([name, info]) => ({ name, color: info.color, count: info.count }))
      .sort((a, b) => b.count - a.count);

    if (breakdown.length > 0) {
      days[date] = {
        language: breakdown[0].name,
        color: breakdown[0].color,
        breakdown
      };
    }
  }

  const topLanguages = Object.entries(accumulator.totals)
    .map(([name, info]) => ({ name, color: info.color, count: info.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return { days, topLanguages };
}
