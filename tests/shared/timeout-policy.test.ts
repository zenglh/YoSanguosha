import { describe, expect, it } from 'vitest';
import type {
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  GuanxingRequest,
  Player,
  SelectCardsRequest,
  UseCardRequest,
} from '../../src/engine';
import { fallbackCardValue, fallbackFor, forcedFallback } from '../../src/shared/timeout-policy';
import { successorSeed, seatsForMode, timeoutMsFor, modeForSeats, DEFAULT_SETUP } from '../../src/shared/game-setup';
import * as webSetup from '../../src/web/setup';
import * as webSeed from '../../src/web/seed';
import * as webLog from '../../src/web/log';
import * as sharedLog from '../../src/shared/log';
import * as webNames from '../../src/web/names';
import * as sharedNames from '../../src/shared/names';

const card = (id: number, objectName: string, type: Card['type'], number = 1, suit: Card['suit'] = 'spade'): Card => ({
  id,
  objectName,
  suit,
  number,
  type,
});

const player = (seat: number, name = `P${seat}`): Player => ({ seat, name }) as unknown as Player;

describe('shared/timeout-policy：11 类询问的唯一权威 fallback', () => {
  it('play / use-card / respond-card / choose-player / guanxing 超时与取消都是引擎 null（不是 false/[]）', () => {
    expect(fallbackFor('play', {} as UseCardRequest)).toBeNull();
    expect(fallbackFor('use-card', {} as UseCardRequest)).toBeNull();
    expect(fallbackFor('respond-card', {} as CardRequest)).toBeNull();
    expect(fallbackFor('choose-player')).toBeNull();
    expect(fallbackFor('guanxing', {} as GuanxingRequest)).toBeNull();
  });

  it('select-cards：非 forced → null；forced 非拼点按留牌价值最低稳定选取；拼点取最大点数同点低值', () => {
    const peach = card(1, 'peach', 'basic', 3, 'heart');
    const jink = card(2, 'jink', 'basic', 2, 'heart');
    const slash = card(3, 'slash', 'basic', 7);
    const crossbow = card(4, 'Crossbow', 'equip', 1);
    const dismantle = card(5, 'dismantlement', 'trick', 3);
    const base: SelectCardsRequest = { reason: 'haoshi', candidates: [peach, crossbow, slash, dismantle, jink], min: 2, max: 2, forced: true };
    expect(fallbackFor('select-cards', { ...base, forced: false })).toBeNull();
    expect(fallbackFor('select-cards', base)).toEqual([slash, jink]);
    expect(fallbackFor('select-cards', base)?.map((each) => each.id)).toEqual([3, 2]);
    // 拼点：点数最大；同点先出留牌价值低者
    const lowSpade = card(6, 'dismantlement', 'trick', 13);
    const highHeart = card(7, 'peach', 'basic', 13, 'heart');
    const pindian: SelectCardsRequest = { reason: 'pindian', candidates: [highHeart, lowSpade, jink], min: 1, max: 1, forced: true, purpose: 'cost' };
    expect(forcedFallback(pindian)).toEqual([lowSpade]);
    expect(fallbackFor('select-cards', pindian)).toEqual([lowSpade]);
    // 留牌价值表逐档（与旧 HumanAgent 原实现一致）
    expect(fallbackCardValue(peach)).toBe(100);
    expect(fallbackCardValue(card(9, 'nullification', 'trick'))).toBe(95);
    expect(fallbackCardValue(card(9, 'ex_nihilo', 'trick'))).toBe(90);
    expect(fallbackCardValue(card(9, 'god_salvation', 'trick'))).toBe(86);
    expect(fallbackCardValue(card(9, 'amazing_grace', 'trick'))).toBe(84);
    expect(fallbackCardValue(card(9, 'snatch', 'trick'))).toBe(72);
    expect(fallbackCardValue(card(9, 'dismantlement', 'trick'))).toBe(45);
    expect(fallbackCardValue(card(9, 'collateral', 'trick'))).toBe(46);
    expect(fallbackCardValue(card(9, 'duel', 'trick'))).toBe(48);
    expect(fallbackCardValue(card(9, 'savage_assault', 'trick'))).toBe(50);
    expect(fallbackCardValue(card(9, 'jink', 'basic'))).toBe(30);
    expect(fallbackCardValue(card(9, 'slash', 'basic'))).toBe(20);
    expect(fallbackCardValue(card(9, 'other_basic', 'basic'))).toBe(10);
    expect(fallbackCardValue(crossbow)).toBe(82);
    expect(fallbackCardValue(card(9, 'EightDiagram', 'equip'))).toBe(84);
    expect(fallbackCardValue(card(9, 'OffensiveHorse1', 'equip'))).toBe(80);
    expect(fallbackCardValue(card(9, 'unknown_trick', 'trick'))).toBe(60);
  });

  it('discard：allowCancel → []；否则取候选前 count 张；空/零 count 语义', () => {
    const a = card(1, 'slash', 'basic');
    const b = card(2, 'jink', 'basic');
    const c = card(3, 'peach', 'basic');
    const req: DiscardRequest = { count: 2, candidates: [a, b, c], allowCancel: true, purpose: 'viewAs', asCard: 'slash' };
    expect(fallbackFor('discard', req)).toEqual([]);
    expect(fallbackFor('discard', { ...req, allowCancel: false })).toEqual([a, b]);
    expect(fallbackFor('discard', { count: 0, candidates: [a], allowCancel: false })).toEqual([]);
  });

  it('choice：英魂 d1tx 优先；其余首项；空候选空串', () => {
    const yinghun: ChoiceRequest = { skill: 'yinghun', choices: ['dxt1', 'd1tx'] };
    expect(fallbackFor('choice', yinghun)).toBe('d1tx');
    expect(fallbackFor('choice', { skill: 'yinghun', choices: ['dxt1'] })).toBe('dxt1');
    expect(fallbackFor('choice', { skill: 'ganglie', choices: ['discard', 'damage'] })).toBe('discard');
    expect(fallbackFor('choice', { skill: 'x', choices: [] })).toBe('');
  });

  it('choose-players 取前 min 名（min<=0 为空）；invoke-skill 为 false；choose-card 取首张可见牌或 null', () => {
    const players = [player(1), player(2), player(3)];
    expect(fallbackFor('choose-players', { candidates: players, min: 2 })).toEqual([players[0], players[1]]);
    expect(fallbackFor('choose-players', { candidates: players, min: 0 })).toEqual([]);
    expect(fallbackFor('choose-players', { candidates: players, min: -3 })).toEqual([]);
    expect(fallbackFor('invoke-skill')).toBe(false);
    const visible = [card(1, 'slash', 'basic'), card(2, 'jink', 'basic')];
    const choiceReq: CardChoiceRequest = { target: player(0), visible, handCount: 2, reason: 'dismantlement' };
    expect(fallbackFor('choose-card', choiceReq)).toBe(visible[0]);
    expect(fallbackFor('choose-card', { ...choiceReq, visible: [], handCount: 2 })).toBeNull();
  });
});

describe('shared/game-setup 单一来源与旧 Web 再导出', () => {
  it('模式/人数/时限映射一致', () => {
    expect(seatsForMode('1v1')).toBe(2);
    expect(seatsForMode('identity5')).toBe(5);
    expect(modeForSeats(5)).toBe('identity5');
    expect(modeForSeats(8)).toBe('1v1');
    expect(timeoutMsFor(30)).toBe(30000);
    expect(timeoutMsFor(60)).toBe(60000);
    expect(timeoutMsFor(120)).toBe(120000);
    expect(timeoutMsFor('unlimited')).toBe(0);
    expect(DEFAULT_SETUP).toEqual({ mode: '1v1', timer: 30 });
    expect(webSetup.seatsForMode).toBe(seatsForMode);
    expect(webSetup.timeoutMsFor).toBe(timeoutMsFor);
    expect(webSetup.DEFAULT_SETUP).toBe(DEFAULT_SETUP);
  });

  it('显式种子后继与旧 web/seed 逐值一致（含 0xffffffff → 0 与负值/0）', () => {
    expect(webSeed.successorSeed).toBe(successorSeed);
    for (const value of [0, 1, 2, 41, -1, -5, 0x7fffffff, 0xfffffffe, 0xffffffff, 4294967295]) {
      expect(successorSeed(value)).toBe(((value >>> 0) + 1) >>> 0);
      expect(webSeed.successorSeed(value)).toBe(successorSeed(value));
    }
    expect(successorSeed(0xffffffff)).toBe(0);
    expect(successorSeed(0xfffffffe)).toBe(0xffffffff);
    expect(successorSeed(-1)).toBe(0);
  });

  it('旧 web/log 与 web/names 是 shared 的纯再导出（同一函数实例，不复制实现）', () => {
    expect(webLog.logEntries).toBe(sharedLog.logEntries);
    expect(webLog.formatLog).toBe(sharedLog.formatLog);
    expect(webNames.cardLabel).toBe(sharedNames.cardLabel);
    expect(webNames.cardName).toBe(sharedNames.cardName);
  });
});
