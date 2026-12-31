"""Wind-combed riverside reeds: brush-drawn stems, bladed leaves and feathered plumes."""
from __future__ import annotations
import math
import numpy as np
from scipy.ndimage import gaussian_filter
from artlib import hexrgb, smoothstep, catmull, resample

TAU = math.tau


def curved_path(start, length, theta0, theta1, n=26, bend_bias=1.0):
    """Integrate a heading that turns from theta0 to theta1; angles in radians, screen coords."""
    xs, ys = [start[0]], [start[1]]
    for i in range(n):
        t = (i + 0.5) / n
        # ease-in-out turn; bias controls how late the arc bends over
        te = t ** bend_bias
        th = theta0 + (theta1 - theta0) * (te * te * (3 - 2 * te))
        xs.append(xs[-1] + math.cos(th) * length / n)
        ys.append(ys[-1] + math.sin(th) * length / n)
    return np.stack([xs, ys], axis=1).astype(np.float32)


def leaf(p, start, length, th0_deg, th1_deg, wmax, color, opacity, mode="multiply", seed=0, dry=0.3, blur=0.08, bend=1.0, vein=False, grain=0.25):
    n = 30
    pts = curved_path(start, length, math.radians(th0_deg), math.radians(th1_deg), n=n, bend_bias=bend)
    u = np.linspace(0, 1, n + 1)
    # lanceolate blade: narrow petiole, widest around 38%, long hair tip
    prof = np.clip(np.sin(np.pi * np.clip(u, 0, 1) ** 0.8), 0, 1) ** 0.82
    prof *= (0.58 + 0.42 * (1 - u) ** 0.6)
    ws = (0.25 + wmax * prof).astype(np.float32)
    ws[-1] = 0.06
    ws[0] = 0.35
    p.stroke(pts, ws, color, opacity, mode=mode, dry=dry, grain=grain, blur=blur, seed=seed)
    if vein and wmax > 2.4:
        # slightly off-centre midrib: dark hairline on the shaded side, paler streak on sunlit blades
        vp = pts.copy()
        vp[:, 1] += 0.3 * np.sin(np.linspace(0, 5, len(vp)) + seed)
        p.stroke(vp[: int(len(vp) * 0.86)], [0.18, 0.55, 0.5, 0.18], color, min(0.9, opacity * 0.56), mode="multiply", dry=0.35, seed=seed + 100)
        if mode == "normal" or color in ("#405f6b", "#315363", "#385d6b"):
            hl = pts[: int(len(pts) * 0.72)] + np.array([0.0, -0.55])
            p.stroke(hl, [0.15, 0.5, 0.42, 0.12], "#d8c7a3", 0.25 + opacity * 0.15, mode="normal", dry=0.2, seed=seed + 101)
    return pts


def stem(p, base, height, lean, wobble=0.0, w0=2.2, color="#244554", opacity=0.8, seed=0, dry=0.25, blur=0.06, mode="multiply", nodes=None):
    """A reed culm: gentle S-curve, thicker near root, tapering into the panicle."""
    bx, by = base
    rng = np.random.default_rng(seed)
    n = 16
    us = np.linspace(0, 1, n + 1)
    xs = bx + lean * us ** 1.25 + wobble * np.sin(us * math.pi * 1.3 + rng.uniform(0, 2)) * us + rng.normal(0, 0.16, n + 1) * us
    ys = by - height * us
    pts = np.stack([xs, ys], axis=1).astype(np.float32)
    ws = w0 * (1 - 0.67 * us ** 1.2)
    ws[-1] = max(0.35, w0 * 0.22)
    p.stroke(pts, ws, color, opacity, mode=mode, dry=dry, grain=0.3, blur=blur, seed=seed)
    # pale lit side of the culm
    if w0 > 1.6:
        p.stroke(pts[:-2] + np.array([-w0 * 0.23, 0]), ws[:-2] * 0.34, "#e2d1ae", 0.32, mode="normal", dry=0.35, seed=seed + 1)
    return pts


def plume(p, pts, t_attach=0.94, length=64, width=18, lean_dir=-1, color="#8f8270", light="#e2cfac", dark="#5d6b69", opacity=0.72, seed=0, soft=True, scale=1.0):
    """Feathered seed-head: soft wet dab underloaf + dozens of fine wind-brushed awns."""
    rng = np.random.default_rng(seed)
    # find attach point at fraction of stem path
    i0 = int(t_attach * (len(pts) - 1))
    ax, ay = pts[i0]
    # tangent near top continues upward-left
    h0 = math.atan2(pts[-1][1] - pts[i0][1], pts[-1][0] - pts[i0][0])
    # rachis curling over with the wind
    rachis = curved_path((ax, ay), length * scale, h0 - 0.05, h0 - 1.55 * abs(lean_dir), n=20, bend_bias=1.35)
    # soft under-wash shadow and warm colour mass
    uw = np.sin(np.linspace(0, math.pi, len(rachis))) ** 0.8
    if soft:
        p.stroke(rachis, (1.5 + width * scale * 0.68 * uw).astype(np.float32), color, opacity * 0.36, mode="multiply", blur=1.1, dry=0.2, seed=seed + 1)
        p.stroke(rachis + np.array([-1.2, -1.6]), (0.8 + width * scale * 0.48 * uw).astype(np.float32), light, opacity * 0.36, mode="normal", blur=0.5, dry=0.45, seed=seed + 2)
    # central awn spine
    p.stroke(rachis, [0.9, 1.15, 0.95, 0.7, 0.35], dark, opacity * 0.76, mode="multiply", dry=0.22, seed=seed + 3)
    # branching awns: draw backward from various points along the rachis, upper side paler, lower side darker
    nst = max(16, int(length * 0.46))
    for k in range(nst):
        u = rng.uniform(0.04, 0.98) ** 0.88
        idx = min(len(rachis) - 2, int(u * (len(rachis) - 1)))
        px, py = rachis[idx]
        tx = rachis[idx + 1][0] - rachis[idx][0]
        ty = rachis[idx + 1][1] - rachis[idx][1]
        th = math.atan2(ty, tx)
        side = -1 if k % 2 else 1
        # branches fan mostly upward-sideways around the curved rachis
        spread = rng.uniform(0.55, 1.45) * side
        # droop more toward distal end
        ang0 = th + spread
        ll = rng.uniform(0.25, 0.62) * width * scale * (0.45 + 0.75 * math.sin(math.pi * u))
        # bend branchlet toward rachis tip / downwind
        end_ang = ang0 - lean_dir * rng.uniform(0.2, 0.65)
        xs, ys = [px], [py]
        for j in range(7):
            t = (j + 1) / 7
            a = ang0 + (end_ang - ang0) * t
            xs.append(xs[-1] + ll / 7 * math.cos(a))
            ys.append(ys[-1] + ll / 7 * math.sin(a))
        bp = np.stack([xs, ys], axis=1)
        if side < 0:
            colr = light if k % 5 else "#f1e2c5"
            op = opacity * rng.uniform(0.36, 0.82)
            mode = "normal"
        else:
            colr = dark if k % 4 else color
            op = opacity * rng.uniform(0.26, 0.68)
            mode = "multiply"
        p.stroke(bp, [0.3, 1.0, 0.9, 0.55, 0.1], colr, op, mode=mode, dry=rng.uniform(0.1, 0.45), blur=0.06, seed=seed + 20 + k)
        # a few tiny seed dots / sparkles along the strands
        if k % 6 == 0 and soft:
            rr = rng.uniform(0.45, 1.0) * scale
            p.stroke([bp[4], bp[4] + np.array([rr, -rr * 0.5])], [rr * 1.3, 0.2], colr, op * 0.85, mode=mode, blur=0.12, seed=seed + 200 + k)
    return rachis


def draw_cluster(p, items, seed=0, back=False):
    """items: list of dicts describing culms; leaves are generated along each culm."""
    rng = np.random.default_rng(seed)
    # stems first (so leaves cross them naturally)
    all_pts = []
    for i, it in enumerate(items):
        all_pts.append((it, stem(p, **{k: v for k, v in it.items() if k not in ("leaves", "plume_cfg", "plume")})))
    for i, (it, pts) in enumerate(all_pts):
        if it.get("plume", False):
            cfg = dict(length=60, width=17, color="#8f8270", light="#e0cba8", dark="#5c6d6b", opacity=0.68, scale=1.0)
            cfg.update(it.get("plume_cfg", {}))
            # plume springs from near the top of the stem
            t0 = cfg.pop("t_attach", 0.88)
            plume(p, pts, t_attach=t0, seed=seed * 17 + i * 13, **cfg)
        # blades at nodes; offsets measured in pixels below top
        for j, lf in enumerate(it.get("leaves", [])):
            # place along stem
            u = lf.get("u", rng.uniform(0.28, 0.9))
            idx = int(np.clip(u * (len(pts) - 1), 1, len(pts) - 1))
            start = pts[idx]
            leaf(p, start, lf["len"], lf["a0"], lf["a1"], lf["w"], lf["col"], lf["op"], mode=lf.get("mode", "multiply"),
                 seed=seed * 31 + i * 97 + j * 7, dry=lf.get("dry", 0.3), blur=lf.get("blur", 0.08), bend=lf.get("bend", 1.0),
                 vein=lf.get("vein", False), grain=0.25)


def build_reeds(p):
    rng = np.random.default_rng(7001)
    # ---------------------------------------------------------------- far, mist-softened growth at right edge
    far_cols = ["#7f9a9b", "#88a3a1", "#6f8d93", "#98aaa2"]
    far_items = []
    for i in range(16):
        bx = rng.uniform(1435, 1690)
        by = rng.uniform(968, 1005)
        h = rng.uniform(150, 285)
        lean = rng.uniform(-72, -12)
        col = far_cols[i % 4]
        it = dict(base=(bx, by), height=h, lean=lean, wobble=rng.uniform(4, 12), w0=rng.uniform(0.85, 1.45), color=col, opacity=rng.uniform(0.30, 0.54), seed=7100 + i, dry=0.25, blur=0.28, mode="multiply")
        leaves = []
        for j in range(rng.integers(2, 4)):
            leaves.append(dict(u=rng.uniform(0.32, 0.86), len=rng.uniform(35, 85), a0=rng.uniform(-100, -76), a1=rng.uniform(-175, -120), w=rng.uniform(2.1, 4.0), col=col, op=rng.uniform(0.34, 0.56), mode="multiply", dry=0.35, blur=0.3))
        it["leaves"] = leaves
        if i % 4 == 0:
            it["plume"] = True
            it["plume_cfg"] = dict(length=rng.uniform(38, 54), width=rng.uniform(9, 13), color="#a89c87", light="#f0e2c7", dark="#7b8982", opacity=0.48)
        far_items.append(it)
    draw_cluster(p, far_items, seed=7001)

    # ---------------------------------------------------------------- middle: cooler blue-green reed bed
    mid_cols = ["#31596b", "#3e6775", "#496f79", "#2e5364", "#547b80"]
    mid_items = []
    for i in range(14):
        bx = rng.uniform(1418, 1690)
        by = rng.uniform(1004, 1048)
        h = rng.uniform(185, 355)
        lean = rng.uniform(-105, -25)
        col = mid_cols[i % len(mid_cols)]
        it = dict(base=(bx, by), height=h, lean=lean, wobble=rng.uniform(5, 16), w0=rng.uniform(1.45, 2.6), color=col, opacity=rng.uniform(0.58, 0.82), seed=7200 + i, dry=0.24, blur=0.07, mode="multiply")
        leaves = []
        # alternate sides with different arching shapes
        nl = int(rng.integers(3, 6))
        for j in range(nl):
            side = j % 2
            u = rng.uniform(0.20, 0.88)
            ln = rng.uniform(55, 138) * (0.65 + 0.45 * (1 - u))
            if side == 0:  # windward left arch
                a0 = rng.uniform(-112, -82); a1 = rng.uniform(-208, -150)
            else:  # right leaves bending over to wind
                a0 = rng.uniform(-82, -55); a1 = rng.uniform(-158, -95)
            warm = rng.random() < 0.16
            leaves.append(dict(u=u, len=ln, a0=a0, a1=a1, w=rng.uniform(3.3, 6.4), col="#9b8567" if warm else col, op=rng.uniform(0.48, 0.78), mode="multiply", dry=rng.uniform(0.18, 0.42), blur=0.07, bend=rng.uniform(0.8, 1.45), vein=True))
        it["leaves"] = leaves
        if i % 3 == 0:
            it["plume"] = True
            it["plume_cfg"] = dict(length=rng.uniform(52, 76), width=rng.uniform(13, 19), color="#8c7864", light="#ecd3a9", dark="#655f58", opacity=0.66)
        mid_items.append(it)
    draw_cluster(p, mid_items, seed=7200)

    # ---------------------------------------------------------------- foreground: a few confident dark blades framing the corner
    fg_cols = ["#203f50", "#294b5b", "#345a67"]
    fg_items = [
        dict(base=(1568, 1074), height=386, lean=-58, wobble=11, w0=2.75, color="#203f50", opacity=0.88, seed=7310, dry=0.2, blur=0.05, mode="multiply", plume=False),
        dict(base=(1594, 1060), height=308, lean=-36, wobble=13, w0=2.35, color="#294b5b", opacity=0.82, seed=7311, dry=0.25, blur=0.05, mode="multiply"),
        dict(base=(1514, 1070), height=262, lean=-46, wobble=9, w0=2.3, color="#2d4f5f", opacity=0.86, seed=7312, dry=0.22, blur=0.05, mode="multiply"),
        dict(base=(1492, 1064), height=175, lean=-28, wobble=6, w0=1.95, color="#3a5d6a", opacity=0.76, seed=7313, dry=0.26, blur=0.05, mode="multiply"),
        dict(base=(1616, 1090), height=372, lean=-52, wobble=15, w0=2.6, color="#1f3d4d", opacity=0.88, seed=7314, dry=0.2, blur=0.05, mode="multiply"),
    ]
    # authored broad leaves for foreground: long, ink-loaded at root, bleaching into dry brush at tip
    fg_items[0]["leaves"] = [
        dict(u=0.16, len=174, a0=-104, a1=-191, w=9.0, col="#224655", op=0.83, mode="multiply", dry=0.28, blur=0.07, bend=1.3, vein=True),
        dict(u=0.31, len=142, a0=-76, a1=-148, w=8.2, col="#345b69", op=0.78, mode="multiply", dry=0.32, blur=0.07, bend=1.15, vein=True),
        dict(u=0.49, len=127, a0=-110, a1=-222, w=7.2, col="#2a4f5f", op=0.80, mode="multiply", dry=0.35, blur=0.07, bend=1.4, vein=True),
        dict(u=0.67, len=89, a0=-90, a1=-188, w=6.0, col="#3c616b", op=0.76, mode="multiply", dry=0.32, blur=0.07, bend=1.1, vein=True),
    ]
    fg_items[0]["plume"] = True
    fg_items[0]["plume_cfg"] = dict(length=82, width=23, color="#8d7862", light="#f0d8ad", dark="#5f5e58", opacity=0.78, t_attach=0.83, scale=1.03)
    fg_items[1]["leaves"] = [
        dict(u=0.22, len=168, a0=-112, a1=-202, w=8.0, col="#274b5b", op=0.78, mode="multiply", dry=0.34, blur=0.07, bend=1.27, vein=True),
        dict(u=0.48, len=112, a0=-83, a1=-164, w=6.8, col="#3e6470", op=0.72, mode="multiply", dry=0.38, blur=0.07, bend=1.1, vein=True),
    ]
    fg_items[1]["plume"] = True
    fg_items[1]["plume_cfg"] = dict(length=73, width=20, color="#927e68", light="#f0d9b3", dark="#66635b", opacity=0.72, t_attach=0.80)
    fg_items[2]["leaves"] = [
        dict(u=0.25, len=138, a0=-106, a1=-196, w=7.8, col="#2d5261", op=0.82, mode="multiply", dry=0.28, blur=0.07, bend=1.32, vein=True),
        dict(u=0.56, len=106, a0=-126, a1=-215, w=6.5, col="#396171", op=0.77, mode="multiply", dry=0.3, blur=0.07, bend=1.25, vein=True),
        dict(u=0.78, len=70, a0=-72, a1=-156, w=5.4, col="#4a7078", op=0.68, mode="multiply", dry=0.35, blur=0.07, bend=1.15, vein=True),
    ]
    fg_items[2]["plume"] = True
    fg_items[2]["plume_cfg"] = dict(length=67, width=18, color="#9a8169", light="#f4dcb4", dark="#6e665e", opacity=0.74, t_attach=0.82)
    fg_items[3]["leaves"] = [
        dict(u=0.34, len=102, a0=-100, a1=-192, w=6.6, col="#315765", op=0.76, mode="multiply", dry=0.33, blur=0.07, bend=1.28, vein=True),
        dict(u=0.72, len=82, a0=-120, a1=-218, w=5.9, col="#416672", op=0.70, mode="multiply", dry=0.3, blur=0.07, bend=1.2, vein=True),
    ]
    fg_items[4]["leaves"] = [
        dict(u=0.19, len=180, a0=-70, a1=-143, w=8.8, col="#234757", op=0.82, mode="multiply", dry=0.33, blur=0.07, bend=1.16, vein=True),
        dict(u=0.45, len=131, a0=-102, a1=-216, w=7.4, col="#315666", op=0.80, mode="multiply", dry=0.36, blur=0.07, bend=1.34, vein=True),
    ]
    fg_items[4]["plume"] = True
    fg_items[4]["plume_cfg"] = dict(length=86, width=24, color="#8a7560", light="#efd4a9", dark="#5d5c58", opacity=0.78, t_attach=0.83)
    draw_cluster(p, fg_items, seed=7300)

    # a scattering of broken leaves drifting low over the water at bottom right (foreground motion)
    for i in range(7):
        x = rng.uniform(1368, 1592)
        y = rng.uniform(906, 992)
        L = rng.uniform(18, 44)
        th0 = rng.uniform(-30, 15)
        th1 = th0 + rng.uniform(-75, -22)
        leaf(p, (x, y), L, th0, th1, rng.uniform(2.5, 5.2), ["#a0896d", "#496e78", "#b09777", "#395f6e"][i % 4], rng.uniform(0.24, 0.52), mode="multiply", seed=7450 + i, dry=0.4, blur=0.14, bend=1.15)


def draw_reeds(p):
    build_reeds(p)
