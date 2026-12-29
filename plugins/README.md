# Shop plugins

"I'm designing my home" inside a furniture shop's own site, with only that shop's products, ending in that shop's cart.

| Shop system | Source | Installable file |
|---|---|---|
| Shopify | `shopify/` (theme app extension) | deployed with Shopify CLI |
| WooCommerce | `woocommerce/mockup-studio/` | `public/plugins/mockup-studio-woocommerce.zip` |
| Shopware 6.6 / 6.7 | `shopware/MockUpStudioPlanner/` | `public/plugins/mockup-studio-shopware.zip` |
| Magento 2.4 | `magento/MockUpStudio/Planner/` | `public/plugins/mockup-studio-magento.zip` |

## How it works

- **The journey is not copied.** Each plugin shows the live app (`contract.json` → `appUrl`) in a frame at `/embed/<key>`. A change to the journey reaches every shop when it reaches the live site. A plugin only needs a new version when something in `contract.json` changes.
- **Store mode** is `src/embed/`: guests plan freely, anything using AI (and the walls) asks for an email and a code, the shop's best matching products are picked for every piece, and pieces the shop doesn't sell are marked and never reach the cart.
- **Products** come from the shop's own public catalogue: Shopify's `/products.json`, or the feed the other three plugins answer with (`mockup-feed/1`). `store-sync` reads it without AI. The key must be found on the shop itself before the shop goes live, so nobody can connect a shop that isn't theirs.
- **Credits**: a shopper's sign-in is tied to the shop, and `requireUser` takes the shop's credits before any AI function works. What each function costs is in `store_credit_costs`; a function not listed there is refused in shops. One shopper can use at most `shopper_daily_credits` (35) in 24 hours. What a call really used is logged as `[ai-usage]` in the function's log.
- **What it costs**: reading a photo or plan, making a layout 2; a room preview or a change to it 5; a photoreal wall 3; a product's wall picture 7; the video walk 210. Walls built from layers cost nothing. Based on at most about 1.5 cents of AI cost a credit (29 Dec 2026).
- **Once per shopper** (`store_once`): one photoreal picture per wall and room, and one video walk where the shop switched it on (it doesn't count towards the 35). A picture that fails, or a video of which no clip could be made, is paid back.
- **Packages** (`store_credit_tiers`, euros plus VAT): 300 credits free once per shop address; Monthly 49.00 with 1,500 a month and Pro 499.00 with 15,000 a month (unused ones expire); extra 600 for 19.99 or 1,200 for 39.99 (never expire, used after the monthly ones). An admin books each payment, also each month of a subscription, in Admin › Shop plugins.
- **Learning from choices** (`src/embed/choices.ts`, `store_choices`): off by default. Recorded only when an admin offers the terms (Admin › Shop plugins), the shop's owner agrees in their dashboard, and the shopper presses "Yes, share". Fixed words, a size band and product numbers under a random code; no name, email, photo or free text. Either can take it back, which deletes the records; so does uninstalling. Not recorded: purchases (the plugin can't see orders) and looks swapped inside a wall picture.
- **Approval**: a product's own picture shows on walls once the shop owner made and approved it in their dashboard. Until then a similar library piece shows.

## Change something

Edit `shared/mockup-embed.js`, `shared/carts/<system>.js` or a plugin's own files, raise `version` in `contract.json`, then:

    node scripts/build-plugins.mjs
    npx vitest run src/test/storePlugins.test.ts
    npx vite build && node qa/store-embed/run.mjs

Never edit a plugin's `mockup-embed.js`: it is built.

## Before the first shop

1. Apply `supabase/migrations/20261229140000_store_plugins.sql` and deploy **all** edge functions (they share `_shared/auth.ts`).
2. Supabase › Authentication › Email templates: the "Magic link" and "Confirm signup" emails must contain `{{ .Token }}` (the code). Set up your own email sender (SMTP): the built-in one only sends a few emails an hour.

3. To record choices: apply `supabase/migrations/20261229190000_store_choices.sql`, have the terms and the shopper's question checked by a lawyer, add the final terms as a new row in `store_learning_terms`, then offer them under Admin › Shop plugins. Records over two years old are deleted when new ones arrive: add a daily job for it before the first shop agrees.

## Shopify

    cd plugins/shopify && npm install && npx shopify app config link && npx shopify app deploy

Set the secret `SHOPIFY_API_SECRET` for the function `shopify-webhooks`. Pilot shops install through custom distribution.

## Not done yet, needed for the marketplaces

- **Shopify App Store**: an app page inside Shopify's admin and credit sales through Shopify's billing. Apps charging outside it aren't accepted.
- **WordPress.org, Shopware Store, Adobe Marketplace**: accounts, listings, screenshots, privacy policy and support address, and each marketplace's own review.
- Shopware and Magento were checked against the source code of 6.7.1 and 2.4.8, but not yet installed in a running shop.
