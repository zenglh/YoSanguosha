import { describe, expect, it } from 'vitest';
import type { ClientMessage, PromptBody } from '../../src/protocol';
import { parseServerMessage } from '../../src/protocol';
import { buildPromptView } from '../../src/server/presentation/prompt-view';
import type { PromptViewPlayer } from '../../src/server/presentation/prompt-view';
import { InteractionController } from '../../src/web/client/interaction';

/**
 * H2-01 回归（独立审查 phase46）：火攻展示后弃一张同花色合法手牌（select-cards reason='huoji'）
 * 与普通单牌成本一致，PromptView.singleClick 必须为 true；客户端收到真实服务端 presentation 输出后
 * 点击唯一合法 option 立即生成 Answer cards（而非只 toggle 选中）。
 */
const PLAYERS: readonly PromptViewPlayer[] = [
  { seat: 0, name: '你', hp: 4, generalId: 'zhouyu' },
  { seat: 1, name: '电脑1', hp: 4, generalId: 'liubei' },
];
const card = (id: number, objectName: string, suit: 'spade' | 'heart', number: number) => ({
  id,
  objectName,
  suit,
  number,
  type: 'basic' as const,
});

function huojiCore(): Omit<Extract<PromptBody, { kind: 'select-cards' }>, 'view'> {
  return {
    kind: 'select-cards',
    seat: 0,
    reason: 'huoji',
    options: [
      { optionId: 'c0', card: card(1, 'slash', 'spade', 7) },
      { optionId: 'c1', card: card(2, 'jink', 'heart', 2) },
    ],
    min: 1,
    max: 1,
    purpose: 'cost',
    forced: false,
    hint: {
      target: { kind: 'seat', seat: 1 },
      revealed: { kind: 'card', card: card(2, 'jink', 'heart', 2) },
    },
  };
}

describe('H2-01 火攻弃同花色手牌：PromptView singleClick=true 且客户端点一张立即提交', () => {
  it('真实 buildPromptView(huoji) → singleClick true；banner 承诺「无需再点确定」一致；经 v2 守卫后客户端点击唯一合法 option 立即发 Answer cards 并上锁', () => {
    const core = huojiCore();
    const view = buildPromptView(core, PLAYERS);
    expect(view.singleClick).toBe(true);
    expect(view.cancelAllowed).toBe(true);
    expect(view.banner.text).toContain('点击一张同花色的合法手牌即弃置');
    expect(view.banner.text).toContain('无需再点确定');
    // 服务端真实帧形状经 protocol v3 封闭守卫；客户端只信任该 PromptView
    const parsed = parseServerMessage({ v: 3, t: 'prompt', seq: 2, requestId: 'p1', prompt: { ...core, view }, timer: { mode: 'finite', timeoutMs: 30000 } });
    if (!parsed.ok || parsed.value.t !== 'prompt') throw new Error('huoji prompt rejected by guard');
    expect(parsed.value.prompt.view.singleClick).toBe(true);
    const sent: ClientMessage[] = [];
    const controller = new InteractionController({ send: (message) => sent.push(message) });
    controller.syncPrompt({ requestId: parsed.value.requestId, prompt: parsed.value.prompt, timer: parsed.value.timer });
    controller.clickCard(1); // option c0 的唯一合法手牌：点一次即交，无需确认
    expect(sent).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'cards', optionIds: ['c0'] } }]);
    expect(controller.getState().submitting).toBe(true);
    expect(controller.getState().cards.selectedOptionIds).toEqual([]); // 不是只选中等待确定
    controller.clickCard(2);
    controller.confirm();
    expect(sent).toHaveLength(1); // 上锁后不重复提交
  });

  it('对照：huoji-reveal（展示手牌）与 pindian（拼点）仍 singleClick=false，普通/火攻弃牌一致', () => {
    const reveal = buildPromptView({ ...huojiCore(), reason: 'huoji-reveal', hint: { from: { kind: 'seat', seat: 1 } } }, PLAYERS);
    expect(reveal.singleClick).toBe(false);
    const pindian = buildPromptView({ ...huojiCore(), reason: 'pindian', hint: {} }, PLAYERS);
    expect(pindian.singleClick).toBe(false);
    const zhiheng = buildPromptView({ ...huojiCore(), reason: 'zhiheng', hint: {} }, PLAYERS);
    expect(zhiheng.singleClick).toBe(true);
  });
});
