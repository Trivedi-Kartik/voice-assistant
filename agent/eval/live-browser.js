// Explicitly invoked live acceptance. Runs the shipped browser action code in
// real Chrome with a fresh profile, independently of the voice provider.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { webAction, pageForTests, closeBrowser } = require("../dist/main/agent/browser/browser.js");

process.env.KARVIX_BROWSER_HEADLESS = "1";
const mdn = "https://developer.mozilla.org/en-US/docs/Web/Accessibility";
const guardian = "https://www.theguardian.com/international";
const ap = "https://apnews.com/";
const amazon = "https://www.amazon.in/s?k=walking+shoes";
const myntra = "https://www.myntra.com/men-sports-shoes";

async function action(op, args = {}) {
  const result = await webAction({ name: `web_${op}`, args });
  assert.ok(result.ok, result.message);
  return result;
}

async function openPublic(t, url) {
  const result = await webAction({ name: "web_open", args: { url } });
  if (!result.ok && /HTTP (403|429|503)|ERR_HTTP2_PROTOCOL_ERROR/.test(result.message)) {
    t.skip(result.message);
    return null;
  }
  assert.ok(result.ok, result.message);
  return result;
}

async function useProfile(t) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "karvix-live-web-"));
  process.env.KARVIX_BROWSER_PROFILE = profile;
  t.after(async () => {
    await closeBrowser();
    await fs.rm(profile, { recursive: true, force: true });
  });
  return pageForTests();
}

async function matchesActualPage(page, result, host) {
  assert.equal(new URL(page.url()).hostname, host);
  const title = await page.title();
  assert.ok(title, "Chrome should have a page title");
  assert.equal(result.observation.elements.split("\n")[0], `Page: ${title} — ${page.url()}`);
}

test("MDN documentation: title, address, article text, both scroll directions and Back", { timeout: 90000 }, async (t) => {
  const page = await useProfile(t);
  await matchesActualPage(page, await action("open", { url: mdn }), "developer.mozilla.org");
  assert.match((await action("read")).data.text, /in web development means enabling as many people as possible/i);
  const position = () => page.evaluate(() => window.scrollY);
  const initial = await position();
  await action("scroll", { direction: "down" });
  const lower = await position();
  assert.ok(lower > initial);
  await action("scroll", { direction: "up" });
  assert.ok(await position() < lower);
  const original = page.url();
  await action("open", { url: `${mdn}/Guides` });
  assert.notEqual(page.url(), original);
  await matchesActualPage(page, await action("back"), "developer.mozilla.org");
  assert.equal(page.url(), original);
});

for (const [site, url, titlePattern] of [
  ["The Guardian", guardian, /guardian/i],
  ["AP News", ap, /AP News|Associated Press/i],
  ["Al Jazeera", "https://www.aljazeera.com/news/", /Al Jazeera/i],
]) {
  test(`${site}: title, address, readable news index and scrolling`, { timeout: 90000 }, async (t) => {
    const page = await useProfile(t);
    const opened = await openPublic(t, url);
    if (!opened) return;
    await matchesActualPage(page, opened, new URL(url).hostname);
    if (/^just a moment/i.test(await page.title())) {
      t.skip("The site displayed a browser challenge");
      return;
    }
    assert.match(await page.title(), titlePattern);
    const { text } = (await action("read")).data;
    assert.ok(text.length > 500);
    assert.match(text, /news/i);
    const initial = await page.evaluate(() => window.scrollY);
    const scroll = await webAction({ name: "web_scroll", args: { direction: "down" } });
    const viewport = await page.evaluate(() => ({
      y: scrollY, viewport: innerHeight, document: document.documentElement.scrollHeight,
      rootOverflow: getComputedStyle(document.documentElement).overflowY,
      bodyOverflow: getComputedStyle(document.body).overflowY,
      frameTitles: [...document.querySelectorAll("iframe[title]")].map((frame) => frame.title).filter(Boolean).slice(0, 8),
    }));
    if (viewport.y === initial && viewport.frameTitles.some((title) => /consent/i.test(title))) {
      assert.equal(scroll.ok, false, "Karvix must report no movement behind an active consent overlay");
      t.skip("The site's consent overlay locked the viewport");
      return;
    }
    assert.ok(scroll.ok && viewport.y > initial, `${scroll.message} ${JSON.stringify(viewport)}`);
  });
}

for (const [site, url, expected] of [
  ["Amazon India", amazon, /walking shoes|results/i],
  ["Myntra", myntra, /sports shoes/i],
]) {
  test(`${site}: open public results and read the catalog`, { timeout: 90000 }, async (t) => {
    const page = await useProfile(t);
    const opened = await openPublic(t, url);
    if (!opened) return;
    const { text } = (await action("read")).data;
    if (/access denied|robot check|type the characters you see|verify that you.re not a robot|unusual traffic/i.test(`${await page.title()}\n${text}`)) {
      t.skip("The site returned an access or robot-verification page");
      return;
    }
    await matchesActualPage(page, opened, new URL(url).hostname);
    assert.match(await page.title(), expected);
    assert.match(text, expected);
    if (site === "Amazon India") {
      const product = await page.locator("a[data-kvx]").evaluateAll((links) => links.find((link) =>
        new URL(link.href).hostname === location.hostname && /\/(dp|gp\/product)\/[A-Z0-9]{10}(\/|$)/.test(new URL(link.href).pathname) &&
        link.getBoundingClientRect().width > 0)?.getAttribute("data-kvx"));
      assert.ok(product, "The catalog should expose a public product link to Karvix");
      const selected = await action("click", { element: `w${product}` });
      const productPage = await pageForTests();
      await matchesActualPage(productPage, selected, "www.amazon.in");
      assert.match(new URL(productPage.url()).pathname, /\/(dp|gp\/product)\/[A-Z0-9]{10}(\/|$)/);
    }
  });
}

test("Myntra storefront: independent network retry against the homepage", { timeout: 45000 }, async (t) => {
  const page = await useProfile(t);
  const opened = await openPublic(t, "https://www.myntra.com/");
  if (!opened) return;
  await matchesActualPage(page, opened, "www.myntra.com");
  assert.match(await page.title(), /myntra/i);
});

test("Selenium public demo form: preview a synthetic value without submitting", { timeout: 45000 }, async (t) => {
  const page = await useProfile(t);
  const url = "https://www.selenium.dev/selenium/web/web-form.html";
  await matchesActualPage(page, await action("open", { url }), "www.selenium.dev");
  const value = "Karvix acceptance preview";
  await action("fill", { element: "Text input", text: value });
  assert.equal(await page.locator('input[name="my-text"]').inputValue(), value);
  assert.equal(page.url(), url);
});
