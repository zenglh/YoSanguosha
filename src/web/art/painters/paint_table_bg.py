"""Quiet daylight-river wash used beneath the card-table proof (same pigment recipe as setup)."""
import math, time
import numpy as np
from scipy.ndimage import gaussian_filter
from artlib import Painting, hexrgb, smoothstep, catmull

W, H = 1600, 1000
T0 = time.time()
p = Painting(W, H, ss=2, bg="#f4eddf")
Y, X = p.Y, p.X


def gauss(cx, cy, sx, sy):
    return np.exp(-(((X - cx) / sx) ** 2 + ((Y - cy) / sy) ** 2) * 0.5)


# --- paper warm/cool mottling, slightly cooler at foot
t = (Y / H)[..., None]
top = hexrgb("#f7f0e2"); bot = hexrgb("#f0ede2")
col = top + (bot - top) * t
col = col + (hexrgb("#f6ead2") - col) * (0.18 * gauss(870, 380, 640, 320)[..., None])
col += (p.fbm("tone", 1.7, 9001, 3, 0.55) * 0.012)[..., None]
p.rgb = np.clip(col, 0, 1).astype(np.float32)

# --- pale sky wash with wet clouds, mostly left blank for UI
n = p.fbm("cloud", 1.7, 9002, 5, 0.55, sx=0.6, sy=2.0)
band = smoothstep(30, 190, Y) * (1 - smoothstep(360, 440, Y))
m = smoothstep(-0.15, 1.25, n) * band
m = p.warp(m, p.fbm("cw1", 2.2, 9003, 3) * 12, p.fbm("cw2", 2.2, 9004, 3) * 7)
p.wash(gaussian_filter(m, 3.4 * p.ss), "#9fb8be", 0.23, mottling=0.45, mottle_freq=3.0, seed=9005, grain=0.18)

HOR = 409.0


def ridge(ctrl, color, opacity, tau=30.0, seed=1, soft=1.6, tex=0.35, crest=0.26, warp=2.6, x0=560, x1=1600):
    pts = catmull(ctrl, samples=12)
    xx = np.linspace(x0, x1, 300)
    yy = np.interp(xx, pts[:, 0], pts[:, 1])
    r = np.interp(X[0], xx, yy).astype(np.float32)[None, :]
    wob = p.fbm("mwob", 5.2, seed, 3) * warp
    d = Y - r - wob
    edge = smoothstep(-soft, soft + 2.0, d)
    taumod = tau * (0.8 + 0.35 * np.tanh(p.fbm("mtau", 3.1, seed + 4, 3)))
    dens = edge * np.exp(-np.clip(d, 0, None) / taumod)
    dens *= (1 + tex * p.fbm("mtex", 6.5, seed + 3, 4, 0.55) * 1.2)
    crestm = np.exp(-((d - 1.2) / 3.7) ** 2) + 0.45 * np.exp(-((d - 7.0) / 8.5) ** 2)
    dens += crest * edge * crestm * (0.55 + 0.45 * np.tanh(p.fbm("mcrest", 12.5, seed + 6, 3)))
    p.wash(np.clip(dens, 0, 1.5), color, opacity, mottling=0.32, mottle_freq=4.2, seed=seed + 11, grain=0.21)


# --- two ranges: low on the left behind header, rising softly toward the log side
ridge([(520, 407), (600, 397), (680, 391), (750, 384), (820, 378), (890, 365), (945, 356), (990, 343), (1038, 337), (1078, 322),
       (1116, 316), (1152, 298), (1190, 288), (1228, 275), (1258, 284), (1286, 265), (1318, 278), (1360, 270), (1400, 290),
       (1450, 300), (1520, 313), (1600, 306), (1640, 310)], "#8caeb4", 0.32, tau=44, seed=9110, tex=0.42, crest=0.16, warp=3.8)
ridge([(650, 409), (720, 405), (790, 396), (850, 393), (910, 386), (968, 378), (1010, 371), (1050, 365), (1094, 354), (1136, 349),
       (1172, 342), (1208, 337), (1246, 326), (1282, 317), (1318, 325), (1350, 311), (1385, 322), (1420, 314), (1470, 328),
       (1520, 323), (1600, 338), (1640, 330)], "#6e959f", 0.28, tau=32, seed=9130, tex=0.48, crest=0.22, warp=2.9)

# --- water: pale celadon, slightly deeper at the bottom right, almost colourless at left
hw = HOR + 2.0 * np.sin(X / 210.0) + p.fbm("hw", 3.5, 9141, 3) * 1.8
inw = smoothstep(-2.0, 6.0, Y - hw)
g = smoothstep(HOR, 900, Y)
xr = smoothstep(430, 1450, X)
dens = inw * (0.16 + 0.18 * g + 0.10 * xr) * (1 + 0.17 * p.fbm("wp", 3.0, 9142, 4, 0.55, sx=1.8, sy=0.8))
p.wash(np.clip(dens, 0, 1), "#92bcbc", 0.62, mottling=0.3, mottle_freq=4.0, seed=9143, grain=0.22)
# thin warm reflection at horizon and a broad soft mist
band = np.exp(-((Y - hw - 5) / 11.5) ** 2)
mn = 0.55 + 0.40 * p.fbm("mistn", 3.1, 9150, 4, 0.55, sx=2.1, sy=0.7)
p.blend(np.clip(band * mn, 0, 1), "#f6eedc", 0.62, "normal")
for i, (cx, cy, sx, sy, op) in enumerate([(720, 401, 310, 15, 0.38), (1030, 392, 250, 14, 0.28), (360, 405, 240, 12, 0.26), (1180, 416, 190, 9, 0.22)]):
    gm = gauss(cx, cy, sx, sy) * np.clip(0.66 + 0.55 * p.fbm("wisp", 5.0, 9155 + i, 4, 0.55, sx=2.2, sy=1.2), 0.1, 1.6)
    p.blend(np.clip(gm, 0, 1), "#f4eedf", op, "normal")

# --- few quiet ripples, like ink marks on a sheet of water; nothing loud enough to fight cards
rng = np.random.default_rng(9160)
rows = []
y = HOR + 17
while y < 994:
    tt = (y - HOR) / (H - HOR)
    rows.append(y)
    y += 7.0 + 28.0 * tt ** 1.15
for ri, y in enumerate(rows):
    tt = np.clip((y - HOR) / (H - HOR), 0, 1)
    nstroke = int(np.interp(tt, [0, .3, .65, 1], [12, 9, 7, 4]))
    for j in range(nstroke):
        x0 = rng.uniform(-30, W + 20)
        if rng.random() < 0.55:  # keep the centre calm
            continue
        ln = np.clip(rng.gamma(2.0, 1.0) * (14 + 74 * tt ** 0.95), 4, 190)
        amp = (0.3 + 1.6 * tt) * rng.uniform(0.4, 1.15)
        xs = np.linspace(x0, x0 + ln, 4)
        ys = y + rng.normal(0, 0.15) + amp * np.sin((xs - x0) / rng.uniform(9, 24) + rng.uniform(0, 6))
        pts = np.stack([xs, ys], axis=1)
        w = (0.4 + 1.05 * tt) * rng.uniform(0.55, 1.3)
        if rng.random() < 0.55:
            p.stroke(pts, [0.15, w * 0.8, w, 0.15], ["#436f80", "#4d7a87", "#5c8790"][int(rng.integers(0, 3))], rng.uniform(0.07, 0.23), mode="multiply", smooth=10, dry=rng.uniform(0.05, 0.3), seed=9170 + ri * 10 + j, blur=0.1)
        else:
            p.stroke(pts, [0.12, w * 0.6, w * 0.75, 0.1], "#f8f2e3", rng.uniform(0.14, 0.38), mode="normal", smooth=10, dry=0.1, seed=9250 + ri * 10 + j, blur=0.12)
# one or two long faint waves for gesture
for i, (pts, ws, col, op) in enumerate([
    ([(300, 798), (390, 789), (500, 792), (610, 802), (710, 801)], [0.2, 1.4, 2.0, 1.3, 0.15], "#527f8d", 0.16),
    ([(830, 890), (960, 878), (1100, 881), (1220, 895), (1300, 896)], [0.2, 1.7, 2.2, 1.5, 0.15], "#477687", 0.18),
    ([(1000, 512), (1090, 505), (1180, 508), (1260, 518)], [0.15, 1.2, 1.5, 0.15], "#4e7c8b", 0.15),
    ([(430, 570), (520, 563), (610, 566), (700, 573)], [0.15, 1.1, 1.4, 0.15], "#eef1e5", 0.3),
]):
    normal = col.startswith("#e") or col.startswith("#f")
    p.stroke(pts, ws, col, op, mode="normal" if normal else "multiply", smooth=14, dry=0.2, seed=9300 + i, blur=0.16)

# a very faint warm sun-wash low on the right, just colour temperature, no hard disc
glow = gauss(1045, 392, 170, 76)
p.blend(glow, "#f4d6b3", 0.21, "normal")
# faint distant birds
for i, (bx, by, s) in enumerate([(846, 233, 1.0), (882, 218, .78), (912, 228, .65), (940, 208, .55), (1082, 176, .62), (1110, 165, .48)]):
    pts1 = [(bx - 7 * s, by - 1.2 * s), (bx - 3 * s, by - 3.5 * s), (bx, by), (bx + 4 * s, by - 3.2 * s), (bx + 8 * s, by - 1.3 * s)]
    p.stroke(pts1, [0.15, 0.9 * s, 1.35 * s, 1.05 * s, 0.15], "#3e5b68", 0.38, smooth=12, dry=0.15, seed=9400 + i)

p.finish(grain=0.013, fiber=0.004, name="table-bg.png")
print(f"table bg done {time.time()-T0:.1f}s")
