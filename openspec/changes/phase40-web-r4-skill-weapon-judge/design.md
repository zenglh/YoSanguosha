# Design

## 引擎现状（只读结论）

- 龙胆 `general-skills.ts:1414` 是 viewAsSkill：出牌阶段 `extraUsableCards` 给【闪】→虚拟【杀】(viewAsSkill='longdan')，响应可用【杀】→【闪】；现有 `request.req.candidates` 已含这些虚拟候选，UI 原先只把它们混排作额外手牌。
- 丈八蛇矛 `equipment-skills.ts:414-486`：真实引擎已有 `extraUsableCards` 返回 `spearPairs` 所有两张手牌组合的虚拟【杀】、响应 `Spear` askForSkillInvoke 路线。实测 `spearPairs` 未设 `viewAsSkill`，真实候选特征为 `id<0 && objectName==='slash' && subcards.length===2`。UI 不新建牌，只从 `request.req.candidates` 匹配该真实候选。
- 主动技能 `room.activeSkillsOf` 经 `use-card` 请求的 `activeSkills` 下发，原 `onSkillClick` 已交 `humanAgent.submit({skill})`；`skill-invoke` 由 `submitCurrent(true)` 应答。
- 现有 Web 判定图只有 22×22 图标，无横置 class；新增 `.judge-tapped` 包装与 CSS rotate90，不改引擎。

## D1 技能按钮

`buildSkillButtons(human, request, playable)` 从 `generalOf(human.generalId)` 取 skills +（主公时）lordSkill，描述取 `skills.json`。优先级：activeSkills → skill-invoke → viewAs 候选数>0 → disabled+原因。active 走原 onSkillClick；invoke 走 submitCurrent(true)；viewAs 点击选 `firstViewAsCandidate` 的真实 Card 放进 `play`（之后目标/确认仍走原 submitCurrent，不改牌名/子牌）；disabled 按钮 aria-disabled、保留悬停 tooltip 显示原因。Q 选第一个 enabled。旧 `.handhdr .skills` 删除，统一 `#skillDock` 在手牌左侧。

## D2 丈八蛇矛

状态 `weaponMode: {weapon:'Spear', pickedIds:number[]} | null` 仅在 `current.kind==='use-card' && purpose===undefined && 装备丈八 && spearCandidates.length>0` 可进入。点自己 Spear 装备槽切换；再点/Esc 取消并清除对应 play。待选时只显示实体手牌，点选切换最多2（满后忽略未选，点已选取消重选）。`weaponCandidateForPick` 子牌集合匹配引擎候选（顺序无关），写入 `play`；`legalTargetsFor` 唯一目标自动预选，多目标按真实规则点座位。右键仅当匹配且 `canConfirmPlay` 为真才 `submitCurrent(true)`；1张/目标不足不提交并更新横幅原因。任何 submit/present/settled 清 weaponMode。

## D3 判定横置

`judgeTapAttrs()` 输出 class `judge-tapped`、data-orientation `tapped-90`；对手 `.tile .judge` 与自己对内判定区均用 `tappedJudgeNode(img)` 包裹真实牌面图（实体延时用 delay，虚拟用子牌实体面），CSS 横向 gap 排列、img 绕中心 rotate(90deg) 后框宽31*ui 高22*ui，无叠盖；`data-info` 仍在 img 上供 phase39 tooltip 委托。

## 风险

无 DOM 单测环境：DOM 绑定靠类型检查/构建 + 纯逻辑/真实引擎集成测试；未做自动化真实浏览器点击，需人工验收。丈八蛇矛是否出现取决于真实牌局装备；按钮不可用时给原因。
