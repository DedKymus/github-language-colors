import { GITHUB_API_BASE } from "../shared/ext.js";

/**
 * Validates a GitHub Personal Access Token against `/user`.
 * @param {string} token
 * @returns {Promise<{ ok: boolean, login?: string, rateLimit?: string, message?: string }>}
 */
export async function validateToken(token) {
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
