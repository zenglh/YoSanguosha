import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  EquipSlot,
  HandlingMethod,
  Notify,
  Place,
  Player,
  Role,
  Room,
  Suit,
  buildStandardDeck,
  grantLordSkill,
} from '../src/engine';
import type { Agent, Card, DiscardRequest, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';

/**
 * phase23 复验修订的真实引擎用例（不手搓通知负载）：
 * 响应 against 形状、方天画戟假日志、雌雄双股剑空手假选择、追刀/借刀 reason、代出虚拟牌来源。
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

const makeRoom = (presenter: Presenter, names: string[] = ['P0', 'P1'], agents?: Agent[]) => {
  const room = new Room({ seed: 1, presenter });
  const players = names.map((name, seat) =>
    room.addPlayer(new Player(seat, seat, name, 4, agents?.[seat] ?? new AiAgent())),
  );
  return { room, players };
};

const give = (
  room: Room,
  player: Player,
  name: string,
  suit: Suit = Suit.Spade,
  number = 7,
  type: CardType = CardType.Basic,
): Card => {
  const card = room.createCard(name, suit, number, type);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

const equip = (room: Room, player: Player, name: string, slot: EquipSlot = EquipSlot.Weapon): Card => {
  const card = room.createCard(name, Suit.Club, 1, CardType.Equip);
  player.equip(card, slot);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

const of = (notes: readonly Note[], type: Notify) =>
  notes.filter((note) => note.type === type).map((note) => note.payload as Record<string, unknown>);
const text = (logs: readonly LogEntry[]) => formatLog(logs);

describe('阻断：CardResponded 真实负载 against 是 Card', () => {
  it('杀→闪：日志写明响应的是谁的哪张【杀】（含花色点数）', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    const slash = give(room, p0, 'slash', Suit.Spade, 7);
    give(room, p1, 'jink', Suit.Heart, 2);

    await room.useCard({ from: p0, card: slash, to: [p1], reason: 'play' });

    const responded = of(notes, Notify.CardResponded);
    expect(responded).toHaveLength(1);
    // 真实形状：against 是牌对象 Card（不是 {from,card}）
    expect((responded[0]?.against as Card).objectName).toBe('slash');
    expect((responded[0]?.against as Card).suit).toBe('spade');
    expect(responded[0]?.from).toBe(p0);
    const line = logs.find((entry) => entry.kind === 'respond' && entry.text.includes('打出了【闪】'));
    expect(line?.text).toBe('P1 打出了【闪】♥2（响应 P0 的【杀】♠7）');
  });

  it('决斗→杀：响应行写被响应的【决斗】', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    const duel = give(room, p0, 'duel', Suit.Club, 3, CardType.Trick);
    give(room, p1, 'slash', Suit.Diamond, 9, CardType.Basic);

    await room.useCard({ from: p0, card: duel, to: [p1], reason: 'play' });

    const responded = of(notes, Notify.CardResponded);
    expect(responded).toHaveLength(1);
    expect((responded[0]?.against as Card).objectName).toBe('duel');
    expect((responded[0]?.against as Card).suit).toBe('club');
    expect(text(logs)).toContain('P1 打出了【杀】♦9（响应 P0 的【决斗】♣3）');
  });

  it('南蛮入侵→杀：响应行写被响应的【南蛮入侵】', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    const aoe = give(room, p0, 'savage_assault', Suit.Spade, 7, CardType.Trick);
    give(room, p1, 'slash', Suit.Diamond, 9, CardType.Basic);

    await room.useCard({ from: p0, card: aoe, to: [], reason: 'play' });

    const responded = of(notes, Notify.CardResponded);
    expect(responded).toHaveLength(1);
    expect((responded[0]?.against as Card).objectName).toBe('savage_assault');
    expect(text(logs)).toContain('P1 打出了【杀】♦9（响应 P0 的【南蛮入侵】♠7）');
  });
});

describe('重要：方天画戟只在「最后一张手牌是【杀】且多目标」时记日志', () => {
  it('五谷丰登 / 桃园结义 多目标不再误报【方天画戟】', async () => {
    for (const name of ['amazing_grace', 'god_salvation'] as const) {
      const { notes, logs, presenter } = capture();
      // 五谷丰登要选牌：用默认 AI（会选第一张明牌），不用一律 null 的 silent
      const { room, players } = makeRoom(presenter, ['P0', 'P1', 'P2']);
      const [p0] = players;
      if (!p0) throw new Error('no players');
      equip(room, p0, 'Halberd');
      room.setDrawPile(buildStandardDeck(room, 20));
      const card = give(room, p0, name, Suit.Heart, 3, CardType.Trick);

      await room.useCard({ from: p0, card, to: [], reason: 'play' });

      expect(of(notes, Notify.SkillUsed).some((each) => each.skill === 'Halberd'), name).toBe(false);
      const all = text(logs);
      expect(all).not.toContain('方天画戟');
      expect(all).toContain('使用了【');
    }
  });

  it('真实多目标【杀】：最后手牌 + 方天画戟 → 记录 SkillUsed 与日志，两个目标都结算', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter, ['P0', 'P1', 'P2'], [silent, silent, silent]);
    const [p0, p1, p2] = players;
    if (!p0 || !p1 || !p2) throw new Error('no players');
    equip(room, p0, 'Halberd');
    const slash = give(room, p0, 'slash', Suit.Spade, 10);

    await room.useCard({ from: p0, card: slash, to: [p1, p2], reason: 'play' });

    const halberd = of(notes, Notify.SkillUsed).filter((each) => each.skill === 'Halberd');
    expect(halberd).toHaveLength(1);
    expect((halberd[0]?.detail as { targets: Player[] }).targets.map((t) => t.seat)).toEqual([1, 2]);
    const all = text(logs);
    expect(all).toContain('P0 的【方天画戟】生效：最后一张手牌当【杀】指定了 2 个目标（P1、P2）');
    expect(all).toContain('P0 对 P1、P2 使用了【杀】♠10');
    expect(p1.hp).toBe(3);
    expect(p2.hp).toBe(3);
  });
});

describe('一般：雌雄双股剑目标空手时直接摸牌，不发二选一', () => {
  it('空手目标：没有 ChoiceAsked/ChoiceMade，使用者摸 1 张，日志不写「选择弃置」', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    p1.gender = 'female';
    room.setDrawPile(buildStandardDeck(room, 20));
    equip(room, p0, 'DoubleSword');
    const slash = give(room, p0, 'slash', Suit.Spade, 10);

    await room.useCard({ from: p0, card: slash, to: [p1], reason: 'play' });

    expect(of(notes, Notify.ChoiceAsked).some((each) => (each.req as { skill?: string })?.skill === 'DoubleSword')).toBe(false);
    expect(of(notes, Notify.ChoiceMade).some((each) => each.skill === 'DoubleSword')).toBe(false);
    expect(p0.hand).toHaveLength(1); // 摸到的 1 张
    const all = text(logs);
    expect(all).toContain('P0 的【雌雄双股剑】发动（目标：P1）');
    expect(all).toContain('P0 摸了 1 张牌');
    expect(all).not.toContain('P1 的选择');
    expect(all).not.toContain('弃置自己一张手牌');
    expect(p1.hp).toBe(3); // 仍照常吃到【杀】的伤害
  });
});

describe('一般：追刀 / 借刀迫使带 reason/forcedBy 进入日志', () => {
  it('青龙偃月刀追刀：第二张【杀】带 forcedBy=blade，日志注明追刀', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    equip(room, p0, 'Blade');
    const first = give(room, p0, 'slash', Suit.Spade, 7);
    give(room, p0, 'slash', Suit.Heart, 8);
    give(room, p1, 'jink', Suit.Heart, 2);

    await room.useCard({ from: p0, card: first, to: [p1], reason: 'play' });

    const uses = of(notes, Notify.CardUsed).filter((each) => each.player === p0);
    expect(uses).toHaveLength(2);
    expect(uses[0]?.forcedBy).toBeUndefined();
    expect(uses[1]?.forcedBy).toBe('blade');
    expect(uses[1]?.reason).toBe('responseUse');
    const all = text(logs);
    expect(all).toMatch(/P0 对 P1 使用了【杀】♥8（青龙偃月刀追刀）/);
    expect(p1.hp).toBe(3);
  });

  it('脚本化 Agent 对借刀只给一个目标：Room.askForUseCard 与 useCard 都拒绝（引擎兜底 minTargets）', async () => {
    const { presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    equip(room, p0, 'Crossbow');
    const collateral = give(room, p1, 'collateral', Suit.Diamond, 12, CardType.Trick);
    const candidates = room.usableCardsOf(p1);
    const candidate = candidates.find((each) => each.card.id === collateral.id);
    expect(candidate?.minTargets).toBe(2);

    // 绕过界面的脚本 Agent：明知候选有两个目标，只交回第一个目标
    p1.agent = { ...silent, askForUseCard: async () => ({ card: collateral, targets: [p0] }) };
    await expect(room.askForUseCard(p1, { candidates })).rejects.toThrow('至少需要 2 个目标');
    expect(p1.hand.some((card) => card.id === collateral.id)).toBe(true);

    // 直接调唯一入口 useCard 也不能把单目标借刀空放出去
    await expect(
      room.useCard({ from: p1, card: collateral, to: [p0], reason: 'play' }),
    ).rejects.toThrow('至少需要 2 个目标');
    expect(p1.hand.some((card) => card.id === collateral.id)).toBe(true);
    expect(p0.equips.get(EquipSlot.Weapon)?.objectName).toBe('Crossbow');

    // 合法双目标仍然可以正常通过询问并结算（下面的完整用例另证结算结果）
    p1.agent = { ...silent, askForUseCard: async () => ({ card: collateral, targets: [p0, p1] }) };
    const answer = await room.askForUseCard(p1, { candidates });
    expect(answer?.targets).toEqual([p0, p1]);
  });

  it('引擎整组目标校验：借刀重复目标或超出 2 个目标都被拒绝，不静默丢项', async () => {
    const { presenter } = capture();
    const { room, players } = makeRoom(presenter, ['P0', 'P1', 'P2']);
    const [p0, p1, p2] = players;
    if (!p0 || !p1 || !p2) throw new Error('no players');
    equip(room, p0, 'Crossbow');
    const collateral = give(room, p1, 'collateral', Suit.Diamond, 12, CardType.Trick);

    await expect(
      room.useCard({ from: p1, card: collateral, to: [p0, p0], reason: 'play' }),
    ).rejects.toThrow('重复目标');
    await expect(
      room.useCard({ from: p1, card: collateral, to: [p0, p1, p2], reason: 'play' }),
    ).rejects.toThrow('目标集合不成立');
    // 被拒绝后牌仍在手里，未产生任何使用/结算
    expect(p1.hand.some((card) => card.id === collateral.id)).toBe(true);
  });

  it('借刀杀人迫使的【杀】带 forcedBy=collateral，日志注明受借刀迫使；候选 minTargets=2', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter);
    const [p0, p1] = players;
    if (!p0 || !p1) throw new Error('no players');
    p0.role = Role.Lord;
    p1.role = Role.Rebel;
    equip(room, p0, 'Crossbow');
    give(room, p0, 'slash', Suit.Diamond, 8);
    const collateral = give(room, p1, 'collateral', Suit.Diamond, 12, CardType.Trick);

    const candidate = room.usableCardsOf(p1).find((each) => each.card.id === collateral.id);
    expect(candidate?.targets.map((t) => t.seat)).toEqual([0, 1]);
    expect(candidate?.minTargets).toBe(2);

    await room.useCard({ from: p1, card: collateral, to: [p0, p1], reason: 'play' });

    const forced = of(notes, Notify.CardUsed).find((each) => each.player === p0);
    expect(forced?.forcedBy).toBe('collateral');
    expect(forced?.reason).toBe('responseUse');
    expect(text(logs)).toContain('P0 对 P1 使用了【杀】♦8（受【借刀杀人】迫使）');
    expect(p1.hp).toBe(3);
  });
});

describe('一般：主公技代出虚拟牌保留内层来源 providedVia', () => {
  it('激将 + 丈八蛇矛：CardResponded 同时带 providedBy/skill=jijiang/providedVia=Spear/subcards，日志写子牌', async () => {
    const { notes, logs, presenter } = capture();
    // 引擎规则用例：刘备方用脚本 Agent 明确选择发动激将（不依赖 AiAgent 的 G3-03 愿提供者启发式）
    const lordAgent: Agent = {
      ...silent,
      askForSkillInvoke: async (_player, skill) => skill === 'jijiang',
    };
    const spearAgent: Agent = {
      ...silent,
      askForSkillInvoke: async (_player, skill) => skill === 'Spear',
      askForDiscard: async (_player, req: DiscardRequest) => req.candidates.slice(0, req.count),
    };
    const { room, players } = makeRoom(presenter, ['主公', '忠臣', '反贼'], [lordAgent, spearAgent, silent]);
    const [lord, loyalist, rebel] = players;
    if (!lord || !loyalist || !rebel) throw new Error('no players');
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    rebel.role = Role.Rebel;
    lord.kingdom = 'shu';
    loyalist.kingdom = 'shu';
    rebel.kingdom = 'wei';
    grantLordSkill(lord, 'jijiang');
    equip(room, loyalist, 'Spear');
    const sub1 = give(room, loyalist, 'jink', Suit.Heart, 2);
    const sub2 = give(room, loyalist, 'peach', Suit.Heart, 3);
    const duel = room.createCard('duel', Suit.Club, 3, CardType.Trick);

    const answer = await room.respondCard(lord, {
      pattern: 'slash',
      prompt: 'jijiang-slash',
      candidates: lord.matchingCards('slash', HandlingMethod.Response),
      method: 'response',
      from: rebel,
      against: duel,
    });

    expect(answer?.objectName).toBe('slash');
    expect(answer?.id).toBeLessThan(0);
    const responded = of(notes, Notify.CardResponded);
    expect(responded).toHaveLength(1);
    expect(responded[0]?.player).toBe(lord);
    expect(responded[0]?.providedBy).toBe(loyalist);
    expect(responded[0]?.skill).toBe('jijiang');
    expect(responded[0]?.providedVia).toBe('Spear');
    expect((responded[0]?.subcards as Card[]).map((card) => card.id)).toEqual([sub1.id, sub2.id]);
    const line = logs.find((entry) => entry.kind === 'respond');
    expect(line?.text).toContain('主公 打出了【杀】（由 忠臣 发动【丈八蛇矛】，将 【闪】♥2、【桃】♥3 当作【杀】打出，通过【激将】视为 主公 打出）');
    expect(line?.text).toContain('（响应 反贼 的【决斗】♣3）');
    // 两张子牌离开忠臣手牌
    expect(loyalist.hand).toHaveLength(0);
  });

  it('护驾 + 八卦阵：CardResponded 带 providedVia=EightDiagram，日志注明八卦阵判定成功与提供者', async () => {
    const { notes, logs, presenter } = capture();
    const { room, players } = makeRoom(presenter, ['主公', '忠臣', '反贼']);
    const [lord, loyalist, rebel] = players;
    if (!lord || !loyalist || !rebel) throw new Error('no players');
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    rebel.role = Role.Rebel;
    lord.kingdom = 'wei';
    loyalist.kingdom = 'wei';
    rebel.kingdom = 'shu';
    grantLordSkill(lord, 'hujia');
    equip(room, loyalist, 'EightDiagram', EquipSlot.Armor);
    room.setDrawPile([room.createCard('jink', Suit.Heart, 6, CardType.Basic)]);
    const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);

    const answer = await room.respondCard(lord, {
      pattern: 'jink',
      prompt: 'slash-jink',
      candidates: lord.matchingCards('jink', HandlingMethod.Response),
      method: 'response',
      from: rebel,
      against: slash,
    });

    expect(answer?.objectName).toBe('jink');
    expect(answer?.id).toBeLessThan(0);
    const responded = of(notes, Notify.CardResponded);
    expect(responded).toHaveLength(1);
    expect(responded[0]?.providedBy).toBe(loyalist);
    expect(responded[0]?.skill).toBe('hujia');
    expect(responded[0]?.providedVia).toBe('EightDiagram');
    const line = logs.find((entry) => entry.kind === 'respond');
    expect(line?.text).toContain('主公 打出了【闪】（由 忠臣 的【八卦阵】判定成功、视为打出了【闪】，通过【护驾】视为 主公 打出）');
    expect(line?.text).toContain('（响应 反贼 的【杀】♠7）');
  });
});
