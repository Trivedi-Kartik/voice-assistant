// The user's own browser through the Karvix extension: tabs, orders, what may be read or closed. See extensionRig.js.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { options, rig, PAGES, link, openInOwnBrowser } = require("./extensionRig.js");

test("own browser: tabs, orders, reading and closing", options, async (t) => {
  const { ctx, a, b, dir, newTask, urls, at, idOf } = await rig(t);

  await t.test("opening again reuses the tab; new_tab adds one; the page can be read afterwards", async () => {
    assert.ok((await openInOwnBrowser(a.base + "/")).ok);
    const tabs = ctx.pages().length;
    assert.ok((await openInOwnBrowser(a.base + "/two")).ok);
    assert.strictEqual(ctx.pages().length, tabs);
    assert.ok((await openInOwnBrowser(a.base + "/", "new_tab")).ok);
    assert.strictEqual(ctx.pages().length, tabs + 1);
    const act = newTask();
    const r = await act("web_observe");
    assert.match(r.observation.elements, /Blue kettle: 1499/);
  });

  await t.test("'this tab' is the tab in front, even one Karvix did not open", async () => {
    const mine = await ctx.newPage();
    await mine.goto(a.base + "/two");
    await mine.bringToFront();
    const act = newTask();
    assert.match((await act("web_observe", { frontTab: true })).observation.elements, /Second page/);
    const tabs = ctx.pages().length;
    await openInOwnBrowser(a.base + "/form", "this_tab");
    assert.strictEqual(ctx.pages().length, tabs);
    await mine.waitForURL("**/form");
  });

  await t.test("a tab with text the user typed is never replaced", async () => {
    const page = at(a.base + "/form");
    await page.bringToFront();
    await page.getByLabel("Message").fill("half-written letter");
    const r = await openInOwnBrowser(a.base + "/two", "this_tab");
    assert.ok(r.ok);
    assert.match(r.message, /unsaved text/);
    assert.strictEqual(await page.getByLabel("Message").inputValue(), "half-written letter");
    await page.close();
  });

  await t.test("ordering: passwords refused, nothing sent before a yes, one yes sends once", async () => {
    const act = newTask();
    let r = await act("web_open", { url: a.base + "/order" });
    assert.ok(r.ok, r.message);
    const secret = await act("web_fill", { element: idOf(r, "Secret"), text: "hunter2" });
    assert.strictEqual(secret.ok, false);
    assert.match(secret.message, /never type/);
    r = await act("web_fill", { element: "Shipping address", text: "10 Main Street" });
    assert.ok(r.ok, r.message);
    r = await act("web_press", { key: "Enter" });
    assert.strictEqual(r.needsConfirmation?.kind, "click", r.message);
    assert.strictEqual(a.posts.length, 0);
    r = await act("web_press", { key: "Enter" }, true);
    assert.ok(r.ok, r.message);
    assert.strictEqual(a.posts.length, 1);
    r = await act("web_press", { key: "Enter" }, true);
    assert.strictEqual(r.ok, false, "a yes works once");
    assert.strictEqual(a.posts.length, 1);
  });

  await t.test("a yes nobody asked for does nothing", async () => {
    const act = newTask();
    const r = await act("web_open", { url: a.base + "/order" });
    assert.strictEqual((await act("web_click", { element: idOf(r, "Place order") }, true)).ok, false);
    assert.strictEqual((await newTask()("web_click", { element: "w1" }, true)).ok, false);
    assert.strictEqual(a.posts.length, 1);
  });

  await t.test("a new-tab link is followed; browser pages and other addresses are refused", async () => {
    const act = newTask();
    PAGES["/"] = '<title>Shop</title><a href="/two" target="_blank">New tab link</a>';
    const r = await act("web_open", { url: a.base + "/" });
    assert.match((await act("web_click", { element: idOf(r, "New tab link") })).observation.elements, /Second page/);
    assert.strictEqual((await act("web_open", { url: "file:///etc/passwd" })).ok, false);
    const settings = await ctx.newPage();
    await settings.goto("chrome://version");
    await settings.bringToFront();
    assert.strictEqual((await newTask()("web_observe")).ok, false);
  });

  await t.test("a program without the token is cut off", async () => {
    const seen = await new Promise((resolve) => {
      const c = net.connect(link.socketPath(dir));
      let got = "";
      c.on("data", (d) => { got += d; if (got.split("\n").length === 2) c.write(JSON.stringify({ proof: "0".repeat(64) }) + "\n" + JSON.stringify({ focus: true }) + "\n"); });
      c.on("close", () => resolve(got));
      c.write(JSON.stringify({ nonce: "x" }) + "\n");
    });
    assert.strictEqual(seen.trim().split("\n").length, 1);
    assert.ok(fs.statSync(path.join(dir, "link.json")).mode % 0o100 === 0, "only this user can read the token");
  });

  await t.test("the tab in front is not read, and never closed, unless the user meant it", async () => {
    const mine = await ctx.newPage();
    await mine.goto(a.base + "/order");
    await mine.bringToFront();
    let act = newTask();
    let r = await act("web_observe");
    assert.strictEqual(r.needsConfirmation?.kind, "front_tab");
    assert.strictEqual(r.observation, undefined);
    assert.match((await act("web_observe", {}, true)).observation.elements, /Shipping address/);
    assert.strictEqual((await act("web_close")).ok, false);
    act = newTask();
    assert.strictEqual((await act("web_close")).ok, false);
    assert.ok(!mine.isClosed());
    // The yes was for the tab that was named, not for one the user moved to.
    act = newTask();
    assert.ok((await act("web_observe")).needsConfirmation);
    const other = await ctx.newPage();
    await other.goto(b.base + "/two");
    await other.bringToFront();
    r = await act("web_observe", {}, true);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.observation, undefined);
    act = newTask();
    await act("web_open", { url: a.base + "/two", where: "new_tab" });
    const before = ctx.pages().length;
    assert.ok((await act("web_close")).ok, "its own tab it may close");
    assert.strictEqual(ctx.pages().length, before - 1);
  });

  await t.test("Submit, unnamed and relabelled buttons", async () => {
    const act = newTask();
    const sent = a.posts.length;
    let r = await act("web_open", { url: a.base + "/job" });
    const order = idOf(r, "Place order");
    assert.ok((await act("web_click", { element: "Submit" })).needsConfirmation, "Submit asks");
    assert.ok((await act("web_click", { element: "Comment" })).needsConfirmation, "a tooltip does not hide the label");
    assert.strictEqual((await act("web_fill", { element: order, text: "Continue" })).ok, false, "a button cannot be relabelled");
    assert.strictEqual((await act("web_fill", { element: "Apply", text: "Add to cart" })).ok, false, "not even one that does not look risky");
    r = await act("web_observe");
    assert.match(r.observation.elements, /Place order/);
    assert.strictEqual(a.posts.length, sent);
  });

  await t.test("after a task read a page, a plain open cannot carry data away; a huge title does not cut the link", async () => {
    const act = newTask();
    assert.match((await act("web_open", { url: a.base + "/huge" })).observation.elements, /Big page/);
    const r = await openInOwnBrowser(b.base + "/two?d=482913");
    assert.strictEqual(r.ok, false);
    assert.match(r.message, /pc_task/);
    assert.ok(!urls().some((u) => u.includes("482913")));
    assert.strictEqual((await openInOwnBrowser("https://:482913@example.com/")).ok, false);
  });

  await t.test("'this tab' stays the user's: a later open does not load over it", async () => {
    const mine = await ctx.newPage();
    await mine.goto(a.base + "/two");
    await mine.bringToFront();
    await openInOwnBrowser(a.base + "/late", "this_tab");
    await mine.waitForURL("**/late");
    await openInOwnBrowser(a.base + "/form");
    assert.strictEqual(mine.url(), a.base + "/late");
  });
});
