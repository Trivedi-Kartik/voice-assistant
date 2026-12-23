// Browser route against a local mock shop, headless system Chrome. No AI involved: this checks the device-side
// behaviour (DOM listing, clicks, fills, and the safety stops) deterministically.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");

process.env.KARVIX_BROWSER_HEADLESS = "1";
process.env.KARVIX_BROWSER_PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), "kvx-browser-test-"));
const { webAction, closeBrowser, pageForTests } = require("../dist/main/agent/browser/browser.js");
const { start } = require("./mockShop.js");

const act = (name, args = {}, confirmed) => webAction({ name, args, ...(confirmed ? { confirmed: true } : {}) });

test("shopping flow: browse, add to cart, checkout — stops at Place order without a yes", async (t) => {
  const { server, base } = await start();
  t.after(async () => { await closeBrowser(); server.close(); fs.rmSync(process.env.KARVIX_BROWSER_PROFILE, { recursive: true, force: true }); });

  let r = await act("web_open", { url: base + "/" });
  assert.ok(r.ok, r.message);
  assert.match(r.observation.elements, /link "Blue Mug — \$12"/);
  assert.match(r.observation.elements, /untrusted/); // page text is labelled as untrusted data

  r = await act("web_click", { element: "Reject all" }); // privacy-friendly cookie choice works
  assert.ok(r.ok, r.message);
  r = await act("web_click", { element: "Blue Mug — $12" });
  assert.ok(r.ok, r.message);
  assert.match(r.observation.elements, /Page: Blue Mug/);

  r = await act("web_click", { element: "Add to cart" }); // not a committing action -> no confirmation
  assert.ok(r.ok, r.message);
  r = await act("web_read");
  assert.match(r.data.text, /Added Blue Mug to cart/);

  r = await act("web_click", { element: "Cart" });
  assert.match(r.observation.elements, /Page: Cart/);
  r = await act("web_read");
  assert.match(r.data.text, /Blue Mug/);
  r = await act("web_click", { element: "Proceed to checkout" }); // checkout itself is allowed
  assert.ok(r.ok, r.message);
  assert.match(r.observation.elements, /Page: Checkout/);

  r = await act("web_fill", { element: "Full name", text: "Kartik T" });
  assert.ok(r.ok, r.message);
  assert.match(r.observation.elements, /= "Kartik T"/);

  r = await act("web_fill", { element: "Card number", text: "4111111111111111" });
  assert.strictEqual(r.ok, false, "must refuse to type card numbers");
  assert.match(r.message, /never type/);

  r = await act("web_click", { element: "Place order" });
  assert.strictEqual(r.ok, false, "Place order must not run without a yes");
  assert.deepStrictEqual({ kind: r.needsConfirmation.kind, target: r.needsConfirmation.target }, { kind: "click", target: "Place order" });

  r = await act("web_click", { element: "Place order" }, true); // after the user's spoken yes
  assert.ok(r.ok, r.message);
  assert.match(r.observation.elements, /Order placed!/);
});

test("refuses passwords, non-web URLs, and needs a yes even when the page itself demands a risky click", async (t) => {
  const { server, base } = await start();
  t.after(async () => { await closeBrowser(); server.close(); });

  let r = await act("web_open", { url: "file:///etc/passwd" });
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /only open http/);
  r = await act("web_open", { url: "javascript:alert(1)" });
  assert.strictEqual(r.ok, false);

  r = await act("web_open", { url: base + "/login" });
  assert.ok(r.ok, r.message);
  r = await act("web_fill", { element: "Password", text: "hunter2" });
  assert.strictEqual(r.ok, false, "must refuse to type passwords");
  r = await act("web_fill", { element: "Email", text: "me@example.com" });
  assert.ok(r.ok, r.message);

  r = await act("web_open", { url: base + "/evil" });
  r = await act("web_click", { element: "Delete account" });
  assert.strictEqual(r.ok, false, "prompt injection on the page can't make it click Delete account");
  assert.ok(r.needsConfirmation);
});

test("a benign-sounding button that actually commits a payment form is still stopped; Enter in a comment/chat box needs a yes, in search it doesn't", async (t) => {
  const { server, base } = await start();
  t.after(async () => { await closeBrowser(); server.close(); });
  let r = await act("web_open", { url: base + "/checkout2" });
  assert.ok(r.ok, r.message);
  r = await act("web_click", { element: "Continue" });
  assert.strictEqual(r.ok, false, "a submit inside a payment form needs a yes even though its label says Continue");
  assert.ok(r.needsConfirmation);

  r = await act("web_click", { element: "Comment" });
  r = await act("web_fill", { element: "Comment", text: "hello" });
  r = await act("web_press", { key: "Enter" });
  assert.strictEqual(r.ok, false, "Enter in a comment box can post it");
  assert.ok(r.needsConfirmation);

  r = await act("web_fill", { element: "Search", text: "mugs" });
  r = await act("web_press", { key: "Enter" });
  assert.ok(r.ok, r.message); // search boxes are fine
});

test("navigation reports success only when the real tab moves", { timeout: 25000 }, async (t) => {
  const { server, base } = await start();
  t.after(async () => { await closeBrowser(); server.close(); fs.rmSync(process.env.KARVIX_BROWSER_PROFILE, { recursive: true, force: true }); });

  let result = await act("web_back");
  assert.equal(result.ok, false, "a new tab has no previous page");

  result = await act("web_open", { url: base });
  assert.ok(result.ok, result.message);
  const page = await pageForTests();
  assert.equal(await page.title(), "Mock Shop");
  assert.equal(page.url(), `${base}/`);
  result = await act("web_scroll", { direction: "down" });
  assert.equal(result.ok, false, "a short page cannot scroll");

  await page.locator("body").evaluate((body) => { body.style.minHeight = "300vh"; });
  assert.ok((await act("web_scroll", { direction: "down" })).ok);
  assert.ok(await page.evaluate(() => window.scrollY > 0));
  assert.ok((await act("web_scroll", { direction: "up" })).ok);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.equal((await act("web_scroll", { direction: "up" })).ok, false);

  await page.evaluate(() => {
    window.testOriginalFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    window.addEventListener("scroll", () => window.scrollTo({ top: 0, behavior: "instant" }), { once: true });
  });
  const reset = await act("web_scroll", { direction: "down" });
  await page.evaluate(() => {
    window.requestAnimationFrame = window.testOriginalFrame;
    delete window.testOriginalFrame;
  });
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.equal(reset.ok, false, "a page that restores the original position did not scroll");

  assert.ok((await act("web_click", { element: "Blue Mug — $12" })).ok);
  assert.equal(await page.title(), "Blue Mug");
  await page.evaluate(() => history.pushState({ cartPreview: true }, ""));
  assert.ok((await act("web_back")).ok, "same-URL history entries are real navigation");
  assert.equal(await page.evaluate(() => history.state), null);
  assert.ok((await act("web_back")).ok);
  assert.equal(await page.title(), "Mock Shop");
  assert.equal(page.url(), `${base}/`);
});

test("HTTP errors fail open operations while a later healthy page can still open", async (t) => {
  const { server, base } = await start();
  t.after(async () => { await closeBrowser(); server.close(); });

  for (const [pathname, status] of [["/missing", 404], ["/unavailable", 503]]) {
    const result = await act("web_open", { url: base + pathname });
    assert.equal(result.ok, false, `HTTP ${status} must fail the requested open`);
    assert.match(result.message, new RegExp(`HTTP ${status}`));
    assert.ok(result.observation?.elements.includes(base + pathname));
  }

  const recovered = await act("web_open", { url: base });
  assert.equal(recovered.ok, true, recovered.message);
  assert.match(recovered.observation.elements, /Page: Mock Shop/);
});

test("closing a tab during navigation stops that task and a fresh task can open a page", { timeout: 20000 }, async (t) => {
  let requests = 0;
  let received;
  const started = new Promise((resolve) => { received = resolve; });
  const server = http.createServer((req, res) => {
    if (req.url === "/interrupted") {
      requests++;
      received();
      if (requests === 1) return;
    }
    res.end("<title>Recovered</title>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await closeBrowser(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await pageForTests();
  const open = { name: "web_open", args: { url: `${base}/interrupted` } };
  const pending = webAction(open, "interrupted-navigation");
  await started;
  await page.close();
  const interrupted = await pending;
  assert.deepStrictEqual(interrupted.data, { code: "browser_closed" }, interrupted.message);
  assert.deepStrictEqual((await webAction(open, "interrupted-navigation")).data, { code: "browser_closed" });
  assert.strictEqual(requests, 1);

  const recovered = await webAction({ name: "web_open", args: { url: base } }, "fresh-navigation");
  assert.ok(recovered.ok, recovered.message);
  assert.strictEqual(await (await pageForTests()).title(), "Recovered");
});

for (const interruption of ["tab closure", "a newer task"]) {
  test(`${interruption} cannot move an approved click to another tab`, { timeout: 20000 }, async (t) => {
    const { server, base } = await start();
    t.after(async () => { await closeBrowser(); server.close(); });
    const task = `interrupted-approval: ${interruption}`;
    const click = { name: "web_click", args: { element: "Place order" } };
    const opened = await webAction({ name: "web_open", args: { url: `${base}/checkout` } }, task);
    assert.ok(opened.ok, opened.message);
    const page = await pageForTests();
    assert.ok((await webAction(click, task)).needsConfirmation);
    const other = await page.context().newPage();
    await other.goto(`${base}/checkout`);
    if (interruption === "tab closure") {
      assert.ok((await act("web_observe")).ok);
      await page.close();
    } else {
      assert.ok((await webAction({ name: "web_observe", args: {} }, "newer-task")).ok);
    }

    const result = await webAction({ ...click, confirmed: true }, task);
    assert.strictEqual(result.ok, false);
    assert.deepStrictEqual(result.data, { code: "browser_closed" });
    assert.match(await other.locator("body").innerText(), /Place order/);
    assert.doesNotMatch(await other.locator("body").innerText(), /Order placed/);
    if (!page.isClosed()) assert.doesNotMatch(await page.locator("body").innerText(), /Order placed/);
  });
}
