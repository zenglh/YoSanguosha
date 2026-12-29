import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  HandlingMethod,
  Notify,
  Phase,
  Place,
  Player,
  Role,
  Room,
  START_HAND,
  Suit,
  buildStandardDeck,
  grantLordSkill,
  selectGenerals,
} from '../src/engine';
import type { Card, CardCandidate, Presenter } from '../src/engine';

/**
 * 1v1 下 AI 与主公技的真实错行为修正（phase23）：
 * 主公 AI 不桃救敌人、不无懈自己的牌；护驾/激将/黄天对敌方受益者拒绝；
 * 【借刀杀人】候选补齐第二个目标（可含使用者自己），AI 不空放也不自伤。
 */

interface Note {
  readonly type: Notify;
  readonly payload: unknown;
}

const pair = (seed = 1) => {
  const notes: Note[] = [];
  const presenter: Presenter = {
    onNotify(type, payload) {
      notes.push({ type, payload });
    },
  };
  const room = new Room({ seed, presenter });
  const lord = room.addPlayer(new Player(0, 0, '主公', 4, new AiAgent()));
  const rebel = room.addPlayer(new Player(1, 1, '反贼', 4, new AiAgent()));
  lord.role = Role.Lord;
  rebel.role = Role.Rebel;
  return { room, lord, rebel, notes };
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

describe('1v1 AI 敌我（除自己外唯一对手即敌方）', () => {
  it('主公 AI 不会用【桃】救濒死的反贼', async () => {
    const { room, lord, rebel, notes } = pair();
    const peach = give(room, lord, 'peach', Suit.Heart, 3);

    // 4 点伤害把 4 体力的反贼打到 0 → 进入濒死求桃
    await room.damage({
      to: rebel,
      from: lord,
      damage: 4,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(rebel.alive).toBe(false);
    expect(lord.hand.map((card) => card.id)).toContain(peach.id); // 桃还在主公手里
    // 求桃询问确实问到了主公（不是「没问」），他选择了不出
    const declined = notes
      .filter((note) => note.type === Notify.CardDeclined)
      .map((note) => note.payload as { player: Player; context?: { kind?: string; target?: Player } });
    expect(
      declined.some(
        (each) => each.player === lord && each.context?.kind === 'rescue' && each.context.target === rebel,
      ),
    ).toBe(true);
  });

  it('主公 AI 不会用【无懈可击】抵消自己的牌', async () => {
    const { room, lord, rebel } = pair();
    const nullification = give(room, lord, 'nullification', Suit.Spade, 11, CardType.Trick);
    const collateral = room.createCard('collateral', Suit.Club, 12, CardType.Trick);

    const answer = await new AiAgent().askForCard(lord, {
      pattern: 'nullification',
      prompt: 'nullification',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: rebel, card: collateral, from: lord },
    });

    expect(answer).toBeNull();
  });

  it('主公 AI 仍会用自己的【无懈可击】保护自己免受敌方锦囊', async () => {
    const { room, lord, rebel } = pair();
    const nullification = give(room, lord, 'nullification', Suit.Spade, 11, CardType.Trick);
    const duel = room.createCard('duel', Suit.Spade, 1, CardType.Trick);

    const answer = await new AiAgent().askForCard(lord, {
      pattern: 'nullification',
      prompt: 'nullification',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: lord, card: duel, from: rebel },
    });

    expect(answer?.id).toBe(nullification.id);
  });

  it('走真实引擎：主公 AI 手里有【无懈可击】也不会抵消自己用的锦囊', async () => {
    const { room, lord, rebel, notes } = pair();
    give(room, lord, 'nullification', Suit.Spade, 11, CardType.Trick);
    // 让反贼有一把武器和一张【杀】——主公对反贼用【借刀杀人】，令反贼对主公出【杀】
    const weapon = room.createCard('Crossbow', Suit.Club, 1, CardType.Equip);
    rebel.equips.set('weapon', weapon);
    room.setCardMapping(weapon.id, rebel, Place.Equip);
    give(room, rebel, 'slash', Suit.Spade, 8);
    const collateral = give(room, lord, 'collateral', Suit.Diamond, 12, CardType.Trick);

    await room.useCard({ from: lord, card: collateral, to: [rebel, lord], reason: 'play' });

    // 借刀真的进入结算：反贼 AI 视主公为敌，对主公出了【杀】，主公掉 1 点体力
    const used = notes
      .filter((note) => note.type === Notify.CardUsed)
      .map((note) => note.payload as { player: Player; card: Card });
    expect(used.some((each) => each.player === lord && each.card.id === collateral.id)).toBe(true);
    expect(used.some((each) => each.player === rebel && each.card.objectName === 'slash')).toBe(true);
    expect(lord.hp).toBe(3);
    // 没有任何无懈生效；主公的那张【无懈可击】还在自己手里（没被自己打掉）
    expect(notes.filter((note) => note.type === Notify.Nullified)).toHaveLength(0);
    expect(lord.hand.some((card) => card.objectName === 'nullification')).toBe(true);
  });
});

describe('主公技不资敌（1v1 同势力敌方 AI 拒绝）', () => {
  it('护驾：魏势力反贼 AI 不把【闪】交给敌方曹操', async () => {
    const { room, lord, rebel, notes } = pair();
    lord.kingdom = 'wei';
    rebel.kingdom = 'wei';
    grantLordSkill(lord, 'hujia');
    const jink = give(room, rebel, 'jink', Suit.Heart, 2);
    const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);

    const answer = await room.respondCard(lord, {
      pattern: 'jink',
      prompt: 'slash-jink',
      candidates: lord.matchingCards('jink', HandlingMethod.Response),
      method: 'response',
      from: rebel,
      against: slash,
    });

    expect(answer).toBeNull();
    expect(rebel.hand.map((card) => card.id)).toContain(jink.id); // 闪没被交出去
    expect(lord.hand).toHaveLength(0);
    const declared = notes
      .filter((note) => note.type === Notify.CardDeclined)
      .map((note) => note.payload as { player: Player; context?: { kind?: string; target?: Player; skill?: string } });
    expect(
      declared.some(
        (each) =>
          each.player === rebel &&
          each.context?.kind === 'liege' &&
          each.context.target === lord &&
          each.context.skill === 'hujia',
      ),
    ).toBe(true);
    const skills = notes
      .filter((note) => note.type === Notify.SkillUsed)
      .map((note) => note.payload as { player: Player; skill: string; detail?: { provided?: boolean } });
    expect(skills.some((each) => each.player === lord && each.skill === 'hujia' && each.detail?.provided === false)).toBe(true);
  });

  it('激将：蜀势力反贼 AI 不把【杀】交给敌方刘备', async () => {
    const { room, lord, rebel } = pair();
    lord.kingdom = 'shu';
    rebel.kingdom = 'shu';
    grantLordSkill(lord, 'jijiang');
    const slashInHand = give(room, rebel, 'slash', Suit.Spade, 7);
    const duel = room.createCard('duel', Suit.Spade, 1, CardType.Trick);

    const answer = await room.respondCard(lord, {
      pattern: 'slash',
      prompt: 'jijiang-slash',
      candidates: lord.matchingCards('slash', HandlingMethod.Response),
      method: 'response',
      from: rebel,
      against: duel,
    });

    expect(answer).toBeNull();
    expect(rebel.hand.map((card) => card.id)).toContain(slashInHand.id);
  });

  it('黄天：群势力反贼 AI 不发动黄天、不向敌方张角交牌（批7 主动行动入口）', async () => {
    const { room, lord, rebel, notes } = pair();
    lord.kingdom = 'qun';
    rebel.kingdom = 'qun';
    grantLordSkill(lord, 'huangtian');
    const jink = give(room, rebel, 'jink', Suit.Heart, 2);
    rebel.phase = Phase.Play;

    // 入口在候选里（引擎不判断关系），但 AI 评分不选它：行动仍是不出牌
    const options = room.activeSkillsOf(rebel);
    expect(options.some((option) => option.skill === 'huangtian')).toBe(true);
    const action = await new AiAgent().askForPlayAction(rebel, {
      candidates: room.usableCardsOf(rebel),
      activeSkills: options,
    });
    expect(action).toBeNull();

    // 即使被直接发动，AI 选牌时也认出受益者是敌方张角而拒绝：牌留在自己手里
    await room.invokeActiveSkill(rebel, 'huangtian');
    expect(lord.hand).toHaveLength(0);
    expect(rebel.hand.map((card) => card.id)).toContain(jink.id);
    expect(rebel.hasUsed('huangtian')).toBe(false);
    expect(
      notes.some((note) => note.type === Notify.CardsObtained && (note.payload as { player: Player }).player === lord),
    ).toBe(false);
  });

  it('对照：队友（5 人身份局观感的三方造景）AI 会选中黄天并向友方张角交牌', async () => {
    const presenter: Presenter = { onNotify() {} };
    const room = new Room({ seed: 2, presenter });
    const lord = room.addPlayer(new Player(0, 0, '主公', 4, new AiAgent()));
    const ally = room.addPlayer(new Player(1, 1, '忠臣', 4, new AiAgent()));
    const rebel = room.addPlayer(new Player(2, 2, '反贼', 4, new AiAgent()));
    lord.role = Role.Lord;
    ally.role = Role.Loyalist;
    rebel.role = Role.Rebel;
    for (const player of [lord, ally, rebel]) player.kingdom = 'qun';
    grantLordSkill(lord, 'huangtian');
    const jink = give(room, ally, 'jink', Suit.Heart, 2);
    ally.phase = Phase.Play;

    const options = room.activeSkillsOf(ally);
    const action = await new AiAgent().askForPlayAction(ally, {
      candidates: room.usableCardsOf(ally),
      activeSkills: options,
    });
    expect(action).toEqual({ skill: 'huangtian' });
    await room.invokeActiveSkill(ally, 'huangtian');

    expect(ally.hand).toHaveLength(0);
    expect(lord.hand.map((card) => card.id)).toContain(jink.id);
    expect(ally.hasUsed('huangtian')).toBe(true);
  });
 });


describe('【借刀杀人】的候选与 AI 取舍', () => {
  /** 1v1：P0 有一把武器；P1 手里一张【借刀杀人】 */
  const collateralTable = () => {
    const presenter: Presenter = { onNotify() {} };
    const room = new Room({ seed: 1, presenter });
    const armed = room.addPlayer(new Player(0, 0, 'P0', 4, new AiAgent()));
    const user = room.addPlayer(new Player(1, 1, 'P1', 4, new AiAgent()));
    const weapon = room.createCard('Crossbow', Suit.Club, 1, CardType.Equip);
    armed.equips.set('weapon', weapon);
    room.setCardMapping(weapon.id, armed, Place.Equip);
    const collateral = give(room, user, 'collateral', Suit.Diamond, 12, CardType.Trick);
    return { room, armed, user, collateral };
  };

  it('候选补齐第二个目标：包含使用者自己当挨打者（行动序第一位的自己被跳过也能回头补上）', () => {
    const { room, armed, user, collateral } = collateralTable();

    const candidate = room.usableCardsOf(user).find((each) => each.card.id === collateral.id);

    expect(candidate).toBeDefined();
    // targets[0] = 被借的刀（有武器的 P0），targets[1] = 其攻击范围内的挨打者（1v1 里只有使用者自己 P1）
    expect(candidate?.targets.map((each) => each.seat)).toEqual([armed.seat, user.seat]);
  });

  it('候选含使用者自己时 AI 不出（砍自己有害）——不空放无效牌', async () => {
    const { room, user } = collateralTable();

    const answer = await new AiAgent().askForUseCard(user, { candidates: room.usableCardsOf(user) });

    expect(answer).toBeNull();
  });

  it('AI 对缺第二目标的【借刀杀人】候选直接评负分（哪怕目标全是敌人）', async () => {
    const { armed, user, collateral } = collateralTable();
    user.role = Role.Rebel;
    armed.role = Role.Lord;
    const candidate: CardCandidate = { card: collateral, targets: [armed] };

    const answer = await new AiAgent().askForUseCard(user, { candidates: [candidate] });

    expect(answer).toBeNull();
  });

  it('2 人 60 个种子抽查：AI 在 1v1 不会用出无效应借刀（该种子段实际 0 次使用）', async () => {
    // 轻量抽查：真实对局里看到 AI 使用借刀时，CardUsed 的负载一定带着 collateralVictim
    const seen: Array<{ hasVictim: boolean }> = [];
    for (let seed = 0; seed < 60; seed += 1) {
      const presenter: Presenter = {
        onNotify(type, payload) {
          if (type === Notify.CardUsed) {
            const each = payload as { card: Card; collateralVictim?: Player };
            if (each.card.objectName === 'collateral') seen.push({ hasVictim: each.collateralVictim !== undefined });
          }
        },
      };
      const room = new Room({ seed, presenter, turnLimit: 500 });
      const players = [0, 1].map((seat) => room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
      players[0]!.role = Role.Lord;
      players[1]!.role = Role.Rebel;
      room.setDrawPile(buildStandardDeck(room));
      await selectGenerals(room, players);
      for (const player of players) await room.drawCards(player, START_HAND);
      await room.start();
    }
    // 1v1 里借刀的两目标组合必然包含使用者自己 → AI 一律不出，故这里应为空
    expect(seen.every((each) => each.hasVictim)).toBe(true);
    expect(seen).toHaveLength(0);
  }, 30000);
});
