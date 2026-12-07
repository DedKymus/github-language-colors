import { getLanguageColor } from "../shared/colors.js";
import { GITHUB_API_BASE } from "../shared/ext.js";
import { addContributionRecord, createDayAccumulator, finalizeAccumulator } from "./accumulator.js";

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
 * Fetches contribution language breakdown via GitHub GraphQL API v4.
 * @param {string} username
 * @param {string} fromDate
 * @param {string} toDate
 * @param {string} token
 * @param {boolean} includeExtended
 * @returns {Promise<Record<string, any>>}
 */
export async function fetchViaGraphQL(username, fromDate, toDate, token, includeExtended) {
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
