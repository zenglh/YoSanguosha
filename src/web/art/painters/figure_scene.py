"""The lone old soldier: straw hat, faded blue cloak, a dagger-axe held upright.
Drawn from the back with small authoring coordinates; every contour is original.
"""
from __future__ import annotations
import math
import numpy as np
from scipy.ndimage import gaussian_filter
from artlib import hexrgb, smoothstep, catmull, resample
import boat_scene as bs

TAU = math.tau


def closed(pts, samples=14, blur=0.22):
    return catmull(pts, samples=samples, closed=True), blur


# ------------------------------------------------------------------ cloak
CLOAK_OUTLINE = [
    (1146, 751), (1126, 750), (1108, 758), (1093, 771), (1085, 791), (1079, 814), (1075, 832),
    (1079, 847), (1092, 858), (1103, 874), (1111, 890), (1119, 902), (1150, 908), (1190, 908),
    (1222, 905), (1240, 898), (1238, 879), (1237, 864), (1243, 851), (1256, 843), (1266, 838),
    (1263, 826), (1253, 806), (1243, 785), (1230, 768), (1212, 756), (1192, 751), (1172, 750),
]


def draw_cloak(p):
    rng = np.random.default_rng(3001)
    pts, blur = closed(CLOAK_OUTLINE)
    m = p.poly(pts, blur=blur)
    # silhouette has brushy wet edges rather than a cut-out boundary
    wobx = p.fbm("clk_wx", 14, 3002, 3) * 0.7
    woby = p.fbm("clk_wy", 14, 3003, 3) * 0.55
    mw = p.warp(m, wobx, woby)

    # deep indigo body, painted as an opaque-ish loaded wash
    tex = 1 + 0.065 * p.fbm("clk_tex", 10, 3004, 4, 0.55) + 0.035 * p.grain("pigment")
    base_col = hexrgb("#35586d")
    grad_y = smoothstep(748, 905, p.Y)
    grad_x = smoothstep(1080, 1265, p.X)
    # blend lights & darks into a colour field (not a flat fill)
    col = base_col[None, None, :] * np.ones((p.H, p.W, 3), np.float32)
    col = col * (1 - 0.18 * grad_y[..., None])
    # upper-left shoulder catches the cooler sky; right side loses light and goes deep indigo-teal
    lit = np.exp(-(((p.X - 1120) / 49) ** 2 + ((p.Y - 786) / 63) ** 2))
    shade = np.exp(-(((p.X - 1234) / 58) ** 2 + ((p.Y - 856) / 79) ** 2))
    col = col * (1 - 0.35 * shade[..., None])
    col = col + (hexrgb("#638798") - col) * (0.55 * lit[..., None])
    col = np.clip(col * tex[..., None], 0, 1)
    p.blend(mw, col, 0.975, "normal")

    # watercolour wash variation: ultramarine settles in pools on the back
    pool = mw * smoothstep(-0.3, 1.5, p.fbm("clk_pool", 6.5, 3010, 4, 0.55)) * smoothstep(772, 860, p.Y)
    p.wash(gaussian_filter(pool, 0.8 * p.ss), "#173449", 0.46, mottling=0.4, mottle_freq=8, seed=3011, grain=0.32)
    # a sea-green bloom across the shoulder blade
    bloom = mw * np.exp(-(((p.X - 1108) / 30) ** 2 + ((p.Y - 800) / 40) ** 2)) * (0.65 + 0.35 * p.fbm("clk_bl", 9, 3012, 3))
    p.blend(gaussian_filter(bloom, 1.2 * p.ss), "#7092a0", 0.24, "normal")
    # warm reflected sunset on the right shoulder and forearm rim (soft, thin)
    rim = mw * np.exp(-((p.X - (1232 + (p.Y - 760) * 0.25)) / 11) ** 2) * smoothstep(765, 790, p.Y) * (1 - smoothstep(826, 852, p.Y))
    rimn = rim * (0.55 + 0.45 * p.fbm("clk_rim", 18, 3013, 3))
    p.blend(gaussian_filter(rimn, 1.1 * p.ss), "#d29474", 0.34, "normal")
    # cooler rim along the left shoulder from sky glow
    rimL = mw * np.exp(-((p.X - (1093 + (p.Y - 770) * -0.38)) / 6.5) ** 2) * smoothstep(763, 775, p.Y) * (1 - smoothstep(820, 850, p.Y))
    p.blend(gaussian_filter(rimL, 0.9 * p.ss), "#aec7c6", 0.26, "normal")

    # ------------------------------------------------ big soft folds (shadow)
    def fold(points, widths, color, opacity, mode="multiply", dry=0.25, blur=0.75, seed=1, light=False):
        p.stroke(points, widths, color, opacity, mode=mode, blur=blur, dry=dry, grain=0.25, seed=seed, smooth=14, resample_step=1.2)

    # shadow valleys radiating down the back and out to the sleeves
    folds_dark = [
        ([(1158, 767), (1151, 790), (1143, 818), (1146, 850), (1154, 882), (1162, 904)], [4, 9, 8, 10, 8, 3], "#132d40", 0.54, 3020),
        ([(1128, 766), (1121, 782), (1114, 806), (1115, 833), (1109, 861), (1117, 892)], [3, 8, 9, 7, 8, 4], "#17344a", 0.47, 3021),
        ([(1202, 761), (1200, 790), (1191, 816), (1197, 848), (1193, 877), (1196, 900)], [3, 10, 13, 9, 9, 4], "#132c3e", 0.54, 3022),
        ([(1228, 778), (1229, 795), (1220, 820), (1221, 839), (1229, 857)], [3, 7, 8, 6, 3], "#132b3c", 0.44, 3023),
        # left sleeve creases near elbow
        ([(1094, 783), (1088, 800), (1084, 817), (1087, 832), (1095, 844)], [2, 5, 7, 5, 2], "#183449", 0.43, 3024),
        ([(1104, 838), (1119, 850), (1134, 858), (1151, 860)], [2, 6, 6, 2], "#183449", 0.34, 3025),
        # right sleeve: underside of bent arm
        ([(1240, 801), (1250, 815), (1256, 831), (1254, 842), (1245, 846)], [2, 6, 7, 6, 2], "#142c3e", 0.48, 3026),
        ([(1221, 851), (1236, 856), (1251, 852), (1261, 845)], [2, 5, 6, 2], "#142c3e", 0.44, 3027),
    ]
    for pts_, ws, col_, op, sd in folds_dark:
        fold(pts_, ws, col_, op * 0.74, seed=sd)

    # ------------------------------------------------ ridges of cloth catching light
    folds_light = [
        ([(1140, 769), (1128, 790), (1124, 814), (1129, 842), (1138, 869), (1138, 893)], [1.5, 6.5, 8.5, 7.5, 7, 2], "#7c9fa9", 0.28, 3030),
        ([(1175, 772), (1171, 793), (1162, 818), (1163, 848), (1172, 875), (1180, 899)], [1.2, 4.8, 6.7, 6.3, 5.5, 2], "#628797", 0.30, 3031),
        ([(1188, 772), (1190, 795), (1182, 827), (1183, 856), (1179, 885)], [1, 2.4, 4.0, 3.4, 1], "#5b8092", 0.26, 3032),
        ([(1100, 779), (1092, 800), (1091, 819), (1096, 830)], [1.2, 4.0, 5.2, 1.5], "#7fa2ac", 0.27, 3033),
        ([(1236, 783), (1243, 797), (1249, 814), (1246, 831)], [1, 4, 4.8, 1.2], "#6a8d9a", 0.24, 3034),
        ([(1134, 872), (1150, 884), (1173, 892), (1203, 886), (1222, 869)], [1.2, 4.5, 6.0, 4.0, 1.2], "#6a8d9b", 0.20, 3035),
    ]
    for pts_, ws, col_, op, sd in folds_light:
        fold(pts_, ws, col_, op * 0.86, mode="normal", dry=0.3, seed=sd, light=True)

    # dry-brush scumbles on the lit shoulder like broken sizing in gouache
    for i in range(16):
        x0 = rng.uniform(1096, 1210)
        y0 = rng.uniform(776, 862)
        ang = rng.uniform(1.2, 2.25)
        ln = rng.uniform(6, 24)
        pts_ = [(x0, y0), (x0 + ln * 0.5 * math.cos(ang) + rng.normal(0, 1.2), y0 + ln * 0.5 * math.sin(ang)), (x0 + ln * math.cos(ang), y0 + ln * math.sin(ang))]
        p.stroke(pts_, [0.3, rng.uniform(1.0, 2.8), 0.2], "#a9c0c2" if i % 3 else "#d5b196", rng.uniform(0.05, 0.15), mode="normal", dry=rng.uniform(0.4, 0.8), seed=3050 + i, smooth=8)

    # bottom hem: tiny frayed threads lifting above the gunwale (wind drifting left)
    for i in range(13):
        x = rng.uniform(1112, 1238)
        y = 901 - abs(x - 1177) * 0.035 + rng.uniform(-2, 2)
        ln = rng.uniform(4, 13)
        p.stroke([(x, y), (x - ln * 0.5, y - ln * 0.25 + rng.normal(0, 0.8)), (x - ln, y - ln * 0.3 + rng.normal(0, 1.2))], [0.85, 0.6, 0.15], "#35586d", rng.uniform(0.3, 0.58), dry=0.2, seed=3070 + i, smooth=8)

    # main ink contour: heavier on the shadow side, thin and broken where the light eats it
    contour = [
        ([(1146, 751), (1126, 751), (1108, 758), (1093, 771), (1085, 791), (1079, 814), (1075, 832), (1079, 847)], [1.3, 1.5, 1.8, 2.0, 2.1, 1.9, 1.85, 1.4], 0.74, 3090),
        ([(1079, 847), (1092, 858), (1103, 874), (1111, 890), (1119, 902)], [1.3, 1.2, 1.4, 1.25, 0.8], 0.58, 3091),
        ([(1230, 768), (1243, 785), (1253, 806), (1263, 826), (1266, 838)], [1.25, 1.7, 2.0, 2.05, 1.55], 0.8, 3092),
        ([(1243, 851), (1237, 864), (1238, 879), (1240, 898)], [1.2, 1.9, 2.0, 1.5], 0.73, 3093),
        ([(1192, 751), (1212, 756), (1230, 768)], [1.15, 1.5, 1.6], 0.74, 3094),
        ([(1172, 750), (1192, 751)], [0.9, 1.15], 0.45, 3095),
    ]
    for pts_, ws, op, sd in contour:
        p.stroke(pts_, ws, "#18313f", op, smooth=12, rough=0.38, grain=0.26, dry=0.08, seed=sd, blur=0.15)
    return mw


def draw_collar(p):
    # dark inside of the split collar behind the neck
    m_in = p.ell(1161, 761, 31, 16, angle=-0.05, blur=0.8)
    p.blend(m_in, "#162f40", 0.88, "multiply")
    # two rolled folds of a thick cowl, like the turned-back rim of a travelling cloak
    outer = [(1137, 756), (1148, 762), (1162, 765), (1180, 762), (1196, 754), (1208, 759)]
    p.stroke(outer, [3.0, 10.0, 15.0, 16.0, 10.0, 3.0], "#2b4d63", 0.98, mode="normal", smooth=18, grain=0.28, dry=0.08, seed=3100)
    p.stroke(np.asarray(outer) + [0, -3.2], [2.0, 6.0, 8.0, 8.0, 6.0, 2.0], "#54798c", 0.78, mode="normal", smooth=18, grain=0.25, dry=0.22, seed=3101)
    p.stroke(np.asarray(outer) + [0, -4.6], [0.8, 2.2, 3.5, 3.8, 2.4, 0.8], "#8ba8b1", 0.40, mode="normal", smooth=18, dry=0.35, seed=3102)
    # creases inside collar roll
    p.stroke([(1141, 759), (1153, 768), (1171, 769), (1187, 764), (1199, 759)], [0.5, 1.35, 1.5, 1.25, 0.45], "#142b3c", 0.72, smooth=16, rough=0.25, seed=3103)
    p.stroke([(1142, 755), (1151, 751), (1161, 754), (1171, 751), (1180, 754)], [0.4, 1.2, 1.45, 1.2, 0.4], "#0f2536", 0.7, smooth=14, seed=3104)
    # a little fray on collar rim catching warm light
    p.stroke([(1188, 754), (1202, 756), (1213, 765)], [0.35, 0.9, 0.2], "#c89a7e", 0.45, mode="normal", dry=0.2, seed=3105, smooth=10)


def draw_head(p):
    rng = np.random.default_rng(3201)
    # neck: sun-tanned, weathered, partly hidden by the cowl
    neck_pts = catmull([(1146, 731), (1142, 741), (1143, 752), (1150, 762), (1162, 765), (1175, 762), (1181, 752), (1180, 739), (1176, 730)], samples=12, closed=True)
    m_neck = p.poly(neck_pts, blur=0.45)
    p.blend(m_neck, "#b18a6d", 0.985, "normal")
    shade = m_neck * smoothstep(1148, 1182, p.X) * 0.55 + m_neck * smoothstep(746, 765, p.Y) * 0.4
    p.wash(np.clip(shade, 0, 1), "#695d60", 0.55, mottling=0.3, seed=3202, grain=0.3)
    # nape tendon lines
    p.stroke([(1153, 744), (1155, 752), (1159, 758)], [0.4, 1.2, 0.4], "#765f56", 0.48, smooth=10, seed=3203)
    p.stroke([(1171, 741), (1169, 751), (1166, 759)], [0.35, 0.9, 0.3], "#765f56", 0.4, smooth=10, seed=3204)

    # ears (small, weathered; mostly sheltered by the hat)
    for i, (ex, ey, rx, ry, rot) in enumerate([(1135, 727, 4.1, 8.3, -8), (1183.5, 724, 4.6, 8.8, 8)]):
        m = p.ell(ex, ey, rx, ry, angle=rot, blur=0.35)
        p.blend(m, "#ad7d65", 0.98, "normal")
        p.stroke(p.circle_pts(ex + 0.1, ey + 0.3, rx * 0.5, ry * 0.58, n=20, rot=math.radians(rot), wobble=0.08, seed=3210 + i, start=-2.3, end=1.2), [0.35, 0.85, 0.55, 0.25], "#6f4d48", 0.62, smooth=0, seed=3212 + i)

    # hair mass beneath the hat: iron-grey, wet-combed back into a nape knot hidden by the cowl
    hair_pts = catmull([(1136, 719), (1137, 732), (1141, 741), (1148, 747), (1161, 750), (1173, 748), (1182, 741), (1185, 731), (1183, 718)], samples=14, closed=True)
    m_hair = p.poly(hair_pts, blur=0.45)
    tex = 1 + 0.07 * p.fbm("hairtex", 28, 3220, 3)
    p.blend(m_hair, "#283a44", 0.985, "normal")
    p.blend(m_hair * smoothstep(720, 746, p.Y) * 0.4, "#526874", 0.56, "normal")
    # loose silver strands at the nape, swept left by river wind
    xs = np.linspace(1140, 1182, 16)
    for i in range(22):
        x = rng.uniform(1138, 1182)
        y = rng.uniform(729, 739)
        ln = rng.uniform(5, 12)
        pts = [(x, y), (x - ln * 0.32 + rng.normal(0, 0.4), y + ln * 0.48), (x - ln * 0.62 + rng.normal(0, 0.7), y + ln * 0.78)]
        colr = "#d1d0c0" if i % 3 else "#91a5aa"
        p.stroke(pts, [0.25, rng.uniform(0.6, 1.15), 0.12], colr, rng.uniform(0.27, 0.66), mode="normal", smooth=10, seed=3230 + i)
    # a few strands curl out at the left ear
    for i in range(4):
        p.stroke([(1138, 725), (1133 - i * 0.7, 729 + i), (1129 - i, 731 + i * 1.6), (1127 - i, 735 + i * 1.7)], [0.35, 0.85, 0.65, 0.15], "#c9cabd", 0.55 - i * 0.08, mode="normal", smooth=12, seed=3250 + i)
    return m_hair


def draw_hat(p):
    rng = np.random.default_rng(3301)
    cx, cy, rx, ry, rot = 1158.0, 717.0, 55.0, 20.5, math.radians(-4.0)
    apex = np.array([1160.5, 670.5])
    # brim lower arc from right tip (t=0) through bottom to left tip (t=pi)
    n = 46
    ts = np.linspace(0, math.pi, n)
    arc = []
    for t in ts:
        x = rx * math.cos(t) * (1 + 0.012 * math.sin(t * 9))
        y = ry * math.sin(t) * (1 + 0.035 * math.sin(t * 7 + 0.8))
        arc.append((cx + x * math.cos(rot) - y * math.sin(rot), cy + x * math.sin(rot) + y * math.cos(rot)))
    arc = np.array(arc, np.float32)
    right = arc[0]
    # cone silhouette: apex, right rim edge then lower arc to left tip, then back to apex
    outline = np.vstack([apex[None, :], arc])
    m_hat = p.poly(outline, blur=0.35)
    m_hat = p.warp(m_hat, p.fbm("hatwob", 19, 3302, 2) * 0.35, p.fbm("hatwob2", 19, 3303, 2) * 0.3)

    # straw colour: sun-bleached top, cooler umber shade on the right slope and under the rim
    base = hexrgb("#cdb385")
    tcol = np.ones((p.H, p.W, 3), np.float32) * base
    # lighter toward upper-left, deeper straw on the right
    lx = smoothstep(1112, 1212, p.X)
    ty = smoothstep(673, 739, p.Y)
    col = tcol * (1 - 0.20 * lx[..., None]) * (1 - 0.12 * ty[..., None])
    col = col + (hexrgb("#ecd5a7") - col) * (0.48 * (1 - lx[..., None]) * (1 - 0.5 * ty[..., None]))
    col = col + (hexrgb("#8b8f8f") - col) * (0.26 * lx[..., None] * (0.4 + 0.6 * ty[..., None]))
    tex = 1 + 0.06 * p.fbm("hattex", 16, 3304, 4) + 0.035 * p.grain("pigment")
    p.blend(m_hat, np.clip(col * tex[..., None], 0, 1), 0.985, "normal")
    # pigment pooling toward the rim
    p.wash(m_hat * np.exp(-((p.Y - 733) / 11) ** 2), "#7c6a50", 0.26, mottling=0.4, mottle_freq=9, seed=3305, grain=0.25)

    # radial bamboo splints from the crown down to the brim
    nrib = 27
    for i in range(nrib):
        t = math.pi * i / (nrib - 1)
        # endpoints on the rim; front arc only is visible
        x = rx * math.cos(t) * (1 + 0.012 * math.sin(t * 9))
        y = ry * math.sin(t) * (1 + 0.035 * math.sin(t * 7 + 0.8))
        tip = np.array([cx + x * math.cos(rot) - y * math.sin(rot), cy + x * math.sin(rot) + y * math.cos(rot)])
        # slight bow so ribs feel drawn by hand
        mid = apex * 0.5 + tip * 0.5 + np.array([-1.2 * math.sin(t), 1.0 * math.sin(t * 2)])
        pts = catmull([apex + (tip - apex) * 0.08, mid, tip], samples=12)
        # alternating light and dark splints
        if i % 3 == 1:
            p.stroke(pts, [0.35, 0.9, 1.2], "#6d5a45", 0.35 + 0.1 * rng.random(), smooth=0, dry=0.15, seed=3310 + i, resample_step=1.5)
        else:
            p.stroke(pts, [0.3, 0.55, 0.95], "#f0dbac", 0.38, mode="normal", dry=0.1, seed=3330 + i, resample_step=1.5)
            p.stroke(pts + np.array([0.65, 0]), [0.25, 0.5, 0.75], "#7f6b53", 0.23, dry=0.2, seed=3350 + i, resample_step=1.5)

    # woven bands: nested arcs following the rim scale (like concentric woven courses seen in projection)
    for j, rho in enumerate([0.30, 0.43, 0.55, 0.67, 0.78, 0.88, 0.955]):
        pts = apex[None, :] + rho * (arc - apex[None, :])
        # only the visible front half of each band
        pts = pts[2:-1]
        pts[:, 1] += 1.3 * np.sin(np.linspace(0, math.pi, len(pts)) + j * 0.6)
        if j % 2 == 0:
            p.stroke(pts, [0.5, 1.3, 1.6, 1.3, 0.5], "#765f45", 0.42, dry=0.25, grain=0.2, seed=3380 + j, resample_step=1.2)
        else:
            p.stroke(pts, [0.4, 0.85, 0.85, 0.4], "#f3dfb5", 0.44, mode="normal", dry=0.2, seed=3390 + j, resample_step=1.2)
            p.stroke(pts + np.array([0, 1.3]), [0.35, 0.8, 0.8, 0.35], "#6f5e4a", 0.27, dry=0.15, seed=3400 + j, resample_step=1.2)

    # dark underside lip along the lower rim
    lip = arc.copy()
    p.stroke(lip, [1.5, 3.0, 4.0, 4.2, 4.6, 5.0, 4.5, 3.6, 2.2, 1.2], "#5b5447", 0.60, blur=0.35, dry=0.18, grain=0.2, seed=3410)
    p.stroke(lip + np.array([0, 2.4]), [0.6, 1.5, 1.9, 2.1, 2.2, 2.0, 1.6, 1.2, 0.6], "#1e3441", 0.72, dry=0.12, seed=3411, blur=0.15)
    p.stroke(lip + np.array([0, -1.5]), [0.4, 0.8, 1.15, 1.1, 1.3, 1.2, 0.9, 0.6, 0.3], "#e4c894", 0.55, mode="normal", dry=0.2, seed=3412)

    # slant edge of the cone: left edge is light, right edge dark and thick
    left_edge = np.vstack([apex + (right * 0 - 0) * [1, 1], arc[-1]])  # placeholder overwritten below
    left_edge = catmull([apex + np.array([-2, 4]), (1131, 694), (1112, 708), arc[-1]], samples=12)
    right_edge = catmull([apex + np.array([2, 3]), (1183, 687), (1206, 702), arc[0]], samples=12)
    p.stroke(left_edge, [1.2, 1.55, 1.65, 1.4, 1.1], "#4f5145", 0.62, rough=0.25, grain=0.2, seed=3420)
    p.stroke(right_edge, [1.3, 1.85, 2.1, 2.45, 2.1], "#253a43", 0.82, rough=0.28, grain=0.22, seed=3421)
    # crown cap: tiny bound knot of split bamboo
    p.blend(p.ell(1160.4, 671.5, 6.4, 3.2, angle=-3, blur=0.35), "#6c5b46", 0.82, "normal")
    p.stroke([(1154, 671), (1160, 668.2), (1167, 671.5)], [0.5, 1.1, 0.4], "#3c4038", 0.66, smooth=10, seed=3422)
    p.stroke([(1155, 670.4), (1160, 668.8), (1165, 670.3)], [0.3, 0.55, 0.2], "#eed8a8", 0.55, mode="normal", smooth=10, seed=3423)

    # torn weave details: a frayed notch at left rim and a couple of straw ends
    for i in range(9):
        t = rng.uniform(0.08, 0.94) * math.pi
        idx = int(t / math.pi * (len(arc) - 1))
        x, y = arc[idx]
        dx = rng.uniform(-4, 3)
        dy = rng.uniform(1.5, 5.5)
        p.stroke([(x, y - 1), (x + dx * 0.5, y + dy * 0.6), (x + dx, y + dy)], [0.65, 0.48, 0.12], "#817056" if i % 3 else "#d9c08e", 0.6, dry=0.1, seed=3430 + i, smooth=8)
    # tie cord knotted at the back of the hat: two short faded-cinnabar ends in the wind
    knot = (1187.5, 728.5)
    p.blend(p.ell(knot[0], knot[1], 4.0, 3.2, angle=22, blur=0.35), "#8c4737", 0.92, "normal")
    p.stroke([(1187, 727), (1191, 724), (1194, 721)], [1.4, 1.9, 0.7], "#a4573f", 0.82, mode="normal", seed=3440, smooth=10)
    p.stroke([(1188, 729), (1193, 735), (1198, 736), (1204, 733)], [1.5, 2.0, 1.8, 0.5], "#a9573f", 0.8, mode="normal", seed=3441, smooth=14)
    p.stroke([(1187, 729), (1182, 736), (1176, 737), (1170, 733)], [1.2, 1.7, 1.2, 0.35], "#b96147", 0.78, mode="normal", seed=3442, smooth=14)
    p.stroke([(1188, 728), (1192, 725), (1195, 722)], [0.35, 0.65, 0.2], "#e6a584", 0.62, mode="normal", seed=3443, smooth=10)
    return m_hat


def draw_grip(p, shaft_pose):
    """Right hand closing around the halberd shaft at hip height."""
    hx, hy = shaft_pose
    # back of hand, fingers wrap around the pole
    hand_pts = catmull([(hx - 12, hy - 3), (hx - 9, hy - 8), (hx - 2, hy - 10.5), (hx + 5, hy - 9), (hx + 8, hy - 5),
                        (hx + 7, hy + 2), (hx + 2, hy + 8), (hx - 5, hy + 8), (hx - 11, hy + 4)], samples=10, closed=True)
    mh = p.poly(hand_pts, blur=0.4)
    p.blend(mh, "#b88e72", 0.985, "normal")
    # warm lit knuckles, cool lower shade
    p.blend(mh * np.exp(-(((p.X - (hx - 3)) / 4.5) ** 2 + ((p.Y - (hy - 5)) / 3.2) ** 2)), "#e0b08b", 0.50, "normal")
    p.wash(mh * smoothstep(hy + 1, hy + 9, p.Y), "#6b5e63", 0.6, mottling=0.3, seed=3500)
    # outline of hand
    p.stroke(hand_pts[:10], [0.5, 1.0, 1.3, 1.35, 1.2, 1.0, 0.9, 0.8, 0.6, 0.4], "#4c4242", 0.72, smooth=0, rough=0.25, seed=3501)
    # finger creases wrapping the shaft (shaft drawn separately underneath, lines on top)
    for i in range(4):
        yy = hy - 5.7 + i * 3.1
        x0 = hx - 6.5 + i * 0.4
        p.stroke([(x0, yy), (hx - 1.0, yy + 1.4 + i * 0.2), (hx + 4.6, yy + 1.0), (hx + 7.2 - i * 0.4, yy + 0.3)], [0.4, 1.05, 0.95, 0.35], "#5b4443", 0.74 - i * 0.05, smooth=12, seed=3510 + i)
        p.stroke([(hx - 5.4, yy - 2.2 + i * 0.25), (hx, yy - 1.2 + i * 0.25), (hx + 3.6, yy - 1.4 + i * 0.25)], [0.3, 0.85, 0.25], "#deb190", 0.50, mode="normal", smooth=10, seed=3520 + i)
    # thumb tucked on the near side, pointing upward along the shaft
    thumb = [(hx - 7.5, hy - 1), (hx - 9, hy - 7), (hx - 6, hy - 12.5), (hx - 2.2, hy - 13.2), (hx - 1.2, hy - 7.5), (hx - 3.0, hy - 1.8)]
    p.stroke(thumb, [2.8, 4.2, 4.3, 3.8, 2.4, 0.8], "#bd9376", 0.985, mode="normal", smooth=14, seed=3530)
    p.stroke(thumb, [0.45, 1.1, 1.2, 1.05, 0.8, 0.4], "#584646", 0.76, smooth=14, seed=3531)
    p.stroke([(hx - 7.4, hy - 8.6), (hx - 5.2, hy - 10.3), (hx - 3.5, hy - 10.0)], [0.25, 0.75, 0.25], "#f0c9a0", 0.55, mode="normal", smooth=10, seed=3532)
    # cuff of the sleeve wrapped round the wrist
    p.stroke([(hx - 19, hy - 12), (hx - 16, hy - 8), (hx - 14.5, hy - 2), (hx - 15, hy + 4)], [2.4, 5.8, 7.5, 7.0], "#1b364a", 0.98, mode="normal", smooth=16, seed=3535)
    p.stroke([(hx - 17.2, hy - 11), (hx - 15.2, hy - 5.5), (hx - 14, hy + 1)], [0.7, 2.9, 2.2, 0.7], "#6f909e", 0.82, mode="normal", smooth=14, dry=0.12, seed=3536)
    p.stroke([(hx - 16.5, hy - 9), (hx - 14.7, hy - 1), (hx - 15, hy + 5)], [0.4, 1.35, 0.45], "#112a3b", 0.72, smooth=14, seed=3537)
    return mh


def draw_halberd(p, base=(1291.0, 901.0), grip=(1272.5, 838.5), top=(1217.0, 580.0), hand=True):
    """A plain bronze dagger-axe with a tired vermilion tassel."""
    rng = np.random.default_rng(3601)
    base = np.array(base, np.float32); grip = np.array(grip, np.float32); top = np.array(top, np.float32)
    # shaft is almost straight, tiny organic bend from hand
    pts = catmull([base, grip, (grip + top) / 2 + np.array([0.7, 0]), top], samples=22)
    widths = np.interp(np.linspace(0, 1, len(pts)), [0, 0.16, 0.22, 0.92, 1.0], [2.6, 2.7, 3.1, 2.35, 2.35])
    p.stroke(pts, widths, "#2d3b42", 0.96, mode="normal", rough=0.25, grain=0.25, seed=3602)
    p.stroke(pts + np.array([-0.75, 0]), widths * 0.42, "#b29a79", 0.66, mode="normal", dry=0.3, seed=3603)
    p.stroke(pts + np.array([1.3, 0]), [0.4, 0.9, 1.1, 0.9, 0.8], "#152c39", 0.72, dry=0.15, seed=3604)
    # worn cord binding on the grip
    for i in range(12):
        u = 0.125 + i * 0.0075
        c = base * (1 - u) + top * u
        p.stroke([(c[0] - 2.4, c[1] - 1.1), (c[0] + 0.1, c[1] + 0.3), (c[0] + 2.6, c[1] + 1.4)], [0.55, 0.95, 0.55], "#665749", 0.64, smooth=8, seed=3610 + i)

    T = top

    def rel(pts_):
        return [(T[0] + x, T[1] + y) for x, y in pts_]

    # ---- bronze head: pierced spear-point above, slender curved beak-blade to the left, hanging hu flange
    spear = rel([(0, -41), (-2.2, -35), (-4.8, -24), (-6.3, -14), (-5.2, -7), (5.2, -7), (6.3, -14), (4.8, -24), (2.2, -35)])
    blade = rel([(-3, -10), (-13, -14), (-27, -18), (-43, -20), (-57, -19), (-69, -15), (-80, -7.5), (-68, -8.2), (-52, -5.0), (-36, -2.0), (-20, 1.8), (-8, 4.2), (-3, 4.8)])
    flange = rel([(-4.2, 4), (-9.5, 8), (-12.5, 14), (-12.0, 20), (-10.2, 27), (-10.8, 34), (-8.6, 41), (-6.0, 44), (-5.0, 36), (-3.6, 26), (-2.2, 14), (-1.0, 5)])
    butt = rel([(4.2, -7.5), (11, -9.2), (17.5, -6.4), (15.5, -2.6), (4.2, 1.0)])
    socket = rel([(-5.4, -11), (5.4, -11), (6.2, -4), (5.1, 9), (4.3, 16), (-4.3, 16), (-5.1, 9), (-6.2, -4)])

    def pm(pl, blur=0.25):
        return p.poly(catmull(pl, samples=10, closed=True), blur=blur)

    m_spear = pm(spear)
    m_blade = pm(blade)
    m_flange = pm(flange)
    m_butt = pm(butt)
    m_socket = pm(socket)
    m_head = np.clip(m_spear + m_blade + m_flange + m_butt + m_socket, 0, 1)

    # old bronze, more grey-green than gold. Opaque gouache-like body with granulating patina.
    p.blend(m_head, "#66837e", 0.985, "normal")
    # broad shadow on lower/right surfaces
    low = m_head * (0.58 * smoothstep(T[1] - 16, T[1] + 15, p.Y) + 0.42 * smoothstep(T[0] - 12, T[0] + 8, p.X))
    p.wash(low, "#1f424c", 0.62, mottling=0.45, mottle_freq=20, seed=3650, grain=0.36)
    # verdigris blooms and pale worn high spots
    mott = p.fbm("bronze_pat", 24, 3651, 4, 0.55)
    pat = m_head * smoothstep(0.05, 1.3, mott)
    p.blend(pat, "#8cb5a5", 0.40, "normal")
    darkfleck = m_head * smoothstep(0.1, 1.3, -mott)
    p.wash(darkfleck, "#2e5459", 0.42, mottling=0.35, mottle_freq=30, seed=3652)

    # lit facets
    # blade upper bevel catches the sky: a long tapering streak of pale celadon
    bev = m_blade * np.exp(-((p.Y - (T[1] - 12.0 + (p.X - (T[0] - 42)) * 0.105)) / 2.6) ** 2) * smoothstep(T[0] - 82, T[0] - 14, p.X)
    p.blend(gaussian_filter(bev, 0.45 * p.ss), "#c3cbb0", 0.78, "normal")
    # warm sunset on the extreme upper-left bevel/tip
    warm_edge = m_blade * np.exp(-((p.Y - (T[1] - 16.5 + (p.X - (T[0] - 44)) * 0.14)) / 1.45) ** 2)
    p.blend(gaussian_filter(warm_edge, 0.4 * p.ss), "#efb486", 0.74, "normal")
    # spear point: left facet light warm grey-green, right facet deep teal
    lit_spear = m_spear * (1 - smoothstep(T[0] - 1.2, T[0] + 1.6, p.X)) * smoothstep(T[1] - 42, T[1] - 8, p.Y)
    p.blend(lit_spear, "#b8c6ad", 0.68, "normal")
    ridge = [(T[0] - 0.2, T[1] - 40), (T[0] - 0.6, T[1] - 26), (T[0] - 0.3, T[1] - 10)]
    p.stroke(ridge, [0.5, 1.1, 0.8, 0.4], "#294b51", 0.60, smooth=10, seed=3653)
    # flange lit edge, left side catches sky through mist
    fl_lit = m_flange * np.exp(-((p.X - (T[0] - 8.4 + (p.Y - T[1] - 15) * -0.07)) / 1.8) ** 2)
    p.blend(fl_lit, "#a8bca9", 0.58, "normal")
    # three tiny pierced holes on the hu flange
    for i, (hx, hy) in enumerate([(-8.2, 18), (-7.8, 25), (-7.4, 32)]):
        p.blend(p.ell(T[0] + hx, T[1] + hy, 1.25, 1.45, angle=8, blur=0.12), "#27464d", 0.78, "normal")
    # socket highlight along its left edge, dark right side
    p.stroke(rel([(-4.2, -8), (-4.6, 0), (-3.7, 9)]), [0.5, 0.95, 0.5], "#d4be98", 0.62, mode="normal", smooth=10, seed=3655)

    # ----- engraved ridges and contours (ink-brush lines, uneven pressure)
    for pl, ws, op, sd in [
        (blade, [1.2, 1.45, 1.55, 1.35, 1.1, 1.25, 1.55, 1.4, 1.55, 1.65, 1.5, 1.3], 0.86, 3660),
        (flange, [0.85, 1.25, 1.55, 1.45, 1.2, 1.25, 1.35, 1.15, 0.85, 0.7, 0.65, 0.7], 0.82, 3661),
        (spear, [1.15, 1.25, 1.25, 1.15, 0.95, 1.05, 1.25, 1.3, 1.15], 0.84, 3662),
        (socket, [0.8, 0.9, 1.0, 1.1, 1.05, 0.95, 0.9, 0.8], 0.78, 3663),
        (butt, [0.7, 1.1, 1.2, 1.05, 0.8, 0.6], 0.78, 3664),
    ]:
        c = catmull(rel(pl), samples=10, closed=True)
        p.stroke(np.vstack([c, c[:1]]), ws, "#15313d", op, rough=0.22, grain=0.25, seed=sd, dry=0.05, blur=0.08)
    # midrib of the blade: a delicate ridge sweeping into the tip
    p.stroke(rel([(-5, -4.0), (-17, -6.2), (-31, -7.4), (-48, -7.9), (-64, -8.2), (-76, -8.6)]), [0.35, 0.9, 1.05, 0.85, 0.65, 0.2], "#284d54", 0.62, smooth=14, seed=3670)
    p.stroke(rel([(-5, -5.5), (-17, -8.0), (-31, -9.2), (-48, -9.8), (-64, -10.0), (-74, -9.6)]), [0.25, 0.65, 0.7, 0.6, 0.4, 0.15], "#e7d6b1", 0.44, mode="normal", smooth=14, seed=3671)

    # ----- tassel: bound below the flange on the shaft; hangs as one cohesive cinnabar plume, lifting left
    knot = np.array([T[0] - 0.2, T[1] + 48.0])
    # soft halo of colour first
    centre = [tuple(knot), (knot[0] - 1.2, knot[1] + 7), (knot[0] - 3.8, knot[1] + 14), (knot[0] - 8.5, knot[1] + 21), (knot[0] - 15.5, knot[1] + 26), (knot[0] - 23.5, knot[1] + 27.5), (knot[0] - 28.5, knot[1] + 24.5)]
    p.stroke(centre, [4.8, 8.8, 10.0, 9.0, 7.0, 4.1, 0.8], "#a54a38", 0.93, mode="normal", smooth=20, grain=0.35, dry=0.16, blur=0.32, seed=3690)
    p.stroke(np.array(centre) + np.array([-0.7, -0.7]), [2.0, 4.1, 4.6, 4.0, 2.6, 1.4, 0.3], "#cf6e4e", 0.58, mode="normal", smooth=20, grain=0.3, dry=0.26, seed=3691)
    p.stroke(np.array(centre) + np.array([1.1, 1.0]), [1.0, 2.6, 3.3, 3.0, 2.2, 1.1, 0.2], "#70343a", 0.52, mode="normal", smooth=20, dry=0.26, seed=3692)
    # individual threads following the plume, kept inside the bundle silhouette
    for i in range(15):
        off = (i - 7) / 7.0
        fan = rng.uniform(0.72, 1.22)
        xs = [knot[0] + off * 1.8, knot[0] - 0.5 + off * 3.3 * fan, knot[0] - 3.6 + off * 5.6 * fan, knot[0] - 10 + off * 6.3 * fan, knot[0] - 19.5 + off * 5.0 * fan, knot[0] - 27.5 + off * 2.3]
        ys = [knot[1] + 2.0 + abs(off) * 0.8, knot[1] + 8 + abs(off) * 0.5, knot[1] + 15 + abs(off) * 0.5, knot[1] + 21.5 + abs(off) * 0.3, knot[1] + 26.5 + abs(off) * 0.2, knot[1] + 25.5 + abs(off) * 0.8]
        pts_ = list(zip(xs, ys))
        col_ = ["#d57a59", "#b85641", "#8a3a36", "#c3644a"][i % 4]
        p.stroke(pts_, [0.45, 0.82, 0.85, 0.75, 0.55, 0.12], col_, rng.uniform(0.32, 0.68), mode="normal", smooth=16, dry=rng.uniform(0.1, 0.35), seed=3700 + i)
    # cord binding: three tight turns + a loose end
    for i in range(3):
        yy = knot[1] - 3.4 + i * 2.2
        p.stroke([(knot[0] - 3.6, yy + 0.8), (knot[0] - 0.3, yy - 0.6), (knot[0] + 3.7, yy + 0.5)], [0.65, 1.25, 0.6], "#5e3034", 0.82, smooth=10, seed=3720 + i)
        p.stroke([(knot[0] - 3.3, yy + 0.35), (knot[0] - 0.2, yy - 1.05), (knot[0] + 2.5, yy - 0.1)], [0.28, 0.56, 0.25], "#e2a07e", 0.60, mode="normal", smooth=10, seed=3725 + i)
    p.stroke([(knot[0] + 3.0, knot[1] - 1.5), (knot[0] + 7.2, knot[1] - 4.0), (knot[0] + 10.5, knot[1] - 1.2), (knot[0] + 10.9, knot[1] + 4.5)], [0.8, 1.05, 0.9, 0.25], "#a64e3c", 0.72, mode="normal", smooth=14, seed=3730)
    return (grip[0], grip[1])


def redraw_front_rail(p):
    """Near gunwale passes in front of the seated body."""
    far, near, bot = bs.boat_paths()
    p.stroke(near, [2.6, 2.7, 2.3, 2.0, 1.9, 1.65, 1.55, 1.5, 1.4, 1.35, 1.2, 1.05, 0.85, 0.75, 0.65], "#223742", 0.92, rough=0.3, grain=0.2, seed=3892)
    p.stroke(near + np.array([0, -1.9]), [0.3, 1.0, 1.2, 1.1, 0.9, 0.75, 0.65, 0.5, 0.4, 0.35, 0.3, 0.25, 0.2, 0.16, 0.12], "#e0c39b", 0.44, mode="normal", dry=0.15, seed=3893)


def draw_pauldron(p):
    """Weathered lamellar shoulder guard on the weapon arm: three overlapping leather lames."""
    plates = [
        ([(1204, 760), (1215, 757), (1228, 763), (1240, 775), (1245, 789), (1230, 787), (1214, 782), (1204, 772)], "#203d4e", "#b78b73"),
        ([(1210, 782), (1227, 786), (1243, 790), (1250, 801), (1255, 817), (1239, 811), (1223, 804), (1209, 794)], "#284653", "#c39479"),
        ([(1212, 798), (1227, 805), (1242, 810), (1253, 821), (1259, 836), (1244, 830), (1228, 823), (1211, 812)], "#213d4d", "#bd8e75"),
    ]
    rng = np.random.default_rng(3801)
    for i, (pts, col, rim) in enumerate(plates):
        cm = catmull(pts, samples=12, closed=True)
        m = p.poly(cm, blur=0.35)
        # mottled worn hide with dark wet-pooled lower half
        tex = 1 + 0.1 * p.fbm("pauldtex", 23, 3810 + i, 3, 0.55)
        p.blend(m, np.clip(hexrgb(col) * tex[..., None], 0, 1), 0.975, "normal")
        # warm reflected glow along upper outer lobe
        glow = m * smoothstep(753 + i * 17, 779 + i * 15, p.Y) * (1 - smoothstep(779 + i * 15, 798 + i * 13, p.Y)) * smoothstep(1205, 1234, p.X)
        p.blend(gaussian_filter(glow, 1.2 * p.ss), "#a37f71", 0.34, "normal")
        p.wash(m * smoothstep(772 + i * 15, 790 + i * 15, p.Y), "#0e2838", 0.58, mottling=0.42, mottle_freq=14, seed=3820 + i, grain=0.3)
        # edge: dark ink with a thin warm rim on the right (sunset-facing) shoulder arc
        p.stroke(np.vstack([cm, cm[:1]]), [0.9, 1.25, 1.5, 1.55, 1.45, 1.6, 1.35, 1.05, 0.8] if len(pts) == 8 else [0.9, 1.25, 1.5, 1.55, 1.45, 1.35, 1.05, 0.8], "#102734", 0.88, rough=0.22, grain=0.22, seed=3830 + i)
        # raised rolled edge on the upper lip of each lame
        top_edge = cm[: int(len(cm) * 0.55)]
        p.stroke(top_edge, [0.5, 1.15, 1.5, 1.25, 0.65, 0.35], rim, 0.60 - i * 0.07, mode="normal", dry=0.18, seed=3840 + i)
        p.stroke(np.asarray(top_edge) + np.array([0, 1.45]), [0.3, 0.8, 1.0, 0.8, 0.3], "#0d2534", 0.62, dry=0.1, seed=3845 + i)
        # stitched / riveted details
        riv = [(1212 + i * 1.5, 765 + i * 17.0), (1222 + i * 2.2, 768 + i * 17.0), (1235 + i * 1.6, 778 + i * 15.5)]
        for j, (rx, ry) in enumerate(riv):
            p.blend(p.ell(rx, ry, 1.55, 1.45, blur=0.2), "#0a202c", 0.75, "normal")
            p.blend(p.ell(rx - 0.25, ry - 0.25, 0.9, 0.8, blur=0.12), "#d2a27f", 0.78, "normal")
            # tiny lacing groove below rivet
            p.stroke([(rx, ry + 2), (rx + 1.0, ry + 5.2), (rx + 2.1, ry + 7.8)], [0.3, 0.85, 0.2], "#0d2430", 0.55, smooth=8, seed=3850 + i * 3 + j)
    # a torn leather tie at the shoulder, very small rust accent
    p.stroke([(1211, 770), (1205, 774), (1200, 779), (1197, 785), (1191, 787)], [1.6, 2.4, 2.0, 1.4, 0.4], "#8f4a3c", 0.82, mode="normal", smooth=14, dry=0.22, seed=3860)
    p.stroke([(1211, 770), (1206, 774), (1202, 778)], [0.35, 0.7, 0.25], "#d78f6e", 0.55, mode="normal", smooth=10, seed=3861)


def draw_veteran(p):
    m_cloak = draw_cloak(p)
    draw_pauldron(p)
    draw_collar(p)
    draw_head(p)
    draw_hat(p)
    # dry shaft first; then the hand lays over it
    # hand grip position follows shaft param
    base = (1291.0, 901.0); grip = (1272.5, 838.5); top = (1217.0, 580.0)
    draw_halberd(p, base=base, grip=grip, top=top)
    draw_grip(p, (1272.5, 839.5))
    redraw_front_rail(p)
