# web/live-ux-feedback Specification

## Purpose

phase51 对《江天向晚》实时牌桌的呈现与选目标交互修订，回应 owner 对 phase50 的四项真机反馈：牌堆/弃牌向环心内收、技能悬停纸签紧凑化、技能按钮去除固定红点并重设计三态、单体目标牌已选 A 后可直接点合法 B 换选。只约束 Web 客户端布局、呈现与本地交互草稿；规则、随机、数据、协议 v3、服务端、依赖与原版素材字节不变，服务端仍是合法目标与结算的唯一权威。

## ADDED Requirements

### Requirement: 牌堆与弃牌堆向环心内收且保持安全间距

Web 客户端 SHALL 由纯布局 `layoutTableStage` 的 `pileX` 单源给出牌堆/弃牌水平位置：左堆 x=`pileX`，右堆左缘=`stageWidth - pileX - pileW`，两堆严格镜像并始终比 phase50 的 `pileInset` 更靠环心。fluid 与 dense 档两堆内缘 MUST 距「最宽中央展示体裁」（单张出牌面加最长方向纸签，或两张收小叠签含间距）至少 28 CSS px（fluid）/ 14 CSS px（dense）；narrow 档两堆 MUST 在左外低席内缘与单张出牌面左缘之间等距居中。两堆 MUST NOT 与任何环周座位、自己看板、已选/正在出的牌面或对方纸签重叠。顶排内列座位、环周 `ring[]`、武将尺度、手牌安全区、自栏与出牌图幅 MUST 保持 phase50 合同不变。

#### Scenario: owner 条件五人局内收

- **WHEN** 在真实 Edge 以 CSS 1600×812、DPR 1.8 渲染自然五人局（seed1 pick1 respond 或 seed45 pick1 出牌阶段）
- **THEN** 左牌堆由 x179..323 移到 316..460、右牌堆由 973..1117 移到 836..980（y344.1..545.4 不变）；到左/右外低席立绘的间隙由 12 增到 149 CSS px；四席环座仍为 (23,283.5)/(179,58)/(973,58)/(1129,283.5)，座位 144×202.5、手牌盒与安全内边距不变

#### Scenario: 多视口与多人数不压中央及环座

- **WHEN** 纯布局穷举 11 个验收视口（owner1600×812、1920×1080、1920×975、1600×1000、1600×900、1366×768、1280×785、1280×720、1024×640、800×600、2560×1440）× N=1..7 对手
- **THEN** N=4 时 pileX 依次为 316、403、416、288、316、252.3、220.4、220.4、159.4、146、655（dense/narrow 按各自档）；牌堆整叠（含 +6px 堆叠阴影余量）在舞台内、不与自己/座位/单张牌面相交；外低席与牌堆的呼吸间隙全部比 phase50 旧值更大且 ≥20px；fluid/dense 的 `playMultiW/playMultiH`、各档 `foeCardW/playW/handW/selfbarH` 与环席数和 phase50 逐值一致

#### Scenario: 长时间提示与牌堆互不覆盖

- **WHEN** 提示条文案较长（如 owner respond 的「电脑0 使用了【无懈可击】…」441.6px 自然宽）超过新两堆内缘允许宽度
- **THEN** 提示条按既有 `--m3-lines` 自适应换行并保持在两堆内缘之外，牌堆不压提示文字/纸签；出牌面按 phase50 既有规则随行数缩小但仍是桌面最大图幅（owner 178×250.1→163×229，仍大于 144×202.5）

### Requirement: 技能按钮悬停与聚焦显示紧凑纸签且保留完整技能说明

武将技能按钮的悬停/聚焦信息 SHALL 使用独立紧凑纸签 `data-variant="skill"`，不得沿用通用 434px 大纸签。纸签宽 MUST 为 fluid 256px、dense 190px、narrow 288px（均不超过舞台宽减 16px）；标题行 MUST 同行呈现类别、技能名与状态胶囊；正文 MUST 保留 `skills.json` 技能说明原文，13px 字号、约 1.62 行高、不截断；底部 MUST 只给一行简短操作或不可用原因。纸签 MUST 锚定在 `#skillDock` 上方优先、不足时翻到下方并夹在舞台内；可用钮悬停与键盘聚焦 MUST 显示同一纸签，禁用钮保持不可聚焦仅悬停；原生 `title` MUST 移除，完整技能与可用性保留在 `aria-label`。选将 `general-lineup` 与整卡/装备/判定纸签版式 MUST 不变。

#### Scenario: owner 禁用无双紧凑纸签

- **WHEN** 真实 Edge owner 条件下悬停吕布唯一按钮【无双】（被动禁用态）
- **THEN** 纸签为 256×160.8 CSS px，位于 x8..264、y585..745.8（按钮组 dock 顶 756 上方 10.2px），标题行显示「武将技能 无双 当前不可用」，正文完整显示 55 字锁定技说明，底部显示「当前时机不可主动发动」；不再出现「技能描述」「不可用原因」大标题与冗长泛泛解释；与手牌卡、中央出牌、两堆、任何座位交集为 0

#### Scenario: 可用好施/缔盟/火计与按下态

- **WHEN** 真实 Edge owner 条件下分别悬停或 Tab 聚焦鲁肃的出牌阶段按钮【好施】【缔盟】、卧龙的【火计】，并真实点击【火计】进入 ViewAs 选牌
- **THEN** 好施纸签 256×160.8 tone=blocked；缔盟与火计 ready 纸签分别为 256×160.8 与 256×118.7、状态胶囊「可发动」/「可转化」；聚焦时按钮 outline 为 solid 3px rgb(35,106,130) offset 3px 且纸签同显；点击火计后 aria-pressed=true、纸签 tone=active 状态「选牌中」、底部提示切换为退出指引，点击前后 WebSocket sent 帧差为 0；纸签均不遮手牌卡、中央牌面或牌堆

#### Scenario: dense 与 narrow 宽档及小舞台边界

- **WHEN** 真实 Edge 以 1024×640（dense）与 800×600（narrow）渲染卧龙三技能并悬停/聚焦/点击火计
- **THEN** 纸签宽分别为 190 与 288 CSS px，正文仍为 13px/21.06px 行高；dense 位于 dock 上方 x8..198（y354..493.7 ready；按下 active 纵向增高到 157.1），narrow 位于 x132..420（y284..402.7）；两者与手牌卡、任何座位命中区、自将交集为 0；已知物理边界为 dense 覆盖左下外席下缘与左堆左下小块、narrow 覆盖中央题字与两堆下半，不声称完全避开

### Requirement: 技能按钮去除固定红点并具备清晰统一的三态

每个技能按钮 MUST NOT 含任何常驻装饰圆点或通知式伪元素指示（`.skillbtn.r4skill::before/::after` 一律不得出现）。可用、悬停/鼠标按下、选牌中按下、禁用 MUST 在底色、文字、边框与阴影上清晰可辨并保持 ≥4.5:1 对比度：可用为暖纸墨字细边小圆角；悬停/按下为深墨青实底象牙白字（invoke 深朱砂）；`aria-pressed=true` 的 `.pressed` 为朱砂实底象牙白字；禁用为 opacity 1 的淡墨灰纸、虚线边、深墨灰字，悬停 MUST NOT 变色或套用可用样式。按钮 MUST 保留 `#skillDock`、`data-skill`、`data-skill-action`、`aria-disabled`、`aria-pressed`、`aria-label`、可用 `tabIndex=0`/禁用 `-1`、Q 快捷键、focus-visible 环与 reduced-motion。narrow 顶部横排技能列 MUST 位于透明手牌列之上可悬停可点击。

#### Scenario: 旧固定红点与伪装饰消失

- **WHEN** 构建后读取真实 `style.css` 并在真实 Edge 读取每个 `#skillDock .skillbtn` 的 `::before/::after` 计算样式
- **THEN** 样式表不含任何 `.skillbtn.r4skill::before/::after` 规则，所有按钮（可用/禁用/悬停/按下）伪元素 content 均为 `none`、无背景圆点；旧 `:hover:enabled` 深色规则不存在

#### Scenario: 多技能将各态在 owner 与窄屏真实可交互

- **WHEN** 真实 Edge 在 owner 1600×812@DPR1.8 与 800×600、1024×640 渲染鲁肃两技能与卧龙三技能并悬停、Tab 聚焦、点击可用 ViewAs 按钮
- **THEN** 禁用 好施/八阵/看破显示虚线灰纸与深墨灰字；可用 缔盟/火计初始为暖纸墨字（非旧常驻深底）；悬停/聚焦可用钮变深墨青实底象牙白字；点击火计后按钮为朱砂实底象牙白字且 aria-pressed=true；narrow 三钮横排 dock 132..326.2,y413..445 在修复 z-index 后鼠标悬停/真实点击均成功且零协议帧；对比度核算最低为 pressed 浅端 4.79:1

### Requirement: 最终只需一名目标的牌已选 A 后可直接点合法 B 替换

出牌/用牌（含 ViewAs 候选）中，当候选 `requiresTargets=true`、`minTargets<=1`，已合法选中恰一名目标 A，且服务端对前缀 `[A]` 的 `targets` 回包合法下一目标为空时，客户端 SHALL 保留同一候选空前缀 `[]` 的权威合法目标集 `rootLegalSeats`，并允许直接点击其中另一合法座位 B：MUST 立即以 `queryTargets selectedSeats:[B]` 替换草稿为 `[B]`，不保留 A、不要求先取消、不提交答案。点击已选 A MUST 仍取消并按空前缀重查；不在权威合法集的座位 MUST NOT 可点可换，合法性 MUST 只来自服务端帧。确认、右键、取消 MUST 保留，确认 MUST 只发一帧 `answer {kind:'use', optionId, targetSeats:[B]}`。`rootLegalSeats` MUST 在换牌、换请求、取消重查、promptClosed/timeout、reset、断开时清空或失效，旧候选迟到帧 MUST 忽略。

#### Scenario: 普通单体牌顺手牵羊与杀在 owner 条件真实换选

- **WHEN** 真实 Edge owner 1600×812@DPR1.8、identity5 seed45 pick1 人类出牌阶段，点击【顺手牵羊】♠3 或【杀】♣3，点 A=电脑1，再直接点 B=电脑4
- **THEN** 空前缀 targets 合法集为 [1,4]；点 A 后 queryTargets [1] 返回 legalSeats []，DOM `.tile.targeted`=[1]、`.tile.selectable`=[1,4]、确认可用；点 B 后新增 queryTargets selectedSeats=[4]（不是 [1,4]），`.tile.targeted`=[4]（电脑1 目标高亮消失）、`.tile.selectable`=[1,4]，期间无新增 answer 帧；点击确认后新增恰 1 帧 answer targetSeats=[4]，真实日志 【顺手牵羊】为「你 对 电脑4 使用了…」且无懈效果声明「…对 电脑4 的效果」；【杀】为「你 对 电脑4 使用了【杀】♣3」且「电脑4 打出了【闪】♦7（响应 你 的【杀】♣3）」

#### Scenario: 点已选 A 取消与多目标牌不误改

- **WHEN** 真实 Edge 顺手牵羊选 A=电脑1 后再次点击已选电脑1；以及纯控制器对服务端 [A] 仍返回可加目标的候选依次点 A、B、C
- **THEN** 再点电脑1 发出空前缀查询 [[], [1], []]，targeted 清空、确认按钮 disabled、回到「请点选一名其他角色」，随后可正常选电脑4 并确认 targetSeats=[4]；多目标候选永不触发替换，依次累加 [A,B,C] 并确认整组；固定多目标【南蛮入侵】真实确认仍发 targetSeats=[] 且日志列出电脑1..4 全部目标

#### Scenario: ViewAs 单目标、非法目标与清场隔离

- **WHEN** 纯控制器让武圣匹配到单目标 ViewAs 候选（多合法目标手动选 A / 唯一合法目标自动预选），或对单目标牌点不在服务端合法集的座位、然后换牌、收到 promptClosed(timeout)、reset
- **THEN** 多合法时选 A 后可直接换 B 并确认同一虚拟候选 optionId、targetSeats=[B]；唯一合法自动预选保留 root=[该座] 无其它可换目标、点非法座无效果；非合法/被保护座位无论空前缀或已选 A 后都不可点/不可换；换牌或关闭后 `rootLegalSeats`/targets 清空、旧候选迟到结果不改新状态；`choose-player(s)` 多选仍累加到 max 并可点已选取消，与单目标换选完全隔离

### Requirement: 服务端权威校验与既有边界不变

换选仅为客户端草稿与预览查询的交互优化：最终目标集合 MUST 仍由服务端在确认帧上重新校验（合法目标、禁限、距离/座次规则），非法答案仍被拒绝；协议版本、`ClientMessage`/`ServerMessage` 形状、引擎规则、AI、牌表、服务端投影与随机流 MUST NOT 改变。真实浏览器探针健康项 console error/warning、pageErrors、requestfailed、HTTP≥400 MUST 为空。

#### Scenario: 回归门禁与服务端零改动

- **WHEN** 运行全量 lint、所有 vitest、Web/server 构建、server 测试与协议夹具校验
- **THEN** 全部退出码 0；新增 phase51 纯测试与布局测试通过且既有断言未弱化；`src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`src/server/**`、`src/shared/**`、`protocol/fixtures/**`、依赖与锁无改动；真实换选/取消/AOE/三态/纸签探针健康全空
