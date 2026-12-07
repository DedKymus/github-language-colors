import { ext } from "../shared/ext.js";

const CACHE_PREFIX = "cache:v2:";
const CACHE_TTL_MS = 30 * 60 * 1000;

/**
 * Builds a deterministic storage key for a profile contribution query.
 * @param {"gql" | "rest"} mode
 * @param {boolean} includeExtended
 * @param {string} username
 * @param {string} fromDate
 * @param {string} toDate
 * @returns {string}
 */
export function buildCacheKey(mode, includeExtended, username, fromDate, toDate) {
  const extSegment = includeExtended ? "ext" : "commits";
  return `${CACHE_PREFIX}${mode}:${extSegment}:${username.toLowerCase()}:${fromDate}:${toDate}`;
}

/**
 * Reads a cached contribution entry and reports whether it is still fresh.
 * @param {string} cacheKey
 * @returns {Promise<{ entry: any, isFresh: boolean }>}
 */
export async function readCacheEntry(cacheKey) {
  const wrapper = await ext.storage.local.get([cacheKey]);
  const entry = wrapper[cacheKey] || null;
  const isFresh = Boolean(entry && Date.now() - entry.timestamp < CACHE_TTL_MS);
  return { entry, isFresh };
}

/**
 * Saves computed daily language results into extension local storage.
 * @param {string} cacheKey
 * @param {{ days: Record<string, any>, topLanguages: Array<any>, timestamp: number }} payload
 */
export async function writeCacheEntry(cacheKey, payload) {
  await ext.storage.local.set({
    [cacheKey]: payload
  });
}

/**
 * Deletes all cached contribution payloads from extension local storage.
 * @returns {Promise<{ ok: boolean, removedCount: number }>}
 */
export async function clearContributionCache() {
  const allItems = await ext.storage.local.get(null);
  const keysToRemove = Object.keys(allItems).filter((key) => key.startsWith("cache:"));
  if (keysToRemove.length > 0) {
    await ext.storage.local.remove(keysToRemove);
  }
  return { ok: true, removedCount: keysToRemove.length };
}
