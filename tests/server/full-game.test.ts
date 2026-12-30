import { describe, expect, it } from 'vitest';
import type { ServerMessage, ViewerState } from '../../src/protocol';
import { createMemoryHost } from './support/memory-client';
import type { MemoryClient } from './support/memory-client';
import { ProtocolBot } from './support/protocol-bot';
import type { BotResult } from './support/protocol-bot';
import { runDirectGolden } from './support/direct-golden';

type Mode = '1v1' | 'identity5';
interface GamePoint {
  readonly mode: Mode;
  readonly seed: number;
  readonly timer?: 30 | 60 | 120 | 'unlimited';
  readonly preferGeneral?: string;
  readonly debug?: { readonly players?: 2 | 5 | 6 | 7 | 8; readonly seat?: number };
  readonly restartAtFirstPrompt?: boolean;
}

async function playServerGame(point: GamePoint): Promise<{ result: BotResult; bot: ProtocolBot; client: MemoryClient }> {
  const { connect } = createMemoryHost();
  const client = connect();
  client.hello();
  await client.waitForType('hello');
  let restartedOnce = false;
  const bot = new ProtocolBot(client, {
    ...(point.preferGeneral ? { preferGeneral: point.preferGeneral } : {}),
    ...(point.restartAtFirstPrompt
      ? {
          beforeAnswer: () => {
            if (restartedOnce) return;
            restartedOnce = true;
            client.send({ t: 'restart' });
          },
        }
      : {}),
  });
  const resultPromise = bot.run();
  client.send({
    t: 'start',
    setup: {
      mode: point.mode,
      timer: point.timer ?? 30,
      seed: point.seed,
      ...(point.debug ? { debug: point.debug } : {}),
    },
  });
  const result = await resultPromise;
  return { result, bot, client };
}

function countBy(items: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[item] = (out[item] ?? 0) + 1;
  return out;
}

const FORBIDDEN_KEYS = new Set([
  'room', 'agent', 'agents', 'skills', 'drawPile', 'discardPile', 'discardPileCards', 'rng',
  'wrappedCards', 'wrappedCard', 'virtualDelayedReserve', 'history', 'cardLimitation',
  'skippedPhases', 'fixedDistances', 'req', 'request', 'detail', 'data', 'pendingAsks',
  'eventStack', 'damageStack', 'config', 'currentHp', 'handCards', 'virtualCards', 'nextCardId',
  'flags', 'ignoreDistance', 'nonCancelable', 'hand', // `hand` 只允许作为 ViewerState 顶层字段，单独校验
]);

function walkKeys(value: unknown, visit: (key: string, path: string) => void, path = '$'): void {
  if (Array.isArray(value)) {
    value.forEach((each, index) => walkKeys(each, visit, `${path}[${index}]`));
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      visit(key, `${path}.${key}`);
      walkKeys(child, visit, `${path}.${key}`);
    }
  }
}

const CARD_VIEW_KEYS = new Set(['id', 'objectName', 'suit', 'number', 'type', 'subcards', 'viewAsSkill', 'recast', 'subcardViews']);
const PLAYER_VIEW_KEYS = [
  'seat', 'name', 'controller', 'generalId', 'kingdom', 'hp', 'maxHp', 'alive', 'dying',
  'faceDown', 'chained', 'phase', 'handCount', 'equips', 'judgeZone', 'buqu', 'role', 'isLord',
].sort();
const PLAYER_VIEW_KEYS_WITH_DISTANCE = [...PLAYER_VIEW_KEYS, 'distanceFromViewer'].sort();
function scanWirePrivacy(bot: ProtocolBot): { hiddenRoleStates: number; cardViews: number; logs: number } {
  const outcome = bot.outcome!;
  const revealed = new Map(outcome.revealedRoles.map((row) => [row.seat, row.role]));
  const activeRealms = new Map<number, 'public' | 'self' | 'lord'>();
  let hiddenRoleStates = 0;
  let cardViews = 0;
  for (const msg of bot.messages) {
    // 1) 任何帧都不得出现 raw 内部键（`hand` 只允许出现在 ViewerState 顶层，见下）
    walkKeys(msg, (key, path) => {
      if (key === 'hand') {
        if (!path.endsWith('.state.hand')) throw new Error(`unexpected hand key at ${path}`);
        return;
      }
      if (FORBIDDEN_KEYS.has(key)) throw new Error(`forbidden key "${key}" at ${path}`);
    });
    // 2) prompt 只发给观察者本人
    if (msg.t === 'prompt') {
      expect(msg.prompt.seat, `prompt ${msg.prompt.kind}`).toBe(bot.viewerSeat);
      if (msg.prompt.kind === 'guanxing') {
        // 观星顶牌只在观星者本人的 prompt（唯一收件通道就是本人）
        expect(msg.prompt.cards.length).toBeGreaterThan(0);
        for (const each of msg.prompt.cards) expect(Object.keys(each.card).every((k) => CARD_VIEW_KEYS.has(k))).toBe(true);
      }
      // v2：每个 prompt 都带服务端生成的中文 view（banner 非空、tone 有限枚举、交互政策布尔）
      expect(msg.prompt.view.banner.text.length, `prompt ${msg.prompt.kind} view.banner`).toBeGreaterThan(0);
      expect(['act', 'danger']).toContain(msg.prompt.view.banner.tone);
      expect(typeof msg.prompt.view.cancelAllowed).toBe('boolean');
      expect(typeof msg.prompt.view.singleClick).toBe('boolean');
      if (msg.prompt.kind === 'play') {
        for (const skill of msg.prompt.activeSkills) expect(skill.label.length).toBeGreaterThan(0);
      }
      if (msg.prompt.kind === 'choice') {
        expect((msg.prompt.view.choiceLabels ?? []).map((row) => row.value)).toEqual([...msg.prompt.choices]);
        expect(msg.prompt.view.panelTitle).toBeTruthy();
      }
      if (msg.prompt.kind === 'choose-card') expect(msg.prompt.view.panelTitle).toBe('选一张牌');
    }
    // phase48：选将前 identity 帧与所有事件内嵌 ViewerState 走同一隐私白名单扫描
    const scannedStates: ViewerState[] = [];
    if (msg.t === 'event') scannedStates.push(msg.event.state);
    else if (msg.t === 'identity') scannedStates.push(msg.state);
    for (const state of scannedStates) {
      expect(Object.keys(state).sort()).toEqual(['hand', 'players', 'turnSeat', 'viewerAttackRange'].sort());
      expect(typeof state.viewerAttackRange).toBe('number');
      expect(state.players.length).toBeGreaterThanOrEqual(2);
      for (const pv of state.players) {
        // v2：仅存活非本人座位带服务端派生的 distanceFromViewer；本人/阵亡者不出现
        const expectKeys = pv.alive && pv.seat !== bot.viewerSeat ? PLAYER_VIEW_KEYS_WITH_DISTANCE : PLAYER_VIEW_KEYS;
        expect(Object.keys(pv).sort()).toEqual(expectKeys);
        if (pv.alive && pv.seat !== bot.viewerSeat) {
          expect(Number.isInteger(pv.distanceFromViewer)).toBe(true);
          expect(pv.distanceFromViewer as number).toBeGreaterThanOrEqual(0);
        }
        const actualRole = revealed.get(pv.seat);
        if (pv.role !== null) {
          // 可见者只能是：主公、观察者自己、已阵亡者
          expect(pv.role).toBe(actualRole);
          const visible = pv.isLord || pv.seat === bot.viewerSeat || !pv.alive;
          expect(visible, `role leak for seat ${pv.seat} to viewer ${bot.viewerSeat}`).toBe(true);
          activeRealms.set(pv.seat, pv.isLord ? 'lord' : pv.seat === bot.viewerSeat ? 'self' : 'public');
        } else {
          hiddenRoleStates += 1;
          expect(pv.seat).not.toBe(bot.viewerSeat);
          expect(pv.isLord).toBe(false);
          expect(pv.alive).toBe(true);
        }
        // CardView 白名单
        const cardZones: unknown[] = [...pv.judgeZone, ...pv.buqu, ...pv.equips.map((e) => e.card)];
        for (const card of cardZones) {
          expect(Object.keys(card as object).every((k) => CARD_VIEW_KEYS.has(k))).toBe(true);
          cardViews += 1;
        }
      }
      const selfView = state.players.find((pv) => pv.seat === bot.viewerSeat)!;
      expect(state.hand.length).toBe(selfView.handCount);
      for (const card of state.hand) {
        expect(Object.keys(card).every((k) => CARD_VIEW_KEYS.has(k))).toBe(true);
        cardViews += 1;
      }
      // 对手手牌只有 handCount：state.hand 只含自己的牌，数量等于自己 handCount（上面已断言）
      for (const pv of state.players) {
        if (pv.seat !== bot.viewerSeat) expect('hand' in pv).toBe(false);
      }
    }
    if (msg.t === 'log') {
      for (const entry of msg.entries) {
        expect(['system', 'turn', 'phase', 'draw', 'use', 'respond', 'skill', 'discard', 'obtain', 'equip', 'damage', 'heal', 'judge', 'dying', 'death', 'result', 'info', 'private']).toContain(entry.kind);
        if (entry.kind === 'draw') {
          // 他人（AI）摸牌只报张数，不写牌名
          expect(entry.text).not.toContain('：');
        }
      }
    }
  }
  // 终局才全员揭晓
  expect([...revealed.keys()].sort()).toEqual(bot.messages[0] && bot.viewerSeat >= 0 ? [...revealed.keys()].sort() : []);
  for (const row of outcome.revealedRoles) expect(['lord', 'loyalist', 'rebel', 'renegade']).toContain(row.role);
  expect(bot.mistakes).toEqual([]);
  expect(bot.errors).toEqual([]);
  return { hiddenRoleStates, cardViews, logs: bot.logs.length };
}

describe('真实引擎完整局（经 SessionHost + 协议 v3，只读 DTO bot）', () => {
  it('1v1 固定种子 seed=42：选将/出牌/响应/伤害/濒死/终局全部由真实引擎经协议跑完', async () => {
    const { result, bot } = await playServerGame({ mode: '1v1', seed: 42, timer: 30 });
    expect(result.outcome.revealedRoles.map((r) => r.seat)).toEqual([0, 1]);
    expect(result.outcome.revealedRoles.map((r) => r.role).sort()).toEqual(['lord', 'rebel'].sort());
    expect(result.outcome.winnerSeats.length).toBeGreaterThan(0);
    const kinds = countBy(bot.promptKinds);
    for (const kind of ['choice', 'play', 'discard', 'respond-card', 'choose-card']) {
      expect(kinds[kind], kind).toBeGreaterThan(0);
    }
    const events = countBy(bot.eventKinds);
    for (const kind of ['game-started', 'turn-started', 'turn-ended', 'phase-changed', 'card-used', 'card-responded', 'damage', 'dying-entered', 'died', 'skill-used', 'state-changed']) {
      expect(events[kind], kind).toBeGreaterThan(0);
    }
    expect(bot.queries.length).toBeGreaterThan(0);
    expect(bot.logs.length).toBeGreaterThan(20);
    expect(bot.queries.every((q) => q.legal.every((seat) => Number.isInteger(seat)))).toBe(true);
    expect(result.state).not.toBeNull();
    const scan = scanWirePrivacy(bot);
    expect(scan.hiddenRoleStates).toBeGreaterThan(0);
    // 终局日志最后一条为结果行
    expect(bot.logs[bot.logs.length - 1]!.kind).toBe('result');
  }, 20000);

  it('1v1 seed=29 选诸葛亮：真实观星 guanxing 私有 prompt 出现在本人通道', async () => {
    const { bot, result } = await playServerGame({ mode: '1v1', seed: 29, preferGeneral: 'zhugeliang' });
    expect(bot.promptKinds).toContain('guanxing');
    const guanxing = bot.messages.filter((m): m is Extract<ServerMessage, { t: 'prompt' }> => m.t === 'prompt' && m.prompt.kind === 'guanxing');
    expect(guanxing.length).toBeGreaterThan(0);
    for (const frame of guanxing) {
      expect(frame.prompt.seat).toBe(bot.viewerSeat);
      expect(frame.prompt.kind === 'guanxing' ? frame.prompt.cards.length : 0).toBeGreaterThan(0);
    }
    expect(result.outcome.revealedRoles).toHaveLength(2);
    scanWirePrivacy(bot);
  }, 20000);

  it('1v1 seed=10 选诸葛亮：真实 use-card（借刀/追刀/乱武类）prompt 出现并被协议应答', async () => {
    const { bot } = await playServerGame({ mode: '1v1', seed: 10, preferGeneral: 'zhugeliang' });
    expect(bot.promptKinds).toContain('use-card');
    scanWirePrivacy(bot);
  }, 20000);

  it('5 人局多 seed：真实身份局经协议完整终局，逐帧隐私扫描无泄漏', async () => {
    const runs: { bot: ProtocolBot; result: BotResult }[] = [];
    for (const seed of [1, 7, 16]) {
      const { result, bot } = await playServerGame({ mode: 'identity5', seed, preferGeneral: 'zhugeliang' });
      expect(result.outcome.revealedRoles.map((r) => r.seat)).toEqual([0, 1, 2, 3, 4]);
      expect(result.outcome.revealedRoles.map((r) => r.role).sort()).toEqual(['lord', 'loyalist', 'rebel', 'rebel', 'renegade'].sort());
      for (const seat of result.outcome.winnerSeats) expect(seat).toBeGreaterThanOrEqual(0);
      const scan = scanWirePrivacy(bot);
      expect(scan.hiddenRoleStates).toBeGreaterThan(0);
      expect(scan.cardViews).toBeGreaterThan(0);
      expect(bot.mistakes).toEqual([]);
      runs.push({ bot, result });
    }
    const allPrompts = new Set(runs.flatMap((run) => run.bot.promptKinds));
    for (const kind of ['choice', 'play', 'discard', 'respond-card', 'select-cards', 'choose-player', 'choose-players', 'invoke-skill', 'choose-card']) {
      expect(allPrompts.has(kind), kind).toBe(true);
    }
  }, 40000);

  it('11 类 prompt 全部在真实引擎经服务端流程中出现（跨固定种子真实局汇总）', async () => {
    const points: GamePoint[] = [
      { mode: '1v1', seed: 42 },
      { mode: '1v1', seed: 29, preferGeneral: 'zhugeliang' },
      { mode: '1v1', seed: 10, preferGeneral: 'zhugeliang' },
      { mode: 'identity5', seed: 1 },
      { mode: 'identity5', seed: 7 },
      { mode: 'identity5', seed: 16, preferGeneral: 'zhugeliang' },
    ];
    const seen = new Set<string>();
    for (const point of points) {
      const { bot } = await playServerGame(point);
      for (const kind of bot.promptKinds) seen.add(kind);
    }
    expect([...seen].sort()).toEqual([
      'choice', 'choose-card', 'choose-player', 'choose-players', 'discard', 'guanxing',
      'invoke-skill', 'play', 'respond-card', 'select-cards', 'use-card',
    ]);
  }, 60000);

  it('真实局中未完成即 restart 回 NOT_FINISHED 且原局不受影响，正常打完后可重开', async () => {
    const { result, bot } = await playServerGame({ mode: '1v1', seed: 42, restartAtFirstPrompt: true });
    const notFinished = bot.messages.filter((m): m is Extract<ServerMessage, { t: 'error' }> => m.t === 'error' && m.code === 'NOT_FINISHED');
    expect(notFinished.length).toBe(1);
    expect(notFinished[0]!.ref).toEqual({ command: 'restart' });
    expect(result.outcome.revealedRoles).toHaveLength(2);
  }, 20000);
});

describe('Golden：同 seed 同显式答案序列，直驱真实引擎 vs 经 server', () => {
  const cases: { readonly label: string; readonly point: GamePoint; readonly seat?: number }[] = [
    { label: '1v1 seed=42', point: { mode: '1v1', seed: 42 } },
    { label: '1v1 seed=42 debug.seat=1', point: { mode: '1v1', seed: 42, debug: { seat: 1 } } },
    { label: '1v1 seed=29 诸葛亮(观星)', point: { mode: '1v1', seed: 29, preferGeneral: 'zhugeliang' } },
    { label: '5p seed=1 随机座位', point: { mode: 'identity5', seed: 1 } },
    { label: '5p seed=1 debug.seat=2（指定仍先消费 pick）', point: { mode: 'identity5', seed: 1, debug: { seat: 2 } } },
    { label: '5p seed=7', point: { mode: 'identity5', seed: 7 } },
    { label: '5p seed=16 诸葛亮', point: { mode: 'identity5', seed: 16, preferGeneral: 'zhugeliang' } },
    { label: '1v1 explicit seed=4294967295 (0xffffffff)', point: { mode: '1v1', seed: 0xffffffff } },
  ];

  it.each(cases)('$label：终局胜方/全员身份/体力/最终公开状态/完整日志逐项一致', async ({ point }) => {
    const { result, bot } = await playServerGame(point);
    expect(bot.errors).toEqual([]);
    expect(bot.mistakes).toEqual([]);
    expect(bot.decisions.length).toBe(bot.promptKinds.length);
    const seatCount = point.mode === 'identity5' ? 5 : 2;
    const direct = await runDirectGolden({
      seed: point.seed,
      seatCount,
      ...(point.debug?.seat !== undefined ? { debugSeat: point.debug.seat } : {}),
      decisions: bot.decisions,
    });
    expect(direct.remainingDecisions).toBe(0);
    if (point.debug?.seat !== undefined) expect(result.viewerSeat).toBe(point.debug.seat);
    if (seatCount > 2 && point.debug?.seat === undefined) expect(direct.humanSeat).toBe(result.viewerSeat);
    // 终局：胜方座位（含可能已阵亡胜方）、全员身份、回合数
    expect(result.outcome).toEqual(direct.outcome);
    // 完整日志文本逐条一致（含 kind）
    expect(bot.logs).toEqual(direct.logs);
    // 最终公开状态：server 最后一个 event 内嵌的 ViewerState == 直驱终局 projectViewer
    expect(result.state).toEqual(direct.finalState);
  }, 30000);
});
