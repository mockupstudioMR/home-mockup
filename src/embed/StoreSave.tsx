/** Store mode's top-right corner: keep the room (asks for the email once), instead of the main site's account links. */
import { ensureShopper, useShopper } from "./shopper";

export function StoreSave() {
  const shopper = useShopper();
  if (shopper === null) return null;
  return shopper ? <span className="link-btn">Saved</span> : (
    <button type="button" className="link-btn" onClick={() => void ensureShopper("We'll keep your room, so you can come back to it on any device.")}>Save my room</button>
  );
}
