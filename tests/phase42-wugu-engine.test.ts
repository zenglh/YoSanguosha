import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  Notify,
  Place,
  Player,
  Room,
  Suit,
  grantGeneralSkills,
} from '../src/engine';
import type { Agent, Card, CardChoiceRequest, Presenter } from '../src/engine';
import { generalOf } from '../src/engine/general';

/** phase42：五谷丰登 A-ENG —— 全员选完只记录，onUsed 统一发放；选择阶段手牌不提前变化。 */

interface Note {
  readonly type: string;
  readonly payload: Record<string, unknown>;
  /** 通知发出瞬间各座位手牌 id */
  readonly hands: readonly number[][];
}

interface Recorder extends Presenter {
  readonly notes: Note[];
}

type Picker = (req: CardChoiceRequest, seat: number, call: number) => Card | null;

interface Setup {
  room: Room;
  players: Player[];
  notes: Note[];
  asks: { seat: number; visible: number[] }[];
  calls: { skill: string }[];
  giveGrace: (player: Player, suit?: Suit, number?: number) => Card;
}

function setup(count: number, opts: { picker?: Picker; top?: number; discardSeed?: string[]; nullify?: Record<number, number> } = {}): Setup {
  const notes: Note[] = [];
  const asks: { seat: number; visible: number[] }[] = [];
  const calls: { skill: string }[] = [];
  const nullifyBudget = new Map<number, number>(Object.entries(opts.nullify ?? {}).map(([k, v]) => [Number(k), v]));
  const presenter: Recorder = {
    notes,
    onNotify(type, payload) {
      notes.push({
        type,
        payload: (payload ?? {}) as Record<string, unknown>,
        hands: players.map((p) => p.hand.map((c) => c.id)),
      });
    },
  };
  const room = new Room({ seed: 1, presenter });
  const players: Player[] = [];
  let call = 0;
  const agentFor = (seat: number): Agent => ({
    askForCard: async (player, req) => {
      if (req.pattern === 'nullification') {
        const left = nullifyBudget.get(seat) ?? 0;
        if (left > 0 && req.candidates.length > 0) {
          nullifyBudget.set(seat, left - 1);
          return req.candidates[0] ?? null;
        }
      }
      return null;
    },
    askForUseCard: async () => null,
    askForChoice: async (_p, req) => req.choices[0] ?? '',
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async (_p, skill) => {
      calls.push({ skill });
      return false;
    },
    askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
    askForCardChosen: async (player, req) => {
      if (req.reason !== 'amazing_grace') return req.visible[0] ?? null;
      const my = call++;
      asks.push({ seat: player.seat, visible: req.visible.map((c) => c.id) });
      const chosen = opts.picker ? opts.picker(req, player.seat, my) : req.visible[0] ?? null;
      return chosen;
    },
  });
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, agentFor(seat))));
  }
  const top: Card[] = [];
  const names = ['slash', 'jink', 'peach', 'Crossbow', 'duel', 'snatch', 'jink', 'peach', 'slash', 'jink', 'duel', 'Crossbow'];
  for (let i = 0; i < (opts.top ?? Math.max(8, count + 2)); i++) {
    const name = names[i % names.length]!;
    const type = name === 'Crossbow' ? CardType.Equip : name === 'duel' || name === 'snatch' ? CardType.Trick : CardType.Basic;
    top.push(room.createCard(name, Suit.Heart, (i % 13) + 1, type));
  }
  room.setDrawPile(top);
  for (const name of opts.discardSeed ?? []) {
    const card = room.createCard(name, Suit.Spade, 9, name === 'Crossbow' ? CardType.Equip : CardType.Basic);
    (room as unknown as { discardPileCards: Card[] }).discardPileCards.push(card);
    room.setCardMapping(card.id, undefined, Place.DiscardPile);
  }
  const giveGrace = (player: Player, suit: Suit = Suit.Heart, number = 3): Card => {
    const card = room.createCard('amazing_grace', suit, number, CardType.Trick);
    player.hand.push(card);
    room.setCardMapping(card.id, player, Place.Hand);
    return card;
  };
  return { room, players, notes, asks, calls, giveGrace };
}

const useGrace = (s: Setup, from: Player, card: Card) =>
  s.room.useCard({ from, card, to: [], reason: CardUseReason.Play });

const types = (s: Setup) => s.notes.map((n) => n.type);

describe('phase42 五谷丰登 · 引擎时点与统一发放', () => {
  it('5人：一次亮出全部；选后只发 Picked、手牌不变；全部选完后才按序统一 CardsObtained，最后 Finished', async () => {
    const s = setup(5, {
      picker: (req, _seat, call) => {
        const idx = [2, 0, 1, 1, 0][call] ?? 0;
        return req.visible[Math.min(idx, req.visible.length - 1)] ?? null;
      },
    });
    const user = s.players[0]!;
    const grace = s.giveGrace(user);
    await useGrace(s, user, grace);

    const revealed = s.notes.filter((n) => n.type === Notify.CardsRevealed);
    expect(revealed).toHaveLength(1);
    expect((revealed[0]!.payload.cards as Card[]).map((c) => c.objectName)).toEqual([
      'slash', 'jink', 'peach', 'Crossbow', 'duel',
    ]);
    expect(revealed[0]!.payload.reason).toBe('amazing_grace');
    expect(revealed[0]!.hands).toEqual([[], [], [], [], []]);
    expect(s.asks.map((a) => a.seat)).toEqual([0, 1, 2, 3]);
    expect(s.asks.map((a) => a.visible.length)).toEqual([5, 4, 3, 2]);
    // 每次可见集合都是上一轮去掉已选牌
    expect(s.asks[1]!.visible).not.toContain(3);
    expect(s.asks[2]!.visible).not.toContain(1);
    expect(s.asks[3]!.visible).not.toContain(4);

    const revealedCards = revealed[0]!.payload.cards as Card[];
    const picked = s.notes.filter((n) => n.type === Notify.AmazingGracePicked);
    expect(picked.map((n) => (n.payload.player as Player).seat)).toEqual([0, 1, 2, 3, 4]);
    // 选择顺序：P0 首轮取第3张，P1取剩余第1张，P2取剩余第2张，P3取剩余第2张，P4剩1张自动取
    expect(picked.map((n) => (n.payload.card as Card).id)).toEqual([
      revealedCards[2]!.id, revealedCards[0]!.id, revealedCards[3]!.id, revealedCards[4]!.id, revealedCards[1]!.id,
    ]);
    // Picked（含最后剩1张自动选）期间任何人手牌都没变
    for (const n of picked) expect(n.hands).toEqual([[], [], [], [], []]);

    const obtained = s.notes.filter((n) => n.type === Notify.CardsObtained);
    expect(obtained).toHaveLength(5);
    expect(obtained.every((n) => n.payload.skill === 'amazing_grace')).toBe(true);
    expect(obtained.map((n) => (n.payload.player as Player).seat)).toEqual([0, 1, 2, 3, 4]);
    expect(obtained.map((n) => ((n.payload.cards as Card[])[0]!).objectName)).toEqual([
      'peach', 'slash', 'Crossbow', 'duel', 'jink',
    ]);
    // 第一张真实入手通知之前，没有任何人提前拿牌
    const firstObtainIdx = s.notes.findIndex((n) => n.type === Notify.CardsObtained);
    expect(firstObtainIdx).toBeGreaterThan(s.notes.map((n) => n.type).lastIndexOf(Notify.AmazingGracePicked));
    for (const n of s.notes.slice(0, firstObtainIdx)) expect(n.hands).toEqual([[], [], [], [], []]);
    expect(s.players.map((p) => p.hand.map((c) => c.objectName))).toEqual([
      ['peach'], ['slash'], ['Crossbow'], ['duel'], ['jink'],
    ]);
    expect(s.notes.at(-1)!.type).toBe(Notify.AmazingGraceFinished);
    expect(types(s)).toEqual([
      Notify.CardUsed, Notify.CardsRevealed,
      Notify.CardChosenAsked, Notify.AmazingGracePicked,
      Notify.CardChosenAsked, Notify.AmazingGracePicked,
      Notify.CardChosenAsked, Notify.AmazingGracePicked,
      Notify.CardChosenAsked, Notify.AmazingGracePicked,
      Notify.AmazingGracePicked,
      Notify.CardsObtained, Notify.CardsObtained, Notify.CardsObtained, Notify.CardsObtained, Notify.CardsObtained,
      Notify.AmazingGraceFinished,
    ]);
    // 余牌0、无人取错；弃牌堆只有五谷自身
    expect(s.notes.some((n) => n.type === Notify.PoolLeftover)).toBe(false);
    expect(s.room.discardPile.map((c) => c.id)).toEqual([grace.id]);
  });

  it('8人：全员各一张，最后一张自动选择也发 Picked', async () => {
    const s = setup(8, { picker: (req) => req.visible[0] ?? null });
    const user = s.players[0]!;
    await useGrace(s, user, s.giveGrace(user));
    expect(s.notes.filter((n) => n.type === Notify.CardsRevealed)[0]!.payload.cards as Card[]).toHaveLength(8);
    expect(s.asks).toHaveLength(7);
    expect(s.notes.filter((n) => n.type === Notify.AmazingGracePicked)).toHaveLength(8);
    expect(s.notes.filter((n) => n.type === Notify.CardsObtained)).toHaveLength(8);
    expect(s.players.every((p) => p.hand.length === 1)).toBe(true);
    expect(s.notes.at(-1)!.type).toBe(Notify.AmazingGraceFinished);
  });

  it('1v1（2人）：只问一人，P1 剩1张自动得；两张统一发放', async () => {
    const s = setup(2, { picker: (req) => req.visible[1] ?? req.visible[0] ?? null });
    const user = s.players[0]!;
    const grace = s.giveGrace(user);
    await useGrace(s, user, grace);
    expect(s.asks).toEqual([{ seat: 0, visible: s.notes.find((n) => n.type === Notify.CardsRevealed)!.payload.cards instanceof Array ? [1, 2] : [] }]);
    const picked = s.notes.filter((n) => n.type === Notify.AmazingGracePicked);
    expect(picked.map((n) => [(n.payload.player as Player).seat, (n.payload.card as Card).objectName])).toEqual([[0, 'jink'], [1, 'slash']]);
    expect(picked.every((n) => n.hands.every((h) => h.length === 0))).toBe(true);
    expect(s.players.map((p) => p.hand.map((c) => c.objectName))).toEqual([['jink'], ['slash']]);
    expect(s.notes.filter((n) => n.type === Notify.CardsObtained)).toHaveLength(2);
    expect(types(s).slice(-3)).toEqual([Notify.CardsObtained, Notify.CardsObtained, Notify.AmazingGraceFinished]);
    expect(s.room.discardPile.map((c) => c.id)).toEqual([grace.id]);
  });

  it('短牌堆：取牌途中按原 drawOne 洗回一次，亮牌顺序/次数不变，最终统一发 5 张', async () => {
    const s = setup(5, { top: 2, discardSeed: ['slash', 'jink', 'peach'], picker: (req) => req.visible[0] ?? null });
    const user = s.players[0]!;
    await useGrace(s, user, s.giveGrace(user));
    const revealed = s.notes.find((n) => n.type === Notify.CardsRevealed)!.payload.cards as Card[];
    // 与改造前探针 same seed 的实测一致：堆顶两张按序先出，再从洗回的弃牌堆取 3 张
    expect(revealed.slice(0, 2).map((c) => c.objectName)).toEqual(['slash', 'jink']);
    expect(revealed).toHaveLength(5);
    // 与旧实现探针（tmp/research-wugu-cardsel/logs/short-pile-reshuffle.txt）逐 id 顺序一致
    expect(revealed.map((c) => c.id)).toEqual([1, 2, 5, 3, 4]);
    expect(s.room.reshuffleCount).toBe(1);
    expect(s.players.every((p) => p.hand.length === 1)).toBe(true);
    expect(s.notes.filter((n) => n.type === Notify.CardsObtained)).toHaveLength(5);
    expect(s.notes.at(-1)!.type).toBe(Notify.AmazingGraceFinished);
  });

  it('两堆皆空：只亮能给的 1 张；首位自动得，其余无牌不询问不崩溃', async () => {
    const s = setup(4, { top: 1 });
    const user = s.players[0]!;
    await useGrace(s, user, s.giveGrace(user));
    expect((s.notes.find((n) => n.type === Notify.CardsRevealed)!.payload.cards as Card[])).toHaveLength(1);
    expect(s.asks).toHaveLength(0);
    expect(s.notes.filter((n) => n.type === Notify.AmazingGracePicked).map((n) => (n.payload.player as Player).seat)).toEqual([0]);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.players.slice(1).every((p) => p.hand.length === 0)).toBe(true);
    expect(s.notes.at(-1)!.type).toBe(Notify.AmazingGraceFinished);
  });

  it('无懈抵消 P0：亮牌数仍=存活数；P0 不被问不标 Picked；余 1 张 PoolLeftover 后 Finished', async () => {
    const s = setup(4, { nullify: { 1: 1 }, picker: (req) => req.visible[0] ?? null });
    const user = s.players[0]!;
    const grace = s.giveGrace(user);
    // 给 P1 一张真实无懈可击
    const nullification = s.room.createCard('nullification', Suit.Spade, 11, CardType.Trick);
    s.players[1]!.hand.push(nullification);
    s.room.setCardMapping(nullification.id, s.players[1]!, Place.Hand);
    await useGrace(s, user, grace);
    const revealed = s.notes.find((n) => n.type === Notify.CardsRevealed)!.payload.cards as Card[];
    expect(revealed).toHaveLength(4);
    expect(s.asks.map((a) => a.seat)).toEqual([1, 2, 3]);
    expect(s.notes.filter((n) => n.type === Notify.AmazingGracePicked).map((n) => (n.payload.player as Player).seat)).toEqual([1, 2, 3]);
    expect(s.players[0]!.hand).toHaveLength(0);
    expect(s.players[1]!.hand.map((c) => c.objectName)).toContain('slash');
    const leftover = s.notes.filter((n) => n.type === Notify.PoolLeftover);
    expect(leftover).toHaveLength(1);
    expect((leftover[0]!.payload.cards as Card[]).map((c) => c.objectName)).toEqual(['Crossbow']);
    expect(s.notes.filter((n) => n.type === Notify.CardsObtained)).toHaveLength(3);
    // 顺序：3 张发完 → 余牌 → Finished → 五谷自身入弃
    const idxPool = types(s).indexOf(Notify.PoolLeftover);
    const idxFinished = types(s).indexOf(Notify.AmazingGraceFinished);
    expect(idxFinished).toBeGreaterThan(idxPool);
    expect(types(s).lastIndexOf(Notify.CardsObtained)).toBeLessThan(idxPool);
    expect(s.room.discardPile.map((c) => c.objectName).sort()).toEqual(['Crossbow', 'amazing_grace', 'nullification'].sort());
  });

  it('双无懈互抵：P2 反无懈 P1，P0 的效果恢复并正常参与选牌/领取', async () => {
    const s = setup(4, { nullify: { 1: 1, 2: 1 }, picker: (req) => req.visible[0] ?? null });
    const user = s.players[0]!;
    const grace = s.giveGrace(user);
    for (const seat of [1, 2]) {
      const c = s.room.createCard('nullification', Suit.Spade, 11, CardType.Trick);
      s.players[seat]!.hand.push(c);
      s.room.setCardMapping(c.id, s.players[seat]!, Place.Hand);
    }
    await useGrace(s, user, grace);
    // P1 打一张被 P2 反无懈 → P0 恢复；之后 P0 第一个被问并取牌
    expect(s.notes.filter((n) => n.type === Notify.Nullified).length).toBeGreaterThanOrEqual(2);
    expect(s.asks.map((a) => a.seat)).toEqual([0, 1, 2]); // 第4人剩1张自动得，不问
    expect(s.notes.filter((n) => n.type === Notify.AmazingGracePicked).map((n) => (n.payload.player as Player).seat)).toEqual([0, 1, 2, 3]);
    expect(s.notes.filter((n) => n.type === Notify.CardsObtained)).toHaveLength(4);
    expect(s.notes.some((n) => n.type === Notify.PoolLeftover)).toBe(false);
    expect(s.players.every((p) => p.hand.length === 1)).toBe(true);
    expect(s.notes.at(-1)!.type).toBe(Notify.AmazingGraceFinished);
  });

  it('中途非法应答抛错：finally 把已选记录统一发给已选者，余牌弃置；不丢不复制、Finished 仍到', async () => {
    const foreign = { id: 999999, objectName: 'foreign', suit: Suit.Spade, number: 1, type: CardType.Trick } as Card;
    const s = setup(3, { picker: (_req, seat, call) => (call === 0 ? (_req.visible[0] ?? null) : foreign) });
    const user = s.players[0]!;
    const grace = s.giveGrace(user);
    await expect(useGrace(s, user, grace)).rejects.toThrow('不在候选里');
    const picked = s.notes.filter((n) => n.type === Notify.AmazingGracePicked);
    expect(picked.map((n) => (n.payload.player as Player).seat)).toEqual([0]);
    const obtained = s.notes.filter((n) => n.type === Notify.CardsObtained);
    expect(obtained).toHaveLength(1);
    expect((obtained[0]!.payload.player as Player).seat).toBe(0);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.players[1]!.hand).toHaveLength(0);
    expect(s.players[2]!.hand).toHaveLength(0);
    const leftover = s.notes.filter((n) => n.type === Notify.PoolLeftover);
    expect(leftover).toHaveLength(1);
    expect(leftover[0]!.payload.cards as Card[]).toHaveLength(2);
    for (const c of leftover[0]!.payload.cards as Card[]) expect(s.room.getCardPlace(c.id)).toBe(Place.DiscardPile);
    expect(s.room.discardPile).toHaveLength(2);
    expect(types(s).at(-1)).toBe(Notify.AmazingGraceFinished);
    expect(s.notes.filter((n) => n.type === Notify.AmazingGraceFinished)).toHaveLength(1);
    // 不重复发放
    const chosenId = (picked[0]!.payload.card as Card).id;
    expect(s.players[0]!.hand.filter((c) => c.id === chosenId)).toHaveLength(1);
  });

  it('目标预校验抛错：无 Picked/Obtained，亮出的牌全部走余牌弃置并 Finished（既有技巧保留）', async () => {
    const s = setup(3);
    const user = s.players[0]!;
    const dead = s.players[2]!;
    dead.alive = false;
    const grace = s.giveGrace(user);
    await expect(s.room.useCard({ from: user, card: grace, to: [dead], reason: CardUseReason.Play })).rejects.toThrow('已阵亡');
    expect(s.notes.some((n) => n.type === Notify.AmazingGracePicked)).toBe(false);
    expect(s.notes.some((n) => n.type === Notify.CardsObtained)).toBe(false);
    // 用牌在目标校验前就抛错：五谷本身仍在 P0 手牌（未离手），任何人没有新获得
    expect(s.players[0]!.hand.map((c) => c.id)).toEqual([grace.id]);
    expect(s.players.slice(1).every((p) => p.hand.length === 0)).toBe(true);
    // 目标校验在 CardsRevealed 之前就抛错：亮出的池只在 extras 里；两名存活者的 2 张全部走余牌弃置
    expect(s.notes.some((n) => n.type === Notify.CardsRevealed)).toBe(false);
    expect(s.room.discardPile).toHaveLength(2);
    expect(s.room.discardPile.map((c) => c.id)).toEqual([1, 2]);
    for (const c of s.room.discardPile) expect(s.room.getCardPlace(c.id)).toBe(Place.DiscardPile);
    expect(s.notes.at(-1)!.type).toBe(Notify.AmazingGraceFinished);
  });

  it('连续两次五谷：选择记录按 extras 隔离，不串池、不重复发放', async () => {
    let calls = 0;
    const s = setup(2, { picker: (req) => (calls++ % 2 === 0 ? req.visible[0] ?? null : req.visible[req.visible.length - 1] ?? null) });
    const [p0, p1] = s.players as [Player, Player];
    const g0 = s.giveGrace(p0, Suit.Heart, 3);
    await useGrace(s, p0, g0);
    const afterFirst = p0.hand.map((c) => c.id);
    expect(afterFirst).toHaveLength(1);
    const g1 = s.giveGrace(p1, Suit.Heart, 4);
    await useGrace(s, p1, g1);
    const reveals = s.notes.filter((n) => n.type === Notify.CardsRevealed);
    expect(reveals).toHaveLength(2);
    expect(reveals[0]!.payload.cards).not.toBe(reveals[1]!.payload.cards);
    expect((reveals[1]!.payload.cards as Card[]).every((c) => !(reveals[0]!.payload.cards as Card[]).some((x) => x.id === c.id))).toBe(true);
    // 两次都是 P0 被问、P1 剩1自动得：两人各由两局各得一张（第二局 P0 取剩余最后一张）
    expect(afterFirst).toHaveLength(1);
    expect(p0.hand).toHaveLength(2);
    expect(p0.hand[0]!.id).toBe(afterFirst[0]);
    expect(p0.hand[1]!.id).not.toBe(afterFirst[0]);
    expect(p1.hand).toHaveLength(2);
    expect(new Set([...p0.hand, ...p1.hand].map((c) => c.id)).size).toBe(4);
    expect(s.notes.filter((n) => n.type === Notify.AmazingGraceFinished)).toHaveLength(2);
    expect(s.notes.filter((n) => n.type === Notify.CardsObtained)).toHaveLength(4);
  });

  it('五谷获得不误触失去牌/卖血技能（陆逊连营、孙尚香枭姬）', async () => {
    const s = setup(2, { picker: (req) => req.visible[0] ?? null });
    const [p0, p1] = s.players as [Player, Player];
    for (const [p, key] of [[p0, 'luxun'], [p1, 'sunshangxiang']] as const) {
      const entry = generalOf(key)!;
      p.generalId = entry.objectName; p.maxHp = entry.maxHp; p.setHp(entry.maxHp); p.gender = entry.gender; p.kingdom = entry.kingdom;
      grantGeneralSkills(p, entry.skills);
    }
    // 给陆逊另留一张手牌：使用五谷本身不至于先触发连营；枭姬有装备但五谷不失去它
    const spare = s.room.createCard('jink', Suit.Diamond, 2, CardType.Basic);
    p0.hand.push(spare); s.room.setCardMapping(spare.id, p0, Place.Hand);
    const armor = s.room.createCard('EightDiagram', Suit.Spade, 2, CardType.Equip);
    p1.equip(armor, EquipSlot.Armor); s.room.setCardMapping(armor.id, p1, Place.Equip);
    const beforeCalls = s.calls.length;
    await useGrace(s, p0, s.giveGrace(p0));
    expect(s.calls.slice(beforeCalls).map((c) => c.skill)).toEqual([]);
    // 陆逊：原有1张 + 新得1张；孙尚香：原有1件装备 + 新得1张，未额外摸牌
    expect(p0.hand).toHaveLength(2);
    expect(p1.hand).toHaveLength(1);
    expect(p1.equips.get(EquipSlot.Armor)).toBe(armor);
    expect(s.notes.some((n) => n.type === Notify.CardsDrawn && (n.payload.player as Player).seat === 1)).toBe(false);
  });
});
