import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  Notify,
  Place,
  Player,
  Room,
  Suit,
  startSession,
} from '../src/engine';
import type { Agent, Card, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';
import { askText, narrowRequest } from './support/legacy-prompt-adapter';

/**
 * 延时锦囊的「最初使用者」归属（r3）：判定阶段重放 cardEffect 时的 from 是当前判定区持有者，
 * 但无懈询问 context 与 Nullified.against.from、日志与人类提示必须始终写最初使用者。
 * 闪电从 A 判定区传到 B 判定区后，origin 仍是 A。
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
      logs.push(...logEntries(type, payload, { human: null as unknown as Player }));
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

const dummyDeck = (room: Room, n = 16): Card[] =>
  Array.from({ length: n }, (_, i) => room.createCard('slash', Suit.Heart, ((i + 1) % 13) + 1, CardType.Basic));

const of = (notes: readonly Note[], type: Notify) =>
  notes.filter((note) => note.type === type).map((note) => note.payload as Record<string, unknown>);

describe('延时锦囊无懈归属：最初使用者而非当前判定者', () => {
  it('乐不思蜀：A 对 B 使用，B 判定时 B 用无懈——context/Nullified/日志/人类提示都归 A', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const a = room.addPlayer(new Player(0, 0, '电脑1', 4, silent));
    const allow = { on: true };
    const bAgent: Agent = {
      ...silent,
      askForCard: async (_player, req) =>
        allow.on && req.pattern === 'nullification' ? (req.candidates[0] ?? null) : null,
    };
    const b = room.addPlayer(new Player(1, 1, '你', 4, bAgent));
    room.setDrawPile(dummyDeck(room));
    const nullification = give(room, b, 'nullification', Suit.Spade, 11, CardType.Trick);
    const indulgence = give(room, a, 'indulgence', Suit.Spade, 6, CardType.Trick);
    await room.useCard({ from: a, card: indulgence, to: [b], reason: 'play' });

    await room.runTurn(b); // B 的判定阶段结算判定区里的【乐不思蜀】

    const nullified = of(notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect(nullified[0]?.by).toBe(b);
    const against = nullified[0]?.against as { from?: Player; to?: Player; card?: Card };
    expect(against.from).toBe(a); // 最初使用者，不是当前判定者 B
    expect(against.to).toBe(b);
    expect(against.card?.id).toBe(indulgence.id);

    // 无懈询问的 context 来自最初使用者：人类（B）看到的是「电脑1 对 你 使用了【乐不思蜀】」
    const asked = of(notes, Notify.CardAsked).find((payload) => {
      const req = payload.req as { pattern?: string } | undefined;
      return payload.player === b && req?.pattern === 'nullification';
    });
    expect(asked).toBeDefined();
    const request = narrowRequest(Notify.CardAsked, asked);
    expect(request?.kind).toBe('card');
    const banner = askText(request!, b);
    expect(banner.text).toBe('电脑1 对 你 使用了【乐不思蜀】♠6：是否使用【无懈可击】？');
    expect(banner.text.startsWith('你 使用了【乐不思蜀】')).toBe(false);

    const all = formatLog(logs);
    expect(all).toContain('你 使用【无懈可击】♠J，抵消了 电脑1 使用的【乐不思蜀】♠6 对 你 的效果');
    expect(all).not.toContain('你 使用的【乐不思蜀】');
    expect(all.split(String.fromCharCode(10)).some((line) => line.startsWith('你 使用了【乐不思蜀】'))).toBe(false);
    // 无懈确实打出并进了弃牌堆；乐不思蜀被抵消后进弃牌堆
    expect(b.hand.some((card) => card.id === nullification.id)).toBe(false);
    expect(room.discardPile.some((card) => card.id === nullification.id)).toBe(true);
    expect(room.discardPile.some((card) => card.id === indulgence.id)).toBe(true);
  });

  it('闪电：A 的闪电未命中传到 B 判定区；B 判定时由他人 C 无懈——仍归最初使用者 A，目标 B', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const a = room.addPlayer(new Player(0, 0, 'A', 4, silent));
    const b = room.addPlayer(new Player(1, 1, 'B', 4, silent));
    const c = room.addPlayer(new Player(2, 2, 'C', 4, silent));
    // 判定阶段先抽顶牌：A 判定为红桃（不是黑桃 2~9）→ 闪电未命中传给 B；B 判定牌任意
    room.setDrawPile(dummyDeck(room, 20));
    const lightning = give(room, a, 'lightning', Suit.Spade, 1, CardType.Trick);
    await room.useCard({ from: a, card: lightning, to: [], reason: 'play' });

    await room.runTurn(a); // A 判定未命中 → 闪电从 A 判定区传给 B；B 此时还没有无懈
    expect(b.judgeZone.some((card) => card.id === lightning.id)).toBe(true);
    expect(a.judgeZone).toHaveLength(0);
    give(room, c, 'nullification', Suit.Club, 2, CardType.Trick);
    c.agent = {
      ...silent,
      askForCard: async (_player, req) =>
        req.pattern === 'nullification' ? (req.candidates[0] ?? null) : null,
    };

    await room.runTurn(b); // B 判定时 C 打出无懈

    const nullified = of(notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect(nullified[0]?.by).toBe(c);
    const against = nullified[0]?.against as { from?: Player; to?: Player; card?: Card };
    expect(against.from).toBe(a); // 闪电已传到 B 判定区，origin 仍是最初使用者 A
    expect(against.to).toBe(b);
    expect(against.card?.id).toBe(lightning.id);
    // 询问 context 也归 A：C 被问到时提示「A 对 B 使用了【闪电】♠A」
    const asked = of(notes, Notify.CardAsked).find((payload) => {
      const req = payload.req as { pattern?: string } | undefined;
      return payload.player === c && req?.pattern === 'nullification';
    });
    expect(asked).toBeDefined();
    const reqCtx = (asked?.req as { context?: { from?: Player; target?: Player } }).context;
    expect(reqCtx?.from).toBe(a);
    expect(reqCtx?.target).toBe(b);
    const all = formatLog(logs);
    expect(all).toContain('C 使用【无懈可击】♣2，抵消了 A 使用的【闪电】♠A 对 B 的效果');
    expect(all).not.toContain('B 使用的【闪电】');
  });

  it('闪电传到 B 后由 B 本人无懈：提示是「A 对 你 使用了【闪电】♠A」，日志归 A', async () => {
    const { notes, logs, presenter } = capture();
    const room = new Room({ seed: 1, presenter });
    const a = room.addPlayer(new Player(0, 0, '电脑1', 4, silent));
    const allow = { on: false };
    const bAgent: Agent = {
      ...silent,
      askForCard: async (_player, req) =>
        allow.on && req.pattern === 'nullification' ? (req.candidates[0] ?? null) : null,
    };
    const b = room.addPlayer(new Player(1, 1, '你', 4, bAgent));
    room.setDrawPile(dummyDeck(room, 20));
    const lightning = give(room, a, 'lightning', Suit.Spade, 1, CardType.Trick);
    give(room, b, 'nullification', Suit.Spade, 11, CardType.Trick);
    await room.useCard({ from: a, card: lightning, to: [], reason: 'play' });

    allow.on = false;
    await room.runTurn(a); // A 判定时 B 手里有无懈但选择不出（allow=false）；闪电传给 B
    expect(b.judgeZone.some((card) => card.id === lightning.id)).toBe(true);
    allow.on = true;
    await room.runTurn(b); // B 判定时自己打出无懈

    const nullified = of(notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect((nullified[0]?.against as { from?: Player }).from).toBe(a);
    // A 的回合闪电判定时 B 也被问过一次（当时 allow=false 放弃）；取 B 自己回合判定时的那次询问
    const asks = of(notes, Notify.CardAsked).filter((payload) => {
      const req = payload.req as { pattern?: string; context?: { target?: Player } } | undefined;
      return payload.player === b && req?.pattern === 'nullification' && req.context?.target === b;
    });
    expect(asks.length).toBeGreaterThan(0);
    const request = narrowRequest(Notify.CardAsked, asks[asks.length - 1]);
    expect(askText(request!, b).text).toBe('电脑1 对 你 使用了【闪电】♠A：是否使用【无懈可击】？');
    const all = formatLog(logs);
    expect(all).toContain('你 使用【无懈可击】♠J，抵消了 电脑1 使用的【闪电】♠A 对 你 的效果');
    expect(all).not.toContain('你 使用的【闪电】');
  });

  it('AI 自动对局（200 个种子）：被无懈的闪电/乐不思蜀归属 0 错', async () => {
    let checked = 0;
    const wrong: string[] = [];
    for (let seed = 0; seed < 200; seed += 1) {
      const logs: LogEntry[] = [];
      const presenter: Presenter = {
        onNotify(type, payload) {
          logs.push(...logEntries(type, payload, {}));
        },
      };
      const room = new Room({ seed, presenter, turnLimit: 500 });
      const players = [0, 1].map((seat) =>
        room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())),
      );
      // 与正式开局一致：洗牌、随机主公、选将、起手、开打
      await startSession(room, players);

      // 从实际使用日志追踪每张延时锦囊的最初使用者（牌名+花色点数标签在本局同牌名实例可能重复，
      // 用「最近一次使用」匹配它在后续被无懈时的归属——以实际对局里的使用行为为准）
      const origin = new Map<string, string>();
      for (const entry of logs) {
        const used = entry.text.match(/^(.+?) (?:对 .+? )?使用了(【(?:闪电|乐不思蜀)】[♠♣♥♦][0-9AJQK]+)/);
        if (used) origin.set(used[2] ?? '', (used[1] ?? '').replace(/^\S+ 的/, ''));
        const nullified = entry.text.match(
          /^(\S+) 使用【无懈可击】.+抵消了 (.+?) 使用的(【(?:闪电|乐不思蜀)】[♠♣♥♦][0-9AJQK]+) 对 (.+?) 的效果$/,
        );
        if (nullified) {
          checked += 1;
          const claimed = nullified[2];
          const actual = origin.get(nullified[3] ?? '');
          if (actual === undefined || actual !== claimed) {
            wrong.push(`seed ${seed}: 实际 [${actual}] 却写 [${claimed}] :: ${entry.text}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  }, 120_000);
});
