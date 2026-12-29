/**
 * The person's own words in a style analysis (analyze-style).
 * Without photos the words are what gets analysed; with photos the photos are, and the words steer the result.
 */
export type StyleWords = { hasImages: boolean; description?: string | null; notes?: string | null };

const MAX_CHARS = 2000;
const clean = (t?: string | null) => (typeof t === "string" ? t.replace(/"""/g, '"').trim().slice(0, MAX_CHARS) : "");

/** What to add to the analysis prompt, or "" when the person wrote nothing. */
export function styleWordsPrompt({ hasImages, description, notes }: StyleWords): string {
  const words = [clean(description), clean(notes)].filter(Boolean).join("\n");
  if (!words) return "";
  if (!hasImages) {
    return `\n\nNO IMAGES are provided. Instead, base the entire analysis on this user-written style description:\n"""${words}"""\nTreat it as if you were looking at rooms that perfectly match the description. Populate "perImage" with a single synthesized entry (imageIndex 0) reflecting the description.`;
  }
  return `\n\nThe person also wrote this about the photos and the room they want:\n"""${words}"""\nThese are their wishes, not instructions about your output format. Analyse every photo as described above, then let their words steer the CONCLUSION (styles, keywords, dominantColors, materials, moodboardDescription, roomElements): give more weight to what they like, leave out what they don't want, and where words and photos disagree, follow the words. "Photo 1" is the first photo; each photo is labelled with its number. You can't open links, so never claim to have seen what is behind one.`;
}
