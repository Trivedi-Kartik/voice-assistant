// Large windows put the picture beside the content; the small window keeps its own design.
const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { bundle, open } = require("../eval/screens.js");

test("the picture fills one half of a large window and stays above the content in a small one", async () => {
  const built = await bundle();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const content = { login: ".auth-card", consent: ".consent-screen .glass", home: ".voice-controls" };
  try {
    await Promise.all(Object.entries(content).map(async ([screen, selector]) => {
      for (const [width, height] of [[1920, 915], [900, 600]]) {
        const page = await open(browser, built, { screen, width, height });
        const picture = await page.locator(".landscape").boundingBox(), body = await page.locator(selector).boundingBox();
        assert.ok(picture.width > width * 0.45 && picture.height > height * 0.7, `${screen} ${width}: picture ${JSON.stringify(picture)}`);
        assert.ok(body.x >= picture.x + picture.width - 1, `${screen} ${width}: the content is beside the picture`);
        await page.close();
      }
      const small = await open(browser, built, { screen, width: 480, height: 760 });
      if (screen === "consent") assert.equal(await small.locator(".landscape").isVisible(), false);
      else assert.ok((await small.locator(".landscape").boundingBox()).height < 260, `${screen}: a strip in the small window`);
    }));
    const settings = await open(browser, built, { screen: "settings", width: 1920, height: 915 });
    const [first, second] = await settings.locator(".settings-card").evaluateAll((cards) => cards.slice(0, 2).map((c) => c.getBoundingClientRect().toJSON()));
    assert.ok(second.left > first.right && Math.abs(first.top - second.top) < 2, "settings cards stand side by side");
  } finally {
    await browser.close();
  }
});
