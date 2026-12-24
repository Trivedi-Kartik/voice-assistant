// Where "open X" and "search X" go. The link, the switch and Electron are stand-ins: this checks routing only.
const test = require("node:test");
const assert = require("node:assert");
const Module = require("node:module");

let beta, linked, own, opened, external;
const reset = () => { beta = true; linked = true; opened = []; external = []; own = async (url, where) => { opened.push([url, where]); return { ok: true, message: "Opened.", data: { readable: true } }; }; };
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "electron") return { shell: { openExternal: async (url) => { external.push(url); } } };
  if (request.endsWith("extensionBrowser.js")) return { openInOwnBrowser: (...a) => own(...a) };
  if (request.endsWith("browserLink/link.js")) return { linkConnected: () => linked };
  if (request.endsWith("pcAgentBetaStore.js")) return { isPcAgentBetaOn: () => beta };
  return load.call(this, request, ...rest);
};
const { webSearchTool } = require("../dist/main/tools/webSearch.js");
Module._load = load;
const search = (args) => webSearchTool.execute(webSearchTool.parseArgs(args));
const G = "https://www.google.com/search?q=";

test("with the extension, uses it and says the page can be read", async () => {
  reset();
  assert.strictEqual((await search({ query: "a" })).data.readable, true);
  await search({ query: "b", where: "new_tab" });
  await search({ query: "c", where: "somewhere else" });
  assert.deepStrictEqual(opened, [[G + "a", undefined], [G + "b", "new_tab"], [G + "c", undefined]]);
  assert.deepStrictEqual(external, []);
});

test("otherwise uses the default browser, and never claims the page can be read", async () => {
  reset();
  linked = false;
  assert.strictEqual((await search({ query: "a" })).data, undefined);
  linked = true; beta = false;
  await search({ query: "b" });
  beta = true; own = async () => ({ ok: false, message: "gone", data: { code: "browser_closed" } });
  assert.strictEqual((await search({ query: "c" })).data, undefined);
  assert.strictEqual(opened.length, 0);
  assert.strictEqual(external.length, 3);
});

test("a slow or refused open is reported, not opened a second time elsewhere", async () => {
  reset();
  own = async () => ({ ok: false, message: "The browser is slow to answer." });
  const r = await search({ query: "a" });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /slow/);
  assert.strictEqual(external.length, 0);
});
