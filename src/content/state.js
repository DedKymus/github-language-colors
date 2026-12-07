const ext = globalThis.browser ?? globalThis.chrome;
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
