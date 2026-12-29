import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  Notify,
  Place,
  Player,
  Role,
  Room,
  Suit,
  buildStandardDeck,
  landGeneral,
} from '../src/engine';
import type { Agent, Card, CardRequest, Presenter } from '../src/engine';

/**
 * 马超：马术 + 铁骑（phase24）。真实引擎受控用例——不写生产后门，判定牌由牌堆顶固定。
 * 马术：距离修正只作用于「马超 → 其他人」，下限 1，与坐骑/武器叠加。
 * 铁骑：仅马超使用【杀】且指定目标后逐目标询问、逐目标判定；红色封住该目标的一切【闪】
 * （真实手牌、八卦阵虚拟闪、护驾/AI 应答），黑色或放弃则照常响应；AI 马超对敌方发动。
 */

interface Note {
  readonly type: Notify;
  readonly payload: unknown;
}

interface TrackingAgent extends Agent {
  readonly invocations: string[];
  readonly cardCalls: string[];
}

type InvokeDecider = (skill: string, data?: unknown) => boolean;

const makeTable = (count: number, seed = 1) => {
  const notes: Note[] = [];
  const presenter: Presenter = {
    onNotify(type, payload) {
      notes.push({ type, payload });
    },
  };
  const room = new Room({ seed, presenter, turnLimit: 500 });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat += 1) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
  }
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
};

const at = (players: readonly Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

const trackingAgent = (decide: InvokeDecider = () => true): TrackingAgent => {
  const invocations: string[] = [];
  const cardCalls: string[] = [];
  return {
    invocations,
    cardCalls,
    askForCard: async (_player, req: CardRequest) => {
      cardCalls.push(req.pattern);
      return req.candidates[0] ?? null;
    },
    askForUseCard: async () => null,
    askForChoice: async (_player, req) => req.choices[0] ?? '',
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async (_player, skill, data) => {
      invocations.push(skill);
      return decide(skill, data);
    },
    askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
    askForCardChosen: async (_player, req) => req.visible[0] ?? null,
  };
};

/** 往手牌里塞一张实体牌并登记位置 */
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

/** 直接装上一件装备（专测装上之后的效果，不走走牌流程） */
const wear = (room: Room, player: Player, name: string, slot: EquipSlot): Card => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Equip);
  player.equip(card, slot);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

/** 牌堆顶依次放若干张指定花色的牌（判定牌可控，不靠随机） */
const stackJudge = (room: Room, suits: readonly Suit[]): Card[] => {
  const cards = suits.map((suit, index) => room.createCard('slash', suit, index + 1, CardType.Basic));
  // 牌堆用副本：`drawOne` 会 shift 牌堆数组，直接用同一引用会把返回的观察数组抽空
  room.setDrawPile([...cards]);
  return cards;
};

const skillInvokes = (notes: readonly Note[]) =>
  notes
    .filter((note) => note.type === Notify.SkillInvokeAsked)
    .map((note) => note.payload as { player: Player; skill: string; data?: unknown });
const skillUsed = (notes: readonly Note[]) =>
  notes
    .filter((note) => note.type === Notify.SkillUsed)
    .map((note) => note.payload as { player: Player; skill: string; detail: Record<string, unknown> });
const tieqiUses = (notes: readonly Note[]) => skillUsed(notes).filter((each) => each.skill === 'tieqi');
const tieqiJudges = (notes: readonly Note[]) =>
  notes
    .filter((note) => note.type === Notify.JudgeFinished)
    .map(
      (note) =>
        note.payload as { who: Player; reason: string; good: boolean; card?: Card; pattern: string },
    )
    .filter((judge) => judge.reason === 'tieqi');
const declined = (notes: readonly Note[]) =>
  notes
    .filter((note) => note.type === Notify.SkillDeclined)
    .map((note) => note.payload as { player: Player; skill: string; data?: unknown });

// ── 马术 ────────────────────────────────────────────────────────────────────

describe('马超 · 马术', () => {
  it('持有者获得 mashu + tieqi；其他武将不会获得马术/铁骑（用批8已实装断粮的徐晃对照）', () => {
    const { room, players } = makeTable(2);
    const machao = at(players, 0);
    const other = at(players, 1);
    landGeneral(machao, 'machao');
    landGeneral(other, 'xuhuang');

    expect(machao.generalId).toBe('machao');
    expect(machao.skills.map((skill) => skill.name).sort()).toEqual(['mashu', 'tieqi']);
    expect(other.skills.map((skill) => skill.name)).toEqual(['duanliang']);
    expect(other.hasSkill('mashu')).toBe(false);
    expect(other.hasSkill('tieqi')).toBe(false);
    room.players.forEach((player) => expect(player.hp).toBe(player.maxHp));
  });

  it('马超当主公也拿到两个技能（不靠主公技字段）；体力只吃通用 +1', () => {
    const { players } = makeTable(1);
    const machao = at(players, 0);
    machao.role = Role.Lord;
    landGeneral(machao, 'machao');
    expect(machao.skills.map((skill) => skill.name).sort()).toEqual(['mashu', 'tieqi']);
    expect(machao.maxHp).toBe(5);
    expect(machao.hp).toBe(5);
  });

  it('马超到其他人的距离 -1（5 人环形：2 变 1）；别人到马超不减免；其他角色距离正常', () => {
    const { room, players } = makeTable(5);
    const [machao, p1, p2, p3, p4] = players as [Player, Player, Player, Player, Player];
    landGeneral(machao, 'machao');
    landGeneral(p1, 'zhangfei');
    landGeneral(p2, 'guanyu');
    landGeneral(p3, 'zhangliao');
    landGeneral(p4, 'zhaoyun');

    // 对照：没有马术的普通人 P1 到 P3 是 2
    expect(p1.distanceTo(p3)).toBe(2);
    // 马超到 P2/P3 原本各是 2，马术 -1 后变 1
    expect(machao.distanceTo(p2)).toBe(1);
    expect(machao.distanceTo(p3)).toBe(1);
    // 相邻原本就是 1：修正到 0 也钳回下限 1
    expect(machao.distanceTo(p1)).toBe(1);
    expect(machao.distanceTo(p4)).toBe(1);
    // 反方向：P2 到马超仍是 2（马术只看 from），P1 到马超仍是 1
    expect(p2.distanceTo(machao)).toBe(2);
    expect(p3.distanceTo(machao)).toBe(2);
    expect(p1.distanceTo(machao)).toBe(1);
    // 房间聚合入口本身：马超→他人 -1，他人→马超 0
    expect(room.correctDistance(machao, p2)).toBe(-1);
    expect(room.correctDistance(p2, machao)).toBe(0);
    expect(room.correctDistance(p1, p3)).toBe(0);
  });

  it('AI 马超同样生效（自动、不问）；人类/脚本 Agent 马超同样生效', () => {
    for (const useAi of [false, true]) {
      const { room, players } = makeTable(5);
      const [machao, p1, p2, p3] = players as [Player, Player, Player, Player, Player];
      landGeneral(machao, 'machao');
      machao.agent = useAi ? new AiAgent() : trackingAgent();
      expect(machao.hasSkill('mashu')).toBe(true);
      expect(machao.distanceTo(p2)).toBe(1);
      expect(machao.distanceTo(p3)).toBe(1);
      expect(p1.distanceTo(p3)).toBe(2);
      expect(room.correctDistance(machao, p2)).toBe(-1);
    }
  });

  it('与进攻马叠加：赤兔再 -1，修正累计 -2，距离仍钳到下限 1；不替别人减到马超的距离', () => {
    const { room, players } = makeTable(5);
    const [machao, p1, p2] = players as [Player, Player, Player, Player, Player];
    landGeneral(machao, 'machao');
    landGeneral(p1, 'zhangfei');
    landGeneral(p2, 'guanyu');

    // 进攻马（赤兔）：马超 → P2 = 2 - 1(马术) - 1(赤兔) = 0 → 1
    wear(room, machao, 'ChiTu', EquipSlot.OffensiveHorse);
    expect(machao.distanceTo(p2)).toBe(1);
    expect(machao.distanceTo(p1)).toBe(1);
    expect(room.correctDistance(machao, p2)).toBe(-2);
    // 进攻马不替别人减到马超的距离
    expect(p2.distanceTo(machao)).toBe(2);
    expect(p1.distanceTo(p2)).toBe(1);
    expect(p1.distanceTo(players[3]!)).toBe(2);
  });

  it('与防御马叠加：目标防御马 +1 抵回 2；马超自己的防御马只加「别人到马超」，不参与「马超→别人」', () => {
    const { room, players } = makeTable(5);
    const [machao, p1, p2] = players as [Player, Player, Player, Player, Player];
    landGeneral(machao, 'machao');
    landGeneral(p1, 'zhangfei');
    landGeneral(p2, 'guanyu');

    // 给目标 P2 装防御马（绝影）：马超 → P2 = 2 - 1(马术) + 1(目标绝影) = 2
    wear(room, p2, 'JueYing', EquipSlot.DefensiveHorse);
    expect(machao.distanceTo(p2)).toBe(2);
    expect(room.correctDistance(machao, p2)).toBe(0);
    // 反方向 P2 → 马超：P2 的防御马不给自己减距离，仍是基础 2
    expect(p2.distanceTo(machao)).toBe(2);

    // 再给马超自己装防御马（的卢）：别人到马超 +1（P1→马超 1+1=2，P2→马超 2+1=3）
    // 马超到 P2 仍是 2（自己的防御马只作用在「别人到马超」，马术只作用在「马超到别人」）
    wear(room, machao, 'DiLu', EquipSlot.DefensiveHorse);
    expect(p1.distanceTo(machao)).toBe(2);
    expect(p2.distanceTo(machao)).toBe(3);
    expect(machao.distanceTo(p2)).toBe(2);
    expect(machao.distanceTo(p1)).toBe(1);
    // 马超到 P2（距离 2）在无武器时打不到；攻击范围没被马术改动
    expect(machao.attackRange()).toBe(1);
    expect(machao.inMyAttackRange(p2)).toBe(false);
  });

  it('与武器攻击范围叠加：马术只改距离，不直接改攻击范围；武器范围照常生效', () => {
    const { room, players } = makeTable(5);
    const [machao, p1, p2, p3] = players as [Player, Player, Player, Player, Player];
    landGeneral(machao, 'machao');
    landGeneral(p1, 'zhangfei');

    // 无武器：P2/P3 原本距离 2 打不到；马术后距离 1，进攻击范围 1
    expect(machao.attackRange()).toBe(1);
    expect(p1.inMyAttackRange(p3)).toBe(false);
    expect(machao.inMyAttackRange(p2)).toBe(true);
    expect(machao.inMyAttackRange(p3)).toBe(true);
    expect(machao.canSlash(p2)).toBe(true);

    // 装备方天画戟（范围 4）：攻击范围仍是武器给的 4，距离仍受马术 -1
    wear(room, machao, 'Halberd', EquipSlot.Weapon);
    expect(machao.attackRange()).toBe(4);
    expect(machao.distanceTo(p3)).toBe(1);
    expect(machao.inMyAttackRange(p3)).toBe(true);

    // 诸葛连弩范围 1：攻击范围 1，与马术后的距离 1 匹配
    wear(room, machao, 'Crossbow', EquipSlot.Weapon);
    expect(machao.attackRange()).toBe(1);
    expect(machao.distanceTo(p2)).toBe(1);
    expect(machao.canSlash(p2)).toBe(true);
  });
});

// ── 铁骑 ────────────────────────────────────────────────────────────────────

interface AttackOptions {
  readonly suits?: readonly Suit[];
  readonly decide?: InvokeDecider;
  readonly machaoAI?: boolean;
  readonly targetAI?: boolean;
  readonly targetJink?: boolean;
  readonly eightDiagram?: boolean;
  readonly roles?: boolean;
  readonly targetName?: string;
}

const attackScene = (options: AttackOptions = {}) => {
  const { room, players, notes } = makeTable(2);
  const machao = at(players, 0);
  const target = at(players, 1);
  landGeneral(machao, 'machao');
  landGeneral(target, options.targetName ?? 'zhangfei');
  if (options.roles) {
    machao.role = Role.Lord;
    target.role = Role.Rebel;
  }
  const machaoAgent = options.machaoAI ? new AiAgent() : trackingAgent(options.decide);
  const targetAgent = options.targetAI ? new AiAgent() : trackingAgent();
  machao.agent = machaoAgent;
  target.agent = targetAgent;
  if (options.eightDiagram) wear(room, target, 'EightDiagram', EquipSlot.Armor);
  const jink = options.targetJink === false ? undefined : give(room, target, 'jink', Suit.Heart, 2);
  const slash = give(room, machao, 'slash', Suit.Spade, 7);
  const judgeCards = stackJudge(room, options.suits ?? [Suit.Heart]);

  const attack = async (): Promise<void> => {
    await room.useCard({ from: machao, card: slash, to: [target], reason: CardUseReason.Play });
  };
  return {
    room,
    notes,
    machao,
    target,
    slash,
    jink,
    judgeCards,
    machaoAgent,
    targetAgent,
    attack,
    invocations: () =>
      machaoAgent instanceof AiAgent ? skillInvokes(notes).filter((each) => each.player === machao).map((each) => each.skill) : machaoAgent.invocations,
    targetInvocations: () =>
      targetAgent instanceof AiAgent ? skillInvokes(notes).filter((each) => each.player === target).map((each) => each.skill) : targetAgent.invocations,
    targetCardCalls: () => (targetAgent instanceof AiAgent ? [] : targetAgent.cardCalls),
  };
};

describe('马超 · 铁骑', () => {
  it.each([
    ['红桃 ♥', Suit.Heart],
    ['方块 ♦', Suit.Diamond],
  ])('发动后判定为红色（%s）：目标不能使用手牌【闪】，不问【闪】，杀命中掉血', async (_label, suit) => {
    const scene = attackScene({ suits: [suit], decide: () => true });
    await scene.attack();

    expect(scene.invocations()).toEqual(['tieqi']);
    // 询问带公开的目标与该【杀】，供界面/日志使用
    const asked = skillInvokes(scene.notes).find((each) => each.skill === 'tieqi');
    expect((asked?.data as { target?: Player } | undefined)?.target).toBe(scene.target);
    // 引擎没有向目标求【闪】：真实手牌【闪】出不了、连询问都没有
    expect(scene.targetCardCalls()).toEqual([]);
    expect(scene.target.hp).toBe(3);
    expect(scene.target.hand).toContain(scene.jink);

    const judged = tieqiJudges(scene.notes);
    expect(judges(judged)).toEqual([
      { who: scene.machao, reason: 'tieqi', good: true, suit, pattern: '.|red' },
    ]);
    // 判定牌进了弃牌堆（不是留在牌堆/手里）
    expect(scene.room.discardPile.some((card) => card.id === scene.judgeCards[0]!.id)).toBe(true);

    const uses = tieqiUses(scene.notes).map((each) => each.detail);
    expect(uses).toHaveLength(3);
    expect(uses[0]).toMatchObject({ target: scene.target, card: scene.slash });
    expect(uses[0]).not.toHaveProperty('hit');
    expect(uses[1]).toMatchObject({ target: scene.target, hit: true, card: scene.slash });
    expect(uses[2]).toMatchObject({ target: scene.target, skipped: true, card: scene.slash });
  });

  it('判红（♥）：八卦阵等虚拟/装备【闪】也出不了——不触发八卦阵询问与判定', async () => {
    const scene = attackScene({
      suits: [Suit.Heart],
      decide: () => true,
      eightDiagram: true,
      targetJink: false,
      targetName: 'guanyu',
    });
    await scene.attack();

    expect(scene.target.hp).toBe(3);
    // 八卦阵挂在 CardAsked 上；铁骑命中后引擎根本没走到求【闪】，所以不会问八卦阵，也不判定
    expect(scene.targetInvocations()).not.toContain('EightDiagram');
    expect(scene.targetInvocations()).toEqual([]);
    expect(tieqiJudges(scene.notes)).toHaveLength(1);
    expect(scene.notes.filter((note) => note.type === Notify.JudgeFinished)).toHaveLength(1);
    expect(skillUsed(scene.notes).some((each) => each.skill === 'EightDiagram')).toBe(false);
    // 只消耗了一张判定牌；没有试图用空的牌堆做八卦阵判定（否则会抛错）
    expect(scene.room.deck).toHaveLength(0);
    expect(scene.room.discardPile.map((card) => card.id)).toContain(scene.judgeCards[0]!.id);
  });

  it('判红：目标挂着八卦阵且手里也有真【闪】——两者都用不了，杀命中', async () => {
    const scene = attackScene({ suits: [Suit.Diamond], decide: () => true, eightDiagram: true });
    await scene.attack();
    expect(scene.target.hp).toBe(3);
    expect(scene.targetInvocations()).toEqual([]);
    expect(scene.targetCardCalls()).toEqual([]);
    expect(scene.target.hand).toContain(scene.jink);
  });

  it.each([
    ['黑桃 ♠', Suit.Spade],
    ['梅花 ♣', Suit.Club],
  ])('发动后判定为黑色（%s）：未命中，目标照常出【闪】抵消', async (_label, suit) => {
    const scene = attackScene({ suits: [suit], decide: () => true });
    await scene.attack();

    expect(scene.invocations()).toEqual(['tieqi']);
    expect(scene.targetCardCalls()).toEqual(['jink']);
    expect(scene.target.hp).toBe(4);
    expect(scene.target.hand).not.toContain(scene.jink);
    expect(
      judges(tieqiJudges(scene.notes)),
    ).toEqual([{ who: scene.machao, reason: 'tieqi', good: false, suit, pattern: '.|red' }]);

    const uses = tieqiUses(scene.notes).map((each) => each.detail);
    expect(uses).toHaveLength(2);
    expect(uses[0]).not.toHaveProperty('hit');
    expect(uses[1]).toMatchObject({ target: scene.target, hit: false });
    expect(uses.some((detail) => detail.skipped === true)).toBe(false);
    // 目标确实打出了【闪】，杀被闪避
    const responded = scene.notes.filter((note) => note.type === Notify.CardResponded);
    expect(responded).toHaveLength(1);
    expect((responded[0]?.payload as { card?: Card }).card?.id).toBe(scene.jink?.id);
  });

  it('判黑：八卦阵仍可正常判定出虚拟【闪】（铁骑只封红判命中的目标）', async () => {
    const scene = attackScene({
      suits: [Suit.Spade, Suit.Heart],
      decide: () => true,
      eightDiagram: true,
      targetJink: false,
      targetName: 'guanyu',
    });
    await scene.attack();

    expect(scene.invocations()).toEqual(['tieqi']);
    expect(scene.targetInvocations()).toContain('EightDiagram');
    expect(scene.target.hp).toBe(4);
    expect(tieqiJudges(scene.notes).map((judge) => judge.good)).toEqual([false]);
    const allJudges = scene.notes
      .filter((note) => note.type === Notify.JudgeFinished)
      .map((note) => note.payload as { reason: string; good: boolean });
    expect(allJudges.map((judge) => judge.reason)).toEqual(['tieqi', 'EightDiagram']);
    expect(allJudges[1]?.good).toBe(true);
    const responded = scene.notes.filter((note) => note.type === Notify.CardResponded);
    expect((responded[0]?.payload as { skill?: string }).skill).toBe('EightDiagram');
  });

  it('选择不发动：不判定、不耗判定牌、无 SkillUsed 铁骑；目标正常出【闪】', async () => {
    const scene = attackScene({ suits: [Suit.Heart], decide: () => false });
    await scene.attack();

    expect(scene.invocations()).toEqual(['tieqi']);
    // 拒绝路径：沿用 askForSkillInvoke 的 SkillDeclined，带公开的目标；没有发动/判定/结果/SkillUsed
    expect(declined(scene.notes)).toHaveLength(1);
    expect(declined(scene.notes)[0]).toMatchObject({ player: scene.machao, skill: 'tieqi' });
    expect((declined(scene.notes)[0]?.data as { target?: Player } | undefined)?.target).toBe(scene.target);
    expect(tieqiUses(scene.notes)).toEqual([]);
    expect(tieqiJudges(scene.notes)).toEqual([]);
    expect(scene.notes.some((note) => note.type === Notify.JudgeFinished)).toBe(false);
    // 判定牌没被抽走
    expect(scene.room.deck.map((card) => card.id)).toEqual(scene.judgeCards.map((card) => card.id));
    expect(scene.targetCardCalls()).toEqual(['jink']);
    expect(scene.target.hp).toBe(4);
    expect(scene.target.hand).not.toContain(scene.jink);
  });

  it('AI 马超对敌方目标发动铁骑：红判命中封住 AI 目标的【闪】，黑判 AI 目标照常出【闪】', async () => {
    // 红：AI 马超 vs AI 目标（真 AiAgent），目标手里有【闪】也出不了
    const red = attackScene({
      suits: [Suit.Heart],
      machaoAI: true,
      targetAI: true,
      roles: true,
      targetName: 'zhangfei',
    });
    await red.attack();
    expect(red.invocations()).toEqual(['tieqi']);
    expect(tieqiJudges(red.notes).map((judge) => judge.good)).toEqual([true]);
    expect(red.target.hp).toBe(3);
    expect(red.target.hand).toContain(red.jink);
    expect(red.notes.some((note) => note.type === Notify.CardResponded)).toBe(false);

    // 黑：AI 马超仍然发动，但未命中；AI 目标按正常响应打出【闪】
    const black = attackScene({
      suits: [Suit.Club],
      machaoAI: true,
      targetAI: true,
      roles: true,
      targetName: 'zhangfei',
    });
    await black.attack();
    expect(black.invocations()).toEqual(['tieqi']);
    expect(tieqiJudges(black.notes).map((judge) => judge.good)).toEqual([false]);
    expect(black.target.hp).toBe(4);
    expect(black.target.hand).not.toContain(black.jink);
    const responded = black.notes.filter((note) => note.type === Notify.CardResponded);
    expect(responded).toHaveLength(1);
  });

  it('AI 马超对明确友方目标不发动铁骑；敌方/未知关系发动', async () => {
    const { players } = makeTable(3);
    const machao = at(players, 0);
    const lord = at(players, 1);
    machao.role = Role.Loyalist;
    lord.role = Role.Lord;
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(machao, 'tieqi', { target: lord })).toBe(false);

    machao.role = Role.Rebel;
    expect(await ai.askForSkillInvoke(machao, 'tieqi', { target: lord })).toBe(true);

    // 无身份造景：关系未知，发动对发动者有利的技能
    machao.role = undefined;
    lord.role = undefined;
    expect(await ai.askForSkillInvoke(machao, 'tieqi', { target: lord })).toBe(true);
  });

  it('他人对马超使用【杀】不触发铁骑（马超自己是目标、不是使用者）', async () => {
    const { room, players, notes } = makeTable(2);
    const attacker = at(players, 0);
    const machao = at(players, 1);
    landGeneral(attacker, 'zhangfei');
    landGeneral(machao, 'machao');
    const machaoAgent = trackingAgent();
    machao.agent = machaoAgent;
    const jink = give(room, machao, 'jink', Suit.Heart, 2);
    const slash = give(room, attacker, 'slash', Suit.Spade, 7);
    stackJudge(room, [Suit.Heart]);

    await room.useCard({ from: attacker, card: slash, to: [machao], reason: CardUseReason.Play });

    expect(machaoAgent.invocations).toEqual([]);
    expect(machaoAgent.cardCalls).toEqual(['jink']);
    expect(tieqiJudges(notes)).toEqual([]);
    expect(machao.hp).toBe(4);
    expect(machao.hand).not.toContain(jink);
  });

  it('非马超使用【杀】不受铁骑影响：不询问、不判定、不耗牌堆顶', async () => {
    const { room, players, notes } = makeTable(2);
    const attacker = at(players, 0);
    const target = at(players, 1);
    landGeneral(attacker, 'zhangfei');
    landGeneral(target, 'guanyu');
    const attackerAgent = trackingAgent();
    attacker.agent = attackerAgent;
    const targetAgent = trackingAgent();
    target.agent = targetAgent;
    const jink = give(room, target, 'jink', Suit.Heart, 2);
    const slash = give(room, attacker, 'slash', Suit.Spade, 7);
    const judgeCards = stackJudge(room, [Suit.Heart]);

    await room.useCard({ from: attacker, card: slash, to: [target], reason: CardUseReason.Play });

    expect(attackerAgent.invocations).toEqual([]);
    expect(tieqiUses(notes)).toEqual([]);
    expect(tieqiJudges(notes)).toEqual([]);
    expect(room.deck.map((card) => card.id)).toEqual(judgeCards.map((card) => card.id));
    expect(targetAgent.cardCalls).toEqual(['jink']);
    expect(target.hp).toBe(4);
    expect(target.hand).not.toContain(jink);
  });

  it('其他牌不受影响：马超用【决斗】被【无懈可击】抵消，不触发铁骑、不耗判定牌', async () => {
    const { room, players, notes } = makeTable(2);
    const machao = at(players, 0);
    const target = at(players, 1);
    landGeneral(machao, 'machao');
    landGeneral(target, 'zhangfei');
    const machaoAgent = trackingAgent();
    machao.agent = machaoAgent;
    target.agent = trackingAgent();
    const duel = give(room, machao, 'duel', Suit.Spade, 1, CardType.Trick);
    const nullification = give(room, target, 'nullification', Suit.Spade, 11, CardType.Trick);
    const judgeCards = stackJudge(room, [Suit.Heart]);

    await room.useCard({ from: machao, card: duel, to: [target], reason: CardUseReason.Play });

    expect(machaoAgent.invocations).toEqual([]);
    expect(tieqiUses(notes)).toEqual([]);
    expect(tieqiJudges(notes)).toEqual([]);
    expect(room.deck.map((card) => card.id)).toEqual(judgeCards.map((card) => card.id));
    expect(target.hand).not.toContain(nullification);
    expect(target.hp).toBe(4);
    const nullified = notes.filter((note) => note.type === Notify.Nullified);
    expect(nullified).toHaveLength(1);
  });

  it('合法转化的虚拟【杀】（丈八蛇矛）同样触发铁骑', async () => {
    const { room, players, notes } = makeTable(2);
    const machao = at(players, 0);
    const target = at(players, 1);
    landGeneral(machao, 'machao');
    landGeneral(target, 'guanyu');
    const machaoAgent = trackingAgent(() => true);
    machao.agent = machaoAgent;
    const targetAgent = trackingAgent();
    target.agent = targetAgent;
    wear(room, machao, 'Spear', EquipSlot.Weapon);
    const first = give(room, machao, 'jink', Suit.Heart, 2);
    const second = give(room, machao, 'peach', Suit.Diamond, 3);
    const jink = give(room, target, 'jink', Suit.Heart, 4);
    stackJudge(room, [Suit.Heart]);

    const virtual = room
      .usableCardsOf(machao)
      .find((candidate) => candidate.card.objectName === 'slash' && candidate.card.id < 0);
    expect(virtual, '丈八蛇矛应产出虚拟【杀】候选').toBeDefined();
    expect(virtual?.targets.map((each) => each.seat)).toEqual([target.seat]);

    await room.useCard({
      from: machao,
      card: virtual!.card,
      to: [target],
      reason: CardUseReason.Play,
    });

    expect(machaoAgent.invocations).toEqual(['tieqi']);
    expect(tieqiJudges(notes).map((judge) => judge.good)).toEqual([true]);
    expect(target.hp).toBe(3);
    expect(target.hand).toContain(jink);
    expect(targetAgent.cardCalls).toEqual([]);
    expect(machao.hand).not.toContain(first);
    expect(machao.hand).not.toContain(second);
    // 虚拟牌作为伤害来源牌保留在通知里
    const damage = notes.find((note) => note.type === Notify.DamageTaken)?.payload as
      | { card?: Card; from?: Player; to?: Player }
      | undefined;
    expect(damage?.card?.id).toBe(virtual!.card.id);
    expect(damage?.to).toBe(target);
  });
});

/** 铁骑判定观察值的精简投影（避免把整张牌对象塞进断言 diff） */
const judges = (
  list: readonly { who: Player; reason: string; good: boolean; card?: Card; pattern: string }[],
) =>
  list.map((judge) => ({
    who: judge.who,
    reason: judge.reason,
    good: judge.good,
    suit: judge.card?.suit,
    pattern: judge.pattern,
  }));

// ── 多目标【杀】（方天画戟）────────────────────────────────────────────────

describe('马超 · 铁骑 · 多目标【杀】', () => {
  const multiScene = (options: {
    suits: readonly Suit[];
    decide: (target: Player) => boolean;
  }) => {
    const { room, players, notes } = makeTable(3);
    const machao = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    landGeneral(machao, 'machao');
    landGeneral(b, 'zhangfei');
    landGeneral(c, 'guanyu');
    const machaoAgent = trackingAgent((skill, data) => {
      if (skill !== 'tieqi') return true;
      const target = (data as { target?: Player } | undefined)?.target;
      return target ? options.decide(target) : false;
    });
    machao.agent = machaoAgent;
    b.agent = trackingAgent();
    c.agent = trackingAgent();
    wear(room, machao, 'Halberd', EquipSlot.Weapon);
    // 方天画戟：这张【杀】必须是马超最后的手牌（手里只剩它一张）
    const slash = give(room, machao, 'slash', Suit.Spade, 7);
    const jinkB = give(room, b, 'jink', Suit.Heart, 2);
    const jinkC = give(room, c, 'jink', Suit.Club, 3);
    const judgeCards = stackJudge(room, options.suits);
    const run = async () => {
      await room.useCard({ from: machao, card: slash, to: [b, c], reason: CardUseReason.Play });
    };
    return { room, notes, machao, b, c, slash, jinkB, jinkC, judgeCards, machaoAgent, run };
  };

  it('每目标独立判定：只封住红判命中的目标，另一目标判黑仍照常出【闪】', async () => {
    const scene = multiScene({
      suits: [Suit.Heart, Suit.Spade],
      decide: () => true,
    });
    await scene.run();

    // 两个目标各问一次、各判一次；判定顺序按目标行动顺序 b → c
    expect(scene.machaoAgent.invocations).toEqual(['tieqi', 'tieqi']);
    const judged = tieqiJudges(scene.notes);
    expect(judged.map((judge) => ({ suit: judge.card?.suit, good: judge.good }))).toEqual([
      { suit: Suit.Heart, good: true },
      { suit: Suit.Spade, good: false },
    ]);
    // 目标 b：红判命中 —— 手牌【闪】留在手里、未收到求【闪】询问、掉 1 血
    expect(scene.b.hp).toBe(3);
    expect(scene.b.hand).toContain(scene.jinkB);
    expect((scene.b.agent as TrackingAgent).cardCalls).toEqual([]);
    // 目标 c：黑判未命中 —— 正常打出【闪】抵消，体力不变
    expect(scene.c.hp).toBe(4);
    expect(scene.c.hand).not.toContain(scene.jinkC);
    expect((scene.c.agent as TrackingAgent).cardCalls).toEqual(['jink']);
    const responded = scene.notes
      .filter((note) => note.type === Notify.CardResponded)
      .map((note) => note.payload as { player: Player; card: Card });
    expect(responded).toHaveLength(1);
    expect(responded[0]?.player).toBe(scene.c);

    // 通知明细：b 依次是发动、hit:true、skipped；c 是发动、hit:false（没有 skipped）
    const details = tieqiUses(scene.notes).map((each) => each.detail);
    const forB = details.filter((detail) => detail.target === scene.b);
    expect(forB).toHaveLength(3);
    expect(forB[0]).toMatchObject({ target: scene.b, card: scene.slash });
    expect(forB[0]).not.toHaveProperty('hit');
    expect(forB[1]).toMatchObject({ target: scene.b, hit: true });
    expect(forB[2]).toMatchObject({ target: scene.b, skipped: true });
    const forC = details.filter((detail) => detail.target === scene.c);
    expect(forC).toHaveLength(2);
    expect(forC[0]).not.toHaveProperty('hit');
    expect(forC[1]).toMatchObject({ target: scene.c, hit: false });
    expect(forC[1]).not.toHaveProperty('skipped');
    expect(scene.judgeCards).toHaveLength(2);
    expect(scene.room.deck).toHaveLength(0);
  });

  it('每目标独立决定：对 b 放弃发动、对 c 发动红判命中——b 正常出【闪】，c 被封【闪】掉血', async () => {
    const scene = multiScene({
      suits: [Suit.Heart],
      decide: (target) => target.seat === 2,
    });
    await scene.run();

    expect(scene.machaoAgent.invocations).toEqual(['tieqi', 'tieqi']);
    // 只为 c 判了一次（牌堆只有一张红牌；若为 b 也判了会越界/结果不同）
    const judged = tieqiJudges(scene.notes);
    expect(judged).toHaveLength(1);
    expect(judged[0]).toMatchObject({ good: true });
    expect(judged[0]?.card?.suit).toBe(Suit.Heart);
    expect(scene.room.deck).toHaveLength(0);
    // b：放弃 → 正常出【闪】，体力 4
    expect(scene.b.hp).toBe(4);
    expect(scene.b.hand).not.toContain(scene.jinkB);
    expect((scene.b.agent as TrackingAgent).cardCalls).toEqual(['jink']);
    // c：红判命中 → 不能出【闪】，体力 3，手里【闪】还在
    expect(scene.c.hp).toBe(3);
    expect(scene.c.hand).toContain(scene.jinkC);
    expect((scene.c.agent as TrackingAgent).cardCalls).toEqual([]);
    // 放弃 b 在日志侧有 SkillDeclined（带目标 b），且没有 b 的 SkillUsed
    const declinedNotes = declined(scene.notes);
    expect(declinedNotes).toHaveLength(1);
    expect((declinedNotes[0]?.data as { target?: Player } | undefined)?.target).toBe(scene.b);
    expect(tieqiUses(scene.notes).some((each) => each.detail.target === scene.b)).toBe(false);
  });
});
