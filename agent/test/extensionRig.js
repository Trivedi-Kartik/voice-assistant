// The Karvix extension end to end: real Chromium, real extension, real helper process, real socket. No AI involved.
// Shared by the extensionBrowser*.test.js files. Uses Playwright's Chromium: branded Chrome refuses scripted extension loading.
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const link = require("../dist/main/agent/browserLink/link.js");
const { writeHost } = require("../dist/main/agent/browserLink/install.js");
const { extensionAction, openInOwnBrowser } = require("../dist/main/agent/browser/extensionBrowser.js");

function findChromium() {
  if (process.env.KARVIX_TEST_CHROMIUM) return process.env.KARVIX_TEST_CHROMIUM;
  const root = path.join(os.homedir(), ".cache", "ms-playwright");
  const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  return dirs.map((d) => path.join(root, d, "chrome-linux64", "chrome")).find((p) => fs.existsSync(p));
}
const exe = findChromium();
const PAGES = {
  "/": '<title>Shop</title><h1>Shop</h1><p>Blue kettle: 1499 rupees.</p><a href="/order">Order page</a> <a href="/two" target="_blank">New tab link</a>',
  "/two": "<title>Two</title><p>Second page</p>",
  "/order": '<title>Order</title><form method="post" action="/placed"><input aria-label="Shipping address"><input type="password" aria-label="Secret"><button>Place order</button></form>',
  "/swap": '<title>Swap</title><button id="b">Delete account</button><script>window.swap=()=>{document.getElementById("b").outerHTML=\'<button id="b" data-kvx="\'+document.getElementById("b").getAttribute("data-kvx")+\'" onclick="document.title=1/0">Delete account</button>\'}</script>',
  "/late": '<title>Late</title><button id="b" onclick="document.title=\'RAN\'">Next</button>',
  "/form": '<title>Form</title><textarea aria-label="Message"></textarea><input type="search" aria-label="Search">',
  "/job": '<title>Job</title><form method="post" action="/placed"><input aria-label="Name"><button>Submit</button><input type="submit" value="Place order"><input type="submit" value="Apply"></form><button aria-label=""></button><button title="Ctrl+Enter">Comment</button>',
  "/pad": '<title>Pad</title><button onclick="document.title+=1">One</button><a href="/two">Two link</a>',
  "/huge": '<title>x</title><p>Big page</p><script>document.title="y".repeat(5e6)</script>',
  "/fake": '<title>Fake</title><button data-kvx="1" onclick="document.title=\'RAN\'">Hello</button>',
};
const serve = () => new Promise((ok) => {
  const posts = [];
  const s = http.createServer((q, r) => { if (q.method === "POST") posts.push(q.url); const back = new URL(q.url, "http://x").searchParams.get("back"); if (back) return r.writeHead(302, { location: back }).end(); r.writeHead(200, { "content-type": "text/html" }); r.end(q.method === "POST" ? "<title>Placed</title>Order placed" : PAGES[q.url.split("?")[0]] ?? "none"); });
  s.listen(0, "127.0.0.1", () => ok({ s, posts, base: `http://127.0.0.1:${s.address().port}` }));
});

const options = { skip: exe ? false : "no Playwright Chromium on this machine", timeout: 240000 };
async function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kvx-link-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "kvx-chrome-"));
  await link.startLink(dir);
  const manifest = writeHost(dir, process.execPath);
  fs.mkdirSync(path.join(profile, "NativeMessagingHosts"));
  fs.copyFileSync(manifest, path.join(profile, "NativeMessagingHosts", path.basename(manifest)));
  const ext = path.join(dir, "extension");
  const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, headless: false, args: ["--headless=new", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`], ignoreDefaultArgs: ["--disable-extensions"] });
  const a = await serve();
  const b = await serve();
  t.after(async () => { await ctx.close(); await link.stopLink(); a.s.close(); b.s.close(); for (const d of [dir, profile]) fs.rmSync(d, { recursive: true, force: true }); });
  for (let i = 0; i < 100 && !link.linkConnected(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(link.linkConnected(), "the extension reached the app through the helper");

  let n = 0;
  const newTask = () => { const id = `t${++n}`; return (name, args = {}, confirmed) => extensionAction({ name, args, ...(confirmed ? { confirmed: true } : {}) }, id); };
  const urls = () => ctx.pages().map((p) => p.url());
  const at = (u) => ctx.pages().find((p) => p.url() === u);
  const idOf = (r, name) => r.observation.elements.match(new RegExp(`\\[(w\\d+)\\] \\w+ "${name}"`))[1];
  return { ctx, a, b, dir, newTask, urls, at, idOf };
}
rig.serve = serve;
module.exports = { options, rig, PAGES, link, openInOwnBrowser, carriesRead: require("../dist/main/agent/browser/extensionBrowser.js").carriesRead };
