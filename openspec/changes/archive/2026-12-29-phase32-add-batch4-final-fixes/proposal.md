# Proposal

## Why

批次4 ViewAs 在 phase30 交付后历经 V1/V2 与批次6交付时的最后复验，仍有规则质量与可见交互项需收口：虚拟延时锦囊实体子牌如何存放与释放、AI 主动/响应子牌成本保护口径统一、借刀入口目标校验、可见来源角标与真实子牌高亮。

## What Changes

本 change 记录 P4B-02 虚拟延时子牌专属保留区、P4B-01/P4A-R1 受保护成本表与急救例外、P4A-N2 借刀原始目标完整校验、UX-1/UX-2 可见来源角标/选中高亮真实子牌/手牌头区分。实现已由 fresh 编码 worker 落盘（`tmp/m2-batch6/worker-done.md`），**批次4-r4复验正式通过（已过审）**。新增/更新测试 `tests/p4b-review-fixes.test.ts`(6)、`tests/p4a-review-fixes.test.ts`(6)、`tests/phase32-ux.test.ts`(3)、`tests/m2-batch4-fullai.test.ts` 响应子牌统计等；证据见 `tmp/m2-batch6/evidence/README.md`。