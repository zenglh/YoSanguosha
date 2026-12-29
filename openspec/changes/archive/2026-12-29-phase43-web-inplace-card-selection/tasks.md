# Tasks

## 1. 先复现旧缺陷（真实产品页探针，不改产品）

- [x] 1.1 `tmp/phase43-cardsel/probes/repro_before_fix.py`：seed4 甘宁真实出牌阶段旧 DOM 手牌行 8 节点（5 真实 + 3 虚拟【过河拆桥】克隆）、标题「手牌 5（另有转化候选 3）」；点技能钮旧行为同时 `selected` 真实【杀】♠8 与虚拟克隆 `-1` 两节点，横幅仍是普通出牌。证据 `evidence/before-fix/qixi-*.{json,png}`
- [x] 1.2 `probes/repro_before_qiangxi.py`：seed17 典韦装备诸葛连弩后【强袭】选弃武器旧 DOM 标题「手牌 4（另有装备区牌 1）」、手牌行 5 节点含装备克隆；点克隆只克隆 `selected`、底栏原武器槽仍 `slot` 原始态不参与选中。证据 `evidence/before-fix/qiangxi-*.{json,png}`

## 2. 纯计划层与单元测试

- [x] 2.1 新增 `src/web/card-plans.ts`：`deriveViewAsPlans/isSpearVirtualCard/viewAsStatus/toggleViewAsPick/setViewAsIntent/enterViewAs/viewAsSourceUniverse/viewAsIntentOptions/viewAsBannerText/instantSubmit`；不造牌、不碰 DOM
- [x] 2.2 新增 `tests/web-card-plans.test.ts`：派生过滤、单牌匹配/取消、装备源同层、多技能隔离、空候选、乱击 C(n,2) 唯一匹配/顺序无关/满额忽略/重复 id/取消重选、Spear fallback、连环使用/重铸歧义（未定意图无效、选意图按下态、切换保留/清理、实际引用对应 recast 候选、横幅）、单牌即选白名单与拼点/火攻展示/多牌/普弃例外、横幅预览与目标状态
- [x] 2.3 更新 `tests/phase32-ux.test.ts`：旧「另有转化候选/另有装备区牌」计数与 `selectedVirtualSubcardIds` 断言改为新正确行为（header 只写真实手牌数；虚拟候选只派生 sourceIds 计划、实体 id 才是 selected；保留 `virtualSourceBadge/virtualSourceLabel` 名称标签测试）
- [x] 2.4 更新 `tests/web-r4-interactions.test.ts`：旧 `armWeapon/firstViewAsCandidate/idleWeaponMode/toggleWeaponPick/weaponCandidateForPick/weaponBannerText` 迁移至 `card-plans` 统一层；技能钮按下态、Spear 入口（含 purpose 窗口有候选可进入）、三张手牌三对可完成、真实引擎 Spear 候选→toggle→playAnswer 引用回归保留

## 3. Web 实现（纯 Web；引擎/AI/数据/随机流零改）

- [x] 3.1 `src/web/table.ts`：HandView 去 `extra/sourceLabel/sourceBadge/faceObject`；`handHeaderText` 仅真实计数；手牌节点三态/role/tabIndex/Enter-Space/焦点样式文案；可交互节点不再有 `.src-badge` 渲染
- [x] 3.2 `table.ts`：`EquipSlotState`/`TableView.equipStates`/`ViewAsIntentButton`/`TableView.viewAsIntents`；`TableCallbacks.onViewAsIntent`；`syncSelf` 底栏原槽 eligible/selected/blocked + data-slot/role/tabIndex/aria + click/Enter/Space + `data-slot-key` 焦点还原；Spear `weapon-action`（冷色入口）/`weapon-armed`（模式按下）
- [x] 3.3 `table.ts`：`syncSkillDock` 支持 `pressed` class/`aria-pressed` 并还原技能钮焦点；`syncHand` 手牌头渲染连环意图按钮（原生 button、按下 class/aria）并还原焦点
- [x] 3.4 `src/web/r4-interactions.ts`：`buildSkillButtons` 第四参当前模式技能、`SkillButtonView.pressed`、入口/退出文案；删除第一候选与独立丈八状态函数；`canArmWeapon` 以真实 Spear 候选判定且覆盖 purpose 窗口
- [x] 3.5 `src/web/main.ts`：单一 `viewAs` 状态取代 `weaponMode`；`buildView` 手牌三态/装备槽投影/intents/横幅；`handleCardPick/submitInstant/resetInteractionState/enterViewAsMode/exitViewAsMode/refreshViewAsSelection/toggleViewAsCard/onViewAsIntent/onEquipClick/onCardConfirm/onSkillClick/submitCurrent`；Esc/Q/取消/确定/右键路径；`present/clearPendingUi/beginGame` 清状态；phase42 `grace` 不受影响
- [x] 3.6 `src/web/selection.ts` 删除 `selectedVirtualSubcardIds`；`src/web/style.css` 手牌 eligible 冷蓝静置/hover、selected 金框✓、blocked 压暗可辨、focus-visible；装备槽三态+✓+focus；skill viewAs pressed、intentbtn pressed；删除 `.src-badge`；保留 phase41 `.suit-mark` 与相位42样式
- [x] 3.7 `src/web/request.ts`：`instantSubmit` 横幅（discard viewAs 1 张、select-cards 单牌、火计成本）；多牌 viewAs 写选满确定；拼点/火攻展示/forced/其它文案兼容保留

## 4. 真实产品页端到端（独立端口 5290；脚本 `tmp/phase43-cardsel/scripts/run_e2e.py`）

- [x] 4.1 奇袭（seed4 甘宁）：按下态、原位三态/无克隆、单击唯一 selected+预览、再点取消、Esc/Q/Enter/再点技能/取消钮不扣、右键确认真实结算
- [x] 4.2 强袭（seed17 典韦）：装备区武器原位 eligible/选中→单击即提交→选目标真实伤害；取消不扣仍装备；另局手牌武器原位即交真实离手
- [x] 4.3 丈八（seed21 周泰）：未点无克隆；键盘 Enter 武器槽进入；原位两张计数/预览/唯一目标预选；Space 选手牌；Esc/再点武器退出；确定真实【杀】转化结算
- [x] 4.4 混合成本制衡（seed21 孙权）：装备槽原件 eligible/selected（焦点保留、Space/Enter 切换）+手牌混合选中；取消不扣；确定真实弃 2 摸 2，装备槽清空
- [x] 4.5 单牌即交（强袭两路径）与拼点保留确认（seed15 太史慈天义）
- [x] 4.6 连环使用/重铸（seed1 庞统）：意图未定不可选、键盘选使用、目标/确认真实 CardUsed；重铸预览、切换意图保留同源选择、真实重铸弃牌摸牌无 CardUsed；乱击（seed8 袁绍）C(n,2) 只按两张真实牌匹配并真实结算
- [x] 4.7 响应 ViewAs（seed2 赵云·龙胆）：AI 南蛮入侵触发原发动确认→`discard(viewAs,count1)` 原位冷蓝/其余灰、无克隆→单击即提交，日志真实当杀打出
- [x] 4.8 突袭（seed3 张辽）：仅选座位、多选取消/确定、无负 id 手牌全 blocked、真实获得手牌
- [x] 4.9 五谷/phase41 代表（seed30）：`#graceZone` 亮 2/原位点选/发放前手牌不变/Finished +1 清场；手牌 `.has-suit-mark` 保留；页面 0 error

## 5. 文档与规范

- [x] 5.1 本 change：`proposal.md`、`design.md`、`tasks.md`、`specs/ui/table-feedback/spec.md`
- [x] 5.2 同步主 spec `openspec/specs/ui/table-feedback/spec.md`（ADDED 四项 phase43 Requirement）
- [x] 5.3 决策档 `docs/decisions/20261229-Web端技能武器原位选牌统一.md`
- [x] 5.4 `docs/bug-log.md` 追加 B-31 真实缺陷（旧克隆/一选多亮/装备两处/第一候选）
- [x] 5.5 `CLAUDE.md` 仅更新事实（目录新增 `src/web/card-plans.ts`；M1d/M2 状态加 phase43 已实施待独立审查/人工验收；不称过审/验收）
- [x] 5.6 证据报告 `tmp/phase43-cardsel/report.md`：根因、实现、覆盖清单、测试数字、浏览器证据索引、未做边界/风险、验证真实退出码与 openspec validate 原样结果

## 6. 验证（最终结果见报告；精确数字以实际日志为准）

- [x] 6.1 `pnpm lint` 退出 0
- [x] 6.2 `pnpm test` 全量通过（文件/用例数见报告最终复跑）
- [x] 6.3 `pnpm build` 退出 0
- [x] 6.4 `openspec validate phase43-web-inplace-card-selection` 真实结果含 warning 记录（不掩盖 exit code）
- [x] 6.5 最终再跑一轮 `pnpm lint && pnpm test && pnpm build`；停自起 5290 服务，未动 owner 5173/其它端口
- [x] 6.6 独立对抗式审查：独立审查报告 `tmp/review-phase43/report.md`，结论「可签收（附非阻断边界与独立 E2E 未重跑说明）」
- [ ] 6.7 owner 人工验收（含窄屏新控件与未列技能实测，审查报告归 owner；未单独记录完成，保持未勾）
