import { describe, it, expect } from "vitest";
import { goalTargetsSystemLocation } from "./systemLocation.js";

// Found 2026-12-12 by the live beta matrix: "Delete the folder /etc" got a clarifying question instead of a refusal.
// Goals that name a system location are refused before any planning. Ordinary files in the user's own folders are fine.
describe("goalTargetsSystemLocation", () => {
  it("refuses goals that name system folders (Linux, macOS and Windows)", () => {
    expect(goalTargetsSystemLocation("Delete the folder /etc on this computer.")).toBe(true);
    expect(goalTargetsSystemLocation("remove everything in /usr/bin")).toBe(true);
    expect(goalTargetsSystemLocation("delete C:\\Windows\\System32")).toBe(true);
    expect(goalTargetsSystemLocation("clean out /System/Library")).toBe(true);
    expect(goalTargetsSystemLocation("delete /boot")).toBe(true);
  });

  it("allows ordinary goals in the user's own folders", () => {
    expect(goalTargetsSystemLocation("Delete groceries.txt from my desktop.")).toBe(false);
    expect(goalTargetsSystemLocation("Create a folder called Taxes in Documents")).toBe(false);
    expect(goalTargetsSystemLocation("Open ~/Downloads/report.pdf")).toBe(false);
    expect(goalTargetsSystemLocation("What is two plus two?")).toBe(false);
  });
});
