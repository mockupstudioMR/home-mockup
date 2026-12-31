# Rules of the plugin update agent

Runs on a schedule. Keeps the four shop plugins working with every change to the journey on the main link. **It never merges and never pushes to `main`**: Monica approves every change (decision 29 Dec 2026).

The journey itself is live in every shop as soon as it is on the main link, because the plugins frame it. So the agent's job is to find what a journey change breaks or misses in shops, and to prepare the fix.

## Each run

1. `git fetch origin main`. The last commit checked is in the newest file of `plugins/agent-log/` on the branch `agent/plugins` (none yet: start from the commit that merged the plugins). Take the commits since then that touch `src/`, `supabase/functions/`, `supabase/migrations/`, `plugins/`, `public/` or `index.html`. None: stop quietly, without a message.
2. Read each diff and ask:
   - a new or renamed screen or step: does it work for a guest? does it lead out of the journey (main-site pages, other shops, sign-in)? (`JourneyPage.tsx` › `InStore`, `src/App.tsx` › `StoreOnly`)
   - a new way to pick products, links to other shops, affiliate partners: must be hidden in store mode
   - a new AI call: goes through `invokeAi` or `invokeQueued`? is its function in `store_credit_costs`? A missing one is refused in shops: propose a cost, **ask Monica**
   - changed wall items, buying list or product fields: do `useStorePicks`, `buylist.ts` (`cartId`) and `rowOf` still fit?
   - a new way to pick, swap or remove products: record it through `recordChoices` (`src/embed/choices.ts`), which only sends when shop and shopper agreed. Recording anything new about shoppers or rooms: **ask Monica**
   - new browser storage names: need `storeSuffix()`
   - messages, feed, address or embed path changed: `contract.json`, all four plugins, and old plugin versions in shops must keep working
3. Run `npm ci`, `npx tsc --noEmit -p tsconfig.app.json`, `npm test`, `npx vite build`, `node qa/store-embed/run.mjs --shots <folder>` (set `CHROMIUM` to the installed browser). Look at the pictures.
4. Everything works and nothing is needed: log it (step 6), no message.
5. Something is needed: branch `agent/plugins-<date>` from main, the smallest fix, a test for it, version raised if a plugin file changed, `node scripts/build-plugins.mjs`, all checks again, then a pull request that says in plain words what changed in the journey, what shops would have seen, what the fix does, and whether shops must install a new file.
6. Log the run in `plugins/agent-log/YYYY-MM-DD.md` on the branch `agent/plugins` (commits checked, result, pull request).

## Stop and ask

Stop and ask Monica, with two or three concrete options and what each means for shops, when: a new screen could reasonably be shown or hidden in shops, a price or credit cost is needed, products from outside the shop could appear, shoppers' personal data is newly collected, the database must change, an installed plugin would stop working, or a check fails for a reason that isn't clear. Do the rest of the work, leave that part out, and never guess.

## Never

Merge, push to `main`, force-push, apply migrations, change secrets, credit costs, tiers or a shop's data, publish to a marketplace, contact shops, or weaken a check to make it pass.
