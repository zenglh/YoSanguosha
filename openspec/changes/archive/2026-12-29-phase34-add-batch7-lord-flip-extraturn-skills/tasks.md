# Tasks
- [x] 数据：`skills.json` 80=7主公技+73一般 key；`generals.json` 49将设一般skills（引用74次，mashu复用）、2将不设（徐晃/周泰）、7将lordSkill（曹操hujia/曹丕songwei/刘备jijiang/刘禅ruoyu/孙权jiuyuan/袁绍xueyi/张角huangtian）
- [x] 共享模板：翻面 faceDown/turnOver/TurnedOver/跳整回合；额外回合队列 queueExtraTurn/runExtraTurns；removeAllSkills+trigger复查；grantedActive主动行动扩展；限定/觉醒闭包标记
- [x] 主公技：激将主动零张虚拟杀+蜀势力真实/武圣/龙胆/丈八提供+无人提供 jijiang-failed 本阶段不再显示；黄天任意时点主动交实体闪/闪电替换PhaseStart自动；颂威其他魏黑判令曹丕摸1；若愚强制觉醒+1上限回1永久获激将
- [x] 一般技：涅槃限定弃三区含判定翻正摸3回3主公也3；放逐每次受伤摸已损翻面；据守结束摸3翻面；悲歌杀伤弃一牌判♥回1♦摸2♣来源弃2♠来源翻面；断肠锁定清击杀者全部角色技能；放权跳Play结束弃1手牌给额外回合；巧变弃手牌跳四阶段+跳摸抽牌+跳出牌移场牌
- [x] 批次6复验修复：B1-F1天义禁杀候选过滤、B2天香AI成本/0伤守卫/日志、B4-01乱武finished即停+允许放弃失1体力、B4-02/D2日志仅blade发青龙且去被迫、W forced取消禁用+最优托管；固政未知非友方按非友方低值
- [x] 测试与自检：新增 `tests/m2-batch7-{lord,flip,flow,ui,fullai,batch6-fixes}.test.ts` 90例；实施方自检 `pnpm lint`、`pnpm test` **86 文件/1325 用例**（连跑2次）、`pnpm build` 通过（`tmp/m2-batch7/gate-*.log`，自检不替代复审）
- [x] 真实浏览器4组自然种子 `tmp/m2-batch7/evidence/README.md`（seed199黄天/seed5据守翻面/seed12放权额外回合/seed9巧变）；其余7条及forced取消钮真实DOM由受控测试覆盖并如实声明
- [x] 主 spec（rules/general-selection、skills/general、skills/lord、ui/table-feedback）与决策档/总览/CLAUDE/里程碑同步本文档 worker；新增本 phase34 active change
- [x] 独立审查：**批次7已正式通过（已过审）**：复验退回项（3项重要+G1-01/G1-02/G1-04/G1-05等一般项）经R-final-b6b7最终复审核销关闭；G1-03成本时点保留项目决策B（刻意偏离Chibi，不称全逐字对齐）。批8五条已由phase35交付，批次8-r2经R-gx-guanxing GX定向复核正式通过（见总览）。
