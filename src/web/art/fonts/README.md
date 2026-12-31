# Noto SC 自托管 WOFF2 子集

来源是本机已装字体，不联网、不改系统字库、不新增 npm 包。

| 输出 | 来源 | 元数据版本 | 字重轴 | 大小 |
|---|---|---|---|---:|
| `NotoSerifSC-VF.subset.woff2` | `C:/Windows/Fonts/NotoSerifSC-VF.ttf` | Version 2.02 | `wght` 200–900 | 591,596 B |
| `NotoSansSC-VF.subset.woff2` | `C:/Windows/Fonts/NotoSansSC-VF.ttf` | Version 2.04 | `wght` 100–900 | 455,196 B |

- `coverage.txt` 是本次子集实际输入的全部字符（1,656 个码位；含数据表、界面文案、测试期望、ASCII 与牌面符号）。运行侧测试 `tests/phase49-m1-art-fonts.test.ts` 会遍历 `src/data`、`src/web`、`src/shared`、`src/protocol`、`src/server` 与 `index.html`，发现清单缺字即失败。
- 重建命令。使用基础 conda 已有 fontTools 4.51.0 与 brotli 1.0.9，agent 环境可能没有 fontTools：

```bash
D:/anaconda3/python.exe scripts/build-water-ink-fonts.py
```

- 许可为 SIL Open Font License 1.1，见 `OFL.txt`。Noto Serif SC 元数据版权 `© 2017-2023 Adobe`；Noto Sans SC 为 `© 2014-2021 Adobe, with Reserved Font Name 'Source'`。本子集是 Modified Version：只裁字形、转 WOFF2、保留原变量轴，未出售，继续置于 OFL 1.1，未使用保留名 Source。
- Georgia 仅作为系统数字衬线回退，不分发字体文件。若自托管字体加载失败，CSS 回退到系统 Noto / 思源 / 宋体或雅黑，界面仍可用；真实浏览器缺字体截图见 M1 交接证据。
