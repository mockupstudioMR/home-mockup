"""Lays out quality/algorithm/out/ (from steps.demo.ts) as one labelled sheet: the layer algorithm step by step."""
import json, sys
from PIL import Image, ImageDraw, ImageFont

OUT = "quality/algorithm/out"
dest = sys.argv[1] if len(sys.argv) > 1 else "quality/algorithm/steps.png"
font = lambda n: ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", n)
B, T, S = font(30), font(22), font(17)
im = lambda tag, k: Image.open(f"{OUT}/{tag}-{k}.png").convert("RGB")
facts = {t: json.load(open(f"{OUT}/{t}-facts.json")) for t in ("window", "evening")}
W, H = im("window", "1-room").size

def facts_panel():
    """Step 3: the assembled wall with each layer's outline box and what it saves."""
    p = im("window", "4-assembled").copy()
    d = ImageDraw.Draw(p)
    for i, l in enumerate(facts["window"]["layers"]):
        x, y, w, h = l["place"]["outline"]
        box = [x * W / 100, y * H / 100, (x + w) * W / 100, (y + h) * H / 100]
        d.rectangle(box, outline=(255, 255, 255), width=2)
        s = l["sizeCm"]
        txt = f'{l["name"]}\n{s["w"]}×{s["d"]}×{s["h"]} cm · {l["depth"]["fromWallCm"]} cm out · order {l["depth"]["zOrder"]}\n{l["material"].get("fabric", "")} {l["material"]["colour"]}'
        ty = 8 + i * 58
        d.rectangle([8, ty, 330, ty + 54], fill=(255, 255, 255))
        d.multiline_text((12, ty + 2), txt, fill=(30, 30, 30), font=font(13), spacing=2)
        d.line([330, ty + 27, box[0] + (box[2] - box[0]) / 2, box[1]], fill=(255, 255, 255), width=1)
    return p

def materials():
    """Step 2: the pieces on white, cropped round them."""
    p = im("window", "2-materials")
    from PIL import ImageChops
    bb = ImageChops.difference(p, Image.new("RGB", p.size, "white")).getbbox()
    c = p.crop((max(0, bb[0] - 20), max(0, bb[1] - 20), min(W, bb[2] + 20), min(H, bb[3] + 20)))
    k = min(W / c.width, H / c.height)
    c = c.resize((int(c.width * k), int(c.height * k)))
    out = Image.new("RGB", (W, H), "white"); out.paste(c, ((W - c.width) // 2, (H - c.height) // 2))
    return out

rows = [
    ("Step 1 · Create the room: camera, perspective, dimensions, light (configurable)", [(im("window", "1-room"), "From the window (default)"), (im("evening", "1-room"), "Evening sun (chosen on the walls screen)")]),
    ("Step 2 · Each piece's material: library piece, upholstery in your colours", [(materials(), "Library pieces as the AI makes them (studio light, rough edge), dyed in the palette")]),
    ("Step 3 · Intelligent layers: each saves its size, depth, shape, material", [(facts_panel(), "Saved with the layer in the wall's manifest")]),
    ("Step 4 · Assemble: size, perspective, scale, layer order", [(im("window", "4-assembled"), "Back to front, each kept off the pieces in front")]),
    ("Step 5 · Generate shadows", [(im("window", "5-shadows"), "Contact shadow (+ the 3D room's own shadows in the app)")]),
    ("Step 6 · Harmonise light: every piece lit by the room's one light", [(im("window", "6-light"), "Daylight from the window"), (im("evening", "6-light"), "Evening sun: warmer, dimmer, from its side")]),
]
pad, cols = 16, 2
sheet = Image.new("RGB", (pad + cols * (W + pad), 80 + sum(H + 90 for _ in rows) + 120), "white")
d = ImageDraw.Draw(sheet)
d.text((pad, 20), "The layer algorithm, step by step · reference room, wall A", fill=(20, 20, 20), font=B)
y = 80
for title, panels in rows:
    d.text((pad, y), title, fill=(20, 20, 20), font=T)
    for i, (p, cap) in enumerate(panels):
        x = pad + i * (W + pad)
        sheet.paste(p, (x, y + 34)); d.text((x, y + 38 + H), cap, fill=(90, 90, 90), font=S)
    y += H + 90
d.text((pad, y), "Step 7 · AI finish, on click only ('Make it photoreal', uses AI credits): not run here.", fill=(20, 20, 20), font=T)
d.text((pad, y + 32), f'It is told the room\'s light: "{facts["window"]["aiFinishIsTold"]}" (default) / "{facts["evening"]["aiFinishIsTold"]}" (evening).', fill=(90, 90, 90), font=S)
sheet.save(dest)
print(dest, sheet.size)
