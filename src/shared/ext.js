/**
 * Unified WebExtension API namespace compatible with Firefox (`browser`) and Chromium (`chrome`).
 */
export const ext = globalThis.browser ?? globalThis.chrome;

export const GITHUB_API_BASE = "https://api.github.com";
