import { describe, expect, it } from 'vitest';
import { Notify } from '../../src/engine';
import type { Card, Player } from '../../src/engine';
import type { GameEvent, ViewerState } from '../../src/protocol';
import { OutboxPresenter } from '../../src/server/outbox';
import { buildOutcome, normalizeGameEvent } from '../../src/server/projection/events';
import { describeJudge } from '../../src/shared/judge';
import { ConnectionChannel } from '../../src/server/session/channel';
import type { OutboundPort } from '../../src/server/session/channel';
import { DirectRemoteHarness } from './support/direct-remote';

const RAW = 'RAW_SECRET_MARKER';

function sample(): {
  h: DirectRemoteHarness;
  p0: Player;
  p1: Player;
  slash: Card;
  jink: Card;
  peach: Card;
  virtual: Card;
  state: ViewerState;
} {
  const h = new DirectRemoteHarness({ seats: 2 });
  const [p0, p1] = h.players;
  p0!.generalId = 'caocao';
  p0!.kingdom = 'wei';
  p0!.role = 'lord';
  p1!.generalId = 'liubei';
  p1!.kingdom = 'shu';
  p1!.role = 'rebel';
  const slash = h.card('slash', 'basic', 7, 'spade');
  const jink = h.card('jink', 'basic', 2, 'heart');
  const peach = h.card('peach', 'basic', 3, 'heart');
  (slash as unknown as Record<string, unknown>).ignoreDistance = true;
  (slash as unknown as Record<string, unknown>).nonCancelable = true;
  const subA = h.card('club_card', 'basic', 9, 'club');
  const subB = h.card('diamond_card', 'basic', 4, 'diamond');
  const virtual = h.room.createVirtualCard('slash', 'basic', [subA, subB]);
  virtual.viewAsSkill = 'wusheng';
  (virtual as unknown as Record<string, unknown>).nonCancelable = true;
  p0!.hand.push(slash, jink);
  const state: ViewerState = {
    turnSeat: null,
    players: [
      {
        seat: 0, name: '你', controller: 'human', generalId: 'caocao', kingdom: 'wei', hp: 4, maxHp: 4,
        alive: true, dying: false, faceDown: false, chained: false, phase: 'notActive', handCount: 2,
        equips: [], judgeZone: [], buqu: [], role: 'lord', isLord: true,
      },
      {
        seat: 1, name: '电脑1', controller: 'ai', generalId: 'liubei', kingdom: 'shu', hp: 4, maxHp: 4,
        alive: true, dying: false, faceDown: false, chained: false, phase: 'notActive', handCount: 0,
        equips: [], judgeZone: [], buqu: [], role: null, isLord: false,
      },
    ],
    hand: [],
  };
  return { h, p0: p0!, p1: p1!, slash, jink, peach, virtual, state };
}

/** protocol-v2 §3 固定归一路由：覆盖 Notify 的全部 47 个值；state-changed 另由 MOTIONS 逐类断言 motion。 */
const ROUTES: Readonly<Record<string, GameEvent['kind'] | null>> = {
  gameStart: 'game-started',
  gameOver: null,
  turnStart: 'turn-started',
  turnEnd: 'turn-ended',
  phaseChanged: 'phase-changed',
  phaseSkipped: 'phase-changed',
  cardsDrawn: 'state-changed',
  cardUsed: 'card-used',
  cardAsked: null,
  cardChosenAsked: null,
  useCardAsked: null,
  cardResponded: 'card-responded',
  cardDeclined: 'state-changed',
  useCardDeclined: 'state-changed',
  discardAsked: null,
  selectCardsAsked: null,
  choiceAsked: null,
  choiceMade: 'state-changed',
  playerChosenAsked: null,
  playersChosenAsked: null,
  skillInvokeAsked: null,
  skillUsed: 'skill-used',
  skillDeclined: 'state-changed',
  cardsDiscarded: 'state-changed',
  damageTaken: 'damage',
  damagePrevented: 'damage-prevented',
  hpRecovered: 'hp-recovered',
  hpLost: 'hp-lost',
  dyingEntered: 'dying-entered',
  dyingResolved: 'dying-resolved',
  judgeFinished: 'judge-finished',
  nullified: 'state-changed',
  pindian: 'pindian',
  cardsObtained: 'state-changed',
  cardsRevealed: 'cards-revealed',
  poolLeftover: 'state-changed',
  amazingGracePicked: 'grace-picked',
  amazingGraceFinished: 'grace-finished',
  equipChanged: 'state-changed',
  delayedTrickPlaced: 'state-changed',
  delayedTrickMoved: 'state-changed',
  delayedTrickCleared: 'state-changed',
  aiThinking: null,
  turnedOver: 'turned-over',
  chained: 'chained',
  guanxingAsked: null,
  died: 'died',
};

/** 13 类归入 state-changed 的通知对应 motion（CardsObtained 的 amazing_grace 另行断言）。 */
const MOTIONS: Readonly<Record<string, string>> = {
  cardsDrawn: 'cards-drawn',
  cardsDiscarded: 'cards-discarded',
  cardsObtained: 'cards-obtained',
  poolLeftover: 'grace-distribution',
  equipChanged: 'equip-changed',
  delayedTrickPlaced: 'delayed-trick-placed',
  delayedTrickMoved: 'delayed-trick-moved',
  delayedTrickCleared: 'delayed-trick-cleared',
  nullified: 'nullified',
  choiceMade: 'choice-made',
  cardDeclined: 'card-declined',
  useCardDeclined: 'use-card-declined',
  skillDeclined: 'skill-declined',
};

function payloadFor(type: Notify, s: ReturnType<typeof sample>): Record<string, unknown> {
  const raw = { rawSecret: RAW, detail: { secret: RAW }, data: { secret: RAW } };
  const { p0, p1, slash, jink, peach, virtual } = s;
  switch (type) {
    case Notify.CardUsed:
      return { player: p0, card: virtual, targets: [p1], subcards: [slash, jink], reason: 'forced', forcedBy: p0, ...raw };
    case Notify.CardResponded:
      return { player: p1, card: slash, from: p0, against: virtual, providedBy: p0, skill: 'Spear', providedVia: 'x', subcards: [jink], ...raw };
    case Notify.CardsRevealed:
      return { cards: [slash, jink], by: p0, from: p1, player: p1, reason: 'fanjian', ...raw };
    case Notify.AmazingGracePicked:
      return { player: p1, card: slash, ...raw };
    case Notify.CardsDrawn:
      return { player: p1, cards: [peach, jink], ...raw };
    case Notify.CardsObtained:
      return { player: p1, cards: [peach], from: p0, place: 'hand', reason: 'give', skill: 'rende', ...raw };
    case Notify.CardsDiscarded:
      return { player: p0, cards: [slash], places: ['hand'], reason: 'discard', by: p1, ...raw };
    case Notify.CardDeclined:
      return { player: p1, pattern: 'jink', prompt: 'slash', from: p0, against: virtual, ...raw };
    case Notify.UseCardDeclined:
      return { player: p1, purpose: 'collateral', subject: p0, ...raw };
    case Notify.ChoiceMade:
      return { player: p0, skill: 'yinghun', choice: 'd1tx', x: 2, ...raw };
    case Notify.SkillDeclined:
      return { player: p0, skill: 'jianxiong', ...raw };
    case Notify.Nullified:
      return { by: p1, card: slash, against: { from: p0, to: p1, card: virtual }, subcards: [jink], ...raw };
    case Notify.EquipChanged:
      return { player: p0, card: jink, replaced: slash, ...raw };
    case Notify.DelayedTrickPlaced:
      return { card: peach, from: p0, to: p1, ...raw };
    case Notify.DelayedTrickMoved:
      return { card: peach, from: p0, to: p1, reason: 'qiaobian', ...raw };
    case Notify.DelayedTrickCleared:
      return { card: peach, player: p1, reason: 'nullified', ...raw };
    case Notify.PoolLeftover:
      return { cards: [peach], by: p0, ...raw };
    case Notify.TurnStart:
      return { player: p1, turn: 3, ...raw };
    case Notify.TurnEnd:
      return { player: p1, turn: 3, extra: true, ...raw };
    case Notify.TurnedOver:
      return { player: p1, faceDown: true, reason: 'jushou', ...raw };
    case Notify.Chained:
      return { player: p1, chained: true, reason: 'iron_chain', from: p0, card: slash, ...raw };
    case Notify.PhaseChanged:
      return { player: p0, phase: 'play', ...raw };
    case Notify.PhaseSkipped:
      return { player: p0, phase: 'play', ...raw };
    case Notify.DamageTaken:
      return { to: p1, amount: 2, nature: 'fire', hpBefore: 4, hpAfter: 2, from: p0, card: virtual, chain: false, ...raw };
    case Notify.DamagePrevented:
      return { to: p1, amount: 1, nature: 'normal', from: p0, card: slash, skill: 'bazhen', hpAfter: 4, ...raw };
    case Notify.HpRecovered:
      return { player: p1, amount: 2, requested: 2, hpBefore: 2, hpAfter: 4, source: 'peach', ...raw };
    case Notify.HpLost:
      return { player: p1, amount: 1, hpBefore: 4, hpAfter: 3, ...raw };
    case Notify.DyingEntered:
      return { who: p1, hp: 0, needed: 1, ...raw };
    case Notify.DyingResolved:
      return { who: p1, hp: 1, ...raw };
    case Notify.JudgeFinished:
      return { who: p0, card: slash, good: true, reason: 'leiji', pattern: '.|spade', effectiveSuit: 'heart', ...raw };
    case Notify.Died:
      return { player: p1, role: 'rebel', thrownCards: [peach], killer: p0, damage: { damage: 2 }, ...raw };
    case Notify.SkillUsed:
      return { ...raw, player: p0, skill: 'zhiheng', detail: { count: 3, cards: [slash], secret: RAW } };
    case Notify.Pindian:
      return { skill: 'tianyi', from: p0, to: p1, fromCard: slash, toCard: jink, success: true, ...raw };
    case Notify.GameStart:
      return { players: [p0, p1], seed: 42, first: p0, lordSeat: 0, ...raw };
    case Notify.GameOver:
      return { winners: [p1], turn: 5, ...raw };
    default:
      return { player: p0, ...raw };
  }
}

describe('normalizeGameEvent：47 个 Notify 固定归一路由 + 不发 raw 负载', () => {
  it('Notify 枚举全部 47 个值都有路由期望，且逐类输出唯一归一事件（或 null）', () => {
    const allValues = Object.values(Notify);
    expect(allValues).toHaveLength(47);
    expect(Object.keys(ROUTES).sort()).toEqual([...allValues].sort());
    const s = sample();
    const resolve = (id: number) => s.h.room.getCard(id);
    expect(Object.keys(MOTIONS).sort()).toEqual(allValues.filter((each) => ROUTES[each] === 'state-changed').sort());
    for (const type of allValues) {
      const expected = ROUTES[type]!;
      const payload = payloadFor(type, s);
      const event = normalizeGameEvent(type, payload, s.state, resolve);
      if (expected === null) {
        expect(event, type).toBeNull();
        continue;
      }
      expect(event, type).not.toBeNull();
      expect(event!.kind, type).toBe(expected);
      if (expected === 'state-changed') {
        expect((event as { motion?: string }).motion, `${type} motion`).toBe(MOTIONS[type]);
      }
      expect((event as { state: ViewerState }).state, type).toBe(s.state);
      // 任何归一事件都不得夹带原始负载字段/标记/内部键
      const json = JSON.stringify(event);
      expect(json, `${type} raw leak`).not.toContain(RAW);
      expect(json, `${type} raw field`).not.toContain('rawSecret');
      expect(json).not.toContain('ignoreDistance');
      expect(json).not.toContain('nonCancelable');
      expect(json).not.toContain('"detail"');
    }
  });

  it('具体字段归一：turn/phase/cards/伤害/体力/判定/死亡/翻面/横置/技能/拼点', () => {
    const s = sample();
    const { p0, p1, slash, jink, virtual } = s;
    const resolve = (id: number) => s.h.room.getCard(id);
    const project = (type: Notify, extra: Record<string, unknown> = {}): GameEvent =>
      normalizeGameEvent(type, { ...payloadFor(type, s), ...extra }, s.state, resolve)!;

    expect(project(Notify.TurnStart)).toMatchObject({ kind: 'turn-started', seat: 1, extra: false, turn: 3 });
    expect(project(Notify.TurnStart, { extra: true })).toMatchObject({ kind: 'turn-started', seat: 1, extra: true });
    expect(project(Notify.TurnEnd)).toMatchObject({ kind: 'turn-ended', seat: 1, extra: true });
    expect(project(Notify.PhaseChanged)).toMatchObject({ kind: 'phase-changed', seat: 0, phase: 'play', skipped: false });
    expect(project(Notify.PhaseSkipped)).toMatchObject({ kind: 'phase-changed', seat: 0, phase: 'play', skipped: true });

    const used = project(Notify.CardUsed) as Extract<GameEvent, { kind: 'card-used' }>;
    expect(used).toMatchObject({ kind: 'card-used', seat: 0, targetSeats: [1] });
    expect(used.card.id).toBeLessThan(0);
    expect(used.card.subcards).toHaveLength(2);
    expect(used.card.viewAsSkill).toBe('wusheng');
    expect(Object.keys(used.card).sort()).toEqual(['id', 'number', 'objectName', 'subcardViews', 'subcards', 'suit', 'type', 'viewAsSkill']);
    // v2：虚拟牌公开子牌的五键牌面由权威 Room 实体投影（与 subcards 同长同序、不含嵌套/引擎键）
    expect(used.card.subcardViews).toEqual([
      { id: virtual.subcards![0], objectName: 'club_card', suit: 'club', number: 9, type: 'basic' },
      { id: virtual.subcards![1], objectName: 'diamond_card', suit: 'diamond', number: 4, type: 'basic' },
    ]);
    for (const face of used.card.subcardViews!) expect(Object.keys(face).sort()).toEqual(['id', 'number', 'objectName', 'suit', 'type']);
    expect(project(Notify.CardResponded)).toMatchObject({ kind: 'card-responded', seat: 1, fromSeat: 0 });
    expect((project(Notify.CardResponded) as Extract<GameEvent, { kind: 'card-responded' }>).card).toEqual({
      id: slash.id, objectName: 'slash', suit: 'spade', number: 7, type: 'basic',
    });

    const revealed = project(Notify.CardsRevealed) as Extract<GameEvent, { kind: 'cards-revealed' }>;
    expect(revealed).toMatchObject({ kind: 'cards-revealed', bySeat: 0, reason: 'fanjian' });
    expect(revealed.cards.map((c) => c.id)).toEqual([slash.id, jink.id]);
    expect(project(Notify.AmazingGracePicked)).toMatchObject({ kind: 'grace-picked', seat: 1, card: { id: slash.id, objectName: 'slash' } });
    expect(project(Notify.AmazingGraceFinished)).toMatchObject({ kind: 'grace-finished' });

    const damage = project(Notify.DamageTaken) as Extract<GameEvent, { kind: 'damage' }>;
    expect(damage).toMatchObject({ kind: 'damage', seat: 1, amount: 2, fromSeat: 0 });
    expect(damage.card).toMatchObject({ id: virtual.id, subcards: virtual.subcards, viewAsSkill: 'wusheng' });
    expect(JSON.stringify(damage)).not.toContain('fire');
    expect(JSON.stringify(damage)).not.toContain('hpBefore');
    expect(project(Notify.DamagePrevented)).toEqual({ kind: 'damage-prevented', seat: 1, state: s.state });
    expect(project(Notify.HpRecovered)).toEqual({ kind: 'hp-recovered', seat: 1, amount: 2, state: s.state });
    expect(project(Notify.HpLost)).toEqual({ kind: 'hp-lost', seat: 1, amount: 1, state: s.state });
    expect(project(Notify.DyingEntered)).toEqual({ kind: 'dying-entered', seat: 1, state: s.state });
    expect(project(Notify.DyingResolved)).toEqual({ kind: 'dying-resolved', seat: 1, state: s.state });
    expect(project(Notify.JudgeFinished)).toMatchObject({
      kind: 'judge-finished', seat: 0, good: true, reason: 'leiji', pattern: '.|spade', effectiveSuit: 'heart',
      card: { id: slash.id, objectName: 'slash' },
      verdict: '判定牌 【杀】♥7 → 黑桃，雷击命中',
    });
    // verdict 与日志判定行的 describeJudge 同源（逐字相等，不含「谁 判定：」前缀）
    expect((project(Notify.JudgeFinished) as { verdict: string }).verdict).toBe(
      describeJudge({ pattern: '.|spade', good: true, reason: 'leiji', card: slash, effectiveSuit: 'heart' }),
    );
    // v2 无无 motion 的 state-changed：判定牌缺失的畸形负载不再伪造事件（返回 null）
    const noJudgeCard = normalizeGameEvent(Notify.JudgeFinished, { who: p0, good: true }, s.state);
    expect(noJudgeCard).toBeNull();
    expect(project(Notify.Died)).toEqual({ kind: 'died', seat: 1, state: s.state });
    expect(project(Notify.TurnedOver)).toEqual({ kind: 'turned-over', seat: 1, faceDown: true, state: s.state });
    expect(project(Notify.Chained)).toEqual({ kind: 'chained', seat: 1, chained: true, reason: 'iron_chain', state: s.state });
    expect(project(Notify.SkillUsed)).toEqual({ kind: 'skill-used', seat: 0, skill: 'zhiheng', state: s.state });
    expect(project(Notify.Chained, { chained: false, reason: 'chain' })).toMatchObject({ chained: false, reason: 'chain' });
    expect(project(Notify.TurnedOver, { faceDown: false })).toMatchObject({ faceDown: false });

    const pindian = project(Notify.Pindian) as Extract<GameEvent, { kind: 'pindian' }>;
    expect(pindian).toMatchObject({ kind: 'pindian', skill: 'tianyi', initiatorSeat: 0, targetSeat: 1, winnerSeat: 0 });
    expect(pindian.initiatorCard).toMatchObject({ id: slash.id });
    expect(pindian.targetCard).toMatchObject({ id: jink.id });
    expect((project(Notify.Pindian, { success: false }) as Extract<GameEvent, { kind: 'pindian' }>).winnerSeat).toBe(1);

    for (const type of [Notify.CardsDrawn, Notify.CardsObtained, Notify.CardsDiscarded, Notify.PoolLeftover, Notify.EquipChanged, Notify.DelayedTrickPlaced, Notify.DelayedTrickMoved, Notify.DelayedTrickCleared, Notify.Nullified, Notify.CardDeclined, Notify.UseCardDeclined, Notify.ChoiceMade, Notify.SkillDeclined]) {
      expect(project(type)).toEqual({ kind: 'state-changed', motion: MOTIONS[type], state: s.state });
    }
    // 五谷批次：CardsObtained(skill==='amazing_grace') 与 PoolLeftover 归 grace-distribution，其余获得仍 cards-obtained
    expect(project(Notify.CardsObtained, { skill: 'amazing_grace' })).toEqual({ kind: 'state-changed', motion: 'grace-distribution', state: s.state });
    expect(project(Notify.PoolLeftover)).toEqual({ kind: 'state-changed', motion: 'grace-distribution', state: s.state });
    expect(project(Notify.CardsObtained, { skill: 'rende' })).toEqual({ kind: 'state-changed', motion: 'cards-obtained', state: s.state });
    expect(project(Notify.CardsObtained, { skill: 'amazing_grace_extra' })).toEqual({ kind: 'state-changed', motion: 'cards-obtained', state: s.state });
    // 未知/未登记通知不伪装成既有 motion：显式抛错（须先增枚举/升版）
    expect(() => normalizeGameEvent('futureNotify' as Notify, {}, s.state)).toThrow(/unhandled Notify/);

    const outcome = buildOutcome({ winners: [p1], turn: 5 }, s.h.room);
    expect(outcome).toEqual({
      winnerSeats: [1],
      revealedRoles: [{ seat: 0, role: 'lord' }, { seat: 1, role: 'rebel' }],
      turn: 5,
    });
    // 已阵亡胜方也按 winners 原样；终局全部角色揭晓
    expect(buildOutcome({ winners: [p0, p1] }, s.h.room).winnerSeats).toEqual([0, 1]);
    expect(buildOutcome({ winners: [] }, s.h.room)).toEqual({
      winnerSeats: [],
      revealedRoles: [{ seat: 0, role: 'lord' }, { seat: 1, role: 'rebel' }],
    });
    void p0;
  });
});

interface CapturedPort {
  port: OutboundPort;
  frames: Record<string, unknown>[];
  raw: string[];
  blocked: boolean;
  closed: { code: number; reason: string } | null;
}

function capturePort(): CapturedPort {
  const state: CapturedPort = {
    frames: [],
    raw: [],
    blocked: false,
    closed: null,
    port: {
      trySend: (text: string): boolean => {
        if (state.blocked) return false;
        state.raw.push(text);
        state.frames.push(JSON.parse(text) as Record<string, unknown>);
        return true;
      },
      close: (code: number, reason: string): void => {
        state.closed = { code, reason };
      },
    },
  };
  return state;
}

describe('OutboxPresenter：同步冻结、非阻塞、GameStart 门控、切面顺序', () => {
  it('onNotify 同步返回 void；GameStart 前丢弃 event/log；询问与 AiThinking 丢弃；event 后紧跟非空 log', () => {
    const s = sample();
    const capture = capturePort();
    const channel = new ConnectionChannel(capture.port);
    const outbox = new OutboxPresenter(channel);
    outbox.attach({ room: s.h.room, viewerSeat: 0, human: s.p0 });

    // GameStart 之前：事件/日志全部丢弃；选将 prompts 由 Remote 自己发，Outbox 不发
    expect(outbox.onNotify(Notify.ChoiceAsked, { player: s.p0, req: { skill: 'general-selection', choices: ['caocao'] } })).toBeUndefined();
    expect(outbox.onNotify(Notify.ChoiceMade, { player: s.p0, skill: 'general-selection', choice: 'caocao' })).toBeUndefined();
    expect(outbox.onNotify(Notify.CardsDrawn, { player: s.p0, cards: [s.jink] })).toBeUndefined();
    expect(capture.frames).toHaveLength(0);

    // GameStart：返回 undefined（同步 void，不是 Promise/await）
    const gameStartPayload = { players: [s.p0, s.p1], seed: 42, first: s.p0, lordSeat: 0, rawSecret: RAW };
    const returned = outbox.onNotify(Notify.GameStart, gameStartPayload);
    expect(returned).toBeUndefined();
    expect(capture.frames.map((f) => f.t)).toEqual(['event', 'log']);
    expect(capture.frames[0]).toMatchObject({ v: 2, t: 'event', seq: 1, event: { kind: 'game-started' } });
    expect(capture.frames[1]).toMatchObject({ v: 2, t: 'log', seq: 2 });
    expect((capture.frames[1]!.entries as unknown[]).length).toBeGreaterThan(0);
    const firstState = (capture.frames[0]!.event as { state: ViewerState }).state;
    expect(Object.keys(firstState).sort()).toEqual(['hand', 'players', 'turnSeat', 'viewerAttackRange']);
    expect(firstState.turnSeat).toBeNull();
    expect(firstState.viewerAttackRange).toBe(1); // 观察者攻击范围（无武器默认 1）
    expect((firstState.players[1] as { distanceFromViewer?: number }).distanceFromViewer).toBe(1); // 存活非本人
    expect('distanceFromViewer' in firstState.players[0]!).toBe(false); // 本人无自距离
    expect(firstState.hand.map((c) => c.id)).toEqual([s.slash.id, s.jink.id]);
    expect(firstState.players[1]!.role).toBeNull();
    expect(capture.raw.join('\n')).not.toContain(RAW);
    expect(capture.raw.join('')).not.toContain('"skills"'); // 不是 raw Player 对象
    expect(capture.raw.join('')).not.toContain('"room"');

    // 询问通知与 AiThinking：不占 seq、不出帧、不写日志
    const seqBefore = channel.lastAssignedSeq;
    expect(outbox.onNotify(Notify.CardAsked, { player: s.p0, req: { candidates: [s.slash] } })).toBeUndefined();
    expect(outbox.onNotify(Notify.PlayersChosenAsked, { player: s.p0, candidates: [s.p1], min: 1, max: 2, reason: 'tuxi' })).toBeUndefined();
    expect(outbox.onNotify(Notify.AiThinking, { player: s.p1 })).toBeUndefined();
    expect(channel.lastAssignedSeq).toBe(seqBefore);
    expect(capture.frames).toHaveLength(2);

    // TurnStart 更新 turnSeat；state 是当刻完整新快照
    outbox.onNotify(Notify.TurnStart, { player: s.p1, turn: 1 });
    expect(channel.lastAssignedSeq).toBe(seqBefore + 2); // event + log
    const turnEvent = capture.frames[2]!.event as Extract<GameEvent, { kind: 'turn-started' }>;
    expect(turnEvent).toMatchObject({ kind: 'turn-started', seat: 1, extra: false, turn: 1 });
    expect(turnEvent.state.turnSeat).toBe(1);

    // AI 摸牌：state 只含观察者手牌；AI 日志只写张数不含牌名
    const framesBeforeDraw = capture.frames.length;
    s.p1.hand.push(s.peach);
    outbox.onNotify(Notify.CardsDrawn, { player: s.p1, cards: [s.peach] });
    const drawEvent = capture.frames[framesBeforeDraw]!.event as Extract<GameEvent, { kind: 'state-changed' }>;
    expect(drawEvent.kind).toBe('state-changed');
    expect(drawEvent.motion).toBe('cards-drawn');
    expect(drawEvent.state.hand.map((c) => c.id)).toEqual([s.slash.id, s.jink.id]); // 观察者自己的 2 张
    expect(drawEvent.state.players[1]!.handCount).toBe(1);
    expect(JSON.stringify(drawEvent)).not.toContain('peach');
    const drawLog = capture.frames[framesBeforeDraw + 1] as { t: string; entries: { kind: string; text: string }[] };
    expect(drawLog.t).toBe('log');
    expect(drawLog.entries).toHaveLength(1);
    expect(drawLog.entries[0]!.kind).toBe('draw');
    expect(drawLog.entries[0]!.text).toBe('电脑1 摸了 1 张牌');

    // 人类摸牌：日志 kind private 可写牌名；state.hand 即时更新
    s.p0.hand.push(s.peach);
    outbox.onNotify(Notify.CardsDrawn, { player: s.p0, cards: [s.peach] });
    const humanEvent = capture.frames[framesBeforeDraw + 2]!.event as Extract<GameEvent, { kind: 'state-changed' }>;
    expect(humanEvent.state.hand.map((c) => c.id)).toEqual([s.slash.id, s.jink.id, s.peach.id]);
    const humanLog = capture.frames[framesBeforeDraw + 3] as { entries: { kind: string; text: string }[] };
    expect(humanLog.entries[0]!.kind).toBe('private');
    expect(humanLog.entries[0]!.text).toContain('桃');

    // TurnEnd 清空 turnSeat
    outbox.onNotify(Notify.TurnEnd, { player: s.p1, turn: 1 });
    // TurnEnd 产生 event + log；取 event 帧
    const turnEndFrame = capture.frames.slice(-2).find((f) => f.t === 'event')!;
    const turnEndEvent = turnEndFrame.event as Extract<GameEvent, { kind: 'turn-ended' }>;
    expect(turnEndEvent.kind).toBe('turn-ended');
    expect(turnEndEvent.seat).toBe(1);
    expect(turnEndEvent.state.turnSeat).toBeNull();

    // GameOver：gameOver + OutcomeView，再终局日志；不发普通 event；之后通知忽略
    const beforeOver = capture.frames.length;
    outbox.onNotify(Notify.GameOver, { winners: [s.p1], turn: 2, rawSecret: RAW });
    expect(capture.frames.slice(beforeOver).map((f) => f.t)).toEqual(['gameOver', 'log']);
    const over = capture.frames[beforeOver]!;
    expect(over.outcome).toEqual({
      winnerSeats: [1],
      revealedRoles: [{ seat: 0, role: 'lord' }, { seat: 1, role: 'rebel' }],
      turn: 2,
    });
    expect(JSON.stringify(over)).not.toContain(RAW);
    expect(capture.frames[beforeOver + 1]!.entries).toEqual([expect.objectContaining({ kind: 'result' })]);
    const countAfterOver = capture.frames.length;
    outbox.onNotify(Notify.CardsDrawn, { player: s.p0, cards: [s.jink] });
    expect(capture.frames.length).toBe(countAfterOver);
    expect(outbox.isFinished).toBe(true);

    // 帧带单调 seq，无重复
    const seqs = capture.frames.filter((f) => typeof f.seq === 'number').map((f) => Number(f.seq));
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, index) => index + 1));
  });

  it('已入队帧当刻冻结：之后修改 payload/Room 不改写已序列化输出；state 每帧新对象', () => {
    const s = sample();
    const capture = capturePort();
    const channel = new ConnectionChannel(capture.port);
    const outbox = new OutboxPresenter(channel);
    outbox.attach({ room: s.h.room, viewerSeat: 0, human: s.p0 });
    const payload = { players: [s.p0, s.p1], seed: 42, first: s.p0, lordSeat: 0 };
    outbox.onNotify(Notify.GameStart, payload);
    const rawBefore = capture.raw.slice();
    const parsedBefore = JSON.stringify(capture.frames);
    // 之后突变 payload、权威手牌、体力、角色、generalId
    payload.seed = 999;
    s.p0.hand.length = 0;
    s.p0.setHp(1);
    s.p0.generalId = 'sunquan';
    s.p1.role = 'renegade';
    expect(capture.raw).toEqual(rawBefore);
    expect(JSON.stringify(capture.frames)).toEqual(parsedBefore);
    const frozenState = (capture.frames[0]!.event as { state: ViewerState }).state;
    expect(frozenState.hand).toHaveLength(2);
    expect(frozenState.players[0]).toMatchObject({ hp: 4, generalId: 'caocao' });

    // 下一帧新建 state 对象：反映新的权威事实，不与旧 state 共用引用
    outbox.onNotify(Notify.CardsDrawn, { player: s.p1, cards: [] });
    const nextEvent = capture.frames[2]!.event as Extract<GameEvent, { kind: 'state-changed' }>;
    expect(nextEvent.state).not.toBe(frozenState);
    expect(nextEvent.state.hand).toEqual([]);
    expect(nextEvent.state.players[0]).toMatchObject({ hp: 1, generalId: 'sunquan' });
    expect(nextEvent.state.players[0]).not.toBe(frozenState.players[0]);
    expect(frozenState.hand).toHaveLength(2); // 旧帧 state 不被后续改写
  });

  it('传输层阻塞（trySend 返回 false）时 onNotify 仍同步立即返回 void，帧进入有界队列不 await 网络', () => {
    const s = sample();
    const capture = capturePort();
    capture.blocked = true;
    const channel = new ConnectionChannel(capture.port, { maxFrames: 16, maxBytes: 1024 * 1024 });
    const outbox = new OutboxPresenter(channel);
    outbox.attach({ room: s.h.room, viewerSeat: 0, human: s.p0 });
    const tick = (): void => {
      outbox.onNotify(Notify.GameStart, { players: [s.p0, s.p1], seed: 42, first: s.p0, lordSeat: 0 });
      outbox.onNotify(Notify.TurnStart, { player: s.p0, turn: 1 });
      outbox.onNotify(Notify.CardsDrawn, { player: s.p1, cards: [s.peach] });
    };
    expect(tick).not.toThrow();
    tick();
    expect(capture.frames).toHaveLength(0); // 传输层阻塞，未送达
    expect(channel.queuedFrames).toBeGreaterThan(0);
    expect(channel.queuedBytes).toBeGreaterThan(0);
    // 传输层恢复：channel.flush 按 FIFO 发出全部积压帧、顺序与 seq 保持
    capture.blocked = false;
    channel.flush();
    expect(channel.queuedFrames).toBe(0);
    expect(capture.frames.length).toBeGreaterThan(0);
    const seqs = capture.frames.map((f) => Number(f.seq));
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(capture.frames[0]!.t).toBe('event');
  });
});
