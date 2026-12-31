"""Setup hero illustration: 江天暮雪? -> 《大江东去 · 孤舟向晚》.
Original procedural ink-and-wash painting for the round-3 proof.
"""
from __future__ import annotations
import math
import sys
import time
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter
from artlib import Painting, hexrgb, mix, smoothstep, catmull, resample, OUT
import boat_scene as bs
import figure_scene as fs
import reeds_scene as rs

TAU = math.tau
W, H = 1600, 1000
HORIZON = 566.0
SUN = (1012.0, 523.0, 77.0)  # cx, cy, r
T0 = time.time()


def log(msg):
    print(f"[{time.time()-T0:6.1f}s] {msg}", flush=True)


def gauss(p, cx, cy, sx, sy):
    return np.exp(-(((p.X - cx) / sx) ** 2 + ((p.Y - cy) / sy) ** 2) * 0.5)


def paper_base(p):
    # luminous warm xuan paper: slightly cooler/creamier towards the water line
    top = hexrgb("#f6efdf")
    mid = hexrgb("#f0eadc")
    bot = hexrgb("#ece9dd")
    t = (p.Y / H)[..., None]
    col = np.where(t < 0.58, top + (mid - top) * (t / 0.58), mid + (bot - mid) * ((t - 0.58) / 0.42))
    # soft warm bloom around rising/setting sun
    glow = gauss(p, SUN[0], SUN[1] + 8, 430, 235)
    warm = hexrgb("#f5d9b9")
    col = col * (1 - 0.33 * glow[..., None]) + warm * (0.33 * glow[..., None])
    # uneven paper sizing
    n = p.fbm("paper_tone", 1.6, 41, 3, 0.55) * 0.012
    p.rgb = np.clip(col + n[..., None], 0, 1).astype(np.float32)


def sky(p):
    # big atmospheric wet wash, warm grey/blue-grey
    n = p.fbm("skycloud", 1.5, 51, 5, 0.55, sx=0.55, sy=2.4)
    n2 = p.fbm("skycloud2", 2.8, 52, 4, 0.5, sx=0.5, sy=1.9)
    band = smoothstep(110, 360, p.Y) * (1 - smoothstep(525, 590, p.Y))
    cloud = smoothstep(-0.25, 1.25, n * 1.05 + n2 * 0.36)
    mask = cloud * band * (0.45 + 0.55 * smoothstep(180, 520, p.X))
    # warp for brushy wet edges
    mask = p.warp(mask, p.fbm("warp1", 2.5, 53, 3) * 11, p.fbm("warp2", 2.5, 54, 3) * 8)
    p.wash(gaussian_filter(mask, 3.0 * p.ss), "#9fb6bd", 0.40, mottling=0.45, mottle_freq=3.2, seed=7, grain=0.2)
    # warmer dove-grey veil
    band2 = smoothstep(210, 420, p.Y) * (1 - smoothstep(490, 580, p.Y))
    m2 = smoothstep(-0.15, 1.25, n2 + n * 0.3) * band2
    m2 = p.warp(m2, p.fbm("warp3", 2.1, 55, 3) * 9, p.fbm("warp4", 2.1, 56, 3) * 5)
    p.wash(gaussian_filter(m2, 3.5 * p.ss), "#b9b3ac", 0.24, mottling=0.4, mottle_freq=3.8, seed=8)
    # lights near sun: apricot strands
    warm = gauss(p, SUN[0], SUN[1] - 10, 210, 135)
    wisp = smoothstep(0.0, 1.3, n2 * 0.7 + n * 0.45) * warm
    p.blend(gaussian_filter(wisp, 4 * p.ss), "#f4c09e", 0.23, "normal")
    # top paper stays nearly clean, breathing room
    topclean = 1 - smoothstep(45, 240, p.Y)
    p.rgb = p.rgb * (1 - 0.2 * topclean[..., None]) + (hexrgb("#f5eedf") * np.ones_like(p.rgb)) * (0.2 * topclean[..., None])


def sun(p):
    cx, cy, r = SUN
    # translucent outer atmosphere
    glow = gauss(p, cx, cy + 4, r * 2.5, r * 1.7)
    p.blend(glow, "#f6bf98", 0.24, "normal")
    glow2 = gauss(p, cx, cy + 8, r * 1.38, r * 1.1)
    p.blend(glow2, "#f59a6c", 0.28, "normal")
    # slightly irregular disc, wet edge
    dx = p.X - cx
    dy = p.Y - cy
    ang = np.arctan2(dy, dx)
    wob = 1 + 0.012 * np.sin(3 * ang + 0.6) + 0.006 * np.sin(7 * ang + 1.4) + 0.004 * np.sin(13 * ang)
    rr = np.sqrt(dx * dx + dy * dy) / (r * wob)
    disc = 1 - smoothstep(0.965, 1.018, rr)
    disc = p.warp(disc, p.fbm("sunwob", 8, 61, 2) * 0.9, p.fbm("sunwob2", 8, 62, 2) * 0.9)
    # vertical pigment gradient: vermilion crown melting into apricot base
    ty = np.clip((dy / r + 1) * 0.5, 0, 1)[..., None]
    ctop = hexrgb("#df4b2b")
    cmid = hexrgb("#ec693f")
    cbot = hexrgb("#f39569")
    col = np.where(ty < 0.55, ctop + (cmid - ctop) * (ty / 0.55), cmid + (cbot - cmid) * ((ty - 0.55) / 0.45))
    # watercolour pooling: blotchy inner density, lighter toward lower rim
    mot = p.fbm("sunmot", 2.6, 63, 3, 0.5)
    a = disc * np.clip(0.965 + 0.028 * mot, 0.90, 1.0)
    # horizontal veils across lower third, like cloud drifting through
    bands = 0.5 + 0.5 * np.sin(p.Y * 0.83 + p.fbm("sunband", 4, 64, 2) * 2.0)
    veil = gaussian_filter(bands, 0.9 * p.ss) * smoothstep(cy - r * 0.05, cy + r * 0.44, p.Y)
    a = a * (1 - 0.31 * veil)
    # dilute warm wash: very slight pooling rather than digital speckle
    col = col * (1 + 0.018 * p.fbm("sungrain", 18, 65, 3))[..., None]
    p.blend(a, col, 0.95, "normal")
    # rim bleed
    rim = np.exp(-((rr - 1.0) / 0.055) ** 2) * 0.11
    p.blend(rim, "#e9754c", 0.75, "normal")


def ridge_curve(p, controls, x0=620, x1=1600, n=260):
    pts = np.asarray(catmull(controls, samples=12), np.float32)
    xs = pts[:, 0]
    ys = pts[:, 1]
    xx = np.linspace(x0, x1, n)
    yy = np.interp(xx, xs, ys)
    return xx, yy


def mountain(p, controls, color, opacity, tau=30.0, seed=1, soft=1.4, tex=0.35, top_edge=0.35, bottom=None, warp=3.0):
    xx, yy = ridge_curve(p, controls)
    ridge = np.interp(p.X[0], xx, yy).astype(np.float32)[None, :]
    # low-freq wobble makes ink bleed rather than vector silhouette
    wob = p.fbm("mwob", 5.5, seed, 3) * warp
    d = p.Y - ridge - wob
    edge = smoothstep(-soft, soft + 2.0, d)
    # depth fade into mist; vary tau horizontally
    taumod = tau * (0.8 + 0.35 * np.tanh(p.fbm("mtau", 3.2, seed + 4, 3)))
    depth = np.exp(-np.clip(d, 0, None) / taumod)
    # cloud-like interior variation
    texn = p.fbm("mtex", 7.0, seed + 3, 4, 0.55)
    dens = edge * depth * (1 + tex * texn * 1.3)
    # darker wet front along ridge crest
    crest = np.exp(-((d - 1.2) / 3.6) ** 2) + 0.5 * np.exp(-((d - 7) / 8) ** 2)
    dens = dens + top_edge * edge * crest * (0.55 + 0.45 * np.tanh(p.fbm("mcrest", 13, seed + 6, 3)))
    if bottom is not None:
        dens *= smoothstep(bottom, bottom - 34, p.Y)
    p.wash(np.clip(dens, 0, 1.6), color, opacity, mottling=0.3, mottle_freq=4.5, seed=seed + 11, grain=0.22)


def mountains(p):
    # breath-faint ancestor range on the left, mostly swallowed by blank paper
    mountain(p, [(610, 561), (690, 552), (750, 548), (808, 542), (865, 547), (925, 538), (990, 551), (1060, 556), (1130, 558)],
             "#98afb4", 0.27, tau=21, seed=101, soft=2.4, tex=0.25, top_edge=0.12, warp=2.0)
    # farthest eastern range: soft, low contrast, behind the sun-warmed haze
    mountain(p, [(1060, 563), (1100, 548), (1138, 543), (1175, 518), (1206, 511), (1240, 484), (1275, 476), (1305, 449),
                 (1328, 438), (1350, 411), (1370, 425), (1395, 416), (1425, 447), (1455, 440), (1490, 465), (1520, 459),
                 (1558, 474), (1600, 455), (1640, 447)],
             "#8ea8ae", 0.34, tau=46, seed=111, soft=3.4, tex=0.42, top_edge=0.15, warp=3.8)
    # second shoulder, slightly deeper wash
    mountain(p, [(1170, 568), (1225, 551), (1270, 532), (1310, 523), (1345, 501), (1380, 490), (1410, 468), (1438, 481),
                 (1470, 488), (1500, 475), (1535, 498), (1560, 484), (1600, 493), (1640, 470)],
             "#6f909a", 0.35, tau=39, seed=121, soft=3.0, tex=0.5, top_edge=0.20, warp=3.4)
    # a nearer ink spur descending into the river at the foot of the far bank
    mountain(p, [(1100, 566), (1180, 561), (1235, 555), (1280, 547), (1320, 548), (1372, 537), (1420, 532), (1460, 518),
                 (1495, 524), (1540, 514), (1580, 520), (1620, 510)],
             "#496c7b", 0.36, tau=26, seed=131, soft=2.4, tex=0.55, top_edge=0.22, warp=2.6)
    log("mountains")


def shore(p):
    """Distant bank, gaunt willows, broken standards and watch-smoke."""
    # low shoreline wash blob right of the sun
    rng = np.random.default_rng(431)
    # bank strip between x 1190..1600 around y 558-566
    strip = np.zeros((p.H, p.W), np.float32)
    for i in range(50):
        x = rng.uniform(1120, 1620)
        y = 563 + rng.uniform(-3.5, 3)
        rx = rng.uniform(16, 65)
        ry = rng.uniform(1.8, 6.0)
        strip += p.ell(x, y, rx, ry, blur=1.4) * rng.uniform(0.15, 0.45)
    p.wash(np.clip(strip, 0, 1), "#486470", 0.38, mottling=0.4, seed=41)

    # trees on right bluff: wet dabs of distant foliage, not hard stamps
    trees = [(1248, 542, 15, 12), (1271, 536, 20, 17), (1296, 540, 13, 12), (1360, 525, 16, 15),
             (1383, 520, 22, 19), (1408, 528, 14, 15), (1448, 505, 16, 18), (1470, 499, 19, 20),
             (1496, 506, 13, 15), (1550, 509, 17, 18), (1578, 502, 22, 20), (1521, 516, 11, 11)]
    fol = np.zeros((p.H, p.W), np.float32)
    for i, (x, y, rx, ry) in enumerate(trees):
        for j in range(8):
            ox = rng.normal(0, rx * 0.42)
            oy = rng.normal(0, ry * 0.38)
            rr = rng.uniform(0.35, 0.85) * rx
            fol += p.ell(x + ox, y + oy, rr, rr * rng.uniform(0.55, 0.9), blur=rng.uniform(0.6, 1.5)) * rng.uniform(0.25, 0.7)
    foln = p.fbm("fol", 22, 432, 3, 0.5)
    fol = np.clip(fol * (0.75 + 0.35 * foln), 0, 1)
    fol = p.warp(fol, p.fbm("folfwarp", 10, 433, 2) * 1.4, p.fbm("folfwarp2", 10, 434, 2) * 0.8)
    p.wash(fol, "#3f5a65", 0.34, edge=0.25, grain=0.25, mottling=0.4, seed=17)
    # trunks
    for (x, y, rx, ry) in trees:
        h = ry * 1.25 + 5
        pts = [(x, y + ry * 0.55), (x + rng.uniform(-1, 1), y + ry * 0.15), (x + rng.uniform(-1.5, 1.5), y - ry * 0.3)]
        m = p.ribbon(pts, [1.3, 0.8, 0.35], smooth=12)
        p.blend(m, "#324c58", 0.42, "multiply")

    # watchtower / old gate on the highest shoulder, barely described
    tx, ty = 1418, 503
    tower = np.zeros((p.H, p.W), np.float32)
    # base walls, roof silhouette (tiny, rough)
    pts = [(tx - 17, ty + 24), (tx - 11, ty + 13), (tx - 9, ty - 2), (tx - 14, ty - 5), (tx - 10, ty - 8), (tx, ty - 15),
           (tx + 9, ty - 8), (tx + 14, ty - 6), (tx + 8, ty - 2), (tx + 11, ty + 12), (tx + 18, ty + 24)]
    tower += p.poly(pts, blur=0.5)
    # second roof tier
    pts2 = [(tx - 8, ty - 8), (tx - 5, ty - 15), (tx - 8, ty - 17), (tx + 8, ty - 17), (tx + 5, ty - 15), (tx + 8, ty - 8)]
    tower += p.poly(pts2, blur=0.4)
    # supporting posts under hall
    for dx in (-7, -2, 3, 8):
        tower += p.ribbon([(tx + dx, ty - 3), (tx + dx, ty + 8)], 1.6, blur=0.2) * 0.6
    p.wash(np.clip(tower, 0, 1), "#385564", 0.46, mottling=0.25, seed=61, grain=0.2)
    # warm eye of a far brazier on the ruin
    fire_glow = gauss(p, tx + 2, ty + 3, 6, 4)
    p.blend(fire_glow, "#e17a4d", 0.30, "normal")
    p.blend(p.ell(tx + 2, ty + 3, 1.6, 1.5, blur=0.2), "#e36038", 0.85, "normal")

    # palisade and leaning standards along the bank. thin dry ink lines; irregular lengths.
    # posts
    for i in range(38):
        x = 1190 + i * 8.4 + rng.normal(0, 1.2)
        base_y = 561 + rng.normal(0, 0.8) + (x - 1300) * 0.005
        h = rng.uniform(4.5, 10.5) if i % 7 else rng.uniform(12, 16)
        pts = [(x, base_y), (x + rng.normal(0, 0.5), base_y - h)]
        w = rng.uniform(0.75, 1.4)
        m = p.ribbon(pts, [w, w * 0.55], blur=0.12)
        p.blend(m, "#38525f", rng.uniform(0.28, 0.58), "multiply")
    # horizontal rail hint
    rail_pts = [(1192, 554.5), (1240, 552.8), (1280, 553.2), (1310, 552.0), (1340, 553.1)]
    p.blend(p.ribbon(rail_pts, 0.8, smooth=12), "#38525f", 0.40, "multiply")

    # broken banners / standards: poles lean with wind; cloth is torn, drooping left
    flags = [  # pole base x,y ; pole top x,y ; cloth anchor; size; color
        {"pole": [(1292, 558), (1286, 512), (1277, 492)], "flag": [(1277, 493), (1258, 499), (1240, 501), (1223, 512), (1238, 512), (1249, 524), (1259, 517), (1264, 526), (1274, 511)], "col": "#a65743", "op": 0.50},
        {"pole": [(1312, 558), (1318, 520), (1324, 499)], "flag": [(1324, 500), (1342, 506), (1360, 509), (1373, 519), (1358, 518), (1348, 529), (1338, 521), (1333, 532), (1326, 516)], "col": "#a65743", "op": 0.36},
        {"pole": [(1460, 552), (1453, 521), (1450, 505)], "flag": [(1450, 506), (1432, 509), (1418, 518), (1403, 521), (1416, 527), (1425, 524), (1432, 533), (1440, 521), (1447, 522)], "col": "#7b4b43", "op": 0.37},
        {"pole": [(1528, 549), (1532, 520), (1530, 500)], "flag": [(1530, 501), (1546, 507), (1562, 506), (1580, 516), (1565, 517), (1555, 527), (1545, 517), (1539, 524)], "col": "#8d4d3f", "op": 0.29},
        {"pole": [(1206, 558), (1200, 535), (1197, 522)], "flag": [(1197, 523), (1181, 527), (1169, 535), (1181, 534), (1188, 542), (1194, 533)], "col": "#9a5a49", "op": 0.38},
    ]
    for i, fl in enumerate(flags):
        pole = catmull(fl["pole"], samples=12)
        m = p.ribbon(pole, [1.8, 1.2, 0.7], smooth=0)
        p.blend(m, "#2f4855", 0.66, "multiply")
        cloth = p.poly(fl["flag"], blur=0.35)
        cloth = p.warp(cloth, p.fbm("flagwarp", 15, 440 + i, 2) * 0.6, p.fbm("flagwarpb", 15, 445 + i, 2) * 0.4)
        p.wash(cloth, fl["col"], fl["op"], edge=0.35, grain=0.3, mottling=0.4, seed=70 + i, dry=0.25)

    # faint smoke columns rising from the watch-fires, drifting left into the blank sky
    smoke_cols = [(1418, 496, 150, -210, 0.38, 11, 11, "#8b9ca0"), (1280, 520, 70, -170, 0.26, 13, 14, "#98a4a3"), (1338, 520, 38, -92, 0.16, 15, 15, "#9eaaa8")]
    for i, (sx, sy, dx, dy, op, w0, w1, col) in enumerate(smoke_cols):
        # a series of widening, curling translucent puffs following a rising wind-bent curve
        sm = np.zeros((p.H, p.W), np.float32)
        bn = p.fbm("smokeflow", 4.2, 480 + i, 4, 0.55)
        for k in range(18):
            t = k / 17
            x = sx + dx * (t ** 1.42) + 8 * math.sin(t * 5.5 + i) * t
            y = sy + dy * t
            rx = (w0 + (w1 - w0) * t) * (0.5 + 0.75 * t)
            ry = (w0 * 0.4 + (w1 * 0.58 - w0 * 0.3) * t) * (0.6 + 0.8 * t)
            sm += p.ell(x, y, rx, ry, angle=-15 - 24 * t, blur=3.0 + 3 * t) * (0.26 + 0.25 * t)
        sm = p.warp(sm, bn * 12 * (0.4 + p.Y / H), p.fbm("smokeflow2", 4.2, 485 + i, 4, 0.55) * 8)
        sm = sm * (0.68 + 0.35 * p.fbm("smokedens", 6.5, 490 + i, 4))
        # fade at the very origin so it lifts from behind roofs
        sm *= smoothstep(0, 24, np.sqrt((p.X - sx) ** 2 + (p.Y - sy) ** 2))
        p.blend(np.clip(sm, 0, 1), col, op, "multiply")


def water(p):
    # water body: luminous grey-teal, paler towards the horizon and the left reserve
    hline = HORIZON + 3 * np.sin(p.X / 190.0) + p.fbm("hwave", 3.5, 201, 3) * 2.2
    inwater = smoothstep(-1.3, 3.0, p.Y - hline)
    # vertical density gradient
    g = smoothstep(HORIZON, 900, p.Y)
    # horizontal: darker toward right/bottom; left stays pale for the colophon / controls
    xr = smoothstep(590, 1420, p.X)
    dens = inwater * (0.34 + 0.52 * g + 0.20 * xr * (0.3 + 0.7 * g))
    # large wet-in-wet mottling
    n = p.fbm("waterpool", 3.0, 210, 4, 0.55, sx=1.8, sy=0.8)
    dens = dens * (1 + 0.17 * n)
    # allow brushy horizontal streaks
    streak = p.fbm("waterstreak", 11, 211, 3, 0.55, sx=4.2, sy=1.0)
    dens = dens * (1 + 0.06 * streak)
    base = np.clip(dens, 0, 1.2)
    p.wash(base, "#8bb2b8", 0.76, mottling=0.22, mottle_freq=4.2, seed=202, grain=0.24)
    # deeper teal accents in the lower right troughs
    deep = inwater * smoothstep(670, 970, p.Y) * smoothstep(900, 1560, p.X) * smoothstep(-0.4, 1.2, -n)
    p.wash(gaussian_filter(deep, 4.5 * p.ss), "#5c8e9e", 0.27, mottling=0.3, seed=203, grain=0.2)
    # warm reflected sky along horizon
    hband = np.exp(-((p.Y - (hline + 8)) / 28) ** 2) * inwater
    warmn = 0.55 + 0.45 * smoothstep(-0.8, 0.8, p.fbm("warmwater", 3.4, 214, 3))
    p.blend(gaussian_filter(hband * warmn, 3 * p.ss), "#f4dfc5", 0.28, "normal")
    # reflection lane below the sun
    cx, cy, r = SUN
    dxs = (p.X - cx) / (34 + 0.21 * np.clip(p.Y - HORIZON, 0, 500))
    dyl = smoothstep(HORIZON - 2, HORIZON + 18, p.Y) * np.exp(-np.clip(p.Y - HORIZON, 0, 800) / 180.0)
    lane = np.exp(-dxs ** 2) * dyl
    p.blend(gaussian_filter(lane, 4 * p.ss), "#e88960", 0.27, "normal")
    # broken warm strokes, shaped by ripples
    rng = np.random.default_rng(215)
    refl = np.zeros((p.H, p.W), np.float32)
    for i in range(95):
        t = rng.uniform(0, 1) ** 1.3
        y = HORIZON + 7 + t * 210
        spread = 15 + 62 * t + rng.normal(0, 8)
        x = cx + rng.normal(0, spread * 0.55)
        length = rng.uniform(6, 24) * (0.6 + 1.7 * t)
        thick = rng.uniform(0.9, 2.6) * (0.65 + 1.0 * t)
        pts = [(x - length, y + rng.normal(0, 0.4)), (x - length * 0.25, y + rng.normal(0, 0.35) - 0.6),
               (x + length * 0.35, y + rng.normal(0, 0.4)), (x + length, y + rng.normal(0, 0.5))]
        refl += p.ribbon(pts, [0.2, thick, thick * 0.75, 0.15], blur=0.3) * rng.uniform(0.3, 1.0)
    p.blend(np.clip(refl, 0, 1), "#e9784e", 0.62, "normal")
    log("water base")


def birds(p):
    """A skein of wild geese fading into the upper-right breathing room; dry-brush wings, no outlines."""
    # authored flight: leader at left, trailing diagonals opening to the right
    flock = [(1194, 233, 22.0, 0.66), (1242, 213, 16.8, 0.56), (1248, 252, 15.8, 0.52), (1284, 196, 16.5, 0.48),
             (1291, 232, 13.8, 0.43), (1298, 270, 12.6, 0.39), (1328, 186, 12.2, 0.34), (1338, 215, 10.6, 0.31),
             (1348, 246, 9.4, 0.28), (1361, 276, 8.2, 0.24), (1374, 192, 8.2, 0.23), (1392, 209, 7.2, 0.19)]
    for i, (x, y, span, op) in enumerate(flock):
        bank = 0.10 if i % 3 == 0 else (-0.04 if i % 3 == 1 else 0.06)
        # right wing rising, left wing dropping slightly: a flicked brush gesture
        left = [(x + span * 0.05, y + 0.8), (x - span * 0.16, y - span * bank - 1.6), (x - span * 0.36, y - span * bank * 1.5 - 1.2), (x - span * 0.5, y - span * bank + 1.6)]
        right = [(x + span * 0.04, y + 0.6), (x + span * 0.2, y - 0.5 - span * bank * 0.6), (x + span * 0.36, y - 1.0 - span * bank * 1.2), (x + span * 0.52, y + 1.0 - span * bank * 0.4)]
        w = span * 0.205
        p.stroke(left, [w, w * 0.94, w * 0.64, 0.14], "#28495b", op, mode="multiply", smooth=12, dry=0.2, grain=0.25, seed=880 + i * 2, blur=0.1)
        p.stroke(right, [w * 0.94, w * 0.86, w * 0.58, 0.12], "#28495b", op * 0.96, mode="multiply", smooth=12, dry=0.2, grain=0.25, seed=881 + i * 2, blur=0.1)
        # small body dab
        p.stroke([(x - span * 0.065, y + 1.0), (x + span * 0.03, y + 0.4)], [w * 0.78, w * 0.35], "#203c4e", op * 0.92, mode="multiply", smooth=6, seed=890 + i, blur=0.12)


def mist(p):
    """Warm, breathing fog lying across the waterline and drifting around the far shore."""
    # broad luminous veil over the horizon seam
    y0 = HORIZON + 2.5 * np.sin(p.X / 210.0) + p.fbm("mistline", 4.0, 501, 3) * 4.0
    band = np.exp(-((p.Y - y0) / 12.5) ** 2)
    n = p.fbm("mistn", 3.2, 502, 4, 0.55, sx=2.2, sy=0.7)
    m = band * (0.56 + 0.42 * n)
    p.blend(np.clip(m, 0, 1), "#f3ead7", 0.64, "normal")
    # drifting low tongues of mist, left pale and long, right wrapping around the wooded bluff
    for i, (cx, cy, sx, sy, op, col) in enumerate([
        (880, 573, 270, 12, 0.44, "#f2ead9"), (1120, 579, 235, 12, 0.34, "#f3ead8"),
        (1350, 563, 205, 13, 0.36, "#e9ebe0"), (1520, 550, 160, 16, 0.26, "#dfe6df"),
        (1190, 593, 190, 8, 0.22, "#eef0e6"), (1000, 562, 160, 8, 0.28, "#f6ead7"),
    ]):
        g = gauss(p, cx, cy, sx, sy)
        n2 = p.fbm("mistswirl", 5.0, 510 + i, 4, 0.55, sx=2.2, sy=1.3)
        # domain-warp the smooth blob into irregular fog banks
        mm = g * np.clip(0.68 + 0.55 * n2, 0.1, 1.6)
        p.blend(np.clip(mm, 0, 1), col, op, "normal")
    # mist rising from the warm water just under the sun, very pale apricot cream
    g = gauss(p, SUN[0], SUN[1] + SUN[2] * 0.9, 150, 22)
    p.blend(g, "#f6dcc0", 0.26, "normal")
    # tiny high wisps over the water between boat and horizon, nearly invisible breathing space
    for i, (cx, cy, sx, sy, op) in enumerate([(930, 670, 210, 15, 0.16), (1280, 637, 160, 10, 0.18), (770, 626, 130, 9, 0.13)]):
        g = gauss(p, cx, cy, sx, sy)
        n2 = p.fbm("wisp", 6.0, 520 + i, 3, 0.55, sx=2.0, sy=1.4)
        mm = g * np.clip(0.65 + 0.65 * n2, 0.05, 1.6)
        p.blend(mm, "#f2efe2", op, "normal")


def ripples(p):
    """Hundreds of authored wavelets: indigo-grey pen lines with paper-coloured light catching the crests."""
    rng = np.random.default_rng(540)
    log("ripples begin")
    # rows of fine ink ripples, denser and shorter near the horizon
    rows = []
    y = HORIZON + 14
    while y < 995:
        t = (y - HORIZON) / (H - HORIZON)
        rows.append(y)
        y += 3.0 + 18.0 * t ** 1.25
    dark = 0
    light = 0
    for ri, y in enumerate(rows):
        t = np.clip((y - HORIZON) / (H - HORIZON), 0, 1)
        # bursts of short and long strokes along each row
        nstroke = int(np.interp(t, [0, .25, .6, 1], [22, 17, 12, 7]))
        for j in range(nstroke):
            # horizontal distribution, slightly irregular
            x0 = rng.uniform(-40, W + 40)
            # left-bottom is deliberately quieter (typographic breathing space)
            quiet = (1 - smoothstep(360, 820, x0)) * (0.3 + 0.7 * smoothstep(600, 950, y))
            if rng.random() < quiet * 0.72:
                continue
            length = rng.gamma(2.1, 1.0) * (14 + 105 * t ** 0.95)
            length = np.clip(length, 4, 260)
            amp = (0.3 + 2.1 * t) * rng.uniform(0.35, 1.25)
            slope = rng.normal(0, 0.015 + 0.02 * t)
            nseg = rng.integers(2, 5)
            xs = np.linspace(x0, x0 + length, nseg + 1)
            ys = y + slope * (xs - x0) + amp * np.sin((xs - x0) / (8 + 12 * rng.random()) + rng.uniform(0, 6.28)) * rng.uniform(0.4, 1.0)
            ys += rng.normal(0, 0.25 + 0.25 * t, len(ys))
            pts = np.stack([xs, ys], axis=1)
            # avoid too-strong contrast right in the sun lane; warm ripples live there
            lane = math.exp(-(((x0 + length / 2) - SUN[0]) / 70.0) ** 2)
            w = (0.45 + 1.35 * t) * rng.uniform(0.55, 1.4)
            if rng.random() < 0.68:
                op = rng.uniform(0.12, 0.36) * (1 - 0.45 * lane)
                col = ["#416c7c", "#3f7183", "#587e8b", "#315e70"][int(rng.integers(0, 4))]
                p.stroke(pts, [0.15, w * 0.72, w, w * 0.55, 0.15], col, op, mode="multiply", smooth=10, dry=rng.uniform(0.05, 0.35), seed=600 + dark, blur=0.1)
                dark += 1
            else:
                op = rng.uniform(0.18, 0.55) * (1 - 0.25 * lane)
                col = ["#f6f0e1", "#e9f0e8", "#f2e3ca"][int(rng.integers(0, 3))]
                p.stroke(pts + np.array([0, -0.6]), [0.12, w * 0.55, w * 0.8, w * 0.45, 0.1], col, op, mode="normal", smooth=10, dry=rng.uniform(0.05, 0.25), seed=2000 + light, blur=0.12)
                light += 1
    log(f"ripples {dark} dark / {light} light")
    # a few long, confident calligraphic wave strokes in the foreground
    for i, (pts, ws, col, op) in enumerate([
        ([(650, 943), (705, 937), (760, 942), (820, 951), (890, 950)], [0.2, 1.6, 2.2, 1.3, 0.15], "#3a6779", 0.30),
        ([(705, 956), (760, 951), (822, 958), (880, 961)], [0.2, 1.35, 1.95, 0.15], "#f2eddd", 0.42),
        ([(1310, 970), (1372, 962), (1430, 965), (1495, 975), (1560, 978)], [0.2, 1.9, 2.4, 1.6, 0.15], "#336273", 0.38),
        ([(1260, 966), (1310, 969), (1365, 969), (1410, 964)], [0.2, 1.2, 1.6, 0.15], "#e9efe4", 0.40),
        ([(864, 707), (920, 704), (975, 710), (1030, 709)], [0.15, 1.0, 1.25, 0.15], "#4a7889", 0.26),
    ]):
        if isinstance(col, str) and col.startswith("#f"):
            p.stroke(pts, ws, col, op, mode="normal", smooth=14, dry=0.2, seed=2600 + i, blur=0.15)
        else:
            p.stroke(pts, ws, col, op, mode="multiply", smooth=14, dry=0.2, seed=2600 + i, blur=0.12)


if __name__ == "__main__":
    p = Painting(W, H, ss=2, bg="#f3ecdc")
    paper_base(p)
    sky(p)
    sun(p)
    log("sky/sun")
    birds(p)
    mountains(p)
    shore(p)
    log("shore")
    water(p)
    mist(p)
    log("mist")
    ripples(p)
    bs.boat_shadow(p)
    bs.draw_boat_base(p)
    log("boat")
    fs.draw_veteran(p)
    log("veteran")
    rs.draw_reeds(p)
    log("reeds")
    p.finish(grain=0.012, fiber=0.004, name="stage-figure3.png")
    log("done")
