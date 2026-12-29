/**
 * Which video model makes the 3D walk's clips (make-room-tour). Google retires video model ids without notice
 * (veo-3.1-generate-preview was shut down on the Gemini API on 22 Oct 2026, and the walk failed with "not found"),
 * so the function asks the API which models this key can use (ListModels) and takes the best one there:
 *   1. Veo 3.1 or newer, through predictLongRunning (first frame + last frame, the walk's own flow);
 *   2. Gemini Omni Flash (Veo's replacement on the Gemini API: the Interactions API, both frames as images);
 *   3. an older Veo (3.0), deprecated but still answering.
 * The secret TOUR_VIDEO_MODEL, when set and listed, goes first. Pure functions, so they are tested in vitest.
 */

export type ListedModel = { name: string; supportedGenerationMethods?: string[] };
export type VideoModel = { id: string; api: "veo" | "omni" };

/** "models/veo-3.1-generate-001" → "veo-3.1-generate-001". */
export const bare = (name: string) => name.replace(/^models\//, "");

const veoVersion = (id: string) => Number(/^veo-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0);
const omniVersion = (id: string) => Number(/omni-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0);
/** Lower is better: full before fast before lite, a released id before a preview. */
const tier = (id: string) => (/lite/.test(id) ? 2 : /fast/.test(id) ? 1 : 0) * 2 + (/preview|exp/.test(id) ? 1 : 0);

/** The video models to try, best first, from what ListModels gave (and the secret's choice, if listed). */
export function pickVideoModels(listed: ListedModel[], wanted?: string): VideoModel[] {
  const ids = listed.map((m) => ({ id: bare(m.name), methods: m.supportedGenerationMethods ?? [] }));
  const veo = ids
    .filter((m) => /^veo-/.test(m.id) && m.methods.includes("predictLongRunning"))
    .sort((a, b) => veoVersion(b.id) - veoVersion(a.id) || tier(a.id) - tier(b.id))
    .map((m): VideoModel => ({ id: m.id, api: "veo" }));
  const omni = ids
    .filter((m) => /omni/.test(m.id) && !/image|audio|tts|live/.test(m.id))
    .sort((a, b) => omniVersion(b.id) - omniVersion(a.id) || tier(a.id) - tier(b.id))
    .map((m): VideoModel => ({ id: m.id, api: "omni" }));
  const out = [...veo.filter((m) => veoVersion(m.id) >= 3.1), ...omni, ...veo.filter((m) => veoVersion(m.id) < 3.1)];
  const first = wanted ? out.find((m) => m.id === bare(wanted)) : undefined;
  return first ? [first, ...out.filter((m) => m !== first)] : out;
}

/** An answer that says the model isn't there (retired, not for this key or this method): try the next one. */
export const modelGone = (status: number, message = "") =>
  status === 404 || (status === 400 && /not (found|supported)|unknown model|is not available|does not support|unsupported/i.test(message));

/** The video in an Interactions answer, wherever it sits: a Google-hosted uri, or base64 bytes. */
export function omniVideo(answer: unknown): { uri?: string; data?: string; mimeType?: string } | null {
  const seen = new Set<unknown>();
  const walk = (v: unknown): { uri?: string; data?: string; mimeType?: string } | null => {
    if (!v || typeof v !== "object" || seen.has(v)) return null;
    seen.add(v);
    const o = v as Record<string, unknown>;
    if (o.type === "video" && (typeof o.uri === "string" || typeof o.data === "string"))
      return { uri: o.uri as string | undefined, data: o.data as string | undefined, mimeType: (o.mime_type ?? o.mimeType) as string | undefined };
    for (const x of Array.isArray(v) ? v : Object.values(o)) {
      const r = walk(x);
      if (r) return r;
    }
    return null;
  };
  return walk(answer);
}

/** The file id in a Google-hosted file uri (".../v1beta/files/abc123" or "files/abc123"). */
export const fileIdOf = (uri: string) => /files\/([\w-]+)/.exec(uri)?.[1] ?? null;
