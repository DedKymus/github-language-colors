/**
 * Official GitHub Linguist color palette for common programming languages.
 * Used as a fallback when colors are not provided directly by the GraphQL API.
 * @type {Record<string, string>}
 */
export const LANGUAGE_COLORS = {
  "JavaScript": "#f1e05a",
  "TypeScript": "#3178c6",
  "HTML": "#e34c26",
  "CSS": "#563d7c",
  "SCSS": "#c6538c",
  "Sass": "#a53b70",
  "Less": "#1d365d",
  "Python": "#3572A5",
  "Java": "#b07219",
  "Kotlin": "#A97BFF",
  "Scala": "#c22d40",
  "C#": "#178600",
  "C++": "#f34b7d",
  "C": "#555555",
  "Objective-C": "#438eff",
  "Swift": "#F05138",
  "Go": "#00ADD8",
  "Rust": "#dea584",
  "Zig": "#ec915c",
  "PHP": "#4F5D95",
  "Ruby": "#701516",
  "Elixir": "#6e4a7e",
  "Erlang": "#B83998",
  "Haskell": "#5e5086",
  "OCaml": "#ef7a08",
  "Clojure": "#db5855",
  "Lua": "#000080",
  "Perl": "#0298c3",
  "R": "#198CE7",
  "Julia": "#a270ba",
  "Dart": "#00B4AB",
  "Vue": "#41b883",
  "Svelte": "#ff3e00",
  "Astro": "#ff5a03",
  "MDX": "#fcb32c",
  "Shell": "#89e051",
  "PowerShell": "#012456",
  "Dockerfile": "#384d54",
  "Makefile": "#427819",
  "CMake": "#DA3434",
  "SQL": "#e38c00",
  "PLpgSQL": "#336790",
  "GraphQL": "#e10098",
  "JSON": "#292929",
  "YAML": "#cb171e",
  "TOML": "#9c4221",
  "Markdown": "#083fa1",
  "Jupyter Notebook": "#DA5B0B",
  "Assembly": "#6E4C13",
  "GDScript": "#355570",
  "GLSL": "#5686a5",
  "Solidity": "#AA6746",
  "Nix": "#7e7eff",
  "Terraform": "#7b42bc",
  "HCL": "#844fba"
};

/**
 * Resolves a hex color for a language name, generating a deterministic fallback if unknown.
 * @param {string} language
 * @returns {string}
 */
export function getLanguageColor(language) {
  if (!language) {
    return "";
  }
  if (LANGUAGE_COLORS[language]) {
    return LANGUAGE_COLORS[language];
  }
  let hash = 0;
  for (let i = 0; i < language.length; i += 1) {
    hash = language.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return hslToHex(hue, 65, 52);
}

/**
 * Converts HSL components into a 6-digit hex color string.
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @returns {string}
 */
function hslToHex(h, s, l) {
  const lightness = l / 100;
  const chroma = (s * Math.min(lightness, 1 - lightness)) / 100;
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    const value = lightness - chroma * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * value)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
