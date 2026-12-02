/**
 * A fresh start for this browser: opening the app with `?fresh` in the address clears everything the app keeps
 * in this browser for this address (the saved journey and its project/room, the sign-in, the offline copy of the
 * app and its caches), then reloads without `?fresh`. After signing in again, everything comes from the database.
 *
 * Each address (Lovable, GitHub Pages, a custom domain) keeps its own browser copy, so an address not visited
 * for a while can show an old journey: this is the way out. Nothing in the database is touched; a guest's
 * journey (never signed in) lives only in the browser and is gone after it.
 */
const PARAM = "fresh";

/** Starts the reset when the address asks for it; true means the page is about to reload (don't start the app). */
export function startFresh(): boolean {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(PARAM)) return false;
  url.searchParams.delete(PARAM);
  const done = () => window.location.replace(url.toString());
  try { localStorage.clear(); } catch { /* private mode */ }
  try { sessionStorage.clear(); } catch { /* private mode */ }
  const jobs: Promise<unknown>[] = [];
  if ("serviceWorker" in navigator) jobs.push(navigator.serviceWorker.getRegistrations().then((regs) => Promise.all(regs.map((r) => r.unregister()))));
  if ("caches" in window) jobs.push(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  // never hang on a browser that doesn't answer: reload after 3 s at the latest
  Promise.race([Promise.allSettled(jobs), new Promise((r) => setTimeout(r, 3000))]).then(done, done);
  return true;
}
