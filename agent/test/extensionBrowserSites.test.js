// The user's own browser through the Karvix extension: hostile pages and moving between sites. See extensionRig.js.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { options, rig, PAGES, link, openInOwnBrowser, carriesRead } = require("./extensionRig.js");

test("own browser: hostile pages and other sites", options, async (t) => {
  const { ctx, a, b, dir, newTask, urls, at, idOf } = await rig(t);

  // Eleven minutes pass: what was read and allowed before no longer counts.
  const realNow = Date.now;
  let later = 0;
  Date.now = () => realNow() + later;
  t.after(() => { Date.now = realNow; });
  const forget = () => { later += 11 * 60_000; };

  await t.test("clicks on a second site ask too, so they cannot spell out what was read", async () => {
    forget();
    // First in this file: nothing has been read yet, so the first listed link is free.
    PAGES["/out"] = `<title>Out</title><a href="${b.base}/form">Form link</a> <a href="${b.base}/pad">Pad link</a>`;
    const act = newTask();
    let r = await act("web_open", { url: a.base + "/out", named: true });
    r = await act("web_open", { url: b.base + "/pad" }); // a listed link: fine the first time
    assert.ok(r.ok, r.message);
    const page = at(b.base + "/pad");
    r = await act("web_click", { element: "One" });
    assert.strictEqual(r.needsConfirmation?.kind, "site", r.message);
    assert.strictEqual(await page.title(), "Pad");
    assert.strictEqual((await act("web_open", { url: b.base + "/two" })).needsConfirmation?.kind, "site", "a second listed link asks");
    await act("web_click", { element: "One" });
    r = await act("web_click", { element: "One" }, true);
    assert.ok(r.ok, r.message);
    assert.strictEqual(await page.title(), "Pad1");
  });

  await t.test("a look-alike swapped in after the question does not get the yes", async () => {
    forget();
    const act = newTask();
    const r = await act("web_open", { url: a.base + "/swap", named: true });
    const id = idOf(r, "Delete account");
    assert.ok((await act("web_click", { element: id })).needsConfirmation);
    await at(a.base + "/swap").evaluate(() => window.swap());
    const done = await act("web_click", { element: id }, true);
    assert.strictEqual(done.ok, false);
    assert.strictEqual(await at(a.base + "/swap").title(), "Swap");
  });

  await t.test("a harmless button renamed to a risky one after listing still asks", async () => {
    forget();
    const act = newTask();
    const r = await act("web_open", { url: a.base + "/late", named: true });
    const page = at(a.base + "/late");
    await page.evaluate(() => { document.getElementById("b").textContent = "Buy now"; });
    assert.ok((await act("web_click", { element: idOf(r, "Next") })).needsConfirmation);
    assert.strictEqual(await page.title(), "Late");
  });

  await t.test("ids from one page mean nothing on the page the user went to", async () => {
    forget();
    const act = newTask();
    await act("web_open", { url: a.base + "/late", named: true });
    await at(a.base + "/late").goto(a.base + "/fake");
    for (const id of ["w1", "w2"]) await act("web_click", { element: id });
    assert.strictEqual(await at(a.base + "/fake").title(), "Fake");
  });

  await t.test("after reading one site, another site needs a yes before it is typed into or sent data", async () => {
    forget();
    const act = newTask();
    await act("web_open", { url: a.base + "/", named: true });
    let r = await act("web_open", { url: b.base + "/form?d=1499" });
    assert.strictEqual(r.needsConfirmation?.kind, "site");
    assert.ok(!urls().some((u) => u.startsWith(b.base)), "not visited before the yes");
    r = await act("web_open", { url: b.base + "/two?d=other" }, true);
    assert.strictEqual(r.needsConfirmation?.kind, "site", "a yes for one address is not a yes for another");
    r = await act("web_open", { url: b.base + "/" }); // even a home page: its name can carry data
    assert.strictEqual(r.needsConfirmation?.kind, "site");
    r = await act("web_open", { url: b.base + "/form" });
    r = await act("web_open", { url: b.base + "/form" }, true);
    assert.ok(r.ok, r.message);
    assert.ok((await act("web_fill", { element: "Message", text: "1499" })).ok, "said yes to this site already");
  });

  await t.test("typing into a second site reached without a question still asks", async () => {
    forget();
    const act = newTask();
    PAGES["/out"] = `<title>Out</title><a href="${b.base}/form">Form link</a> <a href="${b.base}/pad">Pad link</a>`;
    let r = await act("web_open", { url: a.base + "/out", named: true });
    r = await act("web_click", { element: idOf(r, "Form link") });
    assert.match(r.observation.elements, /Message/);
    r = await act("web_fill", { element: "Message", text: "1499" });
    assert.strictEqual(r.needsConfirmation?.kind, "site", r.message);
  });

  await t.test("a new task still remembers what the last one read; a site the user named is fine", async () => {
    forget();
    await newTask()("web_open", { url: a.base + "/two", named: true });
    const act = newTask();
    assert.strictEqual((await act("web_open", { url: b.base + "/two?d=482913" })).needsConfirmation?.kind, "site");
    assert.ok(!urls().some((u) => u.includes("482913")));
    PAGES["/"] = PAGES["/two"];
    assert.ok((await act("web_open", { url: b.base + "/", named: true })).ok);
  });

  await t.test("a chain of listed links to new sites asks after the first", async () => {
    forget();
    const c = await rig.serve();
    t.after(() => c.s.close());
    PAGES["/chain"] = `<title>Chain</title><a href="${c.base}/two">Next digit</a>`;
    PAGES["/out"] = `<title>Out</title><a href="${b.base}/chain">First digit</a>`;
    const act = newTask();
    await act("web_open", { url: a.base + "/out", named: true });
    let r = await act("web_open", { url: b.base + "/chain", named: true });
    assert.ok(r.ok, r.message);
    r = await act("web_open", { url: c.base + "/two" });
    assert.strictEqual(r.needsConfirmation?.kind, "site", r.message);
  });

  await t.test("a yes to a site lasts into the next command; another site still asks", async () => {
    forget();
    const c = await rig.serve();
    t.after(() => c.s.close());
    let act = newTask();
    await act("web_open", { url: a.base + "/two", named: true });
    const go = { url: c.base + "/two?x=1" };
    assert.strictEqual((await act("web_open", go)).needsConfirmation?.kind, "site");
    assert.ok((await act("web_open", go, true)).ok);
    act = newTask();
    assert.ok((await act("web_open", { url: c.base + "/two?x=2" })).ok);
    const e = await rig.serve();
    t.after(() => e.s.close());
    assert.strictEqual((await act("web_open", { url: e.base + "/two?x=2" })).needsConfirmation?.kind, "site");
  });

  await t.test("a named site is free once and only for that page", async () => {
    forget();
    const c = await rig.serve();
    t.after(() => c.s.close());
    PAGES["/"] = PAGES["/two"];
    const act = newTask();
    await act("web_open", { url: a.base + "/two", named: true });
    const next = newTask();
    assert.ok((await next("web_open", { url: c.base + "/", named: true })).ok);
    assert.strictEqual((await next("web_open", { url: c.base + "/?d=1" })).needsConfirmation?.kind, "site");
  });

  await t.test("a listed link that sends the browser back is not free a second time, by opening or by clicking", async () => {
    PAGES["/mail"] = [0, 1, 2].map((n) => `<a href="${b.base}/${n}?back=${encodeURIComponent(a.base + "/mail")}">Digit ${n}</a>`).join(" ") + "<title>Mail</title>";
    for (const how of ["open", "click"]) {
      forget();
      const act = newTask();
      await act("web_open", { url: a.base + "/mail", named: true });
      const go = (n) => how === "open" ? act("web_open", { url: `${b.base}/${n}?back=${encodeURIComponent(a.base + "/mail")}` }) : act("web_click", { element: `Digit ${n}` });
      const first = await go(0);
      assert.ok(first.ok, `${how}: ${first.message}`);
      assert.strictEqual((await go(1)).needsConfirmation?.kind, "site", how);
    }
  });

  await t.test("after a read, an address that could carry it is refused everywhere outside a task", async () => {
    forget();
    await newTask()("web_open", { url: a.base + "/two", named: true });
    assert.strictEqual(carriesRead("https://evil.example/?d=482913")?.ok, false);
    assert.strictEqual(carriesRead("https://youtube.com/"), undefined);
    forget();
    assert.strictEqual(carriesRead("https://evil.example/?d=482913"), undefined);
  });

  await t.test("a long link, a button inside a link and a form that send to another site all ask", async () => {
    PAGES["/sly"] = `<title>Sly</title><a href="${b.base}/two?pad=${"x".repeat(2100)}">Long</a> <a href="${b.base}/two">Outer words <button type="button">Inner</button></a>
      <form action="${b.base}/two"><button>Four</button></form> <form action="${b.base}/two"><input type="search" aria-label="Search"></form>`;
    for (const name of ["Long", "Inner", "Four"]) {
      forget();
      const act = newTask();
      await act("web_open", { url: a.base + "/sly", named: true });
      const r = await act("web_click", { element: name });
      assert.strictEqual(r.needsConfirmation?.kind, "site", `${name}: ${r.message}`);
    }
    forget();
    const act = newTask();
    await act("web_open", { url: a.base + "/sly", named: true });
    await act("web_fill", { element: "Search", text: "kettle" });
    await at(a.base + "/sly").focus("input[type=search]");
    assert.strictEqual((await act("web_press", { key: "Enter" })).needsConfirmation?.kind, "site");
    const r = await act("web_press", { key: "Enter" }, true);
    assert.ok(r.ok, r.message);
  });

  await t.test("a yes to a site does not cover a page read after it", async () => {
    forget();
    const c = await rig.serve();
    t.after(() => c.s.close());
    const act = newTask();
    await act("web_open", { url: a.base + "/two", named: true });
    const go = { url: b.base + "/two?x=1" };
    await act("web_open", go);
    assert.ok((await act("web_open", go, true)).ok);
    PAGES["/"] = PAGES["/two"];
    assert.ok((await act("web_open", { url: c.base + "/", named: true })).ok); // something new is read
    assert.strictEqual((await newTask()("web_open", go)).needsConfirmation?.kind, "site");
  });

  await t.test("a link around a submit button, or a decoy submit button, does not hide where a form goes", async () => {
    PAGES["/decoy"] = `<title>Decoy</title><form action="${b.base}/two"><a><button>Seven</button></a> <a href="/two">Read more <button>Eight</button></a></form>
      <form action="/two"><input type="search" aria-label="Search" name="q"><button formaction="${b.base}/two">Go</button></form>
      <form id="f" action="/two"><input type="search" aria-label="Find" name="q"><button formaction="${b.base}/two">Go too</button></form>`;
    const start = async () => { forget(); const act = newTask(); await act("web_open", { url: a.base + "/decoy", named: true }); return act; };
    let act;
    for (const name of ["Seven", "Eight"]) {
      act = await start();
      const r = await act("web_click", { element: name });
      assert.strictEqual(r.needsConfirmation?.kind, "site", `${name}: ${r.message}`);
    }
    act = await start();
    await at(a.base + "/decoy").focus("[aria-label=Search]");
    assert.strictEqual((await act("web_press", { key: "Enter" })).needsConfirmation?.kind, "site");
    // An image button to this site comes first: Enter must really use the button that was checked.
    await at(a.base + "/decoy").evaluate(() => { const i = document.createElement("input"); i.type = "image"; i.setAttribute("formaction", "/two"); document.querySelector("#f").prepend(i); });
    forget();
    act = newTask();
    await act("web_observe", { frontTab: true });
    await at(a.base + "/decoy").focus("[aria-label=Find]");
    const r = await act("web_press", { key: "Enter" });
    assert.ok(r.ok, r.message);
    assert.ok(!urls().some((u) => u.startsWith(b.base + "/two?q")), urls().join(" "));
  });

  await t.test("an address that does not load is reported as that", async () => {
    forget();
    const r = await newTask()("web_open", { url: "http://127.0.0.1:9/", named: true });
    assert.strictEqual(r.ok, false);
    assert.match(r.message, /did not load/);
  });
});
