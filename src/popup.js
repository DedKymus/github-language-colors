const modeToggle = document.getElementById("modeToggle");
const splitToggle = document.getElementById("splitToggle");
const extendedToggle = document.getElementById("extendedToggle");
const tokenInput = document.getElementById("tokenInput");
const saveTokenBtn = document.getElementById("saveTokenBtn");
const clearTokenBtn = document.getElementById("clearTokenBtn");
const clearCacheBtn = document.getElementById("clearCacheBtn");
const tokenStatus = document.getElementById("tokenStatus");

initPopup();

/**
 * Loads saved settings from storage and binds popup UI controls.
 */
async function initPopup() {
  const stored = await chrome.storage.local.get([
    "colorModeEnabled",
    "splitMultiLang",
    "includeExtendedActivity",
    "githubToken",
    "githubLogin"
  ]);

  if (modeToggle instanceof HTMLInputElement) {
    modeToggle.checked = Boolean(stored.colorModeEnabled);
    modeToggle.addEventListener("change", async () => {
      await chrome.storage.local.set({ colorModeEnabled: modeToggle.checked });
    });
  }

  if (splitToggle instanceof HTMLInputElement) {
    splitToggle.checked = stored.splitMultiLang !== false;
    splitToggle.addEventListener("change", async () => {
      await chrome.storage.local.set({ splitMultiLang: splitToggle.checked });
    });
  }

  if (extendedToggle instanceof HTMLInputElement) {
    extendedToggle.checked = Boolean(stored.includeExtendedActivity);
    extendedToggle.addEventListener("change", async () => {
      await chrome.storage.local.set({ includeExtendedActivity: extendedToggle.checked });
    });
  }

  if (tokenInput instanceof HTMLInputElement && typeof stored.githubToken === "string" && stored.githubToken) {
    tokenInput.value = stored.githubToken;
    const label = stored.githubLogin ? `Configured (@${stored.githubLogin}) · GraphQL active` : "Token configured · GraphQL active";
    setTokenStatus(label, "ok");
  } else {
    setTokenStatus("No token set · using anonymous REST API (60 req/hr)", "muted");
  }

  saveTokenBtn?.addEventListener("click", handleSaveToken);
  clearTokenBtn?.addEventListener("click", handleClearToken);
  clearCacheBtn?.addEventListener("click", handleClearCache);
}

/**
 * Validates and stores the user's GitHub Personal Access Token.
 */
async function handleSaveToken() {
  if (!(tokenInput instanceof HTMLInputElement) || !(saveTokenBtn instanceof HTMLButtonElement)) {
    return;
  }

  const candidate = tokenInput.value.trim();
  if (!candidate) {
    setTokenStatus("Please paste a valid token first.", "error");
    return;
  }

  saveTokenBtn.disabled = true;
  setTokenStatus("Verifying token with GitHub...", "muted");

  const validation = await chrome.runtime.sendMessage({
    type: "VALIDATE_TOKEN",
    token: candidate
  });

  saveTokenBtn.disabled = false;

  if (!validation || !validation.ok) {
    setTokenStatus(validation?.message || "Invalid token.", "error");
    return;
  }

  await chrome.storage.local.set({
    githubToken: candidate,
    githubLogin: validation.login || ""
  });

  const rateText = validation.rateLimit ? ` (${validation.rateLimit} req)` : "";
  setTokenStatus(`Verified as @${validation.login}${rateText}`, "ok");
}

/**
 * Removes the stored GitHub token and reverts the extension to anonymous REST mode.
 */
async function handleClearToken() {
  if (tokenInput instanceof HTMLInputElement) {
    tokenInput.value = "";
  }
  await chrome.storage.local.remove(["githubToken", "githubLogin"]);
  setTokenStatus("Token removed · using anonymous REST API", "muted");
}

/**
 * Clears all cached contribution datasets from local extension storage.
 */
async function handleClearCache() {
  if (!(clearCacheBtn instanceof HTMLButtonElement)) {
    return;
  }
  clearCacheBtn.disabled = true;
  const response = await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  clearCacheBtn.disabled = false;

  const count = response?.removedCount ?? 0;
  setTokenStatus(`Cleared ${count} cached profile entr${count === 1 ? "y" : "ies"}.`, "ok");
}

/**
 * Updates the status message inside the popup token card.
 * @param {string} message
 * @param {"muted" | "ok" | "error"} tone
 */
function setTokenStatus(message, tone) {
  if (!tokenStatus) {
    return;
  }
  tokenStatus.textContent = message;
  tokenStatus.dataset.tone = tone;
}
