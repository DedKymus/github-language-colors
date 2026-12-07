import { ext } from "../shared/ext.js";

const REQUIRED_ORIGINS = ["https://github.com/*", "https://api.github.com/*"];

const permissionCard = document.getElementById("permissionCard");
const grantPermissionBtn = document.getElementById("grantPermissionBtn");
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
  await checkHostPermissions();

  const stored = await ext.storage.local.get([
    "colorModeEnabled",
    "splitMultiLang",
    "includeExtendedActivity",
    "githubToken",
    "githubLogin"
  ]);

  if (modeToggle instanceof HTMLInputElement) {
    modeToggle.checked = Boolean(stored.colorModeEnabled);
    modeToggle.addEventListener("change", async () => {
      await ext.storage.local.set({ colorModeEnabled: modeToggle.checked });
    });
  }

  if (splitToggle instanceof HTMLInputElement) {
    splitToggle.checked = stored.splitMultiLang !== false;
    splitToggle.addEventListener("change", async () => {
      await ext.storage.local.set({ splitMultiLang: splitToggle.checked });
    });
  }

  if (extendedToggle instanceof HTMLInputElement) {
    extendedToggle.checked = Boolean(stored.includeExtendedActivity);
    extendedToggle.addEventListener("change", async () => {
      await ext.storage.local.set({ includeExtendedActivity: extendedToggle.checked });
    });
  }

  if (tokenInput instanceof HTMLInputElement && typeof stored.githubToken === "string" && stored.githubToken) {
    tokenInput.value = stored.githubToken;
    const label = stored.githubLogin ? `Configured (@${stored.githubLogin}) · GraphQL active` : "Token configured · GraphQL active";
    setTokenStatus(label, "ok");
  } else {
    setTokenStatus("No token set · using anonymous REST API (60 req/hr)", "muted");
  }

  grantPermissionBtn?.addEventListener("click", handleGrantPermission);
  saveTokenBtn?.addEventListener("click", handleSaveToken);
  clearTokenBtn?.addEventListener("click", handleClearToken);
  clearCacheBtn?.addEventListener("click", handleClearCache);
}

/**
 * Checks whether required GitHub host permissions are currently granted.
 */
async function checkHostPermissions() {
  if (!ext.permissions?.contains || !(permissionCard instanceof HTMLElement)) {
    return;
  }

  try {
    const granted = await ext.permissions.contains({ origins: REQUIRED_ORIGINS });
    permissionCard.hidden = Boolean(granted);
  } catch {
    permissionCard.hidden = true;
  }
}

/**
 * Requests required GitHub host permissions in response to a user click.
 */
async function handleGrantPermission() {
  if (!ext.permissions?.request || !(permissionCard instanceof HTMLElement)) {
    return;
  }

  try {
    const granted = await ext.permissions.request({ origins: REQUIRED_ORIGINS });
    permissionCard.hidden = Boolean(granted);
    setTokenStatus(
      granted ? "GitHub access granted." : "Permission request was declined.",
      granted ? "ok" : "error"
    );
  } catch (error) {
    setTokenStatus(
      error instanceof Error ? error.message : "Unable to request host permissions.",
      "error"
    );
  }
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

  const validation = await ext.runtime.sendMessage({
    type: "VALIDATE_TOKEN",
    token: candidate
  });

  saveTokenBtn.disabled = false;

  if (!validation || !validation.ok) {
    setTokenStatus(validation?.message || "Invalid token.", "error");
    return;
  }

  await ext.storage.local.set({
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
  await ext.storage.local.remove(["githubToken", "githubLogin"]);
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
  const response = await ext.runtime.sendMessage({ type: "CLEAR_CACHE" });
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
