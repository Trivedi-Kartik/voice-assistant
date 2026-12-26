type Theme = "light" | "dark" | "system";
const key = "karvix.theme";
const system = window.matchMedia("(prefers-color-scheme: dark)");

function normalize(value: string | null): Theme {
  return value === "dark" || value === "system" ? value : "light";
}

export let theme: Theme = "light";
try {
  theme = normalize(localStorage.getItem(key));
} catch { /* Storage can be unavailable in a restricted profile. */ }

function apply() {
  document.documentElement.dataset.theme = theme === "system" ? (system.matches ? "dark" : "light") : theme;
}

export function chooseTheme(value: string) {
  theme = normalize(value);
  apply();
  try { localStorage.setItem(key, theme); } catch { /* Retain the session choice. */ }
}

system.addEventListener("change", apply);
apply();
