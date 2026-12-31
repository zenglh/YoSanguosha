"""Original hand-built skiff, lone veteran and river grasses for the ink proof."""
from __future__ import annotations
import math
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter
from artlib import Painting, hexrgb, mix, smoothstep, catmull, resample

TAU = math.tau

# ---------------------------------------------------------------- boat form
F_RAIL = [(783, 828), (808, 812), (840, 801), (880, 796), (930, 797), (990, 801), (1050, 798), (1110, 798),
          (1170, 800), (1230, 806), (1290, 819), (1345, 834), (1386, 844), (1406, 850)]
N_RAIL = [(1406, 850), (1398, 867), (1380, 885), (1348, 899), (1305, 909), (1255, 912), (1200, 908), (1140, 898),
          (1075, 888), (1010, 877), (950, 866), (895, 852), (845, 839), (807, 832), (783, 828)]
HULL_BOT = [(1406, 850), (1412, 856), (1409, 874), (1390, 897), (1357, 917), (1311, 932), (1260, 939), (1208, 938),
            (1150, 931), (1090, 921), (1028, 906), (968, 891), (915, 875), (868, 858), (827, 843), (800, 834), (783, 828)]


def boat_paths():
    far = catmull(F_RAIL, samples=16)
    near = catmull(N_RAIL, samples=16)
    bot = catmull(HULL_BOT, samples=16)
    return far, near, bot


def boat_shadow(p):
    # diffuse blue-grey pool below the hull, shaped by water
    sh = np.zeros((p.H, p.W), np.float32)
    rng = np.random.default_rng(811)
    for i in range(26):
        cx = 1140 + rng.normal(0, 82)
        cy = 923 + rng.normal(0, 11)
        rx = rng.uniform(40, 150)
        ry = rng.uniform(4, 12)
        sh += p.ell(cx, cy, rx, ry, blur=rng.uniform(2.0, 5.0)) * rng.uniform(0.15, 0.55)
    # reflection: soft tapering strokes under the hull, broken by ripples
    for i in range(24):
        x = rng.uniform(840, 1395)
        y = rng.uniform(902, 974)
        h = rng.uniform(10, 46) * (0.5 + 0.5 * abs(x - 1110) / 300)
        rx = rng.uniform(1.5, 8)
        sh += p.ell(x, y + h * 0.4, rx, h * 0.55, blur=1.7) * rng.uniform(0.08, 0.32)
    n = p.fbm("bshadow", 21, 812, 3, 0.55, sx=2.0, sy=0.7)
    sh = np.clip(sh * (0.72 + 0.5 * n), 0, 1.3)
    p.wash(sh, "#345b68", 0.42, mottling=0.35, seed=813, grain=0.15)


def draw_boat_base(p):
    far, near, bot = boat_paths()
    inter_poly = np.vstack([far, near[1:]])
    hull_poly = np.vstack([far, bot[1:]])
    m_hull = p.poly(hull_poly, blur=0.25)
    m_inter = p.poly(inter_poly, blur=0.3)

    rng = np.random.default_rng(820)
    # outer hull side: warm umber with indigo damp pooling toward keel
    p.wash(m_hull, "#796a5c", 0.94, mottling=0.38, mottle_freq=9, seed=821, grain=0.34, edge=0.22, edge_blur=1.2)
    low = m_hull * smoothstep(865, 935, p.Y + p.fbm("hullgrad", 6, 822, 3) * 9)
    p.wash(low, "#364e5c", 0.58, mottling=0.35, mottle_freq=8, seed=823, grain=0.28)
    # interior: weathered, sun-bleached cedar boards
    tex = 1 + 0.10 * p.fbm("decktex", 9, 824, 4, 0.55)
    p.blend(m_inter, np.clip(hexrgb("#cdb18c") * tex[..., None], 0, 1), 0.965, "normal")
    p.wash(m_inter * smoothstep(1185, 1390, p.X), "#586a6b", 0.40, mottling=0.4, mottle_freq=7, seed=825, grain=0.26)
    p.wash(m_inter * smoothstep(852, 914, p.Y), "#5f5b55", 0.26, mottling=0.35, mottle_freq=10, seed=826, grain=0.24)
    warm = m_inter * np.exp(-((p.X - 905) / 190) ** 2) * smoothstep(790, 840, p.Y)
    p.blend(gaussian_filter(warm, 1.4 * p.ss), "#edc99c", 0.25, "normal")

    # hand-coloured tonal bands that follow the inside of the hull
    far_u = resample(far, 1.0)
    near_u = resample(near[::-1], 1.0)  # both bow -> stern

    def between(t, upto=1.0):
        ff = np.stack([np.interp(np.linspace(0, 1, 161), np.linspace(0, 1, len(far_u)), far_u[:, k]) for k in (0, 1)], axis=1)
        nn = np.stack([np.interp(np.linspace(0, 1, 161), np.linspace(0, 1, len(near_u)), near_u[:, k]) for k in (0, 1)], axis=1)
        return ff * (1 - t) + nn * t

    # three long board seams in the bilge
    for i, t in enumerate([0.30, 0.52, 0.74, 0.90]):
        ctrl = between(t)
        pts = catmull(ctrl, samples=12)
        # slight hand wobble
        pts[:, 1] += 0.55 * np.sin(np.linspace(0, 9 + i, len(pts)) + i) + rng.normal(0, 0.2, len(pts))
        p.stroke(pts, [0.4, 1.0, 0.8, 1.05, 0.7, 0.3], "#4c463d", 0.46, rough=0.4, seed=830 + i, dry=0.15)
    # light caught on the upper edge of each board
    for i, t in enumerate([0.24, 0.43, 0.64]):
        ctrl = between(t) + np.array([0, 1.5])
        pts = catmull(ctrl, samples=10)
        p.stroke(pts, [0.3, 0.95, 0.8, 0.3], "#f2d4ae", 0.22, mode="normal", rough=0.2, seed=835 + i)

    # cross ribs / thwarts: thin, slightly bowed, widening as they near the viewer
    thw = [(1258, 0.10, 0.935), (1108, 0.12, 0.90), (982, 0.12, 0.86), (885, 0.14, 0.82)]
    for i, (xc, w, span_end) in enumerate(thw):
        # find the point at the line x=xc from far to near
        f = np.interp(xc, catmull(F_RAIL, samples=12)[:, 0][::-1], catmull(F_RAIL, samples=12)[:, 1][::-1]) if False else None
        # use interpolation in x along rails
        fa = catmull(F_RAIL, samples=12); na = catmull(N_RAIL, samples=12)[::-1]
        yf = np.interp(xc, fa[:, 0], fa[:, 1]); yn = np.interp(xc, na[:, 0], na[:, 1])
        a = np.array([xc - 6, yf + 3]); b = np.array([xc + 7, yn - 2]); mid = (a + b) / 2 + np.array([5, 0])
        pts = catmull([a, mid, b], samples=14)
        # dark underside then lighter top
        p.stroke(pts + np.array([0, 2.4]), [1.2, 3.4, 3.8, 3.0, 1.4], "#443f36", 0.58, mode="multiply", blur=0.3, seed=840 + i)
        p.stroke(pts, [1.3, 4.8, 5.2, 4.3, 1.4], "#c9a77e", 0.78, mode="normal", rough=0.35, seed=845 + i)
        p.stroke(pts + np.array([0, -1.6]), [0.4, 1.0, 1.1, 0.7, 0.3], "#f1d5b0", 0.46, mode="normal", seed=846 + i)

    # wood grain on the bright forward deck: broken, tapering dry-brush hairlines
    for i in range(30):
        # pick a longitudinal curve at fractional rail offset, then a short segment
        t = rng.uniform(0.12, 0.88)
        x_start = rng.uniform(812, 1000)
        x_end = min(1300, x_start + rng.uniform(25, 130))
        ctrl = between(t)
        # resample by monotone x (rails bend a little at the ends; stay away from tips)
        fa = catmull(F_RAIL, samples=12); na = catmull(N_RAIL, samples=12)[::-1]
        xs = np.linspace(max(805, x_start), min(1370, x_end), 10)
        y1 = np.interp(xs, fa[:, 0], fa[:, 1]); y2 = np.interp(xs, na[:, 0], na[:, 1])
        ys = y1 * (1 - t) + y2 * t + rng.normal(0, 0.4, len(xs)) + 1.2 * np.sin(xs / rng.uniform(20, 60) + i)
        pts = np.stack([xs, ys], axis=1)
        col = "#5c4d3e" if i % 3 else "#efe0c4"
        mode = "multiply" if i % 3 else "normal"
        p.stroke(pts, [0.22, rng.uniform(0.45, 1.05), rng.uniform(0.3, 0.8), 0.2], col,
                 0.2 + 0.25 * rng.random(), mode=mode, dry=rng.uniform(0.1, 0.45), seed=860 + i, resample_step=2.0)

    # outer hull: curled grain follows the sheer of the boat
    for i in range(19):
        t = rng.uniform(0.08, 0.94)
        xs = np.sort(np.array([rng.uniform(818, 1020), rng.uniform(1080, 1388)]))
        xs = np.linspace(xs[0], xs[1], 16)
        # bottom line interpolated in x
        ba = bot
        # rail near isn't x-monotonic at tip: sort by x
        na = near
        # sample near & bottom by nearest along x using interpolation of sorted points
        ordern = np.argsort(na[:, 0]); orderb = np.argsort(ba[:, 0])
        yn = np.interp(xs, na[ordern, 0], na[ordern, 1]); yb = np.interp(xs, ba[orderb, 0], ba[orderb, 1])
        ys = yn * (1 - t) + yb * t + rng.normal(0, 0.3, len(xs))
        pts = np.stack([xs, ys], axis=1)
        if i % 4 == 0:
            p.stroke(pts, [0.2, rng.uniform(0.5, 1.25), 0.3], "#d5c1a1", 0.18 + 0.14 * rng.random(), mode="normal", dry=rng.uniform(0.2, 0.5), seed=880 + i, resample_step=1.8)
        else:
            p.stroke(pts, [0.2, rng.uniform(0.5, 1.45), 0.3], "#253e4d", 0.24 + 0.3 * rng.random(), dry=rng.uniform(0.15, 0.5), seed=885 + i, resample_step=1.8)

    # outlines: variable brush pressure, deep blue-black ink with brown underglow
    # far gunwale
    p.stroke(far, [0.85, 1.25, 1.6, 1.45, 1.7, 1.55, 1.3, 1.15, 1.2, 1.45, 1.75, 2.2, 2.3, 2.4], "#263c48", 0.82, rough=0.35, grain=0.25, seed=890)
    # light edge on the inner side of the far rail (rim of the boat catching sky)
    p.stroke(far + np.array([0, 1.35]), [0.4, 0.65, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.6, 0.8, 1.0, 0.7, 0.4], "#e9d3b1", 0.42, mode="normal", dry=0.1, seed=891)
    # near gunwale (heavier because closer)
    p.stroke(near, [2.5, 2.6, 2.2, 1.9, 1.8, 1.55, 1.45, 1.45, 1.35, 1.3, 1.15, 1.05, 0.85, 0.75, 0.65], "#223742", 0.9, rough=0.3, grain=0.2, dry=0.08, seed=892)
    # a fine warm reflection line on the wet upper face of near rail
    p.stroke(near + np.array([0, -1.9]), [0.35, 1.1, 1.4, 1.2, 1.0, 0.8, 0.7, 0.55, 0.4, 0.35, 0.3, 0.28, 0.24, 0.2, 0.15], "#d9bf98", 0.36, mode="normal", dry=0.15, seed=893)
    # outer keel contour
    p.stroke(bot, [2.2, 2.6, 2.2, 1.95, 1.75, 1.6, 1.5, 1.45, 1.35, 1.3, 1.2, 1.05, 0.9, 0.8, 0.6, 0.5, 0.4], "#1f3440", 0.84, rough=0.32, grain=0.22, seed=894)

    # scuppers / water-worn nicks along the hull
    for i in range(9):
        x = rng.uniform(900, 1310)
        ordern = np.argsort(near[:, 0]); orderb = np.argsort(bot[:, 0])
        yn = np.interp(x, near[ordern, 0], near[ordern, 1]); yb = np.interp(x, bot[orderb, 0], bot[orderb, 1])
        if yb - yn < 8:
            continue
        y = rng.uniform(yn + 4, yb - 3)
        ln = rng.uniform(4, 16)
        p.stroke([(x, y), (x + ln * 0.5, y + rng.normal(0, 0.7)), (x + ln, y + rng.normal(0, 0.5))], [0.3, 1.25, 0.2], "#1e303a", rng.uniform(0.3, 0.55), seed=900 + i)

    # bow rope coil: a few looping hemp strands resting on the boards
    cx, cy = 890, 828
    for i, (rx, ry) in enumerate([(19, 5.4), (17.8, 4.9), (16.2, 4.5), (15.0, 4.1), (13.6, 3.5), (11.5, 2.8)]):
        pts = p.circle_pts(cx + i * 0.5 - 3, cy - i * 0.8, rx, ry, n=30, rot=-0.10, wobble=0.06, seed=905 + i, start=0.25 + i * 0.23, end=TAU - 0.55 + i * 0.2)
        p.stroke(pts, [0.4, 2.0, 2.5, 2.0, 0.4], "#7b654d", 0.72, rough=0.2, seed=910 + i, smooth=0)
        p.stroke(np.asarray(pts) + np.array([0, -0.8]), [0.2, 0.65, 0.8, 0.55, 0.2], "#e0c396", 0.5, mode="normal", seed=920 + i)
    # rope tail trailing along the plank
    p.stroke([(874, 829), (858, 832), (844, 834), (834, 831)], [1.7, 1.5, 1.1, 0.4], "#77614a", 0.68, seed=930, smooth=10)
