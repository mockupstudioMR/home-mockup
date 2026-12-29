/**
 * The buying list as a PDF (step 6 · Make it happen): every item with its picture, quantity, size (and whether the
 * person confirmed it), wall, where it comes from and its status. The final summary's project file uses it too,
 * with the steps' summary on top.
 */
import type { jsPDF as JsPDF } from "jspdf";
import type { BuyRow } from "./buylist";

/** A picture ready for the PDF: a JPEG data URL and its size in pixels. */
export type PdfImage = { data: string; width: number; height: number };
export type ImageLoader = (url: string) => Promise<PdfImage | null>;

/** Loads a picture (any format the browser reads, WebP included) as a JPEG on white, at most `max` px a side. */
export const loadForPdf: ImageLoader = (url, max = 240) =>
  new Promise((done) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d");
        if (!g) return done(null);
        g.fillStyle = "#fff";
        g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        done({ data: c.toDataURL("image/jpeg", 0.85), width: w, height: h });
      } catch {
        done(null); // a picture from a host that doesn't allow reading it back
      }
    };
    img.onerror = () => done(null);
    img.src = url;
  });

const hexRgb = (hex?: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return [158, 142, 122];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Helvetica in a PDF has no ✓, curly quotes or emoji: the few characters it lacks are written plainly. */
const plain = (t: string) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/✓/g, "").replace(/[^\u0020-\u00ff–—…•€]/g, "");

export type BuyingPdf = {
  title: string;
  /** Under the title: project, date. */
  subtitle?: string;
  /** Lines before the list (the final summary's step lines). */
  intro?: string[];
  rows: BuyRow[];
  /** Still to settle, listed after the list. */
  tbc?: string[];
};

const ACCENT: [number, number, number] = [94, 66, 104];
const OK: [number, number, number] = [62, 107, 85];
const TODO: [number, number, number] = [160, 98, 30];

/** Builds the PDF (A4). Pictures that can't be loaded show the item's colour swatch instead. */
export async function makeBuyingPdf(p: BuyingPdf, load: ImageLoader = loadForPdf): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 44, BOTTOM = H - 48;
  const images = new Map<string, PdfImage | null>();
  await Promise.all(Array.from(new Set(p.rows.map((r) => r.image).filter((u): u is string => !!u))).map(async (u) => images.set(u, await load(u).catch(() => null))));

  let y = M;
  const font = (size: number, bold = false, colour: [number, number, number] = [40, 30, 45]) => doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(...colour);
  const text = (t: string, x: number, width: number, size: number, bold = false, colour?: [number, number, number]) => {
    font(size, bold, colour);
    const lines = doc.splitTextToSize(plain(t), width) as string[];
    lines.forEach((l, i) => doc.text(l, x, y + size + i * (size + 3)));
    return lines.length * (size + 3);
  };
  const room = (h: number) => {
    if (y + h > BOTTOM) {
      doc.addPage();
      y = M;
      return true;
    }
    return false;
  };

  y += text(p.title, M, W - 2 * M, 22, true, ACCENT) + 4;
  if (p.subtitle) y += text(p.subtitle, M, W - 2 * M, 10, false, [110, 100, 115]) + 6;
  const confirmed = p.rows.filter((r) => r.confirmed).length;
  y += text(`${p.rows.length} items · ${confirmed} of ${p.rows.length} sizes confirmed`, M, W - 2 * M, 11, true, confirmed === p.rows.length ? OK : TODO) + 10;
  for (const l of p.intro ?? []) {
    room(16);
    y += text(l, M, W - 2 * M, 10) + 2;
  }
  if (p.intro?.length) y += 10;

  // the list: picture | item | qty | size | wall | from
  const IMG = 54, cols = { img: M, name: M + IMG + 12, qty: 290, size: 328, wall: 440, from: 490 };
  const header = () => {
    font(8.5, true, [120, 110, 125]);
    doc.text("ITEM", cols.name, y + 9);
    doc.text("QTY", cols.qty, y + 9);
    doc.text("SIZE (CM, W × D × H)", cols.size, y + 9);
    doc.text("WALL", cols.wall, y + 9);
    doc.text("FROM", cols.from, y + 9);
    y += 16;
    doc.setDrawColor(220, 214, 224).line(M, y, W - M, y);
    y += 8;
  };
  for (const [tab, title] of [["furniture", "Furniture & decor"], ["finishes", "Finishes, lighting & electrical"]] as const) {
    const rows = p.rows.filter((r) => r.tab === tab);
    if (!rows.length) continue;
    room(40 + IMG);
    y += text(title, M, W - 2 * M, 14, true, ACCENT) + 6;
    header();
    for (const r of rows) {
      if (room(IMG + 12)) header();
      const top = y, img = r.image ? images.get(r.image) : null;
      if (img) {
        const k = Math.min(IMG / img.width, IMG / img.height), w = img.width * k, h = img.height * k;
        doc.addImage(img.data, "JPEG", cols.img + (IMG - w) / 2, top + (IMG - h) / 2, w, h);
      } else {
        doc.setFillColor(...hexRgb(r.colour)).roundedRect(cols.img, top, IMG, IMG, 6, 6, "F");
      }
      y = top;
      const nameH = text(r.name, cols.name, cols.qty - cols.name - 8, 10.5, true);
      y = top + nameH;
      if (r.status) text(r.status, cols.name, cols.qty - cols.name - 8, 8.5, false, [120, 110, 125]);
      y = top;
      text(r.qty, cols.qty, cols.size - cols.qty - 6, 9.5);
      y = top;
      const sizeH = text(r.size, cols.size, cols.wall - cols.size - 8, 9.5);
      y = top + sizeH + 1;
      text(r.confirmed ? "Confirmed" : "To confirm", cols.size, cols.wall - cols.size - 8, 8, true, r.confirmed ? OK : TODO);
      y = top;
      text(r.wall, cols.wall, cols.from - cols.wall - 6, 9.5);
      y = top;
      text(r.action, cols.from, W - M - cols.from, 9.5);
      y = top + IMG + 6;
      doc.setDrawColor(236, 232, 238).line(cols.name, y, W - M, y);
      y += 6;
    }
    y += 12;
  }

  if (p.tbc?.length) {
    room(40);
    y += text("Still TBC", M, W - 2 * M, 14, true, ACCENT) + 4;
    for (const t of p.tbc) {
      room(14);
      y += text(`• ${t}`, M, W - 2 * M, 10);
    }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    font(8, false, [150, 140, 155]);
    doc.text(`${plain(p.title)} · page ${i} of ${pages}`, M, H - 24);
  }
  return doc;
}

/** A file name from a title: lower case, words joined by "-". */
export const pdfName = (title: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "buying-list"}.pdf`;
