/**
 * Builds the four shop plugins from one source: writes each plugin's mockup-embed.js (shared frame + that shop's cart),
 * stamps contract.json's version everywhere, and packs the installable files into public/plugins/.
 *   node scripts/build-plugins.mjs           build
 *   node scripts/build-plugins.mjs --check   fail when what is committed isn't what the sources give (used by the tests)
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins"), out = join(root, "..", "public", "plugins");
const check = process.argv.includes("--check");
const c = JSON.parse(readFileSync(join(root, "contract.json"), "utf8"));
const stale = [];
const put = (file, text) => {
  if (existsSync(file) && readFileSync(file, "utf8") === text) return;
  if (check) stale.push(file.slice(root.length + 1));
  else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); }
};
const TARGET = {
  shopify: "shopify/extensions/room-planner/assets/mockup-embed.js",
  woocommerce: "woocommerce/mockup-studio/mockup-embed.js",
  shopware: "shopware/MockUpStudioPlanner/src/Resources/public/mockup-embed.js",
  magento: "magento/MockUpStudio/Planner/view/frontend/web/js/mockup-embed.js",
};
const shared = readFileSync(join(root, "shared/mockup-embed.js"), "utf8");
for (const [p, file] of Object.entries(TARGET)) {
  const cart = readFileSync(join(root, "shared/carts", `${p}.js`), "utf8").trim();
  put(join(root, file), shared.replace("__APP_URL__", c.appUrl).replace("__PROTOCOL__", String(c.protocol)).replace("__CART__", () => cart));
}
/** Every place a version or the feed format is written, so one number in contract.json moves them all. */
const V = c.version;
const STAMP = [
  ["woocommerce/mockup-studio/mockup-studio.php", [[/^( \* Version: ).*$/m, `$1${V}`], [/(MOCKUP_STUDIO_VERSION = ')[^']*/, `$1${V}`], [/('format'\s*=> ')[^']*/, `$1${c.feed}`]]],
  ["woocommerce/mockup-studio/readme.txt", [[/^(Stable tag: ).*$/m, `$1${V}`]]],
  ["shopware/MockUpStudioPlanner/composer.json", [[/("version": ")[^"]*/, `$1${V}`]]],
  ["shopware/MockUpStudioPlanner/src/Controller/PlannerController.php", [[/('format' => ')[^']*(', 'key' => \$key, 'plugin' => ')[^']*/, `$1${c.feed}$2${V}`]]],
  ["magento/MockUpStudio/Planner/composer.json", [[/("version": ")[^"]*/, `$1${V}`]]],
  ["magento/MockUpStudio/Planner/Controller/Feed/Index.php", [[/('format' => ')[^']*(', 'key' => \$key, 'plugin' => ')[^']*/, `$1${c.feed}$2${V}`]]],
  ["magento/MockUpStudio/Planner/etc/csp_whitelist.xml", [[/(type="host">)[^<]*/, `$1${c.appUrl}`]]],
];
for (const [file, edits] of STAMP) {
  const at = join(root, file);
  put(at, edits.reduce((t, [re, to]) => { if (!re.test(t)) throw new Error(`${file}: ${re} not found`); return t.replace(re, to); }, readFileSync(at, "utf8")));
}
if (check) {
  if (stale.length) { console.error(`Out of date, run "node scripts/build-plugins.mjs":\n${stale.join("\n")}`); process.exit(1); }
  console.log("Plugins match their sources.");
} else {
  mkdirSync(out, { recursive: true });
  // -X and fixed dates: the same sources always give the same file
  const zip = (name, cwd, what) => {
    const file = join(out, name);
    rmSync(file, { force: true });
    execFileSync("find", [what, "-exec", "touch", "-h", "-d", "2026-01-01T00:00:00Z", "{}", "+"], { cwd });
    const list = execFileSync("find", [what, "-type", "f"], { cwd, encoding: "utf8" }).trim().split("\n").sort().join("\n");
    execFileSync("zip", ["-X", "-q", file, "-@"], { cwd, input: list, env: { ...process.env, TZ: "UTC" } });
    console.log(`public/plugins/${name}`);
  };
  zip("mockup-studio-woocommerce.zip", join(root, "woocommerce"), "mockup-studio");
  zip("mockup-studio-shopware.zip", join(root, "shopware"), "MockUpStudioPlanner");
  zip("mockup-studio-magento.zip", join(root, "magento"), "MockUpStudio");
}
