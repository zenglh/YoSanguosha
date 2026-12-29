import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, CardUseReason, EquipSlot, Notify, Phase, Place, Player, Role, Room, Suit,
  buildStandardDeck, canSelectTarget, landGeneral,
} from '../src/engine';
import type { Agent, Card, CardChoiceRequest, ChoiceRequest, DiscardRequest, Presenter } from '../src/engine';

function table(count = 2, seed = 5) {
  const notes: { type: Notify; payload: unknown }[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 500 });
  const ps: Player[] = [];
  for (let s = 0; s < count; s += 1) ps.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, new AiAgent())));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players: ps, notes };
}
const at = (ps: readonly Player[], i: number): Player => { const p = ps[i]; if (!p) throw new Error('no'); return p; };
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null, askForChoice: async (_p, r: ChoiceRequest) => r.choices[0] ?? '',
  askForPlayerChosen: async () => null, askForSkillInvoke: async () => false,
  askForDiscard: async (_p, r: DiscardRequest) => r.candidates.slice(0, r.count),
  askForCardChosen: async (_p, r: CardChoiceRequest) => r.visible[0] ?? null,
};
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Spade, n = 7, type: CardType = CardType.Basic): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, Place.Hand); room.setCardMapping(c.id, p, Place.Hand); return c;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Spade, n = 2): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip); p.equip(c, slot); room.setCardMapping(c.id, p, Place.Equip); return c;
};

describe('批2b复验 · 红颜有效花色 × 帷幕/丈八/AI改判', () => {
  it('红颜×帷幕：小乔黑桃六类锦囊对贾诩合法且实际结算；小乔梅花与他人黑桃仍被帷幕禁止', async () => {
    const cases: Array<{ name: string; type: CardType; suit: Suit }> = [
      { name: 'dismantlement', type: CardType.Trick, suit: Suit.Spade },
      { name: 'snatch', type: CardType.Trick, suit: Suit.Spade },
      { name: 'duel', type: CardType.Trick, suit: Suit.Spade },
      { name: 'indulgence', type: CardType.Trick, suit: Suit.Spade },
      { name: 'savage_assault', type: CardType.Trick, suit: Suit.Spade },
      { name: 'archery_attack', type: CardType.Trick, suit: Suit.Spade },
    ];
    for (const spec of cases) {
      const { room, players } = table(2, 7);
      const xq = at(players, 0); const jia = at(players, 1);
      landGeneral(xq, 'xiaoqiao'); landGeneral(jia, 'jiaxu');
      xq.agent = silent; jia.agent = silent; xq.phase = Phase.Play; room.currentPlayer = xq;
      give(room, jia, 'jink', Suit.Heart, 2); // 保证有牌可拆/顺
      give(room, jia, 'peach', Suit.Heart, 3);
      const card = give(room, xq, spec.name, spec.suit, 7, spec.type);
      expect(canSelectTarget(room, xq, card, [], jia), `${spec.name} 小乔黑桃有效红→不触帷幕`).toBe(true);
      expect(room.isProhibited(xq, jia, card), spec.name).toBe(false);
      const hpBefore = jia.hp;
      await room.useCard({ from: xq, card, to: spec.name === 'savage_assault' || spec.name === 'archery_attack' ? [] : [jia], reason: CardUseReason.Play });
      if (spec.name === 'indulgence') expect(jia.judgeZone.some((c) => c.objectName === 'indulgence')).toBe(true);
      if (spec.name === 'dismantlement' || spec.name === 'snatch') expect(jia.hand.length + xq.hand.length).toBeGreaterThanOrEqual(1);
      if (spec.name === 'duel' || spec.name === 'savage_assault' || spec.name === 'archery_attack') {
        // 贾诩不出杀/闪：实际结算应使其掉血（证明未被帷幕排除/空放）
        expect(jia.hp, `${spec.name} 实际命中贾诩`).toBe(hpBefore - 1);
      }
    }
    // 小乔梅花黑桃? 梅花为黑仍被帷幕禁止；他人黑桃也禁止
    const a = table(2, 9); const xq = at(a.players, 0); const jia = at(a.players, 1);
    landGeneral(xq, 'xiaoqiao'); landGeneral(jia, 'jiaxu');
    give(a.room, jia, 'jink'); xq.phase = Phase.Play;
    for (const name of ['dismantlement', 'snatch', 'duel', 'indulgence', 'savage_assault', 'archery_attack']) {
      const club = give(a.room, xq, name, Suit.Club, 8, CardType.Trick);
      expect(a.room.isProhibited(xq, jia, club), `梅花 ${name}`).toBe(true);
    }
    const b = table(2, 11); const other = at(b.players, 0); const jia2 = at(b.players, 1);
    landGeneral(other, 'lvbu'); landGeneral(jia2, 'jiaxu'); other.phase = Phase.Play;
    give(b.room, jia2, 'jink');
    for (const name of ['dismantlement', 'snatch', 'duel', 'indulgence', 'savage_assault', 'archery_attack']) {
      const spade = give(b.room, other, name, Suit.Spade, 8, CardType.Trick);
      expect(b.room.isProhibited(other, jia2, spade), `他人黑桃 ${name}`).toBe(true);
    }
  });

  it('红颜×丈八蛇矛虚拟杀：两黑桃/黑桃+梅花/两红桃对仁王盾均不被无效；两梅花仍黑色被挡；普通将两黑仍被挡', async () => {
    const tryPair = async (general: string, aSuit: Suit, bSuit: Suit) => {
      const { room, players } = table(2, 13);
      const atk = at(players, 0); const target = at(players, 1);
      landGeneral(atk, general); landGeneral(target, 'lvbu');
      wear(room, target, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
      wear(room, atk, 'Spear', EquipSlot.Weapon, Suit.Spade, 12);
      give(room, atk, 'slash', aSuit, 8); give(room, atk, 'jink', bSuit, 9);
      atk.agent = silent; target.agent = silent; atk.phase = Phase.Play; room.currentPlayer = atk;
      const cand = room.usableCardsOf(atk).find((c) => c.card.objectName === 'slash' && c.card.subcards?.length === 2);
      expect(cand, `${general} 丈八候选`).toBeDefined();
      const expectedColor = aSuit === Suit.Club && bSuit === Suit.Club
        ? 'black'
        : aSuit === Suit.Spade && bSuit === Suit.Spade
          ? general === 'xiaoqiao' ? 'red' : 'black'
          : general === 'xiaoqiao' && (aSuit !== Suit.Heart || bSuit !== Suit.Heart)
            ? 'colorless'
            : 'red';
      expect(room.effectiveColor(cand!.card, atk)).toBe(expectedColor);
      await room.useCard({ from: atk, card: cand!.card, to: [target], reason: CardUseReason.Play });
      return target.hp;
    };
    expect(await tryPair('xiaoqiao', Suit.Spade, Suit.Spade)).toBe(3); // 两张黑桃→有效红→仁王盾不生效
    expect(await tryPair('xiaoqiao', Suit.Spade, Suit.Club)).toBe(3); // 红+黑混合非黑→不挡
    expect(await tryPair('xiaoqiao', Suit.Club, Suit.Club)).toBe(4); // 两梅花仍黑→仁王盾无效
    expect(await tryPair('xiaoqiao', Suit.Heart, Suit.Heart)).toBe(3);
    expect(await tryPair('lvbu', Suit.Spade, Suit.Spade)).toBe(4); // 普通将两黑仍被挡
    expect(await tryPair('lvbu', Suit.Club, Suit.Club)).toBe(4);
    // 离开小乔归属后恢复原色：直接把实体牌给小乔再移走
    const { room, players } = table(2); const xq = at(players, 0); const other = at(players, 1);
    landGeneral(xq, 'xiaoqiao');
    const spade = give(room, xq, 'slash', Suit.Spade, 8);
    expect(room.effectiveColor(spade, xq)).toBe('red');
    xq.removeCard(spade.id, Place.Hand); other.addCard(spade, Place.Hand); room.setCardMapping(spade.id, other, Place.Hand);
    expect(room.effectiveColor(spade, other)).toBe('black');
    expect(spade.suit).toBe(Suit.Spade);
  });

  it('AI改判读取红颜有效花色：反贼司马懿把八卦阵小乔的有效红黑桃改成梅花黑；对友方/未知不浪费红桃改已成功判定', async () => {
    const { room, players } = table(2, 17);
    const sima = at(players, 0); const xq = at(players, 1);
    landGeneral(sima, 'simayi'); landGeneral(xq, 'xiaoqiao');
    sima.role = Role.Rebel; xq.role = Role.Lord;
    wear(room, xq, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    const spade5 = room.createCard('slash', Suit.Spade, 5, CardType.Basic);
    const club7 = room.createCard('slash', Suit.Club, 7, CardType.Basic);
    const heart3 = room.createCard('peach', Suit.Heart, 3, CardType.Basic);
    // 小乔判定牌黑桃5有效红→八卦成功(true)；敌对的司马懿希望其 false，用梅花改判
    const base = { who: xq, reason: 'EightDiagram', pattern: '.|red', good: true };
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(sima, 'guicai', { ...base, currentCard: spade5, candidates: [club7] })).toBe(true);
    const chosen = await ai.askForCard(sima, {
      pattern: '.', prompt: 'guicai', candidates: [club7, heart3], method: 'use',
      context: { kind: 'retrial', target: xq, card: spade5, skill: 'guicai', judgePattern: '.|red', judgeGood: true, judgeReason: 'EightDiagram' },
    });
    expect(chosen?.id).toBe(club7.id); // 用梅花改黑（有效红→黑），而非红桃维持成功
    // 友方/未知关系：当前已是有效红成功，不应浪费红桃/任何牌改掉成功
    sima.role = Role.Loyalist; xq.role = Role.Lord; // 按 relation：非2人主反特殊局，友方见主公
    expect(await ai.askForSkillInvoke(sima, 'guicai', { ...base, currentCard: spade5, candidates: [heart3] })).toBe(false);
    // 未知关系（无身份造景）同样不把已成功改为失败
    const u = table(3); const s2 = at(u.players, 0); const x2 = at(u.players, 1);
    landGeneral(s2, 'simayi'); landGeneral(x2, 'xiaoqiao');
    expect(await ai.askForSkillInvoke(s2, 'guicai', { ...base, who: x2, currentCard: spade5, candidates: [heart3] })).toBe(false);
  });
});
