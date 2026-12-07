import { getLanguageColor } from "../shared/colors.js";
import { GITHUB_API_BASE } from "../shared/ext.js";
import { addContributionRecord, createDayAccumulator, finalizeAccumulator } from "./accumulator.js";

const REST_HEADERS = { "Accept": "application/vnd.github+json" };

/**
 * Fetches contribution language breakdown via anonymous GitHub REST API v3 endpoints.
 * @param {string} username
 * @param {string} fromDate
 * @param {string} toDate
 * @param {boolean} includeExtended
 * @returns {Promise<Record<string, any>>}
 */
export async function fetchViaRest(username, fromDate, toDate, includeExtended) {
  const encodedUser = encodeURIComponent(username);
  const reposResponse = await fetch(`${GITHUB_API_BASE}/users/${encodedUser}/repos?per_page=100&sort=pushed`, {
    headers: REST_HEADERS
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
    { headers: REST_HEADERS }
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
    warning = await collectExtendedRestActivity({
      username,
      encodedUser,
      fromDate,
      toDate,
      searchQuery,
      totalCommits: Number(commitsData.total_count) || 0,
      accumulator,
      repoLanguages,
      unknownRepos
    });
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
 * Fetches page 2 commits, PRs/Issues, public events, and missing external repository languages.
 * @param {object} context
 * @returns {Promise<string>}
 */
async function collectExtendedRestActivity(context) {
  const {
    username,
    encodedUser,
    fromDate,
    toDate,
    searchQuery,
    totalCommits,
    accumulator,
    repoLanguages,
    unknownRepos
  } = context;

  let warning = "";

  if (totalCommits > 100) {
    const page2Res = await fetch(
      `${GITHUB_API_BASE}/search/commits?q=${searchQuery}&sort=author-date&order=desc&per_page=100&page=2`,
      { headers: REST_HEADERS }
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

  const pendingRecords = [];
  const issuesQuery = encodeURIComponent(`author:${username} created:${fromDate}..${toDate}`);
  const issuesRes = await fetch(
    `${GITHUB_API_BASE}/search/issues?q=${issuesQuery}&sort=created&order=desc&per_page=100`,
    { headers: REST_HEADERS }
  );

  if (issuesRes.ok) {
    const issuesData = await issuesRes.json();
    if (Array.isArray(issuesData?.items)) {
      for (const issue of issuesData.items) {
        const date = typeof issue?.created_at === "string" ? issue.created_at.slice(0, 10) : "";
        const repoFullName = extractRepoFromApiUrl(issue?.repository_url);
        if (date && repoFullName) {
          pendingRecords.push({ date, repoKey: repoFullName.toLowerCase() });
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
    headers: REST_HEADERS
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
        pendingRecords.push({ date, repoKey: repoFullName.toLowerCase() });
        if (!repoLanguages[repoFullName.toLowerCase()]) {
          unknownRepos.add(repoFullName);
        }
      }
    }
  }

  for (const fullName of Array.from(unknownRepos).slice(0, 5)) {
    const repoRes = await fetch(`${GITHUB_API_BASE}/repos/${fullName}`, { headers: REST_HEADERS });
    if (repoRes.ok) {
      const repoInfo = await repoRes.json();
      if (repoInfo?.language) {
        repoLanguages[fullName.toLowerCase()] = repoInfo.language;
      }
    } else if (repoRes.status === 403 || repoRes.status === 429) {
      break;
    }
  }

  for (const rec of pendingRecords) {
    const langName = repoLanguages[rec.repoKey];
    if (langName) {
      addContributionRecord(accumulator, rec.date, langName, getLanguageColor(langName), 1);
    }
  }

  return warning;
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
