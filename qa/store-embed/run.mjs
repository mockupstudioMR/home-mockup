/**
 * The room planner inside a shop, end to end, for each of the four plugins: a pretend shop page carrying the plugin's
 * real script frames the real app build (dist/); the backend and the shop's cart are answered here. No live calls.
 *   npx vite build && node qa/store-embed/run.mjs [--shots <folder>]
 * The plugin update agent runs this after every change to the journey.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), at = (...p) => path.join(root, ...p);
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { appUrl: APP } = JSON.parse(fs.readFileSync(at("plugins/contract.json"), "utf8"));
const SHOP = "https://shop.example", KEY = "ms_" + "a".repeat(32), STORE = "30000000-0000-4000-8000-000000000001", SESSION = "10000000-0000-4000-8000-000000000001";
const SCRIPT = {
  shopify: "plugins/shopify/extensions/room-planner/assets/mockup-embed.js", woocommerce: "plugins/woocommerce/mockup-studio/mockup-embed.js",
  shopware: "plugins/shopware/MockUpStudioPlanner/src/Resources/public/mockup-embed.js", magento: "plugins/magento/MockUpStudio/Planner/view/frontend/web/js/mockup-embed.js",
};
const seed = JSON.parse(fs.readFileSync(at("qa/screen-agent/fixtures/journey-state.json"), "utf8"));
const product = (n, kind, name, w, d, h) => ({ id: `20000000-0000-4000-8000-00000000000${n}`, name, type: kind, description: "", price: 100 * n, currency: "EUR", image_urls: [], source_url: `${SHOP}/p/${n}`, metadata: { kind, cart_id: String(40 + n), size_cm: { w, d, h }, in_stock: true } });
const PRODUCTS = [product(1, "sofa", "Oslo sofa", 220, 95, 80), product(2, "coffee table", "Lund coffee table", 100, 60, 40), product(3, "armchair", "Fjord armchair", 75, 80, 85)];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: "00000000-0000-4000-8000-000000000009", aud: "authenticated", role: "authenticated", email: "shopper@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" };
const exp = Math.floor(Date.now() / 1000) + 86400;
const session = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, role: "authenticated", session_id: SESSION, exp })}.c2ln`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "r", user };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2" };

let failed = 0;
const ok = (c, what) => { console.log(`${c ? "  PASS" : "  FAIL"} ${what}`); if (!c) failed++; };
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});

async function shop(platform, { host = SHOP } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const log = [], cart = [], errors = [], choices = [];
  await ctx.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const json = (b, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers: { ...cors, ...headers }, body: JSON.stringify(b) });
    if (url.origin === host) {
      if (p === "/mockup-embed.js") return route.fulfill({ contentType: "text/javascript", body: fs.readFileSync(at(SCRIPT[platform]), "utf8") });
      if (p === "/cart/add.js") { cart.push(...req.postDataJSON().items.map((i) => ({ id: String(i.id), q: i.quantity }))); return json({}); }
      if (p.endsWith("/wc/store/v1/cart")) return json({}, 200, { Nonce: "n1" });
      if (p.endsWith("/add-item")) { const i = req.postDataJSON(); if (req.headers().nonce !== "n1") return json({ message: "Nonce" }, 401); cart.push({ id: String(i.id), q: i.quantity }); return json({}); }
      if (p === "/add") { cart.push(...req.postDataJSON().items.map((i) => ({ id: i.cartId, q: i.quantity }))); return json({ ok: true }); }
      if (p === "/cart") return route.fulfill({ contentType: "text/html", body: "<h1>Your cart</h1>" });
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0"><header style="height:60px;background:#222;color:#fff;padding:18px;box-sizing:border-box">Shop header</header><div data-mockup-key="${KEY}" data-offset="60" data-api="${host}/wp-json/" data-cart-url="${host}/cart" data-add-url="${host}/add"></div><script src="/mockup-embed.js"></script>` });
    }
    if (url.origin === APP) {
      const file = at("dist", p);
      const hit = fs.existsSync(file) && fs.statSync(file).isFile() ? file : at("dist/index.html");
      return route.fulfill({ contentType: TYPES[path.extname(hit)] ?? "application/octet-stream", body: fs.readFileSync(hit) });
    }
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    if (/^\/(rest|auth|functions|storage)\/v1\//.test(p)) {
      log.push(`${req.method()} ${p}`);
      if (/rpc\/(record|forget)_store_choices$/.test(p)) { choices.push([p.split("/").pop(), req.postDataJSON()]); return json(p.includes("record") ? 1 : null); }
      if (p.endsWith("/rpc/store_by_key")) return json([{ id: STORE, name: "Oak & Sons", domain: "shop.example", platform, stale: false, has_credits: true, video: platform !== "shopify", learning: platform !== "magento" }]);
      if (p.endsWith("/rpc/store_products")) { const words = req.postDataJSON()._words; return json(PRODUCTS.filter((x) => words.includes(x.metadata.kind))); }
      if (p.endsWith("/rpc/join_store")) return json(STORE);
      if (p.endsWith("/rpc/get_user_role")) return json("user");
      if (p.endsWith("/auth/v1/verify")) return json(session);
      if (p.endsWith("/auth/v1/user")) return json(user);
      if (p.includes("/functions/v1/")) return json({ error: "test" }, 500);
      return json((req.headers().accept || "").includes("pgrst.object") ? null : []);
    }
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${host}/plan`);
  const frame = page.frameLocator("iframe");
  return { ctx, page, frame, log, cart, errors, choices, inside: () => page.frames().find((f) => f.url().startsWith(APP)) };
}
const shot = (page, name) => (shots ? page.screenshot({ path: path.join(shots, `${name}.png`) }) : null);

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
for (const platform of Object.keys(SCRIPT).filter((x) => !only || x === only)) {
  console.log(platform);
  const t = await shop(platform);
  try {
    // a guest starts at the first question, under the shop's name, without signing in
    await t.frame.getByText("Oak & Sons").first().waitFor({ timeout: 30000 });
    await t.page.waitForTimeout(500);
    ok(/journey\/1\/why/.test(t.inside().url()), "a guest starts at the first question");
    ok(!(await t.frame.getByText("Log in").count()) && !(await t.frame.getByText("I run a").count()), "no main-site sign-in or shop links");
    await shot(t.page, `${platform}-1-start`);
    // a room planned as a guest: the walls ask for an email
    await t.inside().evaluate(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`hm_journey_v1:${STORE}`, { ...seed, walls: {}, wallFlow: true, projectId: undefined, roomId: undefined }]);
    await t.inside().goto(`${APP}/journey/5/walls`).catch(() => {});
    await t.frame.getByLabel("Email").waitFor({ timeout: 20000 });
    ok(!t.log.some((l) => l.includes("/functions/v1/")), "no AI is used before the email");
    await shot(t.page, `${platform}-2-email`);
    await t.frame.getByLabel("Email").fill("shopper@example.test");
    await t.frame.getByRole("button", { name: "Send me a code" }).click();
    await t.frame.getByLabel("Code from the email").fill("123456");
    await t.frame.getByRole("button", { name: "Continue", exact: true }).click();
    await t.frame.getByText("Your room, wall by wall").waitFor({ timeout: 20000 });
    ok(t.log.some((l) => l.includes("rpc/join_store")), "the sign-in is tied to the shop");
    for (let i = 0; i < 20 && !t.log.some((l) => l === "POST /rest/v1/store_journeys"); i++) await t.page.waitForTimeout(100);
    ok(t.log.some((l) => l === "POST /rest/v1/store_journeys"), "the guest's room is saved at once");
    ok(!t.log.some((l) => /POST .*\/(projects|journey_states|step_progress)$/.test(l)), "nothing is written to the main site's projects");
    await t.page.waitForFunction(() => true);
    await t.frame.getByText(/oslo sofa/i).first().waitFor({ timeout: 20000 });
    ok(true, "the shop's sofa is on the wall by itself");
    // the shop's video switch: off for Shopify in this test, on for the others
    ok((await t.frame.getByRole("button", { name: "3D walk", exact: true }).count()) === (platform === "shopify" ? 0 : 1), "the video walk shows only where the shop allows it");
    ok(!(await t.frame.getByText(/whole-room picture|old way, test|new layers \(test\)/).count()), "no test or whole-room pictures that use up credits");
    await shot(t.page, `${platform}-3-walls`);
    // choices are recorded only where the shop takes part and the shopper says yes: yes for Shopify, no for WooCommerce,
    // not answered for Shopware, and Magento's shop doesn't take part
    const yes = t.frame.getByRole("button", { name: "Yes, share", exact: true });
    ok((await yes.count()) === (platform === "magento" ? 0 : 1), "asked about sharing choices only where the shop takes part");
    ok(!t.choices.length, "nothing is recorded before an answer");
    if (platform === "shopify") {
      await yes.click();
      await t.frame.getByText("You share your furniture choices").waitFor({ timeout: 5000 });
      await shot(t.page, `${platform}-3b-sharing`);
    }
    if (platform === "woocommerce") {
      await t.frame.getByRole("button", { name: "No, thanks" }).click();
      await t.frame.getByText("not shared").waitFor({ timeout: 5000 });
    }
    await t.inside().goto(`${APP}/journey/6/buy`).catch(() => {});
    await t.frame.getByRole("button", { name: "Add all to cart" }).waitFor({ timeout: 20000 });
    ok((await t.frame.getByText("Not sold in this shop").count()) > 0, "pieces the shop doesn't sell are marked");
    await shot(t.page, `${platform}-4-buy`);
    await t.frame.getByRole("button", { name: "Add all to cart" }).click();
    await t.frame.getByRole("button", { name: /go to cart/i }).waitFor({ timeout: 20000 });
    ok(t.cart.some((i) => i.id === "41" && i.q === 1) && t.cart.every((i) => ["41", "42", "43"].includes(i.id)), `the shop's cart got its own products: ${JSON.stringify(t.cart)}`);
    await t.page.waitForTimeout(300);
    const events = t.choices.flatMap(([, b]) => b._events.map((e) => e.event));
    if (platform === "shopify") {
      ok(["suggested", "missing", "cart"].every((e) => events.includes(e)), `after a yes: ${[...new Set(events)].join(", ")} recorded`);
      ok(!/shopper@|oslo|oak/i.test(JSON.stringify(t.choices)), "without email, shop or product names");
      await t.inside().goto(`${APP}/journey/5/walls`).catch(() => {});
      await t.frame.getByRole("button", { name: "Stop and delete them" }).click({ timeout: 20000 });
      await t.frame.getByText("not shared").waitFor({ timeout: 5000 });
      ok(t.choices.at(-1)[0] === "forget_store_choices" && t.choices.at(-1)[1]._room === t.choices[0][1]._room, "taking it back deletes under the same code");
      await t.inside().goto(`${APP}/journey/6/buy`).catch(() => {});
      await t.frame.getByRole("button", { name: "Add all to cart" }).click({ timeout: 20000 });
      await t.frame.getByRole("button", { name: /go to cart/i }).waitFor({ timeout: 20000 });
    } else ok(!t.choices.length, "nothing is recorded without a yes");
    await t.frame.getByRole("button", { name: /go to cart/i }).click();
    await t.page.waitForURL(`${SHOP}/cart`, { timeout: 10000 });
    ok(true, "and opens");
    if (process.env.LOG) console.log(t.log.join("\n"));
    ok(!t.errors.length, `no script errors${t.errors.length ? `: ${t.errors.join(" | ").slice(0, 300)}` : ""}`);
  } catch (e) {
    ok(false, `stopped: ${e.message.split("\n")[0]} at ${t.inside()?.url()}`);
    await shot(t.page, `${platform}-failed`);
  }
  await t.ctx.close();
}
console.log("another site");
const thief = await shop("shopify", { host: "https://other.example" });
await thief.frame.getByText("Open it in the shop").waitFor({ timeout: 20000 }).then(() => ok(true, "a copied key doesn't work on another site"), () => ok(false, "a copied key works on another site"));
await browser.close();
process.exit(failed ? 1 : 0);
