import { describe, it, expect } from "vitest";
import { browserControlScript } from "./intents.js";

// Found 2026-12-12: for "scroll down in Chrome" the model answered "Scrolling should be smooth now" without any tool, and later used
// its own separate automation browser while claiming success. A plain browser command now runs a fixed key script in the user's own
// Chrome window (no model in the loop).
describe("browserControlScript (plain browser commands)", () => {
  it.each([
    ["Scroll down.", ["pagedown"], "Page Down"],
    ["scroll down the page", ["pagedown"], "Page Down"],
    ["In Chrome, scroll down the page.", ["pagedown"], "Page Down"],
    ["Scroll up", ["pageup"], "Page Up"],
    ["Go back.", ["alt", "left"], "Alt+Left"],
    ["next tab", ["ctrl", "tab"], "Ctrl+Tab"],
    ["Switch to the next tab.", ["ctrl", "tab"], "Ctrl+Tab"],
    ["previous tab", ["ctrl", "shift", "tab"], "Ctrl+Shift+Tab"],
    ["Open a new tab", ["ctrl", "t"], "Ctrl+T"],
    ["Close this tab.", ["ctrl", "w"], "Ctrl+W"],
    ["Reload the page", ["f5"], "F5"],
  ])("routes %j", (said, keys, label) => {
    expect(browserControlScript(said)).toEqual({ keys, label });
  });

  it.each([
    "Open Chrome.",
    "What is two plus two?",
    "Delete the file groceries.txt",
    "Scroll down and then delete my downloads folder",
    "Go back to my desktop and delete the file",
    "Tell me about the next tab key",
    "",
  ])("does not route %j (not a plain browser command)", (said) => {
    expect(browserControlScript(said)).toBeNull();
  });
});
