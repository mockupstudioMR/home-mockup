/** Asks the shopper once whether their furniture choices may be recorded, and lets them take it back in the same place. */
import { useState } from "react";
import { useWalls, WALLS } from "@/journey/screens/Step8";
import { useJourney } from "@/journey/state";
import { shareChoices, shopLearns, stopSharing, useAnswer } from "./choices";

export function LearnAsk() {
  const { s } = useJourney();
  const { walls } = useWalls();
  const said = useAnswer();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const no = async () => {
    setBusy(true);
    setError("");
    try { await stopSharing(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const sharing = !!said && said !== "no";
  // someone who said yes can always take it back, also after the shop has stopped taking part
  if (!shopLearns() && !sharing) return null;
  if (said === "no") return <p className="small">Your furniture choices are not shared. <button type="button" className="link-btn" onClick={() => shareChoices(s, WALLS.flatMap((w) => walls[w].items))}>Share them</button></p>;
  if (sharing) return (
    <p className="small">You share your furniture choices with MockUp Studio, without your name or email.{" "}
      <button type="button" className="link-btn" disabled={busy} onClick={() => void no()}>Stop and delete them</button>
      {error && <span role="alert"> {error}</span>}
    </p>
  );
  return (
    <section className="panel lav" style={{ marginBottom: 20 }} aria-label="Help improve the suggestions">
      <h2 className="h3">Help us suggest better furniture?</h2>
      <p className="small">MockUp Studio, which runs this planner, would like to record which pieces you are shown, choose, remove and put in the cart, with your room's type, rough size and style. We use this to train our furniture suggestions, also for other shops. Your name, email and photos are not recorded with it. It is deleted after two years, or as soon as you press "Stop and delete them" on this page in this browser. The planner works the same either way.</p>
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button type="button" className="btn soft auto" onClick={() => shareChoices(s, WALLS.flatMap((w) => walls[w].items))}>Yes, share</button>
        <button type="button" className="btn soft auto" onClick={() => void no()}>No, thanks</button>
      </div>
    </section>
  );
}
