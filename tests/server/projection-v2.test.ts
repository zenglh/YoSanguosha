import { describe, expect, it } from 'vitest';
import { EquipSlot } from '../../src/engine';
import type { Card } from '../../src/engine';
import type { PromptHint } from '../../src/protocol';
import { projectCard, projectViewer } from '../../src/server/projection/viewer';
import { projectChoiceHint, projectInvokeSkillHint, projectSelectCardsHint } from '../../src/server/projection/hints';
import { DirectRemoteHarness } from './support/direct-remote';

const RAW = 'RAW_SECRET_MARKER_HINT';

function collectCardViewIds(value: unknown, out: number[] = []): number[] {
  if (Array.isArray(value)) {
    for (const each of value) collectCardViewIds(each, out);
    return out;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.objectName === 'string' && typeof record.suit === 'string' && typeof record.number === 'number' && typeof record.type === 'string' && typeof record.id === 'number') {
      out.push(record.id);
    }
    for (const child of Object.values(record)) collectCardViewIds(child, out);
  }
  return out;
}

describe('projectViewer v2：距离/攻击范围由服务端调引擎派生', () => {
  it('5 人环形座位：观察者外存活座位给 distanceFromViewer，本人无自距离；值与引擎一致', () => {
    const h = new DirectRemoteHarness({ seats: 5 });
    const state = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 0);
    const viewer = h.players[0]!;
    expect(state.viewerAttackRange).toBe(viewer.attackRange());
    expect(state.viewerAttackRange).toBe(1);
    expect('distanceFromViewer' in state.players[0]!).toBe(false);
    expect(state.players[1]!.distanceFromViewer).toBe(1);
    expect(state.players[2]!.distanceFromViewer).toBe(2);
    expect(state.players[3]!.distanceFromViewer).toBe(2);
    expect(state.players[4]!.distanceFromViewer).toBe(1);
    for (const seat of [1, 2, 3, 4]) {
      expect(state.players[seat]!.distanceFromViewer).toBe(viewer.distanceTo(h.players[seat]!));
    }
  });

  it('攻击范围随装备变化（读引擎 attackRange）；换观察者座位后距离按新观察者重算且仍无自距离', () => {
    const h = new DirectRemoteHarness({ seats: 5 });
    const weapon = h.card('KylinBow', 'equip', 5, 'heart');
    h.players[0]!.equips.set(EquipSlot.Weapon, weapon);
    const state = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 0);
    expect(state.viewerAttackRange).toBe(h.players[0]!.attackRange());
    expect(state.viewerAttackRange).toBeGreaterThan(1);
    const other = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 3);
    expect('distanceFromViewer' in other.players[3]!).toBe(false);
    expect(other.players[0]!.distanceFromViewer).toBe(h.players[3]!.distanceTo(h.players[0]!));
    expect(other.viewerAttackRange).toBe(h.players[3]!.attackRange());
  });

  it('阵亡座位不给距离；其余存活非本人仍有距离', () => {
    const h = new DirectRemoteHarness({ seats: 5 });
    h.players[2]!.alive = false;
    const state = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 0);
    expect('distanceFromViewer' in state.players[2]!).toBe(false);
    for (const seat of [1, 3, 4]) expect(typeof state.players[seat]!.distanceFromViewer).toBe('number');
    // 终局/阵亡观察者本人仍无自距离键
    const selfDead = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 0);
    expect('distanceFromViewer' in selfDead.players[0]!).toBe(false);
  });
});

describe('projectViewer v2：subcardViews 只投影权威实体、不泄隐藏子牌', () => {
  it('虚拟延时锦囊在公开判定区：subcardViews 与 subcards 同长同序五键；对手手牌/牌堆/其虚拟牌子牌不出现在任何视图', () => {
    const h = new DirectRemoteHarness({ seats: 2 });
    const [human, ai] = h.players as [typeof h.players[number], typeof h.players[number]];
    const subA = h.card('slash', 'basic', 10, 'club');
    const subB = h.card('jink', 'basic', 3, 'diamond');
    const delayed = h.room.createVirtualCard('supply_shortage', 'trick', [subA, subB]);
    delayed.viewAsSkill = 'duanliang';
    human.judgeZone.push(delayed);

    // 对手手牌：真实暗牌 + 由暗牌构成的虚拟牌；牌堆顶秘密牌——都不在人类观察者视图里
    const hiddenA = h.card('peach', 'basic', 3, 'heart');
    const hiddenB = h.card('ex_nihilo', 'trick', 7, 'heart');
    const deckSecret = h.card('duel', 'trick', 1, 'spade');
    ai.hand.push(hiddenA);
    const hiddenVirtual = h.room.createVirtualCard('slash', 'basic', [hiddenA]);
    hiddenVirtual.viewAsSkill = 'wusheng';
    ai.hand.push(hiddenVirtual);
    (h.room.deck as Card[]).push(deckSecret);

    const state = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 0);
    const jz = state.players[0]!.judgeZone[0]!;
    expect(jz.subcards).toEqual([subA.id, subB.id]);
    expect(jz.subcardViews).toEqual([
      { id: subA.id, objectName: 'slash', suit: 'club', number: 10, type: 'basic' },
      { id: subB.id, objectName: 'jink', suit: 'diamond', number: 3, type: 'basic' },
    ]);
    for (const face of jz.subcardViews!) expect(Object.keys(face).sort()).toEqual(['id', 'number', 'objectName', 'suit', 'type']);
    expect(state.players[1]!.handCount).toBe(2);
    expect('hand' in state.players[1]!).toBe(false);
    const ids = collectCardViewIds(state);
    for (const hiddenId of [hiddenA.id, hiddenB.id, deckSecret.id, hiddenVirtual.id]) {
      expect(ids, `hidden card id ${hiddenId} leaked into viewer projection`).not.toContain(hiddenId);
    }
    const json = JSON.stringify(state);
    expect(json).not.toContain('ex_nihilo');
    expect(json).not.toContain('duel');
    expect(json).not.toContain('hidden');
    // 对手作为观察者只看到自己的手牌（含其虚拟牌的 subcardViews），看不到人类判定区之外的东西也不报错
    const aiView = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 1);
    expect(aiView.hand.map((c) => c.id)).toEqual([hiddenA.id, hiddenVirtual.id]);
    expect(aiView.hand[1]!.subcardViews).toEqual([{ id: hiddenA.id, objectName: 'peach', suit: 'heart', number: 3, type: 'basic' }]);
    expect(aiView.players[0]!.judgeZone[0]!.subcardViews!.map((f) => f.id)).toEqual([subA.id, subB.id]);
  });

  it('任一子牌解析不到权威实体（或 id 不一致）时整组省略 subcardViews；解析函数缺省时也省略', () => {
    const h = new DirectRemoteHarness({ seats: 2 });
    const human = h.players[0]!;
    const dangling = { id: -901, objectName: 'supply_shortage', suit: 'club', number: 10, type: 'trick', subcards: [987654] } as Card;
    human.judgeZone.push(dangling);
    const real = h.card('slash', 'basic', 7, 'spade');
    const partial = { id: -902, objectName: 'slash', suit: 'nosuitRed', number: 7, type: 'basic', subcards: [real.id, 987655], viewAsSkill: 'wusheng' } as Card;
    human.judgeZone.push(partial);
    const state = projectViewer({ room: h.room, humanSeat: 0, turnSeat: null }, 0);
    expect(state.players[0]!.judgeZone[0]!.subcards).toEqual([987654]);
    expect('subcardViews' in state.players[0]!.judgeZone[0]!).toBe(false);
    expect('subcardViews' in state.players[0]!.judgeZone[1]!).toBe(false);
    // 同一虚拟牌带 resolve 时正常填五键
    const withResolve = projectCard(partial, (id) => h.room.getCard(id));
    expect('subcardViews' in withResolve).toBe(false);
    const onlyGood = projectCard({ ...partial, subcards: [real.id] } as Card, (id) => h.room.getCard(id));
    expect(onlyGood.subcardViews).toEqual([{ id: real.id, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' }]);
    expect('subcardViews' in projectCard(partial)).toBe(false);
  });
});

// ── hints 白名单矩阵 ────────────────────────────────────────────────────────

type Kind = 'seat' | 'seat[]' | 'card' | 'card[]' | 'string' | 'number' | 'boolean';

const SELECT_MATRIX: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  pindian: { skill: 'string', role: 'string', target: 'seat', from: 'seat' },
  huoji: { target: 'seat', revealed: 'card', suit: 'string', card: 'card' },
  'huoji-reveal': { from: 'seat', card: 'card' },
  liuli: { from: 'seat', card: 'card', target: 'seat' },
  beige: { target: 'seat', source: 'seat' },
  qiaobian: { phase: 'string' },
  huangtian: { beneficiary: 'seat' },
};

const CHOICE_MATRIX: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  yinghun: { target: 'seat', x: 'number' },
  fanjian: { from: 'seat' },
  xiangle: { owner: 'seat' },
  qiangxi: { canLoseHp: 'boolean', canDiscardWeapon: 'boolean', handWeapon: 'boolean', equipWeapon: 'boolean' },
  buqu: { hp: 'number' },
};

const INVOKE_MATRIX: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  lieren: { target: 'seat', card: 'card' },
  tianxiang: { source: 'seat', amount: 'number', card: 'card' },
  haoshi: { handCount: 'number' },
  guzheng: { target: 'seat', count: 'number' },
  luanwu: { limited: 'boolean' },
  niepan: { limited: 'boolean', hp: 'number' },
  fangzhu: { lostHp: 'number', source: 'seat' },
  beige: { target: 'seat', source: 'seat', card: 'card' },
  fangquan: { phase: 'string' },
  qiaobian: { phase: 'string' },
  tieqi: { target: 'seat', card: 'card' },
  fankui: { source: 'seat' },
  liegong: { target: 'seat', card: 'card', handCount: 'number', hp: 'number', attackRange: 'number', byHandGteHp: 'boolean', byHandLteRange: 'boolean' },
  guicai: { who: 'seat', related: 'seat', reason: 'string', pattern: 'string', good: 'boolean', currentCard: 'card', candidates: 'card[]' },
  guidao: { who: 'seat', related: 'seat', reason: 'string', pattern: 'string', good: 'boolean', currentCard: 'card', candidates: 'card[]' },
  yiji: { point: 'number', total: 'number' },
  jieming: { point: 'number', total: 'number' },
  leiji: { targets: 'seat[]' },
  xiaoji: { index: 'number', total: 'number' },
  shensu: { option: 'number', targets: 'seat[]', equipCount: 'number' },
  yinghun: { x: 'number' },
  bazhen: { beneficiary: 'seat' },
  EightDiagram: { beneficiary: 'seat' },
  songwei: { beneficiary: 'seat', card: 'card' },
  huangtian: { beneficiary: 'seat' },
  jijiu: { beneficiary: 'seat' },
  luoshen: { phase: 'string' },
};

const VIEW_AS_SKILLS = ['qingguo', 'wusheng', 'longdan', 'qixi', 'guose', 'luanji', 'shuangxiong', 'kanpo', 'huoji', 'lianhuan', 'duanliang'] as const;

function buildMatrix(h: DirectRemoteHarness, spec: Readonly<Record<string, Kind>>): { data: Record<string, unknown>; expected: Record<string, unknown> } {
  const seatPlayer = h.players[1]!;
  const cardA = h.card('slash', 'basic', 7, 'spade');
  const cardB = h.card('jink', 'basic', 2, 'heart');
  const expectedCard = projectCard(cardA);
  const data: Record<string, unknown> = {};
  const expected: Record<string, unknown> = {};
  for (const [key, kind] of Object.entries(spec)) {
    switch (kind) {
      case 'seat':
        data[key] = seatPlayer;
        expected[key] = { kind: 'seat', seat: seatPlayer.seat };
        break;
      case 'seat[]':
        data[key] = [h.players[1]!, h.players[2]!];
        expected[key] = [{ kind: 'seat', seat: 1 }, { kind: 'seat', seat: 2 }];
        break;
      case 'card':
        data[key] = cardA;
        expected[key] = { kind: 'card', card: expectedCard };
        break;
      case 'card[]':
        data[key] = [cardA, cardB];
        expected[key] = [{ kind: 'card', card: expectedCard }, { kind: 'card', card: projectCard(cardB) }];
        break;
      case 'string':
        data[key] = key === 'phase' ? 'draw' : 'sample-text';
        expected[key] = key === 'phase' ? 'draw' : 'sample-text';
        break;
      case 'number':
        data[key] = key === 'hp' ? 0 : 2;
        expected[key] = key === 'hp' ? 0 : 2;
        break;
      case 'boolean':
        data[key] = true;
        expected[key] = true;
        break;
    }
  }
  // 毒物：未列入白名单的键一律丢弃
  data.secret = RAW;
  data.rawPlayer = h.players[1];
  data.fn = () => RAW;
  data.map = new Map([['secret', RAW]]);
  data.extraNested = { evil: RAW };
  return { data, expected };
}

function assertNoPoison(hint: PromptHint): void {
  const json = JSON.stringify(hint);
  expect(json).not.toContain(RAW);
  expect(json).not.toContain('secret');
  expect(json).not.toContain('rawPlayer');
  expect(json).not.toContain('evil');
  expect(json).not.toContain('fn');
}

function assertPoisonDropped(h: DirectRemoteHarness, spec: Readonly<Record<string, Kind>>, project: (data: unknown) => PromptHint): void {
  // 每个字段给错类型：均被丢弃为空；函数/Player/Map/循环引用/未知键绝不进入输出
  for (const key of Object.keys(spec)) {
    const circular: Record<string, unknown> = { secret: RAW };
    circular.self = circular;
    expect(project({ [key]: { evil: RAW }, secret: RAW, fn: () => 1, map: new Map(), circular }), key).toEqual({});
  }
  void h;
}

describe('PromptHint 白名单矩阵（逐 kind/skill/reason 对照、毒物丢弃）', () => {
  it('select-cards：全部已知 reason 精确投影；未知 reason/非对象/错类型为空', () => {
    const h = new DirectRemoteHarness({ seats: 4 });
    for (const [reason, spec] of Object.entries(SELECT_MATRIX)) {
      const { data, expected } = buildMatrix(h, spec);
      const hint = projectSelectCardsHint({ reason, candidates: [], min: 0, max: 0, forced: false, data } as never);
      expect(hint, reason).toEqual(expected);
      assertNoPoison(hint);
      assertPoisonDropped(h, spec, (d) => projectSelectCardsHint({ reason, candidates: [], min: 0, max: 0, forced: false, data: d } as never));
    }
    expect(projectSelectCardsHint({ reason: 'mystery', candidates: [], min: 0, max: 0, forced: false, data: { beneficiary: h.players[1], secret: RAW } } as never)).toEqual({});
    expect(projectSelectCardsHint({ reason: 'pindian', candidates: [], min: 0, max: 0, forced: false, data: [h.players[1]] } as never)).toEqual({});
    expect(projectSelectCardsHint({ reason: 'pindian', candidates: [], min: 0, max: 0, forced: false, data: null } as never)).toEqual({});
  });

  it('choice：全部已知 skill 精确投影；未知 skill/错类型为空', () => {
    const h = new DirectRemoteHarness({ seats: 4 });
    for (const [skill, spec] of Object.entries(CHOICE_MATRIX)) {
      const { data, expected } = buildMatrix(h, spec);
      const hint = projectChoiceHint({ skill, choices: [], data } as never);
      expect(hint, skill).toEqual(expected);
      assertNoPoison(hint);
      assertPoisonDropped(h, spec, (d) => projectChoiceHint({ skill, choices: [], data: d } as never));
    }
    expect(projectChoiceHint({ skill: 'mystery', choices: [], data: { from: h.players[1], secret: RAW } } as never)).toEqual({});
  });

  it('invoke-skill：全部已知 skill（含新增 huangtian/jijiu/luoshen）精确投影；未知/错类型为空', () => {
    const h = new DirectRemoteHarness({ seats: 4 });
    for (const [skill, spec] of Object.entries(INVOKE_MATRIX)) {
      const { data, expected } = buildMatrix(h, spec);
      const hint = projectInvokeSkillHint(skill, data);
      expect(hint, skill).toEqual(expected);
      assertNoPoison(hint);
      assertPoisonDropped(h, spec, (d) => projectInvokeSkillHint(skill, d));
    }
    expect(projectInvokeSkillHint('mystery_skill', { beneficiary: h.players[1], phase: 'continue', secret: RAW })).toEqual({});
    expect(projectInvokeSkillHint('mystery_skill', new Map([['secret', RAW]]))).toEqual({});
  });

  it('ViewAs 响应技能（11 个）：公开 VIEW_AS_HINT 字段 + nullify context 白名单；嵌套 secret 丢弃；非 nullify context 不出', () => {
    const h = new DirectRemoteHarness({ seats: 4 });
    const card = h.card('slash', 'basic', 7, 'spade');
    const data = {
      askedPattern: 'jink,peach',
      hasReal: true,
      targetName: '电脑1',
      beneficiary: h.players[1],
      context: { kind: 'nullify', from: h.players[1], target: h.players[2], cardName: 'slash', secret: RAW, rawPlayer: h.players[0] },
      secret: RAW,
      fn: () => RAW,
      rawPlayer: h.players[1],
    };
    const expected = {
      askedPattern: 'jink,peach',
      hasReal: true,
      targetName: '电脑1',
      beneficiary: { kind: 'seat', seat: 1 },
      context: { kind: 'nullify', from: { kind: 'seat', seat: 1 }, target: { kind: 'seat', seat: 2 }, cardName: 'slash' },
    };
    for (const skill of VIEW_AS_SKILLS) {
      const hint = projectInvokeSkillHint(skill, data);
      expect(hint, skill).toEqual(expected);
      assertNoPoison(hint);
    }
    // 非 nullify context 不进；nullify 缺字段只保留存在的白名单键
    expect(projectInvokeSkillHint('wusheng', { context: { kind: 'other', from: h.players[1], cardName: 'slash', secret: RAW } })).toEqual({});
    expect(projectInvokeSkillHint('wusheng', { context: { kind: 'nullify', from: 'bad', target: h.players[2] } })).toEqual({ context: { kind: 'nullify', target: { kind: 'seat', seat: 2 } } });
    expect(projectInvokeSkillHint('wusheng', { askedPattern: 'x'.repeat(2000), hasReal: 'yes', targetName: 7, beneficiary: 'bad' })).toEqual({});
    void card;
  });
});
