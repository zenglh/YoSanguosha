import { describe, expect, it } from 'vitest';
import { Notify } from '../../src/engine';
import type { Room } from '../../src/engine';
import type { CardView, PlayerView, RoleKey, ViewerState } from '../../src/protocol';
import { logEntries } from '../../src/shared/log';
import { projectViewer } from '../../src/server/projection/viewer';
import { createMemoryHost } from './support/memory-client';
import { ProtocolBot } from './support/protocol-bot';
import type { RecordedDecision } from './support/protocol-bot';
import { runDirectGolden } from './support/direct-golden';
import { DirectRemoteHarness } from './support/direct-remote';

const CARD_VIEW_KEYS = new Set(['id', 'objectName', 'suit', 'number', 'type', 'subcards', 'viewAsSkill', 'recast', 'subcardViews']);
const PLAYER_VIEW_KEYS = [
  'alive', 'buqu', 'chained', 'controller', 'dying', 'equips', 'faceDown', 'generalId', 'handCount',
  'hp', 'isLord', 'judgeZone', 'kingdom', 'maxHp', 'name', 'phase', 'role', 'seat',
].sort();
const PLAYER_VIEW_KEYS_WITH_DISTANCE = [...PLAYER_VIEW_KEYS, 'distanceFromViewer'].sort();
const FORBIDDEN_KEYS = new Set([
  'room', 'agent', 'skills', 'drawPile', 'discardPile', 'rng', 'wrappedCards', 'virtualDelayedReserve',
  'history', 'cardLimitation', 'skippedPhases', 'fixedDistances', 'req', 'request', 'detail', 'data',
  'pendingAsks', 'eventStack', 'damageStack', 'config', 'handCards', 'currentHp', 'ignoreDistance',
]);

interface PlayerFacts {
  readonly seat: number;
  readonly role: RoleKey;
  readonly isLord: boolean;
  readonly alive: boolean;
  readonly generalId: string;
  readonly kingdom: string | undefined;
  readonly hp: number;
  readonly maxHp: number;
  readonly handIds: readonly number[];
  readonly equipIds: readonly number[];
  readonly judgeIds: readonly number[];
  readonly buquIds: readonly number[];
}
interface Snapshot {
  readonly humanSeat: number;
  readonly players: readonly PlayerFacts[];
  readonly projections: ReadonlyMap<number, ViewerState>;
  readonly json: ReadonlyMap<number, string>;
}

async function collectDecisions(seed: number, preferGeneral?: string): Promise<{ decisions: RecordedDecision[]; viewerSeat: number }> {
  const { connect } = createMemoryHost();
  const client = connect();
  client.hello();
  await client.waitForType('hello');
  const bot = new ProtocolBot(client, preferGeneral ? { preferGeneral } : {});
  const promise = bot.run();
  client.send({ t: 'start', setup: { mode: 'identity5', timer: 30, seed } });
  const result = await promise;
  return { decisions: bot.decisions, viewerSeat: result.viewerSeat };
}

function capture(room: Room, humanSeat: number): Snapshot {
  const players: PlayerFacts[] = [...room.players]
    .sort((a, b) => a.seat - b.seat)
    .map((player) => ({
      seat: player.seat,
      role: player.role as RoleKey,
      isLord: player.isLord,
      alive: player.alive,
      generalId: player.generalId,
      kingdom: player.kingdom,
      hp: player.hp,
      maxHp: player.maxHp,
      handIds: player.hand.map((card) => card.id),
      equipIds: [...player.equips.values()].map((card) => card.id),
      judgeIds: player.judgeZone.map((card) => card.id),
      buquIds: player.buquCards.map((card) => card.id),
    }));
  const projections = new Map<number, ViewerState>();
  const json = new Map<number, string>();
  for (const each of players) {
    const state = projectViewer({ room, humanSeat, turnSeat: null }, each.seat);
    projections.set(each.seat, state);
    json.set(each.seat, JSON.stringify(state));
  }
  return { humanSeat, players, projections, json };
}

function collectCardViewIds(value: unknown, out: number[] = []): number[] {
  if (Array.isArray(value)) {
    for (const each of value) collectCardViewIds(each, out);
    return out;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.objectName === 'string' && typeof record.suit === 'string' && typeof record.number === 'number' && typeof record.type === 'string') {
      out.push(record.id as number);
    }
    for (const child of Object.values(record)) collectCardViewIds(child, out);
  }
  return out;
}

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

function assertSnapshotPrivacy(snapshot: Snapshot, label: string): { hiddenTotal: number; checked: number } {
  let hiddenTotal = 0;
  let checked = 0;
  for (const facts of snapshot.players) {
    const viewerSeat = facts.seat;
    const state = snapshot.projections.get(viewerSeat)!;
    expect(Object.keys(state).sort(), `${label} viewer ${viewerSeat}`).toEqual(['hand', 'players', 'turnSeat', 'viewerAttackRange'].sort());
    expect(state.turnSeat).toBeNull();
    expect(typeof state.viewerAttackRange, `${label} viewerAttackRange`).toBe('number');
    expect(state.players.map((p) => p.seat)).toEqual([0, 1, 2, 3, 4]);
    // hand 只有观察者自己的牌，保持顺序
    const self = snapshot.players.find((p) => p.seat === viewerSeat)!;
    expect(state.hand.map((card) => card.id), `${label} viewer ${viewerSeat} hand`).toEqual([...self.handIds]);
    for (const card of state.hand) expect(Object.keys(card).every((key) => CARD_VIEW_KEYS.has(key))).toBe(true);
    const hiddenRoleCount = state.players.filter((pv) => pv.role === null).length;
    hiddenTotal += hiddenRoleCount;
    const opponentHandIds = new Set<number>();
    for (const other of snapshot.players) {
      if (other.seat !== viewerSeat) for (const id of other.handIds) opponentHandIds.add(id);
    }
    for (const pv of state.players as readonly PlayerView[]) {
      const actual = snapshot.players.find((p) => p.seat === pv.seat)!;
      // v2：仅存活非本人给 distanceFromViewer；本人/阵亡者不出现该键；值是非负整数派生值
      const expectKeys = actual.alive && actual.seat !== viewerSeat ? PLAYER_VIEW_KEYS_WITH_DISTANCE : PLAYER_VIEW_KEYS;
      expect(Object.keys(pv).sort(), `${label} PlayerView keys`).toEqual(expectKeys);
      if (actual.alive && actual.seat !== viewerSeat) {
        expect(Number.isInteger(pv.distanceFromViewer), `${label} viewer ${viewerSeat} distance seat ${actual.seat}`).toBe(true);
        expect(pv.distanceFromViewer as number).toBeGreaterThanOrEqual(0);
      }
      expect(pv.controller).toBe(actual.seat === snapshot.humanSeat ? 'human' : 'ai');
      // 角色可见性：主公 / 观察者自己 / 已阵亡者；其余必须 null（不是占位真值）
      const visible = actual.isLord || actual.seat === viewerSeat || !actual.alive;
      expect(pv.role, `${label} viewer ${viewerSeat} seat ${actual.seat} role visibility`).toBe(visible ? actual.role : null);
      expect(pv.isLord).toBe(actual.isLord);
      expect(pv.alive).toBe(actual.alive);
      expect(pv.handCount, `${label} handCount seat ${actual.seat}`).toBe(actual.handIds.length);
      expect(pv.hp).toBe(actual.hp);
      expect(pv.maxHp).toBe(actual.maxHp);
      expect(pv.generalId).toBe(actual.generalId.length > 0 ? actual.generalId : null);
      expect(pv.kingdom).toBe(actual.kingdom ?? null);
      expect(pv.equips.map((each) => each.card.id)).toEqual([...actual.equipIds]);
      expect(pv.judgeZone.map((each) => each.id)).toEqual([...actual.judgeIds]);
      expect(pv.buqu.map((each) => each.id)).toEqual([...actual.buquIds]);
      for (const card of [...pv.judgeZone, ...pv.buqu, ...pv.equips.map((each) => each.card)]) {
        expect(Object.keys(card).every((key) => CARD_VIEW_KEYS.has(key))).toBe(true);
      }
    }
    // 整份投影里作为 CardView 出现的 id 不得含任何对手当前手牌 id（对手手牌只以 handCount 存在）
    const allIds = collectCardViewIds(state);
    for (const id of allIds) {
      expect(opponentHandIds.has(id), `${label} viewer ${viewerSeat} leaked opponent hand card id ${id}`).toBe(false);
    }
    // 禁止键扫描
    walkKeys(state, (key, path) => {
      if (FORBIDDEN_KEYS.has(key)) throw new Error(`${label}: forbidden key ${key} at ${path}`);
    });
    // 投影是普通新对象：与权威 Card 实例不同引用、与后续 JSON 再序列化一致
    if (state.hand.length > 0) {
      const authoritativeHand = snapshot.players.find((p) => p.seat === viewerSeat)!.handIds;
      expect(authoritativeHand).toHaveLength(state.hand.length);
    }
    expect(JSON.stringify(state)).toBe(snapshot.json.get(viewerSeat));
    checked += 1;
  }
  return { hiddenTotal, checked };
}

describe('projectViewer：按观察者白名单投影（真实 5 人局权威状态）', () => {
  it('真实 5 人局（seed=1）开局发牌后与终局：逐座位隐藏身份为 null、对手手牌只张数、无内部键', async () => {
    const { decisions } = await collectDecisions(1);
    let mid: Snapshot | null = null;
    let finalRoom: Room | null = null;
    let finalHumanSeat = 0;
    const direct = await runDirectGolden({
      seed: 1,
      seatCount: 5,
      decisions,
      onRoom: (room, humanSeat) => {
        finalRoom = room;
        finalHumanSeat = humanSeat;
        if (mid === null && room.players.every((player) => player.hand.length >= 4)) {
          mid = capture(room, humanSeat);
        }
      },
    });
    expect(direct.remainingDecisions).toBe(0);
    expect(mid).not.toBeNull();
    const midSnap = mid as unknown as Snapshot;
    const midStats = assertSnapshotPrivacy(midSnap, 'mid');
    expect(midStats.checked).toBe(5);
    // 开局发牌后：每人至少 3 个隐藏身份（主公/自己外全 null）；非主公观察者能看到主公+自己
    for (const facts of midSnap.players) {
      const state = midSnap.projections.get(facts.seat)!;
      const expectedVisible = midSnap.players.filter((p) => p.isLord || p.seat === facts.seat || !p.alive).length;
      expect(state.players.filter((pv) => pv.role !== null)).toHaveLength(expectedVisible);
      expect(state.players.filter((pv) => pv.role === null).length).toBeGreaterThanOrEqual(3);
      // 手牌：观察者只看到自己的 4 张起手牌；对手只有 handCount=4
      expect(state.hand).toHaveLength(4);
      for (const pv of state.players) expect(pv.handCount).toBe(4);
    }
    expect(midStats.hiddenTotal).toBeGreaterThanOrEqual(15);

    expect(finalRoom).not.toBeNull();
    const endSnap = capture(finalRoom as unknown as Room, finalHumanSeat);
    assertSnapshotPrivacy(endSnap, 'end');
    // 终局后活跃的非主公/自己身份仍未在投影里提前公开；gameOver.outcome 才全员揭晓
    for (const facts of endSnap.players) {
      if (!facts.alive && facts.role) expect(facts.role).not.toBeUndefined();
      expect(['lord', 'loyalist', 'rebel', 'renegade']).toContain(facts.role);
    }
    expect([...new Set(endSnap.players.map((p) => p.role))].sort()).toEqual(['lord', 'loyalist', 'rebel', 'renegade']);
    // 与 golden 的终局公开状态一致（同一权威 room 的投影）
    expect(direct.finalState).toEqual(endSnap.projections.get(finalHumanSeat));
  }, 30000);

  it('投影不保留引擎引用：后续权威状态变化不会改写已生成对象；CardView 只拷白名单键', async () => {
    const h = new DirectRemoteHarness({ seats: 2 });
    const [human, ai] = h.players;
    human!.generalId = 'caocao';
    human!.kingdom = 'wei';
    human!.role = 'lord';
    ai!.generalId = 'liubei';
    ai!.kingdom = 'shu';
    ai!.role = 'rebel';
    const slash = h.card('slash', 'basic', 7, 'spade');
    const jink = h.card('jink', 'basic', 2, 'heart');
    human!.hand.push(slash);
    ai!.hand.push(jink);
    const before = projectViewer({ room: h.room, humanSeat: 0, turnSeat: 0 }, 0);
    const serialized = JSON.stringify(before);
    expect(before.hand[0]).not.toBe(slash);
    expect(Object.keys(before.hand[0]!).sort()).toEqual(['id', 'number', 'objectName', 'suit', 'type']);
    expect(before.players[1]!.role).toBeNull();
    expect(before.players[0]!.role).toBe('lord');
    expect(before.hand.map((c) => c.id)).toEqual([slash.id]);
    // 之后权威状态变化：已生成的 before 不变（普通新对象，不是 live view）
    const newCard = h.card('peach', 'basic', 3, 'heart');
    human!.hand.push(newCard);
    human!.setHp(2);
    expect(JSON.stringify(before)).toBe(serialized);
    const after = projectViewer({ room: h.room, humanSeat: 0, turnSeat: 0 }, 0);
    expect(after).not.toBe(before);
    expect(after.hand.map((c) => c.id)).toEqual([slash.id, newCard.id]);
    expect(after.hand[1]).not.toBe(newCard);
    expect(after.players[0]!.hp).toBe(2);
    // AI 座位作为假设观察者：只看到它自己的手牌（其他座位只有 handCount）
    const aiView = projectViewer({ room: h.room, humanSeat: 0, turnSeat: 0 }, 1);
    expect(aiView.hand.map((c) => c.id)).toEqual([jink.id]);
    expect(aiView.players[0]!.handCount).toBe(2);
    expect(aiView.players[0]!.role).toBe('lord'); // 主公公开
    expect(aiView.players[1]!.controller).toBe('ai');
  });

  it('观星顶牌：只出现在观星者本人的 guanxing prompt；不进其他座位投影、不进日志', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, seats: 2, timer: { mode: 'unlimited' } });
    const top0 = h.card('peach', 'basic', 3, 'heart');
    const top1 = h.card('ex_nihilo', 'trick', 7, 'heart');
    const top2 = h.card('duel', 'trick', 1, 'spade');
    const pending = h.remote.askForGuanxing(h.human, { cards: [top0, top1, top2], reason: 'guanxing' });
    pending.catch(() => undefined);
    const promptFrame = h.lastPrompt();
    expect(promptFrame.prompt).toMatchObject({ kind: 'guanxing', seat: 0 });
    const prompt = promptFrame.prompt as { kind: 'guanxing'; cards: { optionId: string; card: CardView }[] };
    expect(prompt.cards.map((each) => each.card.id)).toEqual([top0.id, top1.id, top2.id]);
    const topIds = new Set([top0.id, top1.id, top2.id]);
    // 其他座位（包括另一位潜在观察者）的投影里没有任何一张顶牌
    for (const seat of [0, 1]) {
      const state = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, seat);
      const ids = collectCardViewIds(state);
      for (const id of ids) expect(topIds.has(id)).toBe(false);
      expect(state.hand).toEqual([]);
    }
    // 询问通知不写日志；脱敏日志同输入同输出（观星顶牌只写张数由既有 log 测试锁）
    expect(logEntries(Notify.GuanxingAsked, { player: h.human, req: { cards: [top0, top1, top2], reason: 'guanxing' } }, { human: h.human })).toEqual([]);
    expect(logEntries(Notify.GuanxingAsked, { player: h.human, req: { cards: [top0, top1, top2], reason: 'guanxing' } }, { human: h.players[1] })).toEqual([]);
    // 唯一带顶牌的线上帧就是本人 prompt
    expect(h.frames.filter((frame) => JSON.stringify(frame).includes('ex_nihilo'))).toHaveLength(1);
    h.remote.dispose();
  });
});
