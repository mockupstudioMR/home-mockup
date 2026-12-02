import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { invokeAi } from "@/lib/invokeAi";

type Photo = { id: string; name: string; original: string; result?: string; status: "waiting" | "working" | "done" | "failed"; error?: string };

const MAX = 10;
const ROOMS = ["", "living room", "bedroom", "kitchen", "dining room", "bathroom", "home office", "hallway", "exterior"];

/** Shrinks a photo to at most 1600 px on its long side, as JPEG, so uploads stay small. */
const toDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.9));
    };
    img.onerror = () => reject(new Error("unreadable"));
    img.src = URL.createObjectURL(file);
  });

export default function ListingPhotos() {
  const navigate = useNavigate();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [room, setRoom] = useState("");
  const [busy, setBusy] = useState(false);
  const patch = (id: string, p: Partial<Photo>) => setPhotos((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const add = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX - photos.length;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, room);
    const added: Photo[] = [];
    for (const f of list) {
      try { added.push({ id: crypto.randomUUID(), name: f.name, original: await toDataUrl(f), status: "waiting" }); } catch { /* skip unreadable file */ }
    }
    setPhotos((all) => [...all, ...added]);
  };

  const clean = async (p: Photo) => {
    patch(p.id, { status: "working", error: undefined });
    const { data, error } = await invokeAi<{ image: string }>("enhance-listing-photo", { body: { image: p.original, room: room || undefined } });
    if (error || !data?.image) patch(p.id, { status: "failed", error: error?.message ?? "Something went wrong." });
    else patch(p.id, { status: "done", result: data.image });
  };

  // one photo at a time; a failed photo is never resent on its own
  const cleanAll = async () => {
    setBusy(true);
    for (const p of photos.filter((x) => x.status === "waiting")) await clean(p);
    setBusy(false);
  };

  const waiting = photos.filter((p) => p.status === "waiting").length;

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center gap-3 border-b px-6 py-4">
        <button type="button" onClick={() => navigate("/")} aria-label="HomeMockUp home"><Logo size={34} /></button>
        <span className="font-semibold">Listing photos</span>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-3xl font-semibold">Make listing photos look like showroom shots</h1>
        <p className="mt-2 text-muted-foreground">
          Upload up to {MAX} photos. We even out the light, correct the colours and tidy away clutter, keeping the room exactly as it is.
        </p>

        <div className="mt-6 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-sm">
            Add photos
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy || photos.length >= MAX}
              onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Room type (optional)
            <select className="rounded border px-2 py-1" value={room} onChange={(e) => setRoom(e.target.value)}>
              {ROOMS.map((r) => <option key={r} value={r}>{r || "Mixed / not sure"}</option>)}
            </select>
          </label>
          <Button onClick={cleanAll} disabled={busy || waiting === 0}>
            {busy ? "Cleaning up…" : `Clean up ${waiting || ""} photo${waiting === 1 ? "" : "s"}`}
          </Button>
        </div>

        <ul className="mt-8 grid gap-6">
          {photos.map((p) => (
            <li key={p.id} className="rounded-lg border p-4">
              <div className="mb-3 flex items-center justify-between gap-2 text-sm">
                <span className="truncate font-medium">{p.name}</span>
                <span className="flex items-center gap-2">
                  {p.status === "done" && (
                    <a className="underline" href={p.result} download={`showroom-${p.name.replace(/\.\w+$/, "")}.jpg`}>Download</a>
                  )}
                  {p.status === "failed" && <Button size="sm" variant="outline" disabled={busy} onClick={() => clean(p)}>Try again</Button>}
                  {!busy && p.status !== "working" && (
                    <button type="button" className="text-muted-foreground underline" onClick={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}>Remove</button>
                  )}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <figure>
                  <img src={p.original} alt={`Original ${p.name}`} className="w-full rounded" />
                  <figcaption className="mt-1 text-xs text-muted-foreground">Before</figcaption>
                </figure>
                <figure className="flex flex-col">
                  {p.result
                    ? <img src={p.result} alt={`Cleaned up ${p.name}`} className="w-full rounded" />
                    : <div className="flex flex-1 items-center justify-center rounded bg-muted p-6 text-center text-sm text-muted-foreground">
                        {p.status === "working" ? "Cleaning up… this takes about a minute." : p.status === "failed" ? p.error : "Waiting"}
                      </div>}
                  <figcaption className="mt-1 text-xs text-muted-foreground">After</figcaption>
                </figure>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
