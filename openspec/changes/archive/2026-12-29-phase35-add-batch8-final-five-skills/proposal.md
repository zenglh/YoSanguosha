# Proposal

## Why

M2 批次8 补齐最后五条旧经典技能（周泰不屈、诸葛亮观星、徐晃断粮、庞统连环、卧龙火计），使当前 51 将全部绑定一般技能、无白板；新增少量虚拟军争牌型/元数据与不屈、横置连环、观星排序等共享机制，标准 108 实体牌堆保持不变。

## What Changes

新增 5 个一般 key：`buqu` 不屈(周泰)、`guanxing` 观星(诸葛亮)、`duanliang` 断粮(徐晃)、`lianhuan` 连环(庞统)、`huoji` 火计(卧龙诸葛亮)；补全周泰[buqu]、诸葛亮[kongcheng,guanxing]、徐晃[duanliang]、庞统[lianhuan,niepan]、卧龙[bazhen,kanpo,huoji]。`skills.json` 85 条=7 主公技+78 一般 key；`generals.json` 一般技能引用 79 次（mashu 复用），51/51 将绑定一般 skills、0 白板、7 将 lordSkill。`cards.json` 仍 108 张未改，仅 `src/data/virtual-cards.json` 三条元数据供断粮/连环/火计生成虚拟牌（兵粮寸断/铁索连环/火攻），不入牌堆。新事件 AskForPeachesDone/HpRecover、新通知 Chained/GuanxingAsked、Card.recast、Room.recast/askForGuanxing/arrangeDrawPile、Agent.askForGuanxing?、Web #gxPanel 排序面板与横置/不屈角标。

状态：**批次8-r2 经R-gx-guanxing GX定向复核通过，正式通过（已过审）**：GX-01/GX-02/GX-03与GX-R1-01关闭，无阻断/重要/一般残余（仅GX-R2-S1同分二级择优建议不阻断）。R-final-b6b7复验已核销不屈BUQU主干、G2-01/G2-02/G2-03/W2、W1/DL-01、DL-02、HJ、LH-F1/F2/F3与T3；**DL-03断粮AI残余R1一般（独立88局全AI命中真实同阵营20/158）记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭/已修核销**（原交付 `tmp/m2-batch8/worker-report.md`、证据 `tmp/m2-batch8/evidence/README.md`；fixer `tmp/m2-batch7-fix/report.md`；GX-R1-01修复方自检 `tmp/m2-gx-fix/report.md`，95文件1497用例两轮/lint/build过；定向复验 `tmp/review-gx-guanxing/gx/report.md`，8文件42探针+独立DFS oracle通过）。批次7已正式通过，不在本 change。