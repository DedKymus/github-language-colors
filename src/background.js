import { getLanguageColor } from "./colors.js";

const CACHE_PREFIX = "cache:v2:";
const CACHE_TTL_MS = 30 * 60 * 1000;
const GITHUB_API_BASE = "https://api.github.com";

const CONTRIBUTIONS_QUERY = `
  query($login: String!, $from: DateTime!, $to: DateTime!, $includeExtended: Boolean!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        commitContributionsByRepository(maxRepositories: 100) {
          repository {
            nameWithOwner
            primaryLanguage {
              name
              color
            }
          }
          contributions(first: 100) {
            nodes {
              occurredAt
              commitCount
            }
            pageInfo {
              hasNextPage
            }
          }
        }
        pullRequestContributionsByRepository(maxRepositories: 50) @include(if: $includeExtended) {
          repository {
            nameWithOwner
            primaryLanguage {
              name
              color
            }
          }
          contributions(first: 100) {
            nodes {
              occurredAt
            }
          }
        }
        issueContributionsByRepository(maxRepositories: 50) @include(if: $includeExtended) {
          repository {
            nameWithOwner
            primaryLanguage {
              name
              color
            }
          }
          contributions(first: 100) {
            nodes {
              occurredAt
            }
          }
        }
        pullRequestReviewContributionsByRepository(maxRepositories: 50) @include(if: $includeExtended) {
          repository {
            nameWithOwner
            primaryLanguage {
              name
              color
            }
          }
          contributions(first: 100) {
            nodes {
              occurredAt
            }
          }
        }
      }
    }
  }
`;

/**
 * Listens for runtime messages from content scripts and the extension popup.
 */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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

  const stored = await chrome.storage.local.get(["githubToken", "includeExtendedActivity"]);
  const token = typeof stored.githubToken === "string" ? stored.githubToken.trim() : "";
  const includeExtended = Boolean(stored.includeExtendedActivity);
  const mode = token ? "gql" : "rest";
  const extSegment = includeExtended ? "ext" : "commits";
  const cacheKey = `${CACHE_PREFIX}${mode}:${extSegment}:${username.toLowerCase()}:${fromDate}:${toDate}`;

  const cachedWrapper = await chrome.storage.local.get([cacheKey]);
  const cachedEntry = cachedWrapper[cacheKey];
  const now = Date.now();

  if (!forceRefresh && cachedEntry && now - cachedEntry.timestamp < CACHE_TTL_MS) {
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

    await chrome.storage.local.set({
      [cacheKey]: {
        timestamp: now,
        days: result.days,
        topLanguages: result.topLanguages
      }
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

/**
 * Fetches contribution language breakdown via GitHub GraphQL API v4.
 * @param {string} username
 * @param {string} fromDate
 * @param {string} toDate
 * @param {string} token
 * @param {boolean} includeExtended
 * @returns {Promise<Record<string, any>>}
 */
async function fetchViaGraphQL(username, fromDate, toDate, token, includeExtended) {
  const accumulator = createDayAccumulator();
  const rangeResult = await collectGraphQLRange(
    username,
    fromDate,
    toDate,
    token,
    includeExtended,
    accumulator,
    0
  );

  if (!rangeResult.ok) {
    return rangeResult;
  }

  const finalized = finalizeAccumulator(accumulator);
  return {
    ok: true,
    days: finalized.days,
    topLanguages: finalized.topLanguages
  };
}

/**
 * Queries a date range via GraphQL, splitting in half when a repository exceeds 100 active days.
 * @param {string} username
 * @param {string} fromDate
 * @param {string} toDate
 * @param {string} token
 * @param {boolean} includeExtended
 * @param {object} accumulator
 * @param {number} depth
 * @returns {Promise<{ ok: boolean, errorType?: string, message?: string }>}
 */
async function collectGraphQLRange(username, fromDate, toDate, token, includeExtended, accumulator, depth) {
  const response = await fetch(`${GITHUB_API_BASE}/graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({
      query: CONTRIBUTIONS_QUERY,
      variables: {
        login: username,
        from: `${fromDate}T00:00:00Z`,
        to: `${toDate}T23:59:59Z`,
        includeExtended
      }
    })
  });

  if (response.status === 401) {
    return {
      ok: false,
      errorType: "AUTH_ERROR",
      message: "Invalid or expired GitHub token. Update it in the extension popup."
    };
  }

  if (response.status === 403 || response.status === 429) {
    return {
      ok: false,
      errorType: "RATE_LIMIT",
      message: "GitHub GraphQL API rate limit reached. Try again later."
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      errorType: "HTTP_ERROR",
      message: `GitHub GraphQL error (${response.status}).`
    };
  }

  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length > 0 && !payload.data?.user) {
    return {
      ok: false,
      errorType: "GRAPHQL_ERROR",
      message: payload.errors[0].message || "GraphQL query failed."
    };
  }

  const collection = payload.data?.user?.contributionsCollection;
  const repoEntries = collection?.commitContributionsByRepository;
  if (!Array.isArray(repoEntries)) {
    return {
      ok: false,
      errorType: "NOT_FOUND",
      message: `Unable to load contributions for ${username}.`
    };
  }

  const hasTruncatedRepo = repoEntries.some((entry) => entry?.contributions?.pageInfo?.hasNextPage);
  if (hasTruncatedRepo && depth < 2) {
    const midDate = getMidpointDate(fromDate, toDate);
    if (midDate && midDate > fromDate && midDate < toDate) {
      const nextDay = addOneDay(midDate);
      const firstHalf = await collectGraphQLRange(
        username,
        fromDate,
        midDate,
        token,
        includeExtended,
        accumulator,
        depth + 1
      );
      if (!firstHalf.ok) {
        return firstHalf;
      }
      return collectGraphQLRange(
        username,
        nextDay,
        toDate,
        token,
        includeExtended,
        accumulator,
        depth + 1
      );
    }
  }

  ingestGraphQLGroup(accumulator, repoEntries, true);

  if (includeExtended) {
    ingestGraphQLGroup(accumulator, collection.pullRequestContributionsByRepository, false);
    ingestGraphQLGroup(accumulator, collection.issueContributionsByRepository, false);
    ingestGraphQLGroup(accumulator, collection.pullRequestReviewContributionsByRepository, false);
  }

  return { ok: true };
}

/**
 * Adds repository contribution nodes from a GraphQL group into the daily accumulator.
 * @param {object} accumulator
 * @param {Array<any> | undefined} entries
 * @param {boolean} useCommitCount
 */
function ingestGraphQLGroup(accumulator, entries, useCommitCount) {
  if (!Array.isArray(entries)) {
    return;
  }

  for (const entry of entries) {
    const langName = entry?.repository?.primaryLanguage?.name;
    if (!langName) {
      continue;
    }
    const langColor = entry.repository.primaryLanguage.color || getLanguageColor(langName);
    const nodes = entry?.contributions?.nodes;
    if (!Array.isArray(nodes)) {
      continue;
    }
    for (const node of nodes) {
      const date = typeof node?.occurredAt === "string" ? node.occurredAt.slice(0, 10) : "";
      const count = useCommitCount ? Number(node?.commitCount) || 0 : 1;
      if (date && count > 0) {
        addContributionRecord(accumulator, date, langName, langColor, count);
      }
    }
  }
}

/**
 * Fetches contribution language breakdown via anonymous GitHub REST API v3 endpoints.
 * @param {string} username
 * @param {string} fromDate
 * @param {string} toDate
 * @param {boolean} includeExtended
 * @returns {Promise<Record<string, any>>}
 */
async function fetchViaRest(username, fromDate, toDate, includeExtended) {
  const encodedUser = encodeURIComponent(username);
  const reposResponse = await fetch(`${GITHUB_API_BASE}/users/${encodedUser}/repos?per_page=100&sort=pushed`, {
    headers: { "Accept": "application/vnd.github+json" }
  });

  if (reposResponse.status === 403 || reposResponse.status === 429) {
    return {
      ok: false,
      errorType: "RATE_LIMIT",
      message: "GitHub REST API limit exceeded (60/hr). Add a token in the extension popup."
    };
  }

  if (!reposResponse.ok) {
    return {
      ok: false,
      errorType: "HTTP_ERROR",
      message: `Failed to load repositories (${reposResponse.status}).`
    };
  }

  const repos = await reposResponse.json();
  if (!Array.isArray(repos)) {
    return {
      ok: false,
      errorType: "INVALID_RESPONSE",
      message: "Unexpected repositories payload."
    };
  }

  const repoLanguages = {};
  for (const repo of repos) {
    if (repo?.full_name && repo?.language) {
      repoLanguages[repo.full_name.toLowerCase()] = repo.language;
    }
  }

  const searchQuery = encodeURIComponent(`author:${username} author-date:${fromDate}..${toDate}`);
  const commitsResponse = await fetch(
    `${GITHUB_API_BASE}/search/commits?q=${searchQuery}&sort=author-date&order=desc&per_page=100&page=1`,
    {
      headers: { "Accept": "application/vnd.github+json" }
    }
  );

  if (commitsResponse.status === 403 || commitsResponse.status === 429) {
    return {
      ok: false,
      errorType: "RATE_LIMIT",
      message: "GitHub Search API limit exceeded (10/min). Add a token in the extension popup."
    };
  }

  if (!commitsResponse.ok) {
    return {
      ok: false,
      errorType: "HTTP_ERROR",
      message: `Failed to load commits (${commitsResponse.status}).`
    };
  }

  const commitsData = await commitsResponse.json();
  if (!commitsData || !Array.isArray(commitsData.items)) {
    return {
      ok: false,
      errorType: "INVALID_RESPONSE",
      message: "Unexpected commits payload."
    };
  }

  const accumulator = createDayAccumulator();
  const unknownRepos = new Set();

  ingestRestCommitItems(accumulator, commitsData.items, repoLanguages, unknownRepos);

  let warning = "";

  if (includeExtended) {
    if (Number(commitsData.total_count) > 100) {
      const page2Res = await fetch(
        `${GITHUB_API_BASE}/search/commits?q=${searchQuery}&sort=author-date&order=desc&per_page=100&page=2`,
        { headers: { "Accept": "application/vnd.github+json" } }
      );
      if (page2Res.ok) {
        const page2Data = await page2Res.json();
        if (Array.isArray(page2Data?.items)) {
          ingestRestCommitItems(accumulator, page2Data.items, repoLanguages, unknownRepos);
        }
      } else if (page2Res.status === 403 || page2Res.status === 429) {
        warning = "Partial extended data (Search API limit reached).";
      }
    }

    const issuesQuery = encodeURIComponent(`author:${username} created:${fromDate}..${toDate}`);
    const issuesRes = await fetch(
      `${GITHUB_API_BASE}/search/issues?q=${issuesQuery}&sort=created&order=desc&per_page=100`,
      { headers: { "Accept": "application/vnd.github+json" } }
    );

    const pendingExtendedRecords = [];

    if (issuesRes.ok) {
      const issuesData = await issuesRes.json();
      if (Array.isArray(issuesData?.items)) {
        for (const issue of issuesData.items) {
          const date = typeof issue?.created_at === "string" ? issue.created_at.slice(0, 10) : "";
          const repoFullName = extractRepoFromApiUrl(issue?.repository_url);
          if (date && repoFullName) {
            pendingExtendedRecords.push({ date, repoKey: repoFullName.toLowerCase() });
            if (!repoLanguages[repoFullName.toLowerCase()]) {
              unknownRepos.add(repoFullName);
            }
          }
        }
      }
    } else if (issuesRes.status === 403 || issuesRes.status === 429) {
      warning = "Partial extended data (Search API limit reached).";
    }

    const eventsRes = await fetch(`${GITHUB_API_BASE}/users/${encodedUser}/events/public?per_page=100`, {
      headers: { "Accept": "application/vnd.github+json" }
    });

    if (eventsRes.ok) {
      const events = await eventsRes.json();
      if (Array.isArray(events)) {
        for (const ev of events) {
          const date = typeof ev?.created_at === "string" ? ev.created_at.slice(0, 10) : "";
          const repoFullName = ev?.repo?.name;
          if (!date || date < fromDate || date > toDate || typeof repoFullName !== "string") {
            continue;
          }
          pendingExtendedRecords.push({ date, repoKey: repoFullName.toLowerCase() });
          if (!repoLanguages[repoFullName.toLowerCase()]) {
            unknownRepos.add(repoFullName);
          }
        }
      }
    }

    const externalReposToLookup = Array.from(unknownRepos).slice(0, 5);
    for (const fullName of externalReposToLookup) {
      const repoRes = await fetch(`${GITHUB_API_BASE}/repos/${fullName}`, {
        headers: { "Accept": "application/vnd.github+json" }
      });
      if (repoRes.ok) {
        const repoInfo = await repoRes.json();
        if (repoInfo?.language) {
          repoLanguages[fullName.toLowerCase()] = repoInfo.language;
        }
      } else if (repoRes.status === 403 || repoRes.status === 429) {
        break;
      }
    }

    for (const rec of pendingExtendedRecords) {
      const langName = repoLanguages[rec.repoKey];
      if (langName) {
        addContributionRecord(accumulator, rec.date, langName, getLanguageColor(langName), 1);
      }
    }
  }

  const finalized = finalizeAccumulator(accumulator);
  return {
    ok: true,
    days: finalized.days,
    topLanguages: finalized.topLanguages,
    warning
  };
}

/**
 * Ingests REST commit search items into the accumulator and tracks unknown repositories.
 * @param {object} accumulator
 * @param {Array<any>} items
 * @param {Record<string, string>} repoLanguages
 * @param {Set<string>} unknownRepos
 */
function ingestRestCommitItems(accumulator, items, repoLanguages, unknownRepos) {
  for (const item of items) {
    const rawDate = item?.commit?.author?.date;
    const repoFullName = item?.repository?.full_name;
    if (typeof rawDate !== "string" || typeof repoFullName !== "string") {
      continue;
    }
    const date = rawDate.slice(0, 10);
    const repoKey = repoFullName.toLowerCase();
    const langName = repoLanguages[repoKey];
    if (langName) {
      addContributionRecord(accumulator, date, langName, getLanguageColor(langName), 1);
    } else {
      unknownRepos.add(repoFullName);
    }
  }
}

/**
 * Extracts `owner/repo` from a GitHub API repository URL.
 * @param {string | undefined} repositoryUrl
 * @returns {string}
 */
function extractRepoFromApiUrl(repositoryUrl) {
  if (typeof repositoryUrl !== "string") {
    return "";
  }
  const marker = "/repos/";
  const idx = repositoryUrl.indexOf(marker);
  return idx >= 0 ? repositoryUrl.slice(idx + marker.length) : "";
}

/**
 * Creates a mutable accumulator for daily and total language counts.
 */
function createDayAccumulator() {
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
function addContributionRecord(accumulator, date, language, color, count) {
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
function finalizeAccumulator(accumulator) {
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

/**
 * Computes the midpoint ISO date (`YYYY-MM-DD`) between two ISO dates.
 * @param {string} fromDate
 * @param {string} toDate
 * @returns {string}
 */
function getMidpointDate(fromDate, toDate) {
  const startMs = Date.parse(`${fromDate}T00:00:00Z`);
  const endMs = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return "";
  }
  const midMs = Math.floor((startMs + endMs) / 2);
  return new Date(midMs).toISOString().slice(0, 10);
}

/**
 * Returns the next calendar day (`YYYY-MM-DD`) after a given ISO date.
 * @param {string} isoDate
 * @returns {string}
 */
function addOneDay(isoDate) {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  return new Date(ms + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Validates a GitHub Personal Access Token against `/user`.
 * @param {string} token
 * @returns {Promise<{ ok: boolean, login?: string, rateLimit?: string, message?: string }>}
 */
async function validateToken(token) {
  const trimmed = typeof token === "string" ? token.trim() : "";
  if (!trimmed) {
    return { ok: false, message: "Token is empty." };
  }

  try {
    const response = await fetch(`${GITHUB_API_BASE}/user`, {
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${trimmed}`
      }
    });

    if (!response.ok) {
      return { ok: false, message: `Authentication failed (${response.status}).` };
    }

    const user = await response.json();
    const limit = response.headers.get("x-ratelimit-limit") || "5000";
    const remaining = response.headers.get("x-ratelimit-remaining") || "";

    return {
      ok: true,
      login: user.login,
      rateLimit: remaining ? `${remaining}/${limit}` : limit
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Network error while checking token."
    };
  }
}

/**
 * Deletes all cached contribution payloads from `chrome.storage.local`.
 * @returns {Promise<{ ok: boolean, removedCount: number }>}
 */
async function clearContributionCache() {
  const allItems = await chrome.storage.local.get(null);
  const keysToRemove = Object.keys(allItems).filter((key) => key.startsWith("cache:"));
  if (keysToRemove.length > 0) {
    await chrome.storage.local.remove(keysToRemove);
  }
  return { ok: true, removedCount: keysToRemove.length };
}
