// Opens a realism page on a running dev server in Chromium (WebGL) and saves its canvas:
//   npx vite --port 5199 &  then  node quality/realism/shoot.mjs materials 1100 out.png
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const [page = "materials", w = "1100", out = `quality/realism/${page}-before-after.png`] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await browser.newPage();
p.on("console", (m) => console.log(m.text()));
await p.goto(`http://127.0.0.1:5199/quality/realism/${page}.html?w=${w}`);
await p.waitForFunction(() => document.title === "done", null, { timeout: 600000 });
const url = await p.evaluate(() => (document.getElementById("out")).toDataURL("image/png"));
writeFileSync(out, Buffer.from(url.split(",")[1], "base64"));
console.log("saved", out);
await browser.close();
