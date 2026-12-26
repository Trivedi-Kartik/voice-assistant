// Run from agent/ after editing KarvixMark.tsx. Uses the same Chrome as the UI tests.
const { chromium } = require("playwright-core");
const { buildSync } = require("esbuild");
const { renderToStaticMarkup } = require("react-dom/server");
const { createElement } = require("react");
const fs = require("node:fs");
const path = require("node:path");
const { runInNewContext } = require("node:vm");

async function renderIcon() {
  const module = {exports:{}};
  const bundle = buildSync({
    entryPoints:["src/renderer/components/KarvixMark.tsx"], jsx:"automatic",
    bundle:true, external:["react"], write:false, platform:"node", format:"cjs",
  });
  runInNewContext(bundle.outputFiles[0].text, {module, require});
  const svg = renderToStaticMarkup(createElement(module.exports.KarvixMark))
    .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" ');
  const browser = await chromium.launch({channel:"chrome", headless:true});
  try {
    const page = await browser.newPage();
    const target = path.resolve("build/icon.png");
    const current = fs.readFileSync(target).toString("base64");
    const result = await page.evaluate(async ([markup, old]) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1024;
      const ctx = canvas.getContext("2d");
      async function draw(src) {
        const img = new Image();
        img.src = src;
        await img.decode();
        ctx.clearRect(0,0,1024,1024);
        ctx.drawImage(img,0,0,1024,1024);
        return ctx.getImageData(0,0,1024,1024).data;
      }
      const before = await draw("data:image/png;base64," + old);
      const after = await draw("data:image/svg+xml," + encodeURIComponent(markup));
      return {
        matches: after.every((value,i) => Math.abs(value-before[i]) <= 2),
        png: canvas.toDataURL().split(",")[1],
        transparent: after[3] === 0 && after[(512*1024+512)*4+3] === 255,
      };
    }, [svg,current]);
    if (process.env.KARVIX_THEME_SHOTS) {
      await page.setViewportSize({width:400,height:204});
      await page.setContent('<style>body{margin:0}div{display:flex;align-items:center;justify-content:space-around;height:102px}</style>' +
        ["#faf9f5","#101b1f"].map(bg => '<div style="background:'+bg+'">' +
          [16,24,32,48,88].map(size => '<img width="'+size+'" src="data:image/png;base64,'+result.png+'">').join("") + '</div>').join(""));
      await page.screenshot({path:path.join(process.env.KARVIX_THEME_SHOTS,"icons.png")});
    }
    return {...result, write: () => fs.writeFileSync(target, Buffer.from(result.png,"base64"))};
  } finally { await browser.close(); }
}

module.exports = {renderIcon};
if (require.main === module) renderIcon().then(result => result.write());
