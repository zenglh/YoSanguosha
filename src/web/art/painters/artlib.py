"""Small procedural ink-and-wash paintbox for the round-3 proof.

Nothing here ships with the product. The illustration is authored stroke by
stroke in target-space coordinates (1600 x 1000), rasterised at 2x, then
reduced with Lanczos. All randomness is seeded.
"""
from __future__ import annotations

import math
import os
from functools import lru_cache

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import gaussian_filter, distance_transform_edt

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
FONT_SERIF = r"C:\Windows\Fonts\NotoSerifSC-VF.ttf"
FONT_SANS = r"C:\Windows\Fonts\NotoSansSC-VF.ttf"
FONT_KAI = r"C:\Windows\Fonts\simkai.ttf"


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255.0


def mix(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def catmull(points, samples=14, closed=False):
    """Centripetal-ish Catmull-Rom interpolation of an authored control polyline."""
    pts = np.asarray(points, dtype=np.float32)
    if len(pts) < 3:
        return pts
    if closed:
        ext = np.vstack([pts[-1], pts, pts[0], pts[1]])
    else:
        ext = np.vstack([pts[0] * 2 - pts[1], pts, pts[-1] * 2 - pts[-2]])
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for j in range(samples):
            t = j / samples
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t +
                              (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                              (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    if not closed:
        out.append(pts[-1])
    return np.asarray(out, dtype=np.float32)


def resample(pts, step=1.0):
    pts = np.asarray(pts, dtype=np.float32)
    seg = np.sqrt(((pts[1:] - pts[:-1]) ** 2).sum(axis=1))
    d = np.concatenate([[0], np.cumsum(seg)])
    n = max(2, int(d[-1] / step) + 1)
    s = np.linspace(0, d[-1], n)
    x = np.interp(s, d, pts[:, 0])
    y = np.interp(s, d, pts[:, 1])
    return np.stack([x, y], axis=1)


class Painting:
    def __init__(self, w=1600, h=1000, ss=2, bg="#f1ead9"):
        self.w, self.h, self.ss = w, h, ss
        self.W, self.H = w * ss, h * ss
        self.rgb = np.ones((self.H, self.W, 3), dtype=np.float32) * hexrgb(bg).astype(np.float32)
        self._cache = {}
        self.yy, self.xx = np.mgrid[0:self.H, 0:self.W].astype(np.float32)
        self.X = self.xx / ss
        self.Y = self.yy / ss
        self.rng = np.random.default_rng(20261231)

    # ---------------------------------------------------------------- noise
    def _noise(self, key, freq, seed, octaves=1, persist=0.5, sx=1.0, sy=1.0):
        k = ("n", key, freq, seed, octaves, persist, sx, sy)
        # only explicit reusable textures live in _cache; one-off noise is returned and released
        rng = np.random.default_rng(seed)
        acc = np.zeros((self.H, self.W), np.float32)
        amp, norm = 1.0, 0.0
        for o in range(octaves):
            f = freq * (2 ** o)
            gx = max(2, int(f * sx) + 2)
            gy = max(2, int(f * sy) + 2)
            small = rng.standard_normal((gy, gx)).astype(np.float32)
            big = cv2.resize(small, (self.W, self.H), interpolation=cv2.INTER_CUBIC)
            acc += amp * big
            norm += amp
            amp *= persist
        acc /= norm
        return acc

    def fbm(self, key, freq=3, seed=1, octaves=4, persist=0.5, sx=1.0, sy=1.0):
        n = self._noise(key, freq, seed, octaves, persist, sx, sy)
        return n

    def grain(self, key="paper"):
        if key in self._cache:
            return self._cache[key]
        rng = np.random.default_rng(117)
        g = rng.standard_normal((self.H, self.W)).astype(np.float32)
        if key == "paper":
            g = gaussian_filter(g, 0.55 * self.ss)
            g += 0.6 * gaussian_filter(rng.standard_normal((self.H, self.W)).astype(np.float32), 1.6 * self.ss)
        elif key == "pigment":
            g = gaussian_filter(g, 0.8 * self.ss)
            g += 0.5 * gaussian_filter(rng.standard_normal((self.H, self.W)).astype(np.float32), 2.8 * self.ss)
        g = (g - g.mean()) / (g.std() + 1e-6)
        self._cache[key] = g
        return g

    def warp(self, arr, dx=0.0, dy=0.0):
        """Sample arr displaced by (dx,dy) target pixels."""
        gx = self.xx + dx * self.ss
        gy = self.yy + dy * self.ss
        return cv2.remap(arr.astype(np.float32), gx, gy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    # ---------------------------------------------------------------- masks
    def poly(self, points, blur=0.0):
        m = np.zeros((self.H, self.W), np.uint8)
        pts = (np.asarray(points, np.float32) * self.ss).round().astype(np.int32)
        cv2.fillPoly(m, [pts], 255)
        a = m.astype(np.float32) / 255.0
        if blur > 0:
            a = gaussian_filter(a, blur * self.ss)
        return a

    def ell(self, cx, cy, rx, ry, angle=0.0, blur=0.0):
        ss = self.ss
        # rasterise inside a local bounding box (large speed-up for small dabs)
        r = max(rx, ry)
        pad = int(math.ceil(blur * ss * 4)) + 3 if blur > 0 else 3
        x0 = max(0, int(math.floor((cx - r) * ss)) - pad); x1 = min(self.W, int(math.ceil((cx + r) * ss)) + pad + 1)
        y0 = max(0, int(math.floor((cy - r) * ss)) - pad); y1 = min(self.H, int(math.ceil((cy + r) * ss)) + pad + 1)
        out = np.zeros((self.H, self.W), np.float32)
        if x1 <= x0 or y1 <= y0:
            return out
        m = np.zeros((y1 - y0, x1 - x0), np.uint8)
        cv2.ellipse(m, (int(round(cx * ss)) - x0, int(round(cy * ss)) - y0),
                    (max(1, int(round(rx * ss))), max(1, int(round(ry * ss)))),
                    angle, 0, 360, 255, -1, cv2.LINE_AA)
        a = m.astype(np.float32) / 255.0
        if blur > 0:
            a = gaussian_filter(a, blur * ss)
        out[y0:y1, x0:x1] = a
        return out

    def ribbon(self, pts, widths, closed=False, taper_in=0.0, taper_out=0.0, blur=0.0, resample_step=None, smooth=0):
        """Calligraphic ribbon. widths = full width in target px; scalar or per-control-point."""
        p = np.asarray(pts, np.float32)
        if smooth:
            p = catmull(p, samples=smooth, closed=closed)
        if resample_step:
            p = resample(p, resample_step)
        n = len(p)
        w = np.asarray(widths, np.float32)
        if w.ndim == 0:
            ww = np.full(n, float(w), np.float32)
        else:
            # widths authored per control point -> interpolate along index
            u = np.linspace(0, 1, n)
            ww = np.interp(u, np.linspace(0, 1, len(w)), w).astype(np.float32)
        if taper_in > 0 or taper_out > 0:
            t = np.linspace(0, 1, n)
            if taper_in > 0:
                ww *= np.clip(t / taper_in, 0, 1) ** 0.7
            if taper_out > 0:
                ww *= np.clip((1 - t) / taper_out, 0, 1) ** 0.7
        if n < 2:
            return np.zeros((self.H, self.W), np.float32)
        tang = np.gradient(p, axis=0)
        ln = np.sqrt((tang ** 2).sum(axis=1, keepdims=True)) + 1e-6
        tang = tang / ln
        nor = np.stack([-tang[:, 1], tang[:, 0]], axis=1)
        left = p + nor * ww[:, None] * 0.5
        right = p - nor * ww[:, None] * 0.5
        polypts = np.vstack([left, right[::-1]]) if not closed else np.vstack([left])
        m = np.zeros((self.H, self.W), np.uint8)
        pts_px = (polypts * self.ss).round().astype(np.int32)
        if closed:
            cv2.fillPoly(m, [pts_px], 255, cv2.LINE_AA)
        else:
            cv2.fillPoly(m, [pts_px], 255, cv2.LINE_AA)
        a = m.astype(np.float32) / 255.0
        if blur > 0:
            a = gaussian_filter(a, blur * self.ss)
        return a

    def ribbon_local(self, pts, widths, closed=False, taper_in=0.0, taper_out=0.0, blur=0.0, resample_step=None, smooth=0):
        """Same geometry as ribbon(), but rasterised only inside its bounding box."""
        p = np.asarray(pts, np.float32)
        if smooth:
            p = catmull(p, samples=smooth, closed=closed)
        if resample_step:
            p = resample(p, resample_step)
        n = len(p)
        w = np.asarray(widths, np.float32)
        if w.ndim == 0:
            ww = np.full(n, float(w), np.float32)
        else:
            u = np.linspace(0, 1, n)
            ww = np.interp(u, np.linspace(0, 1, len(w)), w).astype(np.float32)
        if taper_in > 0 or taper_out > 0:
            t = np.linspace(0, 1, n)
            if taper_in > 0:
                ww *= np.clip(t / taper_in, 0, 1) ** 0.7
            if taper_out > 0:
                ww *= np.clip((1 - t) / taper_out, 0, 1) ** 0.7
        tang = np.gradient(p, axis=0)
        ln = np.sqrt((tang ** 2).sum(axis=1, keepdims=True)) + 1e-6
        tang = tang / ln
        nor = np.stack([-tang[:, 1], tang[:, 0]], axis=1)
        left = p + nor * ww[:, None] * 0.5
        right = p - nor * ww[:, None] * 0.5
        polypts = np.vstack([left, right[::-1]])
        ss = self.ss
        pad = max(2, int(math.ceil(blur * ss * 4)) + 2)
        x0 = max(0, int(math.floor(polypts[:, 0].min() * ss)) - pad)
        x1 = min(self.W, int(math.ceil(polypts[:, 0].max() * ss)) + pad + 1)
        y0 = max(0, int(math.floor(polypts[:, 1].min() * ss)) - pad)
        y1 = min(self.H, int(math.ceil(polypts[:, 1].max() * ss)) + pad + 1)
        if x1 <= x0 or y1 <= y0:
            return None
        loc = polypts * ss - np.array([x0, y0], np.float32)
        m = np.zeros((y1 - y0, x1 - x0), np.uint8)
        cv2.fillPoly(m, [loc.round().astype(np.int32)], 255, cv2.LINE_AA)
        a = m.astype(np.float32) / 255.0
        if blur > 0:
            a = gaussian_filter(a, blur * ss)
        return (x0, y0, x1, y1), a

    def dab(self, local, mask, color, opacity=1.0, mode="normal"):
        (x0, y0, x1, y1) = local
        a = np.clip(mask * opacity, 0, 1)[..., None]
        c = color if isinstance(color, np.ndarray) else hexrgb(color).astype(np.float32)
        roi = self.rgb[y0:y1, x0:x1]
        if mode == "normal":
            roi[:] = roi * (1 - a) + c * a
        elif mode == "multiply":
            roi[:] = roi * (1 - a * (1 - c))
        elif mode == "screen":
            roi[:] = 1 - (1 - roi) * (1 - a * c)

    def stroke(self, pts, widths, color, opacity=0.7, mode="multiply", rough=0.0, dry=0.0, grain=0.0, blur=0.0, seed=0, **kw):
        r = self.ribbon_local(pts, widths, blur=blur, **kw)
        if r is None:
            return
        loc, a = r
        if dry > 0 or rough > 0 or grain > 0:
            x0, y0, x1, y1 = loc
            yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
            if grain > 0:
                g = self.grain("pigment")[y0:y1, x0:x1]
                a = a * (1 + grain * 0.22 * g)
            if dry > 0:
                # one reusable streak field; each stroke reads a shifted window (keeps memory flat)
                if ("drytex",) not in self._cache:
                    self._cache[("drytex",)] = self.fbm("stroke_drytex", 38, 777, 2, 0.55, sx=1.8, sy=0.5)
                tex = self._cache[("drytex",)]
                ys = (np.arange(y0, y1) + seed * 17) % self.H
                xs = (np.arange(x0, x1) + seed * 53) % self.W
                n = tex[np.ix_(ys, xs)]
                a = a * np.clip(1 - dry * (0.48 - 0.42 * n), 0, 1.6)
            if rough > 0:
                # roughen long edges with paper granulation (tight blur survives downsampling)
                g = gaussian_filter(self.grain("paper")[y0:y1, x0:x1], 0.5 * self.ss)
                a = a * np.clip(1 + rough * 0.28 * g, 0.2, 1.5)
        self.dab(loc, a, color, opacity, mode)

    def circle_pts(self, cx, cy, rx, ry=None, n=48, rot=0.0, wobble=0.0, seed=1, start=0.0, end=2 * math.pi):
        ry = rx if ry is None else ry
        rng = np.random.default_rng(seed)
        ph = rng.uniform(0, 6.28, 4)
        ts = np.linspace(start, end, n)
        out = []
        for t in ts:
            k = 1 + wobble * (0.55 * math.sin(3 * t + ph[0]) + 0.3 * math.sin(5 * t + ph[1]) + 0.15 * math.sin(7 * t + ph[2]))
            x = rx * k * math.cos(t)
            y = ry * k * math.sin(t)
            out.append((cx + x * math.cos(rot) - y * math.sin(rot), cy + x * math.sin(rot) + y * math.cos(rot)))
        return out

    # ------------------------------------------------------------ compositing
    def blend(self, mask, color, opacity=1.0, mode="normal"):
        a = np.clip(mask * opacity, 0.0, 1.0).astype(np.float32)
        c = color if isinstance(color, np.ndarray) else hexrgb(color).astype(np.float32)
        if a.ndim == 2:
            a3 = a[..., None]
        else:
            a3 = a
        if mode == "normal":
            self.rgb = self.rgb * (1 - a3) + c * a3
        elif mode == "multiply":
            self.rgb = self.rgb * (1 - a3 * (1 - c))
        elif mode == "screen":
            self.rgb = 1 - (1 - self.rgb) * (1 - a3 * c)
        elif mode == "softlight":
            # pegtop-ish soft light
            self.rgb = self.rgb + a3 * (c - 0.5) * (1 - np.abs(2 * self.rgb - 1)) * 0.75
        else:
            raise ValueError(mode)
        np.clip(self.rgb, 0.0, 1.0, out=self.rgb)

    def wash(self, mask, color, opacity=0.4, mode="multiply", edge=0.0, edge_blur=2.2, grain=0.0,
             mottling=0.0, mottle_freq=6, seed=3, dry=0.0):
        """A watercolour glaze: pigment settles at margins, granules and uneven pooling."""
        m = np.clip(mask.astype(np.float32), 0, 1)
        if mottling > 0:
            n = self.fbm("mottle", mottle_freq, seed, 4, 0.55)
            n = n / (n.std() + 1e-6)
            dens = np.clip(1 + mottling * 0.38 * n, 0.35, 1.8)
            m = m * dens
        if grain > 0:
            m = m * (1 + grain * 0.16 * self.grain("pigment"))
        if edge > 0:
            b = gaussian_filter(m, edge_blur * self.ss)
            boundary = np.clip((m - b) * 2.2, 0, 1)
            m = m + edge * boundary * 0.55
        if dry > 0:
            n = self.fbm("dry", 28, seed + 9, 3, 0.55, sx=1.4, sy=0.55)
            m = m * np.clip(1 - dry * (0.5 - 0.36 * n), 0.0, 1.5)
        m = np.clip(m, 0, 1.5)
        self.blend(np.clip(m, 0, 1), color, opacity, mode)

    def glaze_grad(self, mask, color, opacity, mode="multiply"):
        self.blend(mask, color, opacity, mode)

    # ------------------------------------------------------------- finishing
    def finish(self, grain=0.018, fiber=0.012, name=None, vignette=0.0):
        rgb = self.rgb.copy()
        # subtle paper tooth visible through / on top of the pigment
        g = self.grain("paper")
        rgb *= (1 + grain * g[..., None])
        if fiber > 0:
            rng = np.random.default_rng(731)
            r, gg, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
            f = rng.standard_normal((self.H, self.W, 3)).astype(np.float32) * fiber
            f = gaussian_filter(f, (0.35 * self.ss, 1.1 * self.ss, 0))
            rgb += f
        if vignette > 0:
            dx = (self.X - self.w / 2) / (self.w / 2)
            dy = (self.Y - self.h / 2) / (self.h / 2)
            v = 1 - vignette * np.clip(dx * dx * 0.55 + dy * dy * 0.45, 0, 1.4)
            rgb *= v[..., None]
        rgb = np.clip(rgb, 0, 1)
        if self.ss != 1:
            rgb = cv2.resize(rgb, (self.w, self.h), interpolation=cv2.INTER_AREA)
        out = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB")
        if name:
            path = os.path.join(OUT, name)
            out.save(path, optimize=True)
            # also a jpg proof for quick viewing
            out.save(os.path.join(OUT, name.replace(".png", ".jpg")), quality=92)
        return out


def text_mask(w, h, text, size, xy, font=FONT_SERIF, weight=None, spacing=0, anchor="la"):
    """Fallback PIL text rasteriser used only for small raster-study callouts."""
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(font, size)
    if weight is not None:
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
    d.text(xy, text, font=f, fill=255, anchor=anchor)
    return np.asarray(img, np.float32) / 255.0


if __name__ == "__main__":
    p = Painting(400, 250, 2)
    m = p.ribbon([(40, 160), (110, 120), (230, 90), (340, 120)], [2, 10, 8, 1], smooth=20)
    p.wash(m, "#27455c", 0.8, edge=0.2, grain=0.3, mottling=0.3)
    p.finish(name="__smoke.png")
    print("ok")
