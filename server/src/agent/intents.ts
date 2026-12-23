// Plain browser commands run a FIXED key script in the user's own Chrome window, with no model in the loop: the model used to
// answer "Scrolling should be smooth now" without calling any tool, or scroll its own separate automation browser and still
// report success. Whole-utterance matches only: "scroll down and then delete my downloads" is NOT a plain browser command and goes
// to the model as before. English only for now; the other seven languages still depend on the model (open item, see
// docs/testing/EVIDENCE.md).
export interface BrowserScript {
  keys: string[];
  label: string; // spoken in the result: "Pressed <label> in your Chrome window."
}

const PREFIX = /^(please,?\s+)?(in (google )?chrome|in the browser|in my browser),?\s+/i;

const RULES: Array<[RegExp, BrowserScript]> = [
  [/^scroll down( the page)?$/, { keys: ["pagedown"], label: "Page Down" }],
  [/^scroll up( the page)?$/, { keys: ["pageup"], label: "Page Up" }],
  [/^go back$/, { keys: ["alt", "left"], label: "Alt+Left" }],
  [/^(switch to )?(the )?next tab$/, { keys: ["ctrl", "tab"], label: "Ctrl+Tab" }],
  [/^(switch to )?(the )?previous tab$/, { keys: ["ctrl", "shift", "tab"], label: "Ctrl+Shift+Tab" }],
  [/^(open )?(a )?new tab$/, { keys: ["ctrl", "t"], label: "Ctrl+T" }],
  [/^close (this|the current) tab$/, { keys: ["ctrl", "w"], label: "Ctrl+W" }],
  [/^(reload|refresh)( the page)?$/, { keys: ["f5"], label: "F5" }],
];

export function browserControlScript(utterance: string): BrowserScript | null {
  const t = utterance
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(PREFIX, "")
    .replace(/^please\s+/i, "")
    .toLowerCase();
  if (!t) return null;
  for (const [re, script] of RULES) if (re.test(t)) return { keys: [...script.keys], label: script.label };
  return null;
}
