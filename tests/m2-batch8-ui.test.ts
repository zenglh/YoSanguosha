import { describe, expect, it } from 'vitest';
import { CardType, Notify, Suit } from '../src/engine';
import type { Card, GuanxingRequest } from '../src/engine';
import { ScriptedAgent as HumanAgent } from './support/scripted-agent';
import { logEntries } from '../src/shared/log';
import { cardLabel, cardName, choiceLabel, skillLabel, virtualSourceBadge, virtualSourceLabel } from '../src/shared/names';
import { askText, narrowRequest } from './support/legacy-prompt-adapter';
import type { UiRequest } from './support/legacy-prompt-adapter';
import { stack, table } from './m2-batch6-helpers';

/** 批次 8 的中文名、横幅、日志与 HumanAgent 观星排序应答（纯函数 / 无 DOM 依赖） */

function fixture() {
  const t = table(2, 901);
  const cards = stack(t.room, [
    ['peach', Suit.Heart, 3, CardType.Basic],
    ['slash', Suit.Spade, 7, CardType.Basic],
    ['jink', Suit.Diamond, 8, CardType.Basic],
  ]);
  const [p0, p1] = t.players as [import('../src/engine').Player, import('../src/engine').Player];
  return { ...t, cards, p0, p1 };
}

describe('批次 8 中文名与虚拟牌元数据', () => {
  it('五个新技能中文名：不屈/观星/断粮/连环/火计，不回落英文 key', () => {
    const names: Record<string, string> = { buqu: '不屈', guanxing: '观星', duanliang: '断粮', lianhuan: '连环', huoji: '火计' };
    for (const [key, label] of Object.entries(names)) {
      expect(skillLabel(key), key).toBe(label);
      expect(skillLabel(key), key).not.toBe(key);
    }
  });

  it('三张虚拟军争牌的中文名与牌面标签（不进 108 标准牌堆，仅元数据查表）', () => {
    expect(cardName('supply_shortage')).toBe('兵粮寸断');
    expect(cardName('iron_chain')).toBe('铁索连环');
    expect(cardName('fire_attack')).toBe('火攻');
    const virtual = { id: -1, objectName: 'fire_attack', suit: Suit.Heart, number: 7 } as const;
    expect(cardLabel(virtual)).toBe('【火攻】');
  });

  it('连环的「重铸」候选有中文角标与说明，与「使用」候选可区分', () => {
    const t = table(2, 902);
    const c = t.room.createCard('slash', Suit.Club, 5, CardType.Basic);
    const use = t.room.createVirtualCard('iron_chain', CardType.Trick, [c]);
    use.viewAsSkill = 'lianhuan';
    const recast = t.room.createVirtualCard('iron_chain', CardType.Trick, [c]);
    recast.viewAsSkill = 'lianhuan';
    recast.recast = true;
    const resolve = (id: number) => t.room.getCard(id);
    expect(virtualSourceBadge(use, resolve)).toBe('连环·♣5杀');
    expect(virtualSourceBadge(recast, resolve)).toBe('连环·重铸·♣5杀');
    expect(virtualSourceLabel(use, resolve)).toContain('转化');
    expect(virtualSourceLabel(recast, resolve)).toContain('重铸：弃置并摸一张牌');
  });
});

describe('批次 8 询问收窄与中文横幅（含取消/确认指引）', () => {
  it('观星：narrowRequest 收窄 GuanxingAsked；本人横幅中文写明逐张选顶/底、排序、确定提交/取消原样置顶', () => {
    const { p0, p1, cards } = fixture();
    const req: GuanxingRequest = { cards: [...cards], reason: 'guanxing' };
    const narrowed = narrowRequest(Notify.GuanxingAsked, { player: p0, req });
    expect(narrowed?.kind).toBe('guanxing');
    if (!narrowed || narrowed.kind !== 'guanxing') throw new Error('未收窄');
    expect(narrowed.req.cards.map((c) => c.id)).toEqual(cards.map((c) => c.id));
    const mine = askText(narrowed, p0);
    expect(mine.tone).toBe('act');
    expect(mine.countdownMs).toBe(30000);
    expect(mine.text).toContain('【观星】');
    expect(mine.text).toContain('3 张牌');
    expect(mine.text).toContain('牌堆顶或牌堆底');
    expect(mine.text).toContain('确定提交');
    expect(mine.text).toContain('取消则保持原顺序全部置顶');
    expect(mine.text).not.toMatch(/guanxing|undefined/);
    const wait = askText(narrowed, p1);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain('观星');
    expect(wait.text).not.toContain('确定提交');
  });

  it('观星选牌阶段的 0 张/拒绝横幅：skill-invoke 文案中文，取消不发动', () => {
    const { p0, p1 } = fixture();
    const mine = askText({ kind: 'skill-invoke', player: p0, skill: 'guanxing' }, p0);
    expect(mine.tone).toBe('act');
    expect(mine.text).toContain('是否发动【观星】');
    expect(mine.text).toContain('至多 5 张');
    expect(mine.text).toContain('确定发动 / 取消不发动');
    expect(askText({ kind: 'skill-invoke', player: p0, skill: 'guanxing' }, p1).tone).toBe('wait');
  });

  it('火计 · 目标展示：本人中文提示选择一张手牌展示；他人看到等待', () => {
    const { p0, p1, cards } = fixture();
    const request: UiRequest = {
      kind: 'select-cards',
      player: p1,
      req: {
        reason: 'huoji-reveal',
        candidates: [...p1.hand, cards[0]!],
        min: 1,
        max: 1,
        purpose: 'pick',
        forced: true,
        data: { from: p0 },
      },
    };
    const mine = askText(request, p1);
    expect(mine.tone).toBe('act');
    expect(mine.text).toContain('【火攻】');
    expect(mine.text).toContain('请选择一张手牌展示');
    expect(mine.text).toContain('确定展示');
    const wait = askText(request, p0);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain('选择并展示一张手牌（火攻）');
  });

  it('火计 · 是否弃同花色手牌：横幅写明展示的牌、同花色、火焰伤害与取消不弃牌', () => {
    const { p0, p1, cards } = fixture();
    const revealed = cards[0]!;
    const req = {
      reason: 'huoji',
      candidates: [cards[1]!],
      min: 1,
      max: 1,
      purpose: 'cost' as const,
      data: { target: p1, revealed, suit: Suit.Heart },
    };
    const mine = askText({ kind: 'select-cards', player: p0, req }, p0);
    expect(mine.tone).toBe('act');
    expect(mine.text).toContain('【火攻】');
    expect(mine.text).toContain(cardLabel(revealed));
    expect(mine.text).toContain('同花色');
    expect(mine.text).toContain('1 点火焰伤害');
    expect(mine.text).toContain('取消则放弃，不弃牌');
    expect(mine.text).not.toMatch(/huoji|undefined/);
    const wait = askText({ kind: 'select-cards', player: p0, req }, p1);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain('【火攻】');
  });

  it('不屈：存活/放弃二选一与移除多余不屈牌的中文横幅/选项文案', () => {
    const { p0, p1 } = fixture();
    expect(choiceLabel('buqu', 'alive')).toContain('不屈成功');
    expect(choiceLabel('buqu', 'alive')).toContain('不进入死亡');
    expect(choiceLabel('buqu', 'dead')).toContain('放弃不屈');
    expect(choiceLabel('buqu', 'dead')).toContain('死亡结算');
    const choose = askText({ kind: 'choice', player: p0, req: { skill: 'buqu', choices: ['alive', 'dead'], data: { hp: 0 } } }, p0);
    expect(choose.tone).toBe('danger');
    expect(choose.text).toContain('【不屈】');
    expect(choose.text).toContain('体力为 0');
    expect(choose.text).toContain('存活');
    expect(choose.text).toContain('放弃');
    expect(choose.text).not.toMatch(/buqu|alive|dead|undefined/);
    const wait = askText({ kind: 'choice', player: p0, req: { skill: 'buqu', choices: ['alive', 'dead'], data: { hp: 0 } } }, p1);
    expect(wait.text).toContain('决定是否发动【不屈】不死');
    const pick = askText(
      { kind: 'card-chosen', player: p0, req: { target: p0, visible: [], handCount: 0, reason: 'buqu' } },
      p0,
    );
    expect(pick.tone).toBe('act');
    expect(pick.text).toContain('【不屈】');
    expect(pick.text).toContain('要弃置的不屈牌');
  });
});

describe('批次 8 日志中文与隐私', () => {
  const { p0, p1, cards } = fixture();
  const lines = (type: Notify, payload: unknown, human = p0) => logEntries(type, payload, { human }).map((e) => e.text).join('\n');

  it('不屈亮牌/重复/存活/放弃/移除/清空各阶段日志（牌面公开）', () => {
    const reveal = lines(Notify.SkillUsed, {
      player: p0,
      skill: 'buqu',
      detail: { phase: 'reveal', hp: -2, need: 3, revealed: cards, all: cards, duplicates: [] },
    });
    expect(reveal).toContain('【不屈】亮出 3 张牌');
    expect(reveal).toContain(cardLabel(cards[0]!));
    expect(reveal).toContain('体力 -2');
    expect(reveal).toContain('点数均不同');
    const dup = lines(Notify.SkillUsed, { player: p0, skill: 'buqu', detail: { phase: 'duplicate', hp: -1, numbers: [7], cards } });
    expect(dup).toContain('点数重复（7）');
    expect(dup).toContain('不能免死');
    const alive = lines(Notify.SkillUsed, { player: p0, skill: 'buqu', detail: { phase: 'alive', hp: 0, cards: [cards[0]!] } });
    expect(alive).toContain('选择不死');
    expect(alive).toContain('体力 0');
    expect(alive).toContain(cardLabel(cards[0]!));
    const dead = lines(Notify.SkillUsed, { player: p0, skill: 'buqu', detail: { phase: 'dead', hp: 0, cards: [] } });
    expect(dead).toContain('放弃【不屈】免死');
    const discard = lines(Notify.SkillUsed, { player: p0, skill: 'buqu', detail: { phase: 'discard', hp: -1, cards: [cards[1]!], remain: [cards[0]!] } });
    expect(discard).toContain('移除并弃置不屈牌');
    expect(discard).toContain(cardLabel(cards[1]!));
    expect(discard).toContain('剩余 1 张');
    const clear = lines(Notify.SkillUsed, { player: p0, skill: 'buqu', detail: { phase: 'clear', hp: 1, cards: [cards[0]!] } });
    expect(clear).toContain('弃置全部不屈牌');
  });

  it('观星公开日志只有张数（置顶/置底），不泄牌名；询问通知不进日志', () => {
    const text = lines(Notify.SkillUsed, { player: p0, skill: 'guanxing', detail: { phase: 'arrange', x: 3, viewed: 3, top: 2, bottom: 1 } }, p1);
    expect(text).toContain('发动【观星】');
    expect(text).toContain('观看牌堆顶 3 张牌');
    expect(text).toContain('置顶 2 张');
    expect(text).toContain('置底 1 张');
    for (const secret of ['桃', '杀', '闪', '♥', '♠', '♦']) expect(text).not.toContain(secret);
    expect(logEntries(Notify.GuanxingAsked, { player: p0, req: { cards, reason: 'guanxing' } }, { human: p0 })).toEqual([]);
  });

  it('火计：目标展示手牌公开；放弃/无同花色日志；重铸与横置/重置日志', () => {
    const reveal = lines(Notify.CardsRevealed, { cards: [cards[0]!], by: p1, reason: 'huoji', from: p0 });
    expect(reveal).toContain(`${p1.name} 展示了手牌`);
    expect(reveal).toContain(cardLabel(cards[0]!));
    expect(reveal).toContain('火攻');
    const decline = lines(Notify.SkillUsed, { player: p0, skill: 'huoji', detail: { phase: 'decline', target: p1, revealed: cards[0]!, suit: Suit.Heart } });
    expect(decline).toContain('放弃弃置同花色手牌');
    expect(decline).toContain('未造成伤害');
    const noSuit = lines(Notify.SkillUsed, { player: p0, skill: 'huoji', detail: { phase: 'no-discard', target: p1, revealed: cards[0]! } });
    expect(noSuit).toContain('没有同花色的手牌');
    const recast = lines(Notify.CardsDiscarded, { player: p0, cards: [cards[1]!], places: ['hand'], reason: 0x04, skill: 'lianhuan' });
    expect(recast).toContain('重铸');
    expect(recast).toContain('弃置');
    expect(recast).toContain('摸一张牌');
    expect(recast).toContain('连环');
    const chained = lines(Notify.Chained, { player: p1, chained: true, reason: 'iron_chain', from: p0, card: { id: -3, objectName: 'iron_chain', suit: Suit.Club, number: 5, type: CardType.Trick } });
    expect(chained).toContain(`${p1.name} 被横置`);
    expect(chained).toContain('铁索连环');
    expect(chained).toContain(`来源：${p0.name}`);
    const reset = lines(Notify.Chained, { player: p1, chained: false, reason: 'iron_chain', from: p0 });
    expect(reset).toContain(`${p1.name} 被重置`);
    const chainReset = lines(Notify.Chained, { player: p1, chained: false, reason: 'chain', from: p0 });
    expect(chainReset).toContain('传导伤害后被重置');
    expect(chainReset).toContain(`来源：${p0.name}`);
  });

  it('兵粮寸断：使用日志写断粮转化与子牌；判定/置入/清除/跳过摸牌沿用中文名', () => {
    const c = p0.room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const virtual = p0.room.createVirtualCard('supply_shortage', CardType.Trick, [c]);
    virtual.viewAsSkill = 'duanliang';
    const usedLog = lines(Notify.CardUsed, { player: p0, card: virtual, targets: [p1], subcards: [c] });
    expect(usedLog).toContain('使用了【兵粮寸断】');
    expect(usedLog).toContain('断粮转化');
    expect(usedLog).toContain(cardLabel(c));
    expect(lines(Notify.DelayedTrickPlaced, { card: virtual, from: p0, to: p1 })).toContain('【兵粮寸断】');
    const judge = lines(Notify.JudgeFinished, { who: p1, pattern: '.|club', good: true, reason: 'supply_shortage', card: { id: 5, objectName: 'slash', suit: Suit.Club, number: 4, type: CardType.Basic } });
    expect(judge).toContain('判定 ·');
    expect(judge).toContain('兵粮寸断');
    // DL-01：梅花判定 = 兵粮寸断不生效（不跳过摸牌）；日志写中文结论，不再泄「成功（表达式 .|club）」
    expect(judge).toContain('判定牌为梅花，兵粮寸断不生效（不跳过摸牌阶段）');
    expect(judge).not.toContain('表达式');
    expect(judge).not.toMatch(/\.\||club|spade|heart|diamond/i);
    const cleared = lines(Notify.DelayedTrickCleared, { card: virtual, player: p1, reason: 'nullified' });
    expect(cleared).toContain('【兵粮寸断】 因被【无懈可击】抵消');
    const skipped = lines(Notify.PhaseSkipped, { player: p1, phase: 'draw' });
    expect(skipped).toContain('跳过摸牌阶段');
  });
});

describe('HumanAgent 观星新询问', () => {
  it('onRequest 收到 guanxingAsked（只带牌与请求，不给日志）；submit({top,bottom}) 正常结清', async () => {
    const { p0, cards } = fixture();
    const agent = new HumanAgent();
    const seen: string[] = [];
    let request: GuanxingRequest | undefined;
    agent.onRequest = (pending) => {
      seen.push(pending.kind);
      const payload = pending.payload as { player: import('../src/engine').Player; req: GuanxingRequest };
      expect(pending.kind).toBe(Notify.GuanxingAsked);
      expect(payload.player).toBe(p0);
      request = payload.req;
      queueMicrotask(() => agent.submit({ top: [cards[2]!, cards[0]!], bottom: [cards[1]!] }));
    };
    const answer = await agent.askForGuanxing(p0, { cards: [...cards], reason: 'guanxing' });
    expect(seen).toEqual([Notify.GuanxingAsked]);
    expect(request?.cards.map((c) => c.id)).toEqual(cards.map((c: Card) => c.id));
    expect(answer?.top.map((c) => c.id)).toEqual([cards[2]!.id, cards[0]!.id]);
    expect(answer?.bottom.map((c) => c.id)).toEqual([cards[1]!.id]);
    expect(agent.current).toBeNull();
  });

  it('超时/取消托管：返回 null（引擎按保持原顺序全部置顶处理），不永久挂起', async () => {
    const { p0, cards } = fixture();
    const agent = new HumanAgent(5);
    const answer = await agent.askForGuanxing(p0, { cards: [...cards], reason: 'guanxing' });
    expect(answer).toBeNull();
    expect(agent.current).toBeNull();
  });
});
