import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  EquipSlot,
  Notify,
  Place,
  Player,
  Role,
  Room,
  Suit,
  startSession,
  grantLordSkill,
  Phase,
} from '../src/engine';
import type { Agent, Card, ChoiceRequest, DiscardRequest, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';

/**
 * 引擎发射点 × 日志成品的集成用例（phase23）：不是手搓负载，而是让真实引擎跑出通知，
 * 再断言日志里有该有的事实。覆盖：借刀交武器、寒冰剑防止伤害、雌雄二选一与弃牌、
 * 黄天交牌、以及同种子 1v1 实际对局日志里各技能/牌去向可见。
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

const equip = (room: Room, player: Player, name: string, suit: Suit = Suit.Club, number = 1): Card => {
  const card = room.createCard(name, suit, number, CardType.Equip);
  player.equip(card, EquipSlot.Weapon);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

const text = (logs: readonly LogEntry[]) => formatLog(logs);

describe('引擎发射点 × 日志', () => {
  it('借刀杀人：杀手未出【杀】→ 交出武器，三行日志齐全', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const armed = room.addPlayer(new Player(0, 0, 'P0', 4, silent));
    const user = room.addPlayer(new Player(1, 1, 'P1', 4, silent));
    const weapon = equip(room, armed, 'Crossbow', Suit.Club, 1);
    const collateral = give(room, user, 'collateral', Suit.Diamond, 12, CardType.Trick);

    await room.useCard({ from: user, card: collateral, to: [armed, user], reason: 'play' });

    const declined = notes.find((note) => note.type === Notify.UseCardDeclined)?.payload as
      | { player: Player; purpose: string; subject: Player }
      | undefined;
    expect(declined?.player).toBe(armed);
    expect(declined?.purpose).toBe('collateral');
    expect(declined?.subject).toBe(user);
    const obtained = notes.find((note) => note.type === Notify.CardsObtained)?.payload as
      | { player: Player; cards: Card[]; from?: Player; place: string; skill?: string }
      | undefined;
    expect(obtained?.player).toBe(user);
    expect(obtained?.from).toBe(armed);
    expect(obtained?.place).toBe('equip');
    expect(obtained?.skill).toBe('collateral');
    expect(obtained?.cards[0]?.id).toBe(weapon.id);
    expect(user.hand.some((card) => card.id === weapon.id)).toBe(true);

    const lines = text(logs);
    expect(lines).toContain('P1 对 P0 使用了【借刀杀人】♦Q（借 P0 的刀，令其对 P1 使用【杀】）');
    expect(lines).toContain('P0 未对 P1 使用【杀】（借刀杀人）');
    expect(lines).toContain('因【借刀杀人】，P0 将武器【诸葛连弩】♣A 交给了 P1');
  });

  it('寒冰剑：防止伤害并弃置目标两张牌；技能、弃牌（带技能与起因）、伤害防止都进日志', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 5, presenter });
    const attacker = room.addPlayer(new Player(0, 0, 'P0', 4, new AiAgent()));
    const target = room.addPlayer(new Player(1, 1, 'P1', 4, new AiAgent()));
    equip(room, attacker, 'IceSword', Suit.Spade, 2);
    const slash = give(room, attacker, 'slash', Suit.Spade, 8);
    give(room, target, 'slash', Suit.Club, 9);
    give(room, target, 'peach', Suit.Heart, 4);

    await room.useCard({ from: attacker, card: slash, to: [target], reason: 'play' });

    expect(target.hp).toBe(4); // 伤害被防止
    expect(target.hand).toHaveLength(0); // 两张牌都被弃
    expect(notes.some((note) => note.type === Notify.DamageTaken)).toBe(false);
    const prevented = notes.find((note) => note.type === Notify.DamagePrevented)?.payload as
      | { to: Player; from?: Player; amount: number; card?: Card; nature: string; skill?: string }
      | undefined;
    expect(prevented?.skill).toBe('IceSword');
    expect(prevented?.to).toBe(target);
    expect(prevented?.from).toBe(attacker);
    expect(prevented?.amount).toBe(1);
    expect(prevented?.card?.id).toBe(slash.id);
    expect(prevented?.nature).toBe('normal');
    const discards = notes
      .filter((note) => note.type === Notify.CardsDiscarded)
      .map((note) => note.payload as { player: Player; by?: Player; skill?: string; places: string[] });
    expect(discards).toHaveLength(2);
    for (const each of discards) {
      expect(each.player).toBe(target);
      expect(each.by).toBe(attacker);
      expect(each.skill).toBe('IceSword');
      expect(each.places).toEqual(['hand']);
    }
    const lines = text(logs);
    expect(lines).toContain('P0 发动【寒冰剑】（目标：P1）：防止伤害，改为弃置其牌');
    expect(lines).toMatch(/P0 弃置了 P1 的 手牌【(杀|桃)】[♠♣♥♦]\d+（寒冰剑）/);
    expect(lines).toContain('P0 的【杀】♠8 对 P1 的 1 点普通伤害被防止（因【寒冰剑】）');
    expect(lines).not.toContain('受到 1 点普通伤害');
    expect(lines).not.toMatch(/\b(IceSword|DamagePrevented)\b/);
  });

  it('雌雄双股剑：技能发动、目标二选一的结果、令其弃牌都进日志', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 6, presenter });
    const attacker = room.addPlayer(new Player(0, 0, 'P0', 4, silent));
    const target = room.addPlayer(new Player(1, 1, 'P1', 4, silent));
    target.gender = 'female';
    equip(room, attacker, 'DoubleSword', Suit.Spade, 2);
    const slash = give(room, attacker, 'slash', Suit.Spade, 10);
    give(room, target, 'slash', Suit.Club, 9);
    target.agent = {
      ...silent,
      askForChoice: async (_player, req: ChoiceRequest) =>
        req.skill === 'DoubleSword' ? 'discard' : (req.choices[0] ?? ''),
      askForDiscard: async (_player, req: DiscardRequest) => req.candidates.slice(0, req.count),
    };

    await room.useCard({ from: attacker, card: slash, to: [target], reason: 'play' });

    expect(target.hand).toHaveLength(0);
    expect(target.hp).toBe(3); // 没有【闪】，照常受伤
    const choice = notes.find((note) => note.type === Notify.ChoiceMade)?.payload as
      | { player: Player; skill: string; choice: string }
      | undefined;
    expect(choice?.player).toBe(target);
    expect(choice?.skill).toBe('DoubleSword');
    expect(choice?.choice).toBe('discard');
    const lines = text(logs);
    expect(lines).toContain('P0 的【雌雄双股剑】发动（目标：P1）');
    expect(lines).toContain('P1 的选择：弃置自己一张手牌（雌雄双股剑）');
    expect(lines).toContain('P0 弃置了 P1 的 手牌【杀】♣9（雌雄双股剑）');
    expect(lines).toContain('P0 的【杀】♠10 → P1 受到 1 点普通伤害（体力 4 → 3）');
  });

  it('黄天：友方 AI 交牌时写出谁把哪张牌交给了谁（受益者是观察者本人时可见牌名）', async () => {
    const notes: Note[] = [];
    const presenter: Presenter = {
      onNotify(type, payload) {
        notes.push({ type, payload });
      },
    };
    const room = new Room({ seed: 2, presenter });
    const lord = room.addPlayer(new Player(0, 0, '张角', 4, new AiAgent()));
    const ally = room.addPlayer(new Player(1, 1, '忠臣', 4, new AiAgent()));
    lord.role = Role.Lord;
    ally.role = Role.Loyalist;
    lord.kingdom = 'qun';
    ally.kingdom = 'qun';
    grantLordSkill(lord, 'huangtian');
    const jink = give(room, ally, 'jink', Suit.Heart, 2);
    ally.phase = Phase.Play;

    // 批7：黄天改为出牌阶段任意时点的主动行动（不再挂 PhaseStart 自动询问）
    await room.invokeActiveSkill(ally, 'huangtian');

    expect(lord.hand.map((card) => card.id)).toContain(jink.id);
    const obtained = notes.find((note) => note.type === Notify.CardsObtained)?.payload as
      | { player: Player; cards: Card[]; from?: Player; skill?: string }
      | undefined;
    expect(obtained?.player).toBe(lord);
    expect(obtained?.from).toBe(ally);
    expect(obtained?.skill).toBe('huangtian');
    // 观察者是受益者（张角）：看得到牌名
    const asLord = formatLog(logEntries(Notify.CardsObtained, obtained, { human: lord }));
    expect(asLord).toBe('忠臣 发动【黄天】，将手牌【闪】♥2 交给了 张角');
    // G3-01：黄天是明牌公开移动——无关观察者同样看到牌名（第三方不再脱敏成「一张手牌」）
    const asOutsider = formatLog(logEntries(Notify.CardsObtained, obtained, {}));
    expect(asOutsider).toBe('忠臣 发动【黄天】，将手牌【闪】♥2 交给了 张角');
    expect(asOutsider).toContain('闪');
  });

  it('真实 1v1 对局日志覆盖阶段/摸牌/出牌/判定/伤害/濒死/阵亡与终局顺序', async () => {
    const logs: LogEntry[] = [];
    const presenter: Presenter = { onNotify: (type, payload) => void logs.push(...logEntries(type, payload, {})) };
    const room = new Room({ seed: 0, presenter, turnLimit: 500 });
    const players = [0, 1].map((seat) => room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
    await startSession(room, players);

    const lines = logs.map((entry) => entry.text);
    const has = (needle: string) => lines.some((line) => line.includes(needle));
    expect(has('—— 开局 · 种子 0 · 1v1 ——')).toBe(true);
    expect(has('进入判定阶段')).toBe(true);
    expect(has('进入摸牌阶段')).toBe(true);
    expect(has('进入出牌阶段')).toBe(true);
    expect(has('进入弃牌阶段')).toBe(true);
    expect(has('摸了 2 张牌')).toBe(true);
    expect(has('使用了【')).toBe(true);
    expect(has('判定 · ')).toBe(true);
    expect(has('受到 1 点普通伤害')).toBe(true);
    expect(has('进入濒死状态')).toBe(true);
    expect(has('阵亡 · 身份：')).toBe(true);
    expect(lines.at(-1)?.startsWith('—— 结束')).toBe(true);
    // 没有任何一行泄露了「牌堆顶/他人手牌」式的内部键
    const all = text(logs);
    expect(all).not.toMatch(/\b(slash|jink|peach|Crossbow|EightDiagram|huangtian)\b/);
    expect(all).not.toContain('undefined');
  });

  it('真实 1v1 对局（60 个种子）：每局最后一行都是结束、常见牌去向与技能行可见、无英文/拼音键', async () => {
    const lines: string[] = [];
    const lastLines: string[] = [];
    for (let seed = 0; seed < 60; seed += 1) {
      const gameLines: string[] = [];
      const presenter: Presenter = {
        onNotify: (type, payload) => {
          const entries = logEntries(type, payload, {});
          gameLines.push(...entries.map((entry) => entry.text));
        },
      };
      const room = new Room({ seed, presenter, turnLimit: 500 });
      const players = [0, 1].map((seat) => room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
      await startSession(room, players);
      expect(gameLines.at(-1)?.startsWith('—— 结束')).toBe(true);
      lastLines.push(gameLines.at(-1) ?? '');
      lines.push(...gameLines);
    }
    expect(lastLines).toHaveLength(60);
    expect(lastLines.every((line) => line.startsWith('—— 结束'))).toBe(true);

    const joined = lines.join(String.fromCharCode(10));
    // 真实对局里稳定出现的类别（装备技能视抽牌而定，只作人工抽查，不作硬断言）
    for (const needle of ['跳过出牌阶段', '装备了', '抵消了', '进入濒死状态', '阵亡 · 身份：', '摸牌阶段', '判定 · ']) {
      expect(joined, `60 局里应出现 ${needle}`).toContain(needle);
    }
    // 特别核对：真实对局里出现的技能/装备行都不含英文/拼音键
    const suspicious = lines.filter((line) =>
      /(Crossbow|RenwangShield|QinggangSword|DoubleSword|Halberd|Axe|KylinBow|IceSword|Blade|hujia|jijiang|jiuyuan|huangtian)/.test(line),
    );
    expect(suspicious).toEqual([]);
    // 抽样确认某些装备技能确实在真实对局里被记成中文行（不要求每个种子）
    for (const [key, label] of [
      ['Crossbow', '【诸葛连弩】生效'],
      ['RenwangShield', '【仁王盾】生效'],
      ['Axe', '【贯石斧】'],
      ['EightDiagram', '八卦阵'],
      ['KylinBow', '【麒麟弓】'],
      ['IceSword', '【寒冰剑】'],
      ['DoubleSword', '【雌雄双股剑】'],
      ['QinggangSword', '【青釭剑】'],
    ] as const) {
      void key;
      expect(joined, `60 局里应出现 ${label}`).toContain(label);
    }
  }, 120_000);
});
