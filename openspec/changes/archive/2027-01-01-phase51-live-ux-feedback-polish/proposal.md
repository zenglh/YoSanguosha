# Proposal

## Why

phase50 交付后 owner 在真实对局截图与试玩中反馈四项 Web 呈现/交互问题（原图 2880×1462，等价 CSS 1600×812、DPR 1.8）：

1. 牌堆与弃牌堆仍紧贴外侧低位武将（左堆 x179..323 紧挨电脑2 右缘 x167，间隙仅 12 CSS px），而中央出牌舞台仍显空，应更靠环心、成为中央舞台两翼。
2. 悬停/聚焦技能按钮时弹出的说明纸签沿用通用 tooltip：实测宽 434 CSS px、闭月高 264.3、离间高 342.3、标题 31px、小节标题 20px、正文 14.8px/1.76，跟随鼠标上浮后盖住手牌与中央出牌区，且禁用被动技能还显示冗长的泛泛不可用原因。
3. 每个技能按钮右上角固定有橙红小圆点（`.skillbtn.r4skill::before` 朱砂 5px 圆点，禁用态也有），像未读通知但无功能；按钮为大圆角灰块/深色胶囊，禁用态只是整体 opacity .62，悬停禁用按钮甚至会套上可用深色实底，三态辨识差。
4. 单体目标牌/锦囊（普通【杀】【顺手牵羊】【过河拆桥】【乐不思蜀】等及单目标 ViewAs）已选 A 后，直接点另一合法 B 不切换，必须再点 A 取消再点 B；客户端虽保存了当前前缀服务端返回的合法下一目标，但对最终只需一个目标的牌，前缀 [A] 返回为空后没有任何可点集合，也未保留空前缀的权威合法集。

四项均为 Web 客户端呈现或交互草稿问题，不涉及规则、随机、牌表、协议、服务端或依赖。

## What Changes

1. **牌堆/弃牌内收（A）**：`layoutTableStage` 新增 `pileX`（左堆 x，右堆镜像 `stageWidth - pileX - pileW`），`pileInset` 继续只描述顶排内列座位且保持不变。fluid/dense 先按原位置求多卡最大图幅（保持 phase50 图幅合同），再以最宽中央展示体裁（单张含最长方向纸签 / 两张收小叠签）为中央保留区，把两堆推到紧邻该区的安全位置；narrow 在两外低席内缘与单张出牌面之间等距居中。CSS 的 `.piles`、`.playzone` 左右界、提示条 `max-width` 改用 `--p50-pile-x`。环周座位、武将尺度、手牌安全区、自栏、出牌尺度全部沿用 phase50。
2. **技能纸签紧凑化（B）**：`SkillButtonView` 增加 `shortReason`；`skillButtonTooltip()` 产出 `variant:'skill'` 的紧凑模型（标题行=类别+技能名+状态胶囊，正文为 `skills.json` 完整技能说明原文，底部一行短操作/不可用原因）；`InfoTooltip.showSkillAnchor` 以技能按钮组 `#skillDock` 为锚点，`placeSkillPanel` 纯函数优先放正上方、放不下翻下方并夹在舞台内。fluid 宽 256、dense 190、narrow 288 CSS px；正文 13px/1.62，标题 17px，类别/状态 10–12px。键盘 Tab 聚焦可用技能钮与鼠标悬停显示同一纸签；移除技能钮原生 `title` 避免与自定义纸签叠两层。选将 `general-lineup` 与原版整卡/装备/判定纸签版式不变。`view-model` 在提交/中央选牌临时禁用时同步覆盖短提示。F51-01（独立复核建议）：`skills.ts` 静态列出规则引擎既有实现中出牌阶段可产出 viewAs 候选的 9 个转化技（武圣/龙胆/奇袭/国色/乱击/双雄/火计/断粮/连环），出牌询问内无候选时短提示与完整 reason 都说「没有可转化牌/候选」；被动/触发与仅响应时机的转化技（看破/倾国/急救）以及有其它主动技在场的被动技保留时机中性短语，详见 design §B F51-01。
3. **技能按钮重设计（C）**：彻底删除 `.skillbtn.r4skill::before` 固定朱砂圆点及响应式覆盖；重写为淡彩纸签小牌：可用态为暖纸面、深墨蓝宋体字、墨青细线边与小圆角（不再 13–15px 大圆角+深色常驻实底）；`.viewAs` 可用带淡青纸洗，`.invoke` 用朱砂细线；悬停/鼠标按下为深墨青实底象牙白字（invoke 为深朱砂），`.pressed`（`aria-pressed=true`，如【火计】选牌中）为朱砂实底象牙白字并带内描边；禁用态淡墨灰纸、虚线边、深墨灰字（opacity 1，仍可读名称），悬停不变色。修复实机发现的自栏透明白盒遮挡：`[data-p50-tier] .skilldock` z-index 13 高于 `.handcol` z9，使 narrow 顶部横排按钮可悬停可点击（此前仅键盘可达）。
4. **单目标直接换选（D）**：`PlayDraft` 增加仅同一候选有效的 `rootLegalSeats`（服务端对空前缀 `selectedSeats:[]` 的 `targets` 回包原样记录，含 ViewAs 唯一合法目标自动预选前的那次回包）。`singleTargetAlternatives` 仅在「候选 `requiresTargets` 且 `minTargets<=1`、已选恰 1 个、服务端对 [A] 查询已返回且合法下一目标为空、空前缀合法集含其它座位」时给出可直接换选的 B；`selectableTargetSeats` 把 B 标为可点；`clickPlayTarget` 点 B 直接 `queryTargets [B]` 替换 targets，点已选 A 仍取消并重查空前缀。多目标牌（服务端对 [A] 仍返回可加目标）保持累加/取消；`choose-player(s)` 等其它询问不变；确认/右键仍显式，确认只发一帧 `{kind:'use', targetSeats:[B]}`，服务端最终校验不变。
5. **测试与文档**：新增 `tests/web-client-phase51.test.ts`（15 例：D 控制器/view-model 8 例、B/C 纸签/三态 4 例、F51-01 转化技短提示分类 1 例、样式合同 2 例）；`tests/web-client-seat-layout.test.ts` 原 11 例扩为 16 例并把牌堆几何改用 `pileX`；`docs/decisions/20261231-Web水墨UI设计基线.md` 追加 phase51 决策与证据；`CLAUDE.md` 只记实现自检事实与待独立审；本 change 为 active，不归档不同步主 spec。

## Impact

- 改动：`src/web/client/table-layout.ts`、`src/web/client/interaction.ts`、`src/web/client/skills.ts`、`src/web/client/info.ts`、`src/web/client/view-model.ts`、`src/web/ui/tooltip.ts`、`src/web/ui/table.ts`、`src/web/style.css`、`tests/web-client-seat-layout.test.ts`、新增 `tests/web-client-phase51.test.ts`、决策档、`CLAUDE.md`、本 change。
- 不改：`src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`src/server/**`、`src/shared/**`、`protocol/fixtures/**`、依赖/锁、构建边界配置、`src/web/art/**`、`public/assets/**`、`scripts/sync-assets.mjs`；不运行 sync-assets，不删旧 tmp，不 commit/push/reset，不杀 owner dev。
- 可观测取舍：fluid 提示条最大宽随两堆内收变窄（owner N=4 由 638→396，1920×1080 由 986→420），较长提示会按既有自适应规则换行为两行并触发 phase50 的牌面收缩（owner 响应态无懈可击 178×250.1→163×229，仍大于座位 144×202.5）；dense 1024×640 空闲提示由一行变两行。牌堆本身与提示条/牌面纸签仍保持净距，无重叠。
- 边界：dense/narrow 小舞台下技能纸签仍为紧凑尺寸但可用空间有限，dense 会覆盖左下外席下缘与左牌堆左下角一小块、narrow 覆盖中央题字与两堆下半部分；二者均不遮手牌卡面、不遮已选/正在出的牌面，narrow 也不遮任何座位。禁用技能按钮 `tabIndex=-1` 不可键盘聚焦，仅悬停显示纸签（与既有 aria-disabled 语义一致）；可用技能钮可 Tab 聚焦。未用真实读屏软件，未测 Firefox/Safari/触屏，真实浏览器为 Windows Edge headless；多目标真实回归为固定目标 AOE 南蛮入侵与纯控制器累加用例，未自然复现方天画戟/铁索多选长局；过河拆桥/乐不思蜀/决斗等其它单体牌与 ViewAs 换选由同一控制器/tooltip 纯路径覆盖，真实 Edge 实机为顺手牵羊与普通杀。
