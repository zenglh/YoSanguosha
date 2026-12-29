import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  HandlingMethod,
  Notify,
  Phase,
  Place,
  Player,
  Role,
  Room,
  Suit,
  buildStandardDeck,
  landGeneral,
  playPhase,
  playPhases,
} from '../src/engine';
import type {
  Agent,
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  Presenter,
  UseCardAnswer,
  UseCardRequest,
} from '../src/engine';

/**
 * 张飞【咆哮】（phase25）：锁定技，使用【杀】无次数限制。
 * 全部走真实引擎的 `canSlash` / `usableCardsOf` / `useCard` / `playPhase` / `playPhases` 路径，
 * 不靠 UI 隐藏按钮。次数上限走既有 `slashLimitExtra` 汇总通道（与诸葛连弩同一通道）。
 */

interface Note {
  readonly type: Notify;
  readonly payload: unknown;
}

const makeTable = (count = 2, seed = 1) => {
  const notes: Note[] = [];
  const presenter: Presenter = {
    onNotify(type, payload) {
      notes.push({ type, payload });
    },
  };
  const room = new Room({ seed, presenter, turnLimit: 100 });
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

const silent: Agent = {
  askForCard: async () => null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req: ChoiceRequest) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForDiscard: async (_player, req: DiscardRequest) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_player, req: CardChoiceRequest) => req.visible[0] ?? null,
};

const responder: Agent = {
  ...silent,
  askForCard: async (_player, req: CardRequest) => req.candidates[0] ?? null,
};

/** 每个出牌询问都选第一张候选【杀】并打第一个合法目标；没有【杀】候选就结束出牌 */
const slashOnlyAgent = () => {
  const asked: UseCardRequest[] = [];
  const agent: Agent = {
    ...silent,
    askForUseCard: async (_player, req: UseCardRequest): Promise<UseCardAnswer | null> => {
      asked.push(req);
      const candidate = req.candidates.find((each) => each.card.objectName === 'slash');
      const target = candidate?.targets[0];
      if (!candidate || !target) return null;
      return { card: candidate.card, targets: [target] };
    },
  };
  return { agent, asked };
};

const giveSlash = (room: Room, player: Player, index: number): Card => {
  const suits = [Suit.Spade, Suit.Club, Suit.Heart, Suit.Diamond];
  const card = room.createCard('slash', suits[index % 4]!, 7 + index, CardType.Basic);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

const giveSlashes = (room: Room, player: Player, count: number): Card[] =>
  Array.from({ length: count }, (_, index) => giveSlash(room, player, index));

const wear = (room: Room, player: Player, name: string, slot: EquipSlot): Card => {
  const card = room.createCard(name, Suit.Club, 1, CardType.Equip);
  player.equip(card, slot);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

/** 让目标经得起多刀，且不出【闪】 */
const toughTarget = (room: Room, target: Player, hp = 10): void => {
  target.maxHp = hp;
  target.setHp(hp);
  target.agent = silent;
  void room;
};

const usedCards = (notes: readonly Note[]) =>
  notes
    .filter((note) => note.type === Notify.CardUsed)
    .map((note) => note.payload as { player: Player; card: Card });

const damageNotes = (notes: readonly Note[]) =>
  notes
    .filter((note) => note.type === Notify.DamageTaken)
    .map((note) => note.payload as { to: Player; amount: number; hpBefore: number; hpAfter: number });

// ── 授予与觉醒边界 ──────────────────────────────────────────────────────────

describe('张飞 · 咆哮 · 数据与授予', () => {
  it('任何身份、2/5/8 人局选中张飞都获得 paoxiao；其他武将不获得，也不影响主公加成', () => {
    for (const count of [2, 5, 8]) {
      for (const role of [Role.Lord, Role.Loyalist, Role.Rebel, Role.Renegade]) {
        const { room, players } = makeTable(count);
        const zhangfei = at(players, 0);
        const other = at(players, 1);
        zhangfei.role = role;
        landGeneral(zhangfei, 'zhangfei');
        landGeneral(other, 'xuhuang'); // 批8：徐晃已实装断粮

        expect(zhangfei.generalId).toBe('zhangfei');
        expect(zhangfei.skills.map((skill) => skill.name)).toEqual(['paoxiao']);
        expect(zhangfei.hasSkill('paoxiao')).toBe(true);
        expect(room.correctSlashLimit(zhangfei)).toBeGreaterThanOrEqual(1000);
        // 主公身份只多一些通用的体力 +1；其他身份不享受
        expect(zhangfei.maxHp).toBe(role === Role.Lord ? 5 : 4);

        expect(other.hasSkill('paoxiao')).toBe(false);
        expect(other.skills.map((skill) => skill.name)).toEqual(['duanliang']);
        expect(room.correctSlashLimit(other)).toBe(0);
      }
    }
  });

  it('张飞阵亡后不会把咆哮误授给其他人；场上没有张飞时更不会出现', () => {
    const { room, players } = makeTable(3);
    const zhangfei = at(players, 0);
    const lvbu = at(players, 1);
    const target = at(players, 2);
    landGeneral(zhangfei, 'zhangfei');
    landGeneral(lvbu, 'xuhuang'); // 批6后仍为白板的武将（吕布已实装无双）
    zhangfei.alive = false;

    expect(lvbu.hasSkill('paoxiao')).toBe(false);
    expect(room.correctSlashLimit(lvbu)).toBe(0);
    lvbu.phase = Phase.Play;
    lvbu.addHistory('slash');
    expect(lvbu.canSlash(target)).toBe(false); // 仍受普通将每回合一次限制

    const plain = makeTable(2);
    landGeneral(at(plain.players, 0), 'xuhuang');
    expect(at(plain.players, 0).skills.map((skill) => skill.name)).toEqual(['duanliang']);
    expect(plain.room.correctSlashLimit(at(plain.players, 0))).toBe(0);
  });
});

// ── 出牌阶段多次使用【杀】 ────────────────────────────────────────────────

describe('张飞 · 咆哮 · 出牌阶段无限出杀', () => {
  it('同一出牌阶段连续真实使用 4 张【杀】：每张都进 CardUsed 并造成伤害，slashCount 递增且仍可继续', async () => {
    const { room, players, notes } = makeTable(2);
    const zhangfei = at(players, 0);
    const target = at(players, 1);
    landGeneral(zhangfei, 'zhangfei');
    toughTarget(room, target, 10);
    zhangfei.agent = silent;
    zhangfei.phase = Phase.Play;
    const slashes = giveSlashes(room, zhangfei, 4);

    for (const [index, slash] of slashes.entries()) {
      const step = index + 1;
      expect(zhangfei.canSlash(target), `第 ${step} 张前 canSlash`).toBe(true);
      // 候选生成（人类 UI 与 AI 共用同一份引擎候选）必须仍包含这张【杀】
      const slashCandidates = room
        .usableCardsOf(zhangfei)
        .filter((candidate) => candidate.card.objectName === 'slash');
      expect(slashCandidates.map((candidate) => candidate.card.id)).toContain(slash.id);
      await room.useCard({ from: zhangfei, card: slash, to: [target], reason: CardUseReason.Play });
      expect(zhangfei.slashCount(), `第 ${step} 张后 slashCount`).toBe(step);
      expect(target.hp, `第 ${step} 张后目标体力`).toBe(10 - step);
      expect(zhangfei.canSlash(target), `第 ${step} 张后仍可出杀`).toBe(true);
    }

    expect(usedCards(notes).map((each) => each.card.id)).toEqual(slashes.map((card) => card.id));
    expect(damageNotes(notes).map((each) => [each.hpBefore, each.hpAfter])).toEqual([
      [10, 9],
      [9, 8],
      [8, 7],
      [7, 6],
    ]);
    expect(target.hp).toBe(6);
    expect(zhangfei.hand).toEqual([]);
    expect(zhangfei.slashCount()).toBe(4);
  });

  it('脚本 Agent 走真实 playPhase：连续被问到并打出 3 张【杀】，无牌可出即停止（不死循环）', async () => {
    const { room, players, notes } = makeTable(2);
    const zhangfei = at(players, 0);
    const target = at(players, 1);
    landGeneral(zhangfei, 'zhangfei');
    toughTarget(room, target, 10);
    const { agent, asked } = slashOnlyAgent();
    zhangfei.agent = agent;
    zhangfei.phase = Phase.Play;
    const slashes = giveSlashes(room, zhangfei, 3);

    await playPhase(room, zhangfei);

    expect(usedCards(notes).map((each) => each.card.id)).toEqual(slashes.map((card) => card.id));
    expect(target.hp).toBe(7);
    expect(zhangfei.slashCount()).toBe(3);
    expect(asked.length).toBe(4); // 3 次出杀 + 第 4 次候选里没有杀，返回 null 结束
    expect(asked.at(-1)?.candidates.filter((each) => each.card.objectName === 'slash')).toEqual([]);
  });

  it.each(['lvbu', 'zhugeliang'])('对照：普通武将 %s 同样两张【杀】在出牌阶段只能用一张，第二张不进候选/不能确认', async (key) => {
    const { room, players, notes } = makeTable(2);
    const player = at(players, 0);
    const target = at(players, 1);
    landGeneral(player, key);
    toughTarget(room, target, 10);
    const { agent, asked } = slashOnlyAgent();
    player.agent = agent;
    player.phase = Phase.Play;
    const [first, second] = giveSlashes(room, player, 2);

    expect(player.canSlash(target)).toBe(true);
    expect(
      room
        .usableCardsOf(player)
        .filter((candidate) => candidate.card.objectName === 'slash')
        .map((candidate) => candidate.card.id),
    ).toEqual([first!.id, second!.id]);

    await playPhase(room, player);

    expect(usedCards(notes).map((each) => each.card.id)).toEqual([first!.id]);
    expect(player.slashCount()).toBe(1);
    expect(player.canSlash(target)).toBe(false);
    expect(room.usableCardsOf(player).filter((candidate) => candidate.card.objectName === 'slash')).toEqual([]);
    expect(player.hand.map((card) => card.id)).toEqual([second!.id]);
    expect(target.hp).toBe(9);
    expect(asked.length).toBe(2); // 第一次出杀；第二次候选为空返回 null
  });

  it('诸葛连弩普通将照样无限出杀；张飞同时装连弩时两种加成并存（+99 与 +1000）', async () => {
    // 普通将 + 连弩
    const normal = makeTable(2);
    const lvbu = at(normal.players, 0);
    const targetA = at(normal.players, 1);
    landGeneral(lvbu, 'lvbu');
    toughTarget(normal.room, targetA, 10);
    wear(normal.room, lvbu, 'Crossbow', EquipSlot.Weapon);
    expect(normal.room.correctSlashLimit(lvbu)).toBe(99);
    const scriptA = slashOnlyAgent();
    lvbu.agent = scriptA.agent;
    lvbu.phase = Phase.Play;
    const slashesA = giveSlashes(normal.room, lvbu, 3);
    await playPhase(normal.room, lvbu);
    expect(usedCards(normal.notes).map((each) => each.card.id)).toEqual(slashesA.map((card) => card.id));
    expect(targetA.hp).toBe(7);
    // 既有连弩口径：第一张计入，之后 correctSlashRecordExempt 豁免（只记 1 张），但张数照出
    expect(lvbu.slashCount()).toBe(1);

    // 张飞 + 连弩
    const zf = makeTable(2);
    const zhangfei = at(zf.players, 0);
    const targetB = at(zf.players, 1);
    landGeneral(zhangfei, 'zhangfei');
    toughTarget(zf.room, targetB, 10);
    wear(zf.room, zhangfei, 'Crossbow', EquipSlot.Weapon);
    expect(zhangfei.hasSkill('paoxiao')).toBe(true);
    expect(zf.room.correctSlashLimit(zhangfei)).toBe(1000 + 99);
    const scriptB = slashOnlyAgent();
    zhangfei.agent = scriptB.agent;
    zhangfei.phase = Phase.Play;
    const slashesB = giveSlashes(zf.room, zhangfei, 4);
    await playPhase(zf.room, zhangfei);
    expect(usedCards(zf.notes).map((each) => each.card.id)).toEqual(slashesB.map((card) => card.id));
    expect(targetB.hp).toBe(6);
    // 同时装连弩时仍走既有连弩豁免计数（只记第一张）；出杀张数不受影响
    expect(zhangfei.slashCount()).toBe(1);
    // 张飞不靠连弩也能无限；拿掉连弩后修正回到咆哮自身
    zhangfei.equips.delete(EquipSlot.Weapon);
    expect(zf.room.correctSlashLimit(zhangfei)).toBe(1000);
    expect(zhangfei.canSlash(targetB)).toBe(true);
  });

  it('回合结束清计数、新回合恢复：普通将每回合重新获得一次，张飞下个出牌阶段仍无限', async () => {
    // 普通将：两个出牌阶段各用一张，第二回合不因上一回合已用而受限
    const normal = makeTable(2);
    const lvbu = at(normal.players, 0);
    const targetA = at(normal.players, 1);
    landGeneral(lvbu, 'lvbu');
    toughTarget(normal.room, targetA, 10);
    const scriptA = slashOnlyAgent();
    lvbu.agent = scriptA.agent;
    const slashesA = giveSlashes(normal.room, lvbu, 2);

    await playPhases(normal.room, lvbu, [Phase.Play]);
    expect(usedCards(normal.notes).map((each) => each.card.id)).toEqual([slashesA[0]!.id]);
    expect(targetA.hp).toBe(9);
    expect(lvbu.slashCount()).toBe(0); // 退出出牌阶段清空本回合计数

    await playPhases(normal.room, lvbu, [Phase.Play]);
    expect(usedCards(normal.notes).map((each) => each.card.id)).toEqual(
      slashesA.map((card) => card.id),
    );
    expect(targetA.hp).toBe(8);
    expect(lvbu.hand).toEqual([]);

    // 张飞：两个出牌阶段各用两张，合计 4 张，每阶段仍无限
    const zf = makeTable(2);
    const zhangfei = at(zf.players, 0);
    const targetB = at(zf.players, 1);
    landGeneral(zhangfei, 'zhangfei');
    toughTarget(zf.room, targetB, 10);
    const scriptB = slashOnlyAgent();
    zhangfei.agent = scriptB.agent;
    const firstTurn = giveSlashes(zf.room, zhangfei, 2);
    await playPhases(zf.room, zhangfei, [Phase.Play]);
    expect(usedCards(zf.notes).map((each) => each.card.id)).toEqual(firstTurn.map((card) => card.id));
    expect(targetB.hp).toBe(8);
    expect(zhangfei.slashCount()).toBe(0);
    const secondTurn = giveSlashes(zf.room, zhangfei, 2);
    await playPhases(zf.room, zhangfei, [Phase.Play]);
    expect(usedCards(zf.notes).map((each) => each.card.id)).toEqual(
      [...firstTurn, ...secondTurn].map((card) => card.id),
    );
    expect(targetB.hp).toBe(6);
    expect(zhangfei.slashCount()).toBe(0);
  });
});

// ── 响应/打出不计入次数 ──────────────────────────────────────────────────

describe('张飞 · 咆哮 · 响应【杀】不占出牌阶段次数', () => {
  it('respondCard 打出的【杀】（决斗/南蛮/借刀/丈八等共用路径）不写历史：普通将仍保留本回合一次', async () => {
    const { room, players } = makeTable(2);
    const lvbu = at(players, 0);
    const source = at(players, 1);
    landGeneral(lvbu, 'lvbu');
    lvbu.agent = responder;
    lvbu.phase = Phase.Play;
    const [responseSlash, activeSlash] = giveSlashes(room, lvbu, 2);
    const duelProbe = room.createCard('duel', Suit.Spade, 1, CardType.Trick);

    const answered = await room.respondCard(lvbu, {
      pattern: 'slash',
      prompt: 'duel-slash',
      candidates: lvbu.matchingCards('slash', HandlingMethod.Response),
      method: 'response',
      from: source,
      against: duelProbe,
    });

    expect(answered?.id).toBe(responseSlash!.id);
    expect(lvbu.slashCount()).toBe(0);
    expect(lvbu.canSlash(source)).toBe(true);
    expect(lvbu.hand.map((card) => card.id)).toEqual([activeSlash!.id]);

    // 主动使用的一张才计入，且用完后普通将回到限一次
    await room.useCard({ from: lvbu, card: activeSlash!, to: [source], reason: CardUseReason.Play });
    expect(lvbu.slashCount()).toBe(1);
    expect(lvbu.canSlash(source)).toBe(false);
    expect(source.hp).toBe(3);
  });

  it('张飞在出牌阶段内以 respondCard 打出的【杀】也不计入 slashCount；随后主动出杀照常计数', async () => {
    const { room, players } = makeTable(2);
    const zhangfei = at(players, 0);
    const source = at(players, 1);
    landGeneral(zhangfei, 'zhangfei');
    zhangfei.agent = responder;
    zhangfei.phase = Phase.Play;
    const slashes = giveSlashes(room, zhangfei, 3);

    const answered = await room.respondCard(zhangfei, {
      pattern: 'slash',
      prompt: 'duel-slash',
      candidates: zhangfei.matchingCards('slash', HandlingMethod.Response),
      method: 'response',
      from: source,
      against: room.createCard('duel', Suit.Heart, 1, CardType.Trick),
    });
    expect(answered?.id).toBe(slashes[0]!.id);
    expect(zhangfei.slashCount()).toBe(0);

    await room.useCard({ from: zhangfei, card: slashes[1]!, to: [source], reason: CardUseReason.Play });
    await room.useCard({ from: zhangfei, card: slashes[2]!, to: [source], reason: CardUseReason.Play });
    expect(zhangfei.slashCount()).toBe(2);
    expect(source.hp).toBe(2);
    expect(zhangfei.canSlash(source)).toBe(true);
  });

  it('丈八蛇矛把两张手牌当【杀】打出（response）也不计次：普通将仍保留本回合一次主动出杀', async () => {
    const { room, players } = makeTable(2);
    const lvbu = at(players, 0);
    const source = at(players, 1);
    landGeneral(lvbu, 'lvbu');
    wear(room, lvbu, 'Spear', EquipSlot.Weapon);
    const spearAgent: Agent = {
      ...silent,
      askForSkillInvoke: async (_player, skill) => skill === 'Spear',
      askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
    };
    lvbu.agent = spearAgent;
    lvbu.phase = Phase.Play;
    for (const [name, suit, number] of [
      ['jink', Suit.Heart, 2],
      ['peach', Suit.Diamond, 3],
    ] as const) {
      const card = room.createCard(name, suit, number, CardType.Basic);
      lvbu.hand.push(card);
      room.setCardMapping(card.id, lvbu, Place.Hand);
    }

    const answered = await room.respondCard(lvbu, {
      pattern: 'slash',
      prompt: 'duel-slash',
      candidates: lvbu.matchingCards('slash', HandlingMethod.Response),
      method: 'response',
      from: source,
      against: room.createCard('duel', Suit.Spade, 1, CardType.Trick),
    });

    expect(answered?.objectName).toBe('slash');
    expect(answered?.id).toBeLessThan(0); // 虚拟【杀】
    expect(lvbu.hand).toEqual([]); // 两张子牌已打出
    expect(lvbu.slashCount()).toBe(0); // 响应不占次数
    expect(lvbu.canSlash(source)).toBe(true);

    const active = giveSlash(room, lvbu, 0);
    await room.useCard({ from: lvbu, card: active, to: [source], reason: CardUseReason.Play });
    expect(lvbu.slashCount()).toBe(1);
    expect(lvbu.canSlash(source)).toBe(false);
    expect(source.hp).toBe(3);
  });

  it('借刀/追刀类 ResponseUse 的【杀】不记入出牌阶段历史；即便此刻恰在出牌阶段也不占次数', async () => {
    const { room, players, notes } = makeTable(2);
    const lvbu = at(players, 0);
    const target = at(players, 1);
    landGeneral(lvbu, 'lvbu');
    toughTarget(room, target, 10);
    lvbu.agent = silent;
    lvbu.phase = Phase.Play;
    const [forcedSlash, activeSlash] = giveSlashes(room, lvbu, 2);

    await room.useCard({
      from: lvbu,
      card: forcedSlash!,
      to: [target],
      reason: CardUseReason.ResponseUse,
      forcedBy: 'collateral',
    });

    expect(usedCards(notes).map((each) => each.card.id)).toEqual([forcedSlash!.id]);
    expect(target.hp).toBe(9); // 杀照常结算
    expect(lvbu.slashCount()).toBe(0); // 但不占主动使用次数
    expect(lvbu.canSlash(target)).toBe(true);

    await room.useCard({ from: lvbu, card: activeSlash!, to: [target], reason: CardUseReason.Play });
    expect(lvbu.slashCount()).toBe(1);
    expect(lvbu.canSlash(target)).toBe(false);
    expect(target.hp).toBe(8);
  });

  it('回合外（phase 不是 Play）使用/响应【杀】不会写入出牌阶段历史', async () => {
    const { room, players } = makeTable(2);
    const lvbu = at(players, 0);
    const target = at(players, 1);
    landGeneral(lvbu, 'lvbu');
    toughTarget(room, target, 10);
    lvbu.agent = silent;
    expect(lvbu.phase).toBe(Phase.NotActive);
    const slash = giveSlash(room, lvbu, 0);

    await room.useCard({ from: lvbu, card: slash, to: [target], reason: CardUseReason.ResponseUse, forcedBy: 'collateral' });
    expect(lvbu.slashCount()).toBe(0);
    expect(target.hp).toBe(9);

    // 真正进入自己的出牌阶段后，仍可正常用本回合那一次
    lvbu.phase = Phase.Play;
    expect(lvbu.canSlash(target)).toBe(true);
  });
});

// ── AI ─────────────────────────────────────────────────────────────────────

describe('张飞 · 咆哮 · AI', () => {
  it('AI 张飞在出牌阶段有合法目标时连续用出 3 张【杀】，用完即停', async () => {
    const { room, players, notes } = makeTable(2);
    const zhangfei = at(players, 0);
    const target = at(players, 1);
    landGeneral(zhangfei, 'zhangfei');
    toughTarget(room, target, 10);
    zhangfei.agent = new AiAgent();
    zhangfei.phase = Phase.Play;
    const slashes = giveSlashes(room, zhangfei, 3);

    await playPhase(room, zhangfei);

    expect(usedCards(notes).map((each) => each.card.id)).toEqual(slashes.map((card) => card.id));
    expect(zhangfei.slashCount()).toBe(3);
    expect(target.hp).toBe(7);
    expect(zhangfei.hand).toEqual([]);
  });

  it('AI 张飞第一张【杀】被【闪】抵消后仍会继续出第二张；命中后不空耗', async () => {
    const { room, players, notes } = makeTable(2);
    const zhangfei = at(players, 0);
    const target = at(players, 1);
    landGeneral(zhangfei, 'zhangfei');
    toughTarget(room, target, 10);
    target.agent = new AiAgent();
    const jink = room.createCard('jink', Suit.Heart, 2, CardType.Basic);
    target.hand.push(jink);
    room.setCardMapping(jink.id, target, Place.Hand);
    zhangfei.agent = new AiAgent();
    zhangfei.phase = Phase.Play;
    const slashes = giveSlashes(room, zhangfei, 2);

    await playPhase(room, zhangfei);

    expect(usedCards(notes).map((each) => each.card.id)).toEqual(slashes.map((card) => card.id));
    const responded = notes
      .filter((note) => note.type === Notify.CardResponded)
      .map((note) => note.payload as { player: Player; card: Card });
    expect(responded).toHaveLength(1);
    expect(responded[0]?.player).toBe(target);
    expect(responded[0]?.card.id).toBe(jink.id);
    expect(target.hp).toBe(9); // 第一张被闪未掉血，第二张命中掉 1
    expect(zhangfei.hand).toEqual([]);
    expect(zhangfei.slashCount()).toBe(2);
  });

  it('AI 普通将（吕布/诸葛亮）同样手牌仍只会出一张【杀】，余牌留在手里', async () => {
    for (const key of ['lvbu', 'zhugeliang']) {
      const { room, players, notes } = makeTable(2);
      const player = at(players, 0);
      const target = at(players, 1);
      landGeneral(player, key);
      toughTarget(room, target, 10);
      player.agent = new AiAgent();
      player.phase = Phase.Play;
      const slashes = giveSlashes(room, player, 3);

      await playPhase(room, player);

      expect(usedCards(notes).map((each) => each.card.id), key).toEqual([slashes[0]!.id]);
      expect(player.slashCount(), key).toBe(1);
      expect(player.hand.map((card) => card.id), key).toEqual([slashes[1]!.id, slashes[2]!.id]);
      expect(target.hp, key).toBe(9);
    }
  });
});
