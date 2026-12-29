/**
 * "Export video": the 3D walk's clips (one per turn between walls) joined into one video file the person keeps.
 * Joined in the browser, no AI and no upload: each clip is played once onto a canvas that is recorded
 * (MediaRecorder), so it takes as long as the walk itself (about 8 s a clip). MP4 where the browser records it
 * (Chrome, Edge, Safari), else WebM.
 */

/** The best type this browser can record, and the file extension that goes with it. */
export function recordingType(isSupported: (t: string) => boolean = (t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)): { mime: string; ext: "mp4" | "webm" } | null {
  for (const mime of ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) if (isSupported(mime)) return { mime, ext: mime.startsWith("video/mp4") ? "mp4" : "webm" };
  return null;
}

/** A file name for the walk: "living-room-3d-walk.mp4". */
export const walkFileName = (room: string, ext: string) => `${room.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "room"}-3d-walk.${ext}`;

function loadClip(url: string): Promise<HTMLVideoElement> {
  return new Promise((done, fail) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.oncanplaythrough = () => done(v);
    v.onerror = () => fail(new Error("A clip of the walk could not be loaded."));
    v.src = url;
    v.load();
  });
}

/** The clips, one after the other, as one video. `onProgress(seconds done, seconds in all)`. */
export async function joinClips(clips: string[], onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  const type = recordingType();
  if (!type) throw new Error("This browser can't record video. Try Chrome, Edge or Safari.");
  const videos: HTMLVideoElement[] = [];
  for (const c of clips) videos.push(await loadClip(c));
  const total = videos.reduce((t, v) => t + (Number.isFinite(v.duration) ? v.duration : 8), 0);
  const canvas = document.createElement("canvas");
  canvas.width = videos[0].videoWidth || 1280;
  canvas.height = videos[0].videoHeight || 720;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("This browser can't make the video.");
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type.mime, videoBitsPerSecond: 8_000_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const stopped = new Promise<void>((done) => (rec.onstop = () => done()));
  rec.start(1000);
  let before = 0;
  try {
    for (const v of videos) {
      await new Promise<void>((done, fail) => {
        let raf = 0;
        const draw = () => {
          g.drawImage(v, 0, 0, canvas.width, canvas.height);
          onProgress?.(Math.min(total, before + v.currentTime), total);
          raf = requestAnimationFrame(draw);
        };
        v.onended = () => {
          cancelAnimationFrame(raf);
          g.drawImage(v, 0, 0, canvas.width, canvas.height);
          done();
        };
        v.onerror = () => {
          cancelAnimationFrame(raf);
          fail(new Error("A clip of the walk stopped playing."));
        };
        v.currentTime = 0;
        v.play().then(draw, () => fail(new Error("A clip of the walk could not be played.")));
      });
      before += Number.isFinite(v.duration) ? v.duration : 8;
    }
  } finally {
    rec.stop();
    await stopped;
  }
  return { blob: new Blob(parts, { type: type.mime.split(";")[0] }), ext: type.ext };
}

/** Saves a file on the person's device. */
export function saveFile(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
