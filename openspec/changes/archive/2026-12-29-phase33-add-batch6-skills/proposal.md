# Proposal

## Why

M2 批次6 补齐 11 条旧经典一般技能，并新增拼点模板、伤害转移重入、TargetConfirming 重定向、摸牌后强制给牌、原子交换、限定技等共享机制；数据需从 60 条/42 将绑定同步到 71 条/45 将绑定/6 将不设。

## What Changes

新增 11 个技能 key：`quhu` 驱虎(荀彧)、`lieren` 烈刃(祝融)、`tianyi` 天义(太史慈)、`liuli` 流离(大乔)、`tianxiang` 天香(小乔)、`haoshi` 好施/`dimeng` 缔盟(鲁肃)、`guzheng` 固政(张昭＆张纮)、`wushuang` 无双(吕布)、`lijian` 离间(貂蝉)、`luanwu` 乱武(贾诩)；补全荀彧[jieming,quhu]、祝融[juxiang,lieren]、太史慈[tianyi]、大乔[guose,liuli]、小乔[hongyan,tianxiang]、鲁肃[haoshi,dimeng]、二张[zhijian,guzheng]、吕布[wushuang]、貂蝉[biyue,lijian]、贾诩[weimu,wansha,luanwu]。`skills.json` 71 条=5 主公技+66 一般 key，`generals.json` 一般技能引用 67 次（mashu 复用），45 将绑定、6 将不设（张郃、徐晃、曹仁、庞统、周泰、蔡文姬），5 将设 lordSkill。

状态（2026-12-29 批次7交付树）：批次6-r2已正式通过；**B1-F1/B2/B4-01/B4-02/D2/W 退回修复已落盘，已核销并正式通过**（原交付自检：lint/build 通过，80 文件1234用例连跑2次；真实浏览器5组自然种子见 `tmp/m2-batch6/evidence/README.md`；复验 `tmp/review-phase33/{b1,b2,b3,b4,web}/report.md`；修复 `tmp/m2-batch7/worker-report.md` 第4节）。**B3三项一般AI与好施finished守卫已修复，并由 R-final-b6b7 独立复验核销关闭**（`tmp/review-final-b6b7/b3/report.md`）；仅无双求闪横幅第1/2张等非阻断残留未做保留。数据71/45/6/5为批6交付时点历史，现行批次8为85/78/51/0/7见总览。批7由 phase34 记录（已正式通过，R-final-b6b7最终复审核销）；批8由 phase35 记录（批次8-r2经R-gx-guanxing GX定向复核正式通过；DL-03残余R1一般由owner接受为简单AI身份边界、非阻断保留，不称完全关闭）。