import { describe, expect, it } from 'vitest';
import { CardType, EquipSlot, Phase, Suit } from '../src/engine';
import type { Agent, CardRequest } from '../src/engine/agent';
import { Event, defineSkill } from '../src/engine/event';
import type { CardUseStruct } from '../src/engine/types';
import { Frequency } from '../src/engine/types';
import { makeRoom } from './helpers';

describe('回合驱动（固定种子自对弈冒烟）', () => {
  it('同一 seed 的两局必须逐条一致', async () => {
    const a = makeRoom(42, ['甲', '乙', '丙', '丁'], 30);
    const b = makeRoom(42, ['甲', '乙', '丙', '丁'], 30);

    await a.room.runRounds(2);
    await b.room.runRounds(2);

    expect(a.presenter.log.length).toBeGreaterThan(0);
    expect(b.presenter.log).toEqual(a.presenter.log);
  });

  it('不同 seed 的洗牌结果不同', () => {
    const a = makeRoom(1, ['甲'], 30);
    const b = makeRoom(2, ['甲'], 30);
    // 比 id 而非 objectName：真牌堆里同名牌（前 30 张有 7 张杀）会让名字序列
    // 分辨不出细微的排列差异。
    expect(b.room.deck.map((c) => c.id)).not.toEqual(a.room.deck.map((c) => c.id));
  });

  it('两轮跑完：摸牌与回合数对得上，每人每回合最多一张杀，弃牌阶段真的压住了手牌', async () => {
    const { room, presenter } = makeRoom(5, ['甲', '乙', '丙'], 40);

    // phase09 起三张基本牌都有了真实行为，摸到的牌不再像默认牌型那样「只要能出就出」，
    // 因此这条冒烟不再断言「手牌出光」（那是默认牌型时代的产物），改断言**规则本身**：
    // 【杀】每回合一次、以及每个人自己的弃牌阶段结束时手牌不超过体力。
    const slashesPerTurn = new Map<string, number>();
    const overLimit: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-turn-rules',
        events: [Event.CardUsed, Event.PhaseEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev, payload) => {
          if (ev === Event.CardUsed) {
            const use = payload as CardUseStruct;
            if (use.card.objectName === 'slash') {
              // **装着连弩出的【杀】不计入**：那本来就该能多出（按牌豁免，不是按回合——
              // 同一回合里先普通出杀、再装连弩多出，两者要分开算）
              if (use.from.equips.get(EquipSlot.Weapon)?.objectName === 'Crossbow') return false;
              const key = `${room.turnCount}:${use.from.name}`;
              slashesPerTurn.set(key, (slashesPerTurn.get(key) ?? 0) + 1);
            }
          }
          if (ev === Event.PhaseEnd) {
            const player = room.currentPlayer;
            if (player && player.phase === Phase.Discard && player.hand.length > Math.max(player.hp, 0)) {
              overLimit.push(player.name);
            }
          }
          return false;
        },
      }),
    );

    await room.runRounds(2);

    // 每人每回合摸 2 张，6 个回合共 6 次摸牌通知
    const drawn = presenter.log.filter((l) => l.startsWith('cardsDrawn'));
    expect(drawn).toHaveLength(6);
    expect(drawn.every((line) => line.split('|')[3] === '2')).toBe(true);
    expect(room.turnCount).toBe(6);
    // 出牌阶段真的被问过（AI 有牌可出就出）
    expect(presenter.log.some((l) => l.startsWith('useCardAsked'))).toBe(true);
    // 先确认这个回合里真的有人出过【杀】——否则下面的循环是在空集上打转，
    // 「最多一张」永远成立，用例静默退化成什么也没测
    expect(slashesPerTurn.size).toBeGreaterThan(0);
    for (const [, count] of slashesPerTurn) expect(count).toBeLessThanOrEqual(1);
    expect(overLimit).toEqual([]);
  });

  it('手牌超过体力值时进入弃牌阶段并压到体力值', async () => {
    const { room } = makeRoom(5, ['甲'], 40);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');

    // 出牌阶段一律放弃：这条用例测的是**弃牌阶段**把手牌压到体力值，不是出牌。
    // phase11 起单人局里也有能出的牌（无中生有能指定自己；装备要等 phase14 才注册牌型），不托管的话
    // 摸到的张数会变，期望值就跟着漂。
    player.agent = ({
      askForCard: async () => null,
      askForUseCard: async () => null,
      askForChoice: async (_p, req) => req.choices[0] ?? '',
      askForPlayerChosen: async () => null,
      askForSkillInvoke: async () => false,
      askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
      askForCardChosen: async () => null,
    } satisfies Agent);

    await room.drawCards(player, 7);
    await room.runTurn(player);

    // 摸牌阶段再摸 2 张 → 9 张，弃到体力值 4
    expect(player.hand).toHaveLength(4);
    expect(room.discardPile).toHaveLength(5);
  });

  it('牌堆摸空后把弃牌堆洗回来继续摸', async () => {
    const { room } = makeRoom(7, ['甲'], 3);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');

    const drawn = await room.drawCards(player, 3);
    expect(drawn).toHaveLength(3);
    expect(room.reshuffleCount).toBe(0);

    await room.discardCards(player, drawn.slice(0, 1));
    const more = await room.drawCards(player, 2);

    expect(more).toHaveLength(1);
    expect(room.reshuffleCount).toBe(1);
  });

  it('两堆都空时不抛错，只是摸不到牌', async () => {
    const { room } = makeRoom(7, ['甲'], 1);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');

    await room.drawCards(player, 1);
    expect(await room.drawCards(player, 3)).toHaveLength(0);
  });

  it('start() 一直跑到规则把 finished 置位', async () => {
    const { room } = makeRoom(3, ['甲', '乙'], 10);
    let turns = 0;
    room.addRule(
      defineSkill({
        name: 'test-end',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          turns += 1;
          if (turns >= 4) room.finished = true;
          return false;
        },
      }),
    );

    await room.start();
    expect(turns).toBe(4);
    expect(room.turnCount).toBe(4);
  });

  it('自对弈里真的走到了判定链（延时锦囊会上桌、会结算）', async () => {
    const { room } = makeRoom(5, ['甲', '乙', '丙'], 40);
    let judged = 0;
    room.addRule(
      defineSkill({
        name: 'count-judge',
        events: [Event.FinishJudge],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          judged += 1;
          return false;
        },
      }),
    );

    await room.runRounds(2);

    // 牌堆里有乐不思蜀与闪电，AI 会把它们用出来并走进判定阶段
    expect(judged).toBeGreaterThan(0);
  });

  it('全死光时 start() 正常返回，而不是抛「回合数超过上限」', async () => {
    const { room } = makeRoom(3, ['甲', '乙', '丙'], 30);
    for (const player of room.players) await room.killPlayer(player);

    // 判别点是「正常返回」：删掉 start() 里那句「没人活着就 return」的话，它会进
    // `while (!finished)` 空转，表现为超时而不是断言失败——所以这里不加别的断言
    await expect(room.start()).resolves.toBeUndefined();
  });

  it('局面不收敛时必须抛错，而不是静默跑飞', async () => {
    const { room } = makeRoom(3, ['甲'], 10, { turnLimit: 5 });
    await expect(room.start()).rejects.toThrow('回合数超过上限');
  });
});

describe('询问层的信任边界', () => {
  it('同一玩家的并发询问必须报错', async () => {
    const { room } = makeRoom(1, ['甲'], 4);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');

    const req: CardRequest = {
      pattern: 'jink',
      prompt: 'jink',
      candidates: [],
      method: 'response',
    };
    const first = room.askForCard(player, req);
    await expect(room.askForCard(player, req)).rejects.toThrow('不能并发询问');
    await first;
  });

  it('Agent 返回不在候选里的牌必须报错', async () => {
    const { room } = makeRoom(1, ['甲'], 2);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');

    const foreign = room.createCard('foreign', Suit.Spade, 1, CardType.Basic);
    const badAgent: Agent = {
      askForCard: async () => foreign,
      askForUseCard: async () => null,
      askForChoice: async () => '',
      askForPlayerChosen: async () => null,
      askForSkillInvoke: async () => false,
      askForCardChosen: async () => null,
      askForDiscard: async () => [],
    };
    player.agent = badAgent;

    await expect(
      room.askForCard(player, {
        pattern: 'jink',
        prompt: 'jink',
        candidates: [],
        method: 'response',
      }),
    ).rejects.toThrow('不在候选里');
  });

  it('Agent 弃牌张数不对必须报错', async () => {
    const { room } = makeRoom(1, ['甲'], 4);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');
    await room.drawCards(player, 3);

    const illegalAgent: Agent = {
      askForCard: async () => null,
      askForUseCard: async () => null,
      askForChoice: async () => '',
      askForPlayerChosen: async () => null,
      askForSkillInvoke: async () => false,
      askForCardChosen: async () => null,
      askForDiscard: async () => [...player.hand].slice(0, 1),
    };
    player.agent = illegalAgent;

    await expect(
      room.askForDiscard(player, { count: 2, candidates: [...player.hand] }),
    ).rejects.toThrow('弃置张数错误');
  });
});
