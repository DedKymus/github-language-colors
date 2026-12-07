import { ext } from "../shared/ext.js";
import { buildCacheKey, clearContributionCache, readCacheEntry, writeCacheEntry } from "./cache.js";
import { fetchViaGraphQL } from "./graphql-client.js";
import { fetchViaRest } from "./rest-client.js";
import { validateToken } from "./token-validator.js";

/**
 * Listens for runtime messages from content scripts and the extension popup.
 */
ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({
        ok: false,
        errorType: "INTERNAL_ERROR",
        message: error instanceof Error ? error.message : String(error)
      });
    });
  return true;
});

/**
 * Dispatches incoming extension messages to their corresponding handlers.
 * @param {Record<string, any>} message
 * @returns {Promise<Record<string, any>>}
 */
async function handleMessage(message) {
  if (!message || typeof message.type !== "string") {
    return { ok: false, errorType: "INVALID_MESSAGE", message: "Unknown request." };
  }

  switch (message.type) {
    case "GET_CONTRIBUTION_LANGUAGES":
      return getContributionLanguages({
        username: message.username,
        fromDate: message.fromDate,
        toDate: message.toDate,
        forceRefresh: Boolean(message.forceRefresh)
      });

    case "VALIDATE_TOKEN":
      return validateToken(message.token);

    case "CLEAR_CACHE":
      return clearContributionCache();

    default:
      return { ok: false, errorType: "UNKNOWN_TYPE", message: `Unsupported message type: ${message.type}` };
  }
}

/**
 * Retrieves daily language data from cache, GraphQL (with token), or REST fallback.
 * @param {{ username: string, fromDate: string, toDate: string, forceRefresh: boolean }} params
 * @returns {Promise<Record<string, any>>}
 */
async function getContributionLanguages({ username, fromDate, toDate, forceRefresh }) {
  if (!username || !fromDate || !toDate) {
    return { ok: false, errorType: "INVALID_PARAMS", message: "Missing username or date range." };
  }

  const stored = await ext.storage.local.get(["githubToken", "includeExtendedActivity"]);
  const token = typeof stored.githubToken === "string" ? stored.githubToken.trim() : "";
  const includeExtended = Boolean(stored.includeExtendedActivity);
  const mode = token ? "gql" : "rest";
  const cacheKey = buildCacheKey(mode, includeExtended, username, fromDate, toDate);

  const { entry: cachedEntry, isFresh } = await readCacheEntry(cacheKey);

  if (!forceRefresh && cachedEntry && isFresh) {
    return {
      ok: true,
      source: `${mode}-cache`,
      days: cachedEntry.days,
      topLanguages: cachedEntry.topLanguages,
      updatedAt: cachedEntry.timestamp
    };
  }

  try {
    const result = token
      ? await fetchViaGraphQL(username, fromDate, toDate, token, includeExtended)
      : await fetchViaRest(username, fromDate, toDate, includeExtended);

    if (!result.ok) {
      if (cachedEntry) {
        return {
          ok: true,
          source: `${mode}-stale-cache`,
          days: cachedEntry.days,
          topLanguages: cachedEntry.topLanguages,
          updatedAt: cachedEntry.timestamp,
          warning: result.message
        };
      }
      return result;
    }

    const now = Date.now();
    await writeCacheEntry(cacheKey, {
      timestamp: now,
      days: result.days,
      topLanguages: result.topLanguages
    });

    return {
      ok: true,
      source: mode,
      days: result.days,
      topLanguages: result.topLanguages,
      updatedAt: now,
      warning: result.warning || ""
    };
  } catch (error) {
    if (cachedEntry) {
      return {
        ok: true,
        source: `${mode}-stale-cache`,
        days: cachedEntry.days,
        topLanguages: cachedEntry.topLanguages,
        updatedAt: cachedEntry.timestamp
      };
    }
    return {
      ok: false,
      errorType: "NETWORK_ERROR",
      message: error instanceof Error ? error.message : "Network request failed."
    };
  }
}
