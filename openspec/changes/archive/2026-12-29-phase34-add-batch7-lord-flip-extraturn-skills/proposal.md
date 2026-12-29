# Proposal

## Why

M2 批次7 在批6之后补齐旧经典 Chibi 2011 的最后一批非批8技能：主公技补全/新增（激将主动使用支、黄天任意时点主动交牌、颂威、若愚）、翻面、额外回合、觉醒/限定、失去技能与阶段跳过。交付后 `skills.json` 80 条 = 7 主公技 + 73 一般 key，49 将设一般 skills（74 次引用，mashu 复用），仅徐晃、周泰无一般 skills，7 将设 lordSkill。

## What Changes

新增 9 条 `skills.json` 条目：`songwei` 颂威（曹丕主公技）、`ruoyu` 若愚（刘禅主公技+觉醒技），及一般技能 `niepan` 涅槃(庞统)、`fangzhu` 放逐(曹丕)、`jushou` 据守(曹仁)、`beige` 悲歌(蔡文姬)、`duanchang` 断肠(蔡文姬)、`fangquan` 放权(刘禅)、`qiaobian` 巧变(张郃)；补强既有 `jijiang` 激将主动使用支、`huangtian` 黄天任意时点主动交牌。绑定更新：曹丕 `[xingshang,fangzhu]`+`lordSkill:"songwei"`、刘禅 `[xiangle,fangquan]`+`lordSkill:"ruoyu"`、庞统 `[niepan]`、曹仁 `[jushou]`、蔡文姬 `[beige,duanchang]`、张郃 `[qiaobian]`；刘备/张角一般绑定不变但主公技补全。共享机制：Player.faceDown/Room.turnOver、额外回合队列 queueExtraTurn/runExtraTurns、removeAllSkills 与 trigger 复查、grantedActive 主动行动扩展、限定/觉醒标记。

状态：**批次7已正式通过（已过审）**：复验退回项（3项重要+G1-01/G1-02/G1-04/G1-05等一般项）由fixer `ctx_85ef1b40c843` 交付修复并经R-final-b6b7最终复审核销关闭；G1-03成本时点保留原子取消为项目明确决策B（刻意偏离Chibi，不称全逐字对齐）。fresh 编码 worker `ctx_ac11337ba567` 交付记录 `tmp/m2-batch7/worker-report.md`、证据 `tmp/m2-batch7/evidence/README.md`；复验 `tmp/review-phase34/`、`tmp/review-final-b6b7/`。后续批次8五条已由phase35交付，批次8-r2经R-gx-guanxing GX定向复核正式通过，不属本 change。