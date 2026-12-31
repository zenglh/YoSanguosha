# 《江天向晚》原创画笔源

本目录是本项目自己的离线绘画源，2026-12-31 从 owner 批准的第三轮 proof 留档迁入。它不是参照仓库 `D:/GitRepository/QSanguosha` 的代码或素材，也不含任何原版牌面、武将立绘、字体或第三方图片。生成的画稿、组成画面的笔触、构图与代码归本项目所有，许可随项目；不改变 `public/assets` 上游素材的 CC BY-NC-ND 4.0 边界。

## 文件

| 文件 | 作用 |
|---|---|
| `artlib.py` | 绘画基类：纸底、多层水色、湿边暗角、纸纹颗粒、Catmull 曲线、变宽笔触。 |
| `paint_setup.py` | 开局《江天向晚》主画：纸面、暮云、落日、远山、远岸、江面、舟、老兵、芦苇。入口脚本。 |
| `boat_scene.py` | 孤舟船体、木纹、舱板、船影，被 `paint_setup.py` 引用。 |
| `figure_scene.py` | 斗笠、披风、旧肩甲、青铜戈与手，被 `paint_setup.py` 引用。 |
| `reeds_scene.py` | 近景与远岸芦苇、叶片、芦花，被 `paint_setup.py` 引用。 |
| `paint_table_bg.py` | 独立生成的极淡纸面水色底 `table-bg.png`，不含牌面或文字。 |

只保留最终路径的源。proof 阶段的 `out/`、`_work/`、拼装脚本、临时稿、`__pycache__` 不入库。

## 离线重绘

依赖是制作机已有的 Python 科学栈，仅离线生成，不进 Vite、不增加 npm 或运行时依赖。本轮实际版本为 Python 3.14、numpy 2.4.2、scipy 1.17.0、opencv-python 5.0.0、Pillow 12.1.1。脚本全部种子固定；重绘在不同 OpenCV / Pillow 版本可能有细微像素差，运行资产以仓库中的 WebP 为准。

```bash
cd src/web/art/painters
python paint_setup.py       # 生成 out/stage-figure3.png（约 1.7 MB）
python paint_table_bg.py    # 生成 out/table-bg.png（约 1.6 MB）
```

输出落在 `painters/out/`，该目录可删、不入库。运行后不要直接改源图；优化运行版本用 Pillow 重新编码为有损 WebP：

```python
from PIL import Image
Image.open('out/stage-figure3.png').convert('RGB').save('../setup-jiangtian.webp', 'WEBP', quality=97, method=6)
Image.open('out/table-bg.png').convert('RGB').save('../table-wash.webp', 'WEBP', quality=97, method=6)
```

当前成品 `setup-jiangtian.webp` 304,182 字节、`table-wash.webp` 276,954 字节，合计 581,136 字节，低于 600 KB 总预算。1600×1000，quality 97、method 6；对原稿 RGB 的 PSNR 约 44.29 / 46.06 dB，肉眼核对纸纹、雾、战士、芦苇未损失。两张画稿均为向量笔触离线栅格化后的静态成图，不含原版牌面像素，不参与 `docs/design/ui-water-ink/` 定稿复制。
