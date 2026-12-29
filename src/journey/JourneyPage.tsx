/** /journey/* — the "Designing my home" journey, one design board per screen. */
import { useEffect, type ComponentType, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { JourneyProvider, resumePath, useJourney } from "./state";
import { inStore } from "@/embed/store";
import { ensureShopper, useShopper } from "@/embed/shopper";
import { useStorePicks } from "@/embed/useStorePicks";
import { screenFor, type ScreenId } from "./routes";
import { SCREEN_COMPONENTS } from "./screens";

function Inner() {
  const params = useParams();
  const location = useLocation();
  const { user, loading } = useAuth();
  const found = screenFor(params["*"] ?? "");
  useEffect(() => {
    document.title = "Home Mockup — Designing my home";
  }, []);

  if (!found) return <Navigate to="/journey" replace />;
  if (inStore()) return <InStore found={found} />;
  if (found.id !== "Main") {
    if (loading)
      return (
        <div className="flex min-h-screen items-center justify-center bg-background">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      );
    if (!user) return <Navigate to="/auth" state={{ from: location }} replace />;
  }
  const Comp = SCREEN_COMPONENTS[found.id] as ComponentType<{ param?: string }> | undefined;
  if (!Comp) return <NotBuilt id={found.id} />;
  return <Comp param={found.param} />;
}

/** In a shop: no "Who are you?" and no choice of shops, guests go as far as the walls, and the shop's products are picked. */
function InStore({ found }: { found: { id: ScreenId; param?: string } }) {
  const shopper = useShopper();
  const { s } = useJourney();
  const Comp = SCREEN_COMPONENTS[found.id] as ComponentType<{ param?: string }> | undefined;
  if (found.id === "Main") return <Navigate to={s.done.length ? resumePath(s) : "/journey/1/why"} replace />;
  if (found.id === "S5-Shops") return <Navigate to="/journey/5/walls" replace />;
  // the walls' pictures are kept online and read from the signed-in piece library
  if (/^S[5-9]-/.test(found.id) && shopper === null) return null;
  if (/^S[5-9]-/.test(found.id) && !shopper) return <SaveFirst />;
  if (!Comp) return <NotBuilt id={found.id} />;
  return /^S[5-9]-/.test(found.id) ? <WithPicks><Comp param={found.param} /></WithPicks> : <Comp param={found.param} />;
}
function WithPicks({ children }: { children: ReactNode }) {
  const ready = useStorePicks();
  return ready ? <>{children}</> : (
    <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-label="Finding your furniture in the shop">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}
function SaveFirst() {
  const why = "Your layout is ready. Tell us where to save it to see it with real furniture.";
  useEffect(() => { void ensureShopper(why); }, []);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p>{why}</p>
      <button type="button" className="underline" onClick={() => void ensureShopper(why)}>Add my email</button>
      <Link className="text-sm text-muted-foreground" to="/journey/4/layouts">Back to my layout</Link>
    </main>
  );
}

function NotBuilt({ id }: { id: ScreenId }) {
  return <div style={{ padding: 40, fontFamily: "system-ui" }}>Screen {id} is not built yet.</div>;
}

export default function JourneyPage() {
  return (
    <JourneyProvider>
      <Inner />
    </JourneyProvider>
  );
}
