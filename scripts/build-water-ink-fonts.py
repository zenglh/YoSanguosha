#!/usr/bin/env python3
"""phase49 M1 离线重建 Noto Serif/Sans SC 自托管 WOFF2 子集。

不新增依赖：使用制作机基础 conda 已有的 fontTools 4.51 + brotli 1.0.9
（D:/anaconda3/python.exe；agent 环境可能没有 fontTools）。输入是本机 Windows 字体，
输出写 src/web/art/fonts/coverage.txt 与两份 *-VF.subset.woff2。
Node 侧测试 tests/phase49-m1-art-fonts.test.ts 只读 coverage.txt 与 WOFF2 签名；
新增 UI 文案 / 数据出现清单外的字时该测试失败，重跑本脚本即可。
"""
from __future__ import annotations

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "web" / "art" / "fonts"
FONT_FILES = [
    (Path(r"C:\Windows\Fonts\NotoSerifSC-VF.ttf"), "NotoSerifSC-VF.subset.woff2"),
    (Path(r"C:\Windows\Fonts\NotoSansSC-VF.ttf"), "NotoSansSC-VF.subset.woff2"),
]


def collect_chars() -> str:
    chars = {chr(c) for c in range(0x20, 0x7F)}
    chars.update(
        "　、。〃々〈〉《》「」『』【】〔〕〖〗〜・·—–…‰′″※→←↑↓↔↕①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
        "×÷±≥≤≠≈∞√℃°′″¥€£§¶©®™♠♣♥♦★☆◆◇○●◎□■△▲▽▼♪♫"
    )
    patterns = ["src/**/*.ts", "src/**/*.json", "src/**/*.css", "index.html", "tests/**/*.ts"]
    for pattern in patterns:
        for path in ROOT.glob(pattern):
            chars.update(path.read_text(encoding="utf-8"))
    return "".join(sorted(c for c in chars if ord(c) >= 0x20 and not 0xD800 <= ord(c) <= 0xDFFF))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    text = collect_chars()
    (OUT / "coverage.txt").write_text(text, encoding="utf-8")
    for source, name in FONT_FILES:
        font = TTFont(source)
        font.flavor = "woff2"
        opts = subset.Options()
        opts.flavor = "woff2"
        opts.layout_features = ["*"]
        opts.name_IDs = ["*"]
        opts.name_languages = ["*"]
        opts.notdef_outline = True
        opts.recalc_bounds = True
        opts.drop_tables += ["BASE"]
        subsetter = subset.Subsetter(options=opts)
        subsetter.populate(text=text)
        subsetter.subset(font)
        target = OUT / name
        font.save(target)
        print(f"{name}: {target.stat().st_size} bytes, {len(font.getGlyphOrder())} glyphs")


if __name__ == "__main__":
    main()
