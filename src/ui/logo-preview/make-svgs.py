"""Builds public/logo.svg and public/favicon.svg from the rendered mark and the app's fonts."""
import io, json, re, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import uharfbuzz as hb

root, marks_json = sys.argv[1], sys.argv[2]
nm = root + "/node_modules/"
marks = json.load(open(marks_json))

def load(path, wght=None):
    f = TTFont(path)
    if wght is not None:
        f = instancer.instantiateVariableFont(f, {"wght": wght})
    f.flavor = None
    buf = io.BytesIO(); f.save(buf)
    return f, buf.getvalue()

def outline(font, data, text, size, x0, y0):
    """Shapes text with harfbuzz and returns (path d, advance width) at size px, baseline at (x0, y0)."""
    face = hb.Face(data); hbf = hb.Font(face)
    upm = font["head"].unitsPerEm
    buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties()
    hb.shape(hbf, buf, {"kern": True, "liga": True})
    gs = font.getGlyphSet(); order = font.getGlyphOrder()
    k = size / upm
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.3f}")
    x = 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = order[info.codepoint]
        t = TransformPen(pen, (k, 0, 0, -k, x0 + (x + pos.x_offset) * k, y0 - pos.y_offset * k))
        gs[name].draw(t)
        x += pos.x_advance
    return relative(pen.getCommands()), x * k

def num(v):
    t = f"{v:.1f}"
    if t.endswith(".0"): t = t[:-2]
    if t.startswith("0."): t = t[1:]
    elif t.startswith("-0."): t = "-" + t[2:]
    return "0" if t in ("-0", "") else t

def relative(d):
    """Rewrites an absolute path (M L H V Q C Z) with relative, rounded coordinates: much shorter."""
    toks = re.findall(r"[MLHVQCZ]|-?\d*\.?\d+(?:e-?\d+)?", d)
    out, i, cx, cy, sx, sy, cmd = [], 0, 0.0, 0.0, 0.0, 0.0, None
    def take(n):
        nonlocal i
        vals = [float(t) for t in toks[i:i + n]]; i += n
        return vals
    def join(vals):
        body = ""
        for v in vals:
            sv = num(v)
            body += sv if (not body or sv.startswith("-")) else " " + sv
        return body
    while i < len(toks):
        t = toks[i]
        if t in "MLHVQCZ":
            cmd = t; i += 1
            if t == "Z":
                out.append("z"); cx, cy = sx, sy
                continue
        if cmd == "H":
            (x,) = take(1); ex = round(x - cx, 1); out.append("h" + num(ex)); cx += ex; continue
        if cmd == "V":
            (y,) = take(1); ey = round(y - cy, 1); out.append("v" + num(ey)); cy += ey; continue
        n = {"M": 1, "L": 1, "Q": 2, "C": 3}[cmd]
        v = take(2 * n)
        ps = [(v[j], v[j + 1]) for j in range(0, len(v), 2)]
        # round the end point first so errors don't build up along the contour
        ex, ey = round(ps[-1][0] - cx, 1), round(ps[-1][1] - cy, 1)
        rel = [c for x, y in ps[:-1] for c in (x - cx, y - cy)] + [ex, ey]
        out.append(cmd.lower() + join(rel))
        cx, cy = cx + ex, cy + ey
        if cmd == "M": sx, sy = cx, cy
    return "".join(out)

def metrics(font):
    h = font["hhea"]; upm = font["head"].unitsPerEm
    return h.ascent / upm, -h.descent / upm

def baseline(font, fs, top):
    a, d = metrics(font)
    return top + (fs - (a + d) * fs) / 2 + a * fs   # CSS line-height: 1, half-leading

cap, capd = load(nm + "@fontsource/caprasimo/files/caprasimo-latin-400-normal.woff2")
cav, cavd = load(nm + "@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2", wght=600)

def inner(svg):
    return re.sub(r"^<svg[^>]*>|</svg>$", "", svg)

def strip(svg):
    return re.sub(r' class="[^"]*"', "", svg)

# ---- logo.svg: the mark, then the name and the tagline, as in <Logo tagline tone="paper"> ----
S = 100.0
gap, name_fs, tag_fs = 0.24 * S, 0.6 * S, 0.4 * S
block = name_fs + 0.03 * S + tag_fs
top = (S - block) / 2
tx = S + gap
name_d, name_w = outline(cap, capd, "Handsel", name_fs, tx, baseline(cap, name_fs, top))
tag_top = top + name_fs + 0.03 * S
tag_x = tx + 0.12 * S
tag_d, tag_w = outline(cav, cavd, "a little something", tag_fs, tag_x, baseline(cav, tag_fs, tag_top))
W = round(max(tx + name_w, tag_x + tag_w) + 4)
mark = strip(inner(marks["big"]))
logo = (
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {round(S)}" width="{W * 4}" height="{round(S) * 4}" role="img" aria-labelledby="t">'
    f'<title id="t">Handsel: a little something</title>'
    f'<svg width="{S:g}" height="{S:g}" viewBox="4 6 56 56">{mark}</svg>'
    f'<path fill="#082724" d="{name_d}"/>'
    f'<path fill="#c5283d" transform="rotate(-2.5 {tag_x:.1f} {tag_top + tag_fs / 2:.1f})" d="{tag_d}"/>'
    "</svg>\n"
)
open(root + "/public/logo.svg", "w", newline="\n").write(logo)

# ---- favicon.svg: the small mark (no tails, tag or shadow), with the loops' insides kept ----
small = strip(inner(marks["small"]))
loop_in = ('<path d="M30.2 24.7c-4.5-5.8-11.4-9.6-13.5-7.4-1.8 2 4 6.7 13.5 7.4zM33.8 24.7c4.5-5.8 11.4-9.6 '
           '13.5-7.4 1.8 2-4 6.7-13.5 7.4z" fill="#a3640f"/>')
small = small.replace('<rect ', loop_in + '<rect ', 1)
small = re.sub(r"></(path|rect|ellipse|circle)>", "/>", small)
fav = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 9.5 48 48">{small}</svg>\n'
open(root + "/public/favicon.svg", "w", newline="\n").write(fav)
print("logo.svg", len(logo), "bytes, favicon.svg", len(fav), "bytes, width", W)
