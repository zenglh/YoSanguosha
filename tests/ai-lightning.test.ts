import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  Notify,
  Place,
  Player,
  Role,
  Room,
  Suit,
} from '../src/engine';
import type { Agent, Card, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';

/**
 * AI 的无懈可击对【闪电】的方向（r4）：
 * 闪电对判定区持有者必然造成 3 点雷电伤害，属于「有害」牌——
 *   - 自己 / 盟友 / 主公被闪电威胁 → AI 用无懈保护；
 *   - 敌方自己被闪电威胁 → AI 不替敌方挡；
 *   - 自己最初放的闪电传到敌方头上时也不取消自己的牌（资敌）。
 * 用真实 Room 的判定阶段（runTurn）驱动，走真实 AI 应答与无懈询问。
 */

interface Note {
  readonly type: Notify;
  readonly payload: unknown;
}

const silent: Agent = {
  askForCard: async () => null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForCardChosen: async () => null,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
};

const capture = () => {
  const notes: Note[] = [];
  const logs: LogEntry[] = [];
  const presenter: Presenter = {
    onNotify(type, payload) {
      notes.push({ type, payload });
      logs.push(...logEntries(type, payload, {}));
    },
  };
  return { notes, logs, presenter };
};

const give = (room: Room, player: Player, name: string, suit: Suit, number: number, type: CardType): Card => {
  const card = room.createCard(name, suit, number, type);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

/** 默认牌堆全是不能主动出的【闪】♥，避免 AI 的摸牌阶段摸到能主动用的牌干扰受控局面 */
const heartJink = (room: Room, number = 2): Card => room.createCard('jink', Suit.Heart, number, CardType.Basic);
const spadeFiveSlash = (room: Room): Card => room.createCard('slash', Suit.Spade, 5, CardType.Basic);

const of = (notes: readonly Note[], type: Notify) =>
  notes.filter((note) => note.type === type).map((note) => note.payload as Record<string, unknown>);
const text = (logs: readonly LogEntry[]) => formatLog(logs);

const addPlayer = (room: Room, seat: number, name: string, role: Role, agent: Agent): Player => {
  const player = room.addPlayer(new Player(seat, seat, name, 4, agent));
  player.role = role;
  return player;
};

const faceDownNullification = (room: Room, player: Player, suit: Suit, number: number): Card =>
  give(room, player, 'nullification', suit, number, CardType.Trick);

describe('AI 无懈可击 × 闪电方向（r4）', () => {
  it('1v1：AI 自己放的闪电在自己判定区且手有无懈 → 无懈自救（原本会因「自己的牌」守卫拒绝）', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    addPlayer(room, 0, 'P0', Role.Lord, silent);
    const p1 = addPlayer(room, 1, 'P1', Role.Rebel, new AiAgent());
    // 顶牌黑桃 5：不无懈就会命中，P1 4→1；无懈后不掉血
    room.setDrawPile([spadeFiveSlash(room), ...Array.from({ length: 16 }, () => heartJink(room))]);
    const lightning = give(room, p1, 'lightning', Suit.Spade, 1, CardType.Trick);
    faceDownNullification(room, p1, Suit.Club, 2);
    await room.useCard({ from: p1, card: lightning, to: [], reason: 'play' });

    await room.runTurn(p1);

    const nullified = of(notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect(nullified[0]?.by).toBe(p1);
    const against = nullified[0]?.against as { from?: Player; to?: Player; card?: Card };
    expect(against.from).toBe(p1);
    expect(against.to).toBe(p1);
    expect(against.card?.id).toBe(lightning.id);
    expect(p1.hp).toBe(4);
    expect(text(logs)).toContain('P1 使用【无懈可击】♣2，抵消了 P1 使用的【闪电】♠A 对 P1 的效果');
  });

  it('1v1：敌方（人类）自己放闪电在自己判定区 → 敌方 AI 不出无懈替对方挡，闪电照常命中', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const p0 = addPlayer(room, 0, 'P0', Role.Lord, new AiAgent());
    const p1 = addPlayer(room, 1, 'P1', Role.Rebel, silent);
    room.setDrawPile([spadeFiveSlash(room), ...Array.from({ length: 16 }, () => heartJink(room))]);
    const lightning = give(room, p1, 'lightning', Suit.Spade, 1, CardType.Trick);
    const nullification = faceDownNullification(room, p0, Suit.Club, 2);
    await room.useCard({ from: p1, card: lightning, to: [], reason: 'play' });

    await room.runTurn(p1);

    expect(of(notes, Notify.Nullified)).toHaveLength(0);
    expect(p0.hand.some((card) => card.id === nullification.id)).toBe(true); // 无懈留在手里
    expect(p1.hp).toBe(1); // 闪电命中 4→1，AI 没有替敌方挡
    expect(text(logs)).not.toContain('P0 使用【无懈可击】');
    // AI 确实被问过无懈并选择不出
    const declined = of(notes, Notify.CardDeclined).some((payload) => {
      const ctx = payload.context as { kind?: string; target?: Player } | undefined;
      return payload.player === p0 && ctx?.kind === 'nullify' && ctx.target === p1;
    });
    expect(declined).toBe(true);
  });

  it('1v1：闪电传到持无懈的 AI 判定区 → 途中不替敌方原使用者挡、落到自己头上时无懈自救', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const p0 = addPlayer(room, 0, 'P0', Role.Lord, silent);
    const p1 = addPlayer(room, 1, 'P1', Role.Rebel, new AiAgent());
    // P0 判定♥（未命中→传给 P1），P0 摸 2 张♥，P1 判定♠5（命中）
    room.setDrawPile([
      heartJink(room, 7),
      heartJink(room, 8),
      heartJink(room, 9),
      spadeFiveSlash(room),
      ...Array.from({ length: 16 }, () => heartJink(room)),
    ]);
    const lightning = give(room, p0, 'lightning', Suit.Spade, 1, CardType.Trick);
    faceDownNullification(room, p1, Suit.Club, 2);
    await room.useCard({ from: p0, card: lightning, to: [], reason: 'play' });

    await room.runTurn(p0); // P0 的判定：闪电未命中传到 P1；P1 的 AI 此时面对敌方 P0 被闪电威胁，应拒绝出无懈
    expect(p1.judgeZone.some((card) => card.id === lightning.id)).toBe(true);
    expect(of(notes, Notify.Nullified)).toHaveLength(0);
    expect(p1.hand.some((card) => card.objectName === 'nullification')).toBe(true);
    expect(p0.hp).toBe(4);
    expect(p1.hp).toBe(4);

    await room.runTurn(p1); // P1 的判定：闪电落到自己头上，AI 用无懈自救
    const nullified = of(notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect(nullified[0]?.by).toBe(p1);
    const against = nullified[0]?.against as { from?: Player; to?: Player; card?: Card };
    expect(against.from).toBe(p0); // 最初使用者仍是 P0
    expect(against.to).toBe(p1);
    expect(p1.hp).toBe(4); // 未受伤：自救成功
    expect(text(logs)).toContain('P1 使用【无懈可击】♣2，抵消了 P0 使用的【闪电】♠A 对 P1 的效果');
  });

  it('1v1：AI 最初放的闪电传到敌方判定区后，AI 即使后来拿到无懈也不取消自己的牌（不资敌）', async () => {
    const { notes, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const p0 = addPlayer(room, 0, 'P0', Role.Lord, new AiAgent());
    const p1 = addPlayer(room, 1, 'P1', Role.Rebel, silent);
    room.setDrawPile([
      heartJink(room, 7),
      heartJink(room, 8),
      heartJink(room, 9),
      spadeFiveSlash(room),
      ...Array.from({ length: 16 }, () => heartJink(room)),
    ]);
    const lightning = give(room, p0, 'lightning', Suit.Spade, 1, CardType.Trick);
    await room.useCard({ from: p0, card: lightning, to: [], reason: 'play' });

    await room.runTurn(p0); // P0 判定未命中 → 闪电传到 P1
    expect(p1.judgeZone.some((card) => card.id === lightning.id)).toBe(true);
    const nullification = faceDownNullification(room, p0, Suit.Club, 2);

    await room.runTurn(p1); // P1 判定时 P0 的 AI 被问无懈：这是自己放的闪电正打敌人，不该取消
    expect(of(notes, Notify.Nullified)).toHaveLength(0);
    expect(p0.hand.some((card) => card.id === nullification.id)).toBe(true);
    expect(p1.hp).toBe(1); // 闪电照常命中敌方
  });

  it('5–8：主公判定区有闪电——只有忠臣有无懈时，忠臣 AI 保护主公', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const p0 = addPlayer(room, 0, 'P0', Role.Lord, silent);
    const p1 = addPlayer(room, 1, 'P1', Role.Loyalist, new AiAgent());
    addPlayer(room, 2, 'P2', Role.Rebel, new AiAgent());
    room.setDrawPile([spadeFiveSlash(room), ...Array.from({ length: 16 }, () => heartJink(room))]);
    const lightning = give(room, p0, 'lightning', Suit.Spade, 1, CardType.Trick);
    faceDownNullification(room, p1, Suit.Club, 2);
    await room.useCard({ from: p0, card: lightning, to: [], reason: 'play' });

    await room.runTurn(p0);

    const nullified = of(notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect(nullified[0]?.by).toBe(p1);
    const against = nullified[0]?.against as { from?: Player; to?: Player; card?: Card };
    expect(against.from).toBe(p0);
    expect(against.to).toBe(p0);
    expect(p0.hp).toBe(4); // 主公被保护
    expect(text(logs)).toContain('P1 使用【无懈可击】♣2，抵消了 P0 使用的【闪电】♠A 对 P0 的效果');
  });

  it('5–8：主公判定区有闪电——只有反贼有无懈时，反贼 AI 不给主公挡（不救敌）', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const p0 = addPlayer(room, 0, 'P0', Role.Lord, silent);
    addPlayer(room, 1, 'P1', Role.Loyalist, new AiAgent());
    const p2 = addPlayer(room, 2, 'P2', Role.Rebel, new AiAgent());
    room.setDrawPile([spadeFiveSlash(room), ...Array.from({ length: 16 }, () => heartJink(room))]);
    const lightning = give(room, p0, 'lightning', Suit.Spade, 1, CardType.Trick);
    const nullification = faceDownNullification(room, p2, Suit.Club, 2);
    await room.useCard({ from: p0, card: lightning, to: [], reason: 'play' });

    await room.runTurn(p0);

    expect(of(notes, Notify.Nullified)).toHaveLength(0);
    expect(p2.hand.some((card) => card.id === nullification.id)).toBe(true);
    expect(p0.hp).toBe(1); // 主公被闪电命中 4→1，反贼没有出无懈
    expect(text(logs)).not.toContain('P2 使用【无懈可击】');
    const declined = of(notes, Notify.CardDeclined).some((payload) => {
      const ctx = payload.context as { kind?: string; target?: Player } | undefined;
      return payload.player === p2 && ctx?.kind === 'nullify' && ctx.target === p0;
    });
    expect(declined).toBe(true);
  });
});
