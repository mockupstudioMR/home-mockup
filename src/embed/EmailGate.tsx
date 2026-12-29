/** Store mode's one sign-in: an email, then the code sent to it. Shown only when something needs it (shopper.ts). */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmCode, onAsk, sendCode } from "./shopper";
import { storeInfo } from "./store";

export default function EmailGate() {
  const [why, setWhy] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const answer = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    onAsk((reason) => new Promise<boolean>((resolve) => {
      answer.current = resolve;
      setSent(false); setCode(""); setError("");
      setWhy(reason);
    }));
    return () => onAsk(null);
  }, []);

  const close = (ok: boolean) => {
    setWhy(null);
    answer.current?.(ok);
    answer.current = null;
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!sent) {
        await sendCode(email.trim());
        setSent(true);
      } else {
        await confirmCode(email.trim(), code.trim());
        close(true);
      }
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={why !== null} onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="max-w-md">
        <DialogTitle>{sent ? "Enter your code" : "Save your room"}</DialogTitle>
        <DialogDescription>{sent ? "We sent a code to your email. It can take a minute to arrive." : why}</DialogDescription>
        <form onSubmit={submit} className="grid gap-3">
          {sent ? (
            <Input key="code" aria-label="Code from the email" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,10}" required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          ) : (
            <Input key="email" aria-label="Email" type="email" autoComplete="email" placeholder="you@example.com" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy}>{busy ? "One moment…" : sent ? "Continue" : "Send me a code"}</Button>
          {sent && <button type="button" className="text-sm underline" onClick={() => { setSent(false); setCode(""); setError(""); }}>Use another email</button>}
          <p className="text-xs text-muted-foreground">Your room is saved with MockUp Studio, which runs this planner for {storeInfo()?.name}.</p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
