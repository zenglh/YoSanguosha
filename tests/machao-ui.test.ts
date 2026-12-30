import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  Notify,
  Player,
  Place,
  Room,
  Role,
  Suit,
  landGeneral,
} from '../src/engine';
import type { Agent, Card, Presenter } from '../src/engine';
import { describeJudge, formatLog, logEntries } from '../src/shared/log';
import { revealGeneralSub, skillLabel } from '../src/shared/names';
import { HUMAN_TIMEOUT_MS, askText } from './support/legacy-prompt-adapter';
import { makeRoom } from './helpers';

/**
 * 马超技能的中文名、开局摘要、铁骑日志与主动发动横幅（纯函数 + 真实引擎通知序列）。
 * 全部不碰 DOM：与浏览器无关，文案在 `src/web/{log,names,request}.ts`。
 */

const fakeCard = (objectName: string, suit: Suit, number: number, id = 1): Card => ({
  id,
  objectName,
  suit,
  number,
  type: CardType.Basic,
});

const table = (seed = 1) => makeRoom(seed, ['马超', '电脑1'], 108);
const landMachao = (seed = 1) => {
  const context = table(seed);
  const machao = context.room.players[0]!;
  const computer = context.room.players[1]!;
  landGeneral(machao, 'machao');
  landGeneral(computer, 'xuhuang'); // 批6后仍为白板的武将（吕布已实装无双）
  return { ...context, machao, computer };
};

const responder: Agent = {
  askForCard: async (_player, req) => req.candidates[0] ?? null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => true,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
};

const give = (room: Room, player: Player, name: string, suit: Suit, number: number): Card => {
  const card = room.createCard(name, suit, number, CardType.Basic);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

describe('马超技能的中文名与开局摘要', () => {
  it('skillLabel：mashu → 马术、tieqi → 铁骑；不回落成拼音键', () => {
    expect(skillLabel('mashu')).toBe('马术');
    expect(skillLabel('tieqi')).toBe('铁骑');
    expect(skillLabel('mashu')).not.toBe('mashu');
    expect(skillLabel('tieqi')).not.toBe('tieqi');
    // 既有映射不动
    expect(skillLabel('hujia')).toBe('护驾');
    expect(skillLabel('EightDiagram')).toBe('八卦阵');
  });

  it('开局摘要：马超显示已实装技能「马术、铁骑」；批8 后徐晃显示断粮（不再有白板）', () => {
    const { room, machao, computer } = landMachao();
    // 1v1 一主一反：马超当主公（+1 体力），另一个徐晃仍是白板（张飞已有咆哮、吕布批6有无双，不用作白板对照）
    machao.role = Role.Lord;
    computer.role = Role.Rebel;
    // 角色已在此之前落地；这里只改身份不重算体力（摘要只读当前值）
    const [header, first, ...lines] = logEntries(Notify.GameStart, {
      players: room.players,
      seed: 42,
      first: machao,
    }, { human: machao });
    expect(header?.text).toBe('—— 开局 · 种子 42 · 1v1 ——');
    expect(first?.text).toContain('先手：马超（主公）');
    const machaoLine = lines.find((entry) => entry.text.startsWith('马超：'));
    const computerLine = lines.find((entry) => entry.text.startsWith('电脑1：'));
    expect(machaoLine?.text).toContain('马超');
    expect(machaoLine?.text).toContain('已实装技能：马术、铁骑');
    expect(machaoLine?.text).not.toContain('白板');
    expect(machaoLine?.text).not.toMatch(/mashu|tieqi/);
    // 徐晃：批8 实装断粮后如实列出，不再标白板
    expect(computerLine?.text).toContain('徐晃');
    expect(computerLine?.text).toContain('已实装技能：断粮');
    expect(computerLine?.text).not.toContain('白板');
    expect(computerLine?.text).not.toContain('马术');
    expect(computerLine?.text).not.toContain('铁骑');
    // 复制/导出走 formatLog：开头种子行与技能行都在
    const exported = formatLog([header!, first!, ...lines]);
    expect(exported.split('\n')[0]).toBe('—— 开局 · 种子 42 · 1v1 ——');
    expect(exported).toContain('已实装技能：马术、铁骑');
  });

  it('批8 后徐晃（非主公）获得断粮；非主公曹操有奸雄但没有主公技护驾', () => {
    const context = makeRoom(2, ['你', '电脑1'], 30);
    const player = context.room.players[0]!;
    player.role = Role.Rebel;
    landGeneral(player, 'xuhuang');
    expect(player.skills.map((skill) => skill.name)).toEqual(['duanliang']);
    const lines = logEntries(Notify.GameStart, { players: context.room.players, seed: 9, first: player });
    expect(lines.find((entry) => entry.text.startsWith('你：'))?.text).toContain('已实装技能：断粮');

    const c2 = makeRoom(2, ['你', '电脑1'], 30);
    const caocao = c2.room.players[0]!;
    caocao.role = Role.Rebel;
    landGeneral(caocao, 'caocao');
    expect(caocao.skills.map((skill) => skill.name)).toEqual(['jianxiong']);
    expect(caocao.hasSkill('hujia')).toBe(false);
  });

  it('终局揭晓副标题用角色实际体力上限：主公马超 5 体力（不是数据表的 4），非主公 4 体力，空武将 —', () => {
    const context = makeRoom(2, ['你', '电脑1'], 30);
    const lord = context.room.players[0]!;
    const other = context.room.players[1]!;
    lord.role = Role.Lord;
    landGeneral(lord, 'machao');
    other.role = Role.Rebel;
    landGeneral(other, 'zhangfei');

    expect(lord.maxHp).toBe(5);
    expect(revealGeneralSub(lord)).toBe('马超 · 5 体力');
    expect(revealGeneralSub(other)).toBe('张飞 · 4 体力');
    expect(revealGeneralSub({ generalId: '', maxHp: 4 })).toBe('—');
  });
});

describe('铁骑的判定与技能日志文案', () => {
  const who = new Player(0, 0, '马超', 4, responder);

  it('describeJudge（中央浮层与日志共用）：红桃/方块命中，黑桃/梅花未命中', () => {
    const heart = fakeCard('slash', Suit.Heart, 7);
    const diamond = fakeCard('slash', Suit.Diamond, 12);
    const spade = fakeCard('slash', Suit.Spade, 7);
    const club = fakeCard('slash', Suit.Club, 3);
    const info = { who, pattern: '.|red', reason: 'tieqi' };
    expect(describeJudge({ ...info, good: true, card: heart })).toBe('判定牌 【杀】♥7 → 红色，铁骑命中');
    expect(describeJudge({ ...info, good: true, card: diamond })).toBe('判定牌 【杀】♦Q → 红色，铁骑命中');
    expect(describeJudge({ ...info, good: false, card: spade })).toBe('判定牌 【杀】♠7 → 黑色，铁骑未命中');
    expect(describeJudge({ ...info, good: false, card: club })).toBe('判定牌 【杀】♣3 → 黑色，铁骑未命中');
  });

  it('JudgeFinished：判定行写原因（铁骑）、判定牌花色点数、红色命中/黑色未命中', () => {
    const [hit] = logEntries(Notify.JudgeFinished, {
      who,
      pattern: '.|red',
      good: true,
      reason: 'tieqi',
      card: fakeCard('peach', Suit.Diamond, 5),
    });
    expect(hit).toEqual({
      kind: 'judge',
      text: '判定 · 马超 · 铁骑 · 判定牌 【桃】♦5 → 红色，铁骑命中',
    });
    const [miss] = logEntries(Notify.JudgeFinished, {
      who,
      pattern: '.|red',
      good: false,
      reason: 'tieqi',
      card: fakeCard('jink', Suit.Club, 2),
    });
    expect(miss).toEqual({
      kind: 'judge',
      text: '判定 · 马超 · 铁骑 · 判定牌 【闪】♣2 → 黑色，铁骑未命中',
    });
    expect(hit?.text).not.toMatch(/tieqi|mashu/);
  });

  it('SkillUsed 四态：发动、命中结果、未命中结果、跳过求闪；全部中文、无英文键', () => {
    const target = new Player(1, 1, '电脑1', 4, responder);
    const card = fakeCard('slash', Suit.Spade, 7);
    const line = (detail: Record<string, unknown>) =>
      logEntries(Notify.SkillUsed, { player: who, skill: 'tieqi', detail })[0];
    expect(line({ target, card })).toEqual({ kind: 'skill', text: '马超 发动【铁骑】（目标：电脑1）' });
    expect(line({ target, card, hit: true })).toEqual({
      kind: 'skill',
      text: '马超 的【铁骑】命中：电脑1 不能使用【闪】响应此【杀】♠7',
    });
    expect(line({ target, card, hit: false })).toEqual({
      kind: 'skill',
      text: '马超 的【铁骑】未命中：电脑1 仍可正常使用【闪】响应此【杀】♠7',
    });
    expect(line({ target, card, skipped: true })).toEqual({
      kind: 'skill',
      text: '电脑1 因【铁骑】不能使用【闪】响应 马超 的【杀】♠7，跳过求闪',
    });
    for (const detail of [{ target, card }, { target, card, hit: true }, { target, card, hit: false }, { target, card, skipped: true }]) {
      expect(line(detail)?.text).not.toMatch(/tieqi|mashu|undefined/);
    }
  });

  it('SkillDeclined：铁骑未发动不产生技能行（发动/判定/结果行都没有）', () => {
    const target = new Player(1, 1, '电脑1', 4, responder);
    const out = logEntries(Notify.SkillDeclined, {
      player: who,
      skill: 'tieqi',
      data: { target, card: fakeCard('slash', Suit.Spade, 7) },
    });
    expect(out).toEqual([]);
    // 其他技能的放弃行照旧
    const other = logEntries(Notify.SkillDeclined, { player: who, skill: 'EightDiagram' });
    expect(other).toEqual([{ kind: 'skill', text: '马超 放弃发动【八卦阵】' }]);
  });
});

describe('铁骑的主动发动横幅（复用 askForSkillInvoke → SkillInvokeAsked）', () => {
  const me = new Player(0, 0, '你', 4, responder);
  const computer = new Player(1, 1, '电脑1', 4, responder);
  const card = fakeCard('slash', Suit.Spade, 7);

  it('人类马超：横幅写【铁骑】、目标、确定发动/取消不发动，带倒计时', () => {
    const banner = askText(
      { kind: 'skill-invoke', player: me, skill: 'tieqi', data: { target: computer, card } },
      me,
    );
    expect(banner.tone).toBe('act');
    expect(banner.countdownMs).toBe(HUMAN_TIMEOUT_MS);
    expect(banner.text).toContain('【铁骑】');
    expect(banner.text).toContain('电脑1');
    expect(banner.text).toContain('确定发动');
    expect(banner.text).toContain('取消不发动');
    expect(banner.text).toContain('不能使用【闪】');
    expect(banner.text).not.toMatch(/tieqi|mashu/);
  });

  it('缺 data 也有可读横幅；AI 马超被问时人类端只显示等待', () => {
    const bare = askText({ kind: 'skill-invoke', player: me, skill: 'tieqi' }, me);
    expect(bare.tone).toBe('act');
    expect(bare.text).toContain('【铁骑】');
    expect(bare.countdownMs).toBe(HUMAN_TIMEOUT_MS);

    const waiting = askText(
      { kind: 'skill-invoke', player: computer, skill: 'tieqi', data: { target: me, card } },
      me,
    );
    expect(waiting.tone).toBe('wait');
    expect(waiting.countdownMs).toBeUndefined();
    expect(waiting.text).toBe('等待 电脑1 决定是否发动【铁骑】（目标：你）');
  });
});

describe('真实引擎通知 → 严格日志（马超用【杀】）', () => {
  const runScene = async (invoke: boolean, judgeSuit: Suit) => {
    const logs: ReturnType<typeof logEntries> = [];
    const notes: { type: Notify; payload: unknown }[] = [];
    const presenter: Presenter = {
      onNotify(type, payload) {
        notes.push({ type, payload });
        logs.push(...logEntries(type, payload, { human: (room.players[0] as Player) }));
      },
    };
    const room = new Room({ seed: 24, presenter, turnLimit: 100 });
    const machao = room.addPlayer(new Player(0, 0, '马超', 4, responder));
    const computer = room.addPlayer(new Player(1, 1, '电脑1', 4, responder));
    landGeneral(machao, 'machao');
    landGeneral(computer, 'zhangfei');
    machao.agent = { ...responder, askForSkillInvoke: async () => invoke };
    computer.agent = responder;
    const jink = give(room, computer, 'jink', Suit.Heart, 2);
    const slash = give(room, machao, 'slash', Suit.Spade, 7);
    room.setDrawPile([room.createCard('peach', judgeSuit, 5, CardType.Basic)]);
    await room.useCard({ from: machao, card: slash, to: [computer], reason: CardUseReason.Play });
    return { room, machao, computer, slash, jink, logs, notes };
  };

  it('发动 + 红判：依次有技能行、判定行、命中结果行、跳过求闪行，随后伤害；无英文键', async () => {
    const { computer, jink, logs } = await runScene(true, Suit.Diamond);
    const texts = logs.map((entry) => entry.text);
    const full = formatLog(logs);

    const iInvoke = texts.indexOf('马超 发动【铁骑】（目标：电脑1）');
    const iJudge = texts.findIndex((line) => line.startsWith('判定 · 马超 · 铁骑 · 判定牌 【桃】♦5 → 红色，铁骑命中'));
    const iHit = texts.indexOf('马超 的【铁骑】命中：电脑1 不能使用【闪】响应此【杀】♠7');
    const iSkip = texts.indexOf('电脑1 因【铁骑】不能使用【闪】响应 马超 的【杀】♠7，跳过求闪');
    const iDamage = texts.findIndex((line) => line.includes('马超 的【杀】♠7 → 电脑1 受到 1 点普通伤害'));
    expect(iInvoke).toBeGreaterThanOrEqual(0);
    expect(iJudge).toBeGreaterThan(iInvoke);
    expect(iHit).toBeGreaterThan(iJudge);
    expect(iSkip).toBeGreaterThan(iHit);
    expect(iDamage).toBeGreaterThan(iSkip);

    expect(logs[iInvoke]?.kind).toBe('skill');
    expect(logs[iJudge]?.kind).toBe('judge');
    expect(logs[iHit]?.kind).toBe('skill');
    expect(logs[iSkip]?.kind).toBe('skill');
    expect(logs[iDamage]?.kind).toBe('damage');
    // 红判命中后目标没有「打出了【闪】」也没有「没有打出【闪】」——根本没问
    expect(texts.some((line) => line.includes('打出了【闪】'))).toBe(false);
    expect(texts.some((line) => line.includes('没有打出【闪】'))).toBe(false);
    expect(computer.hp).toBe(3);
    expect(computer.hand).toContain(jink);
    // 全程中文映射：不出现技能/牌型/武将的英文键
    expect(full).not.toMatch(/\b(tieqi|mashu|slash|jink|peach|machao|zhangfei)\b/);
    expect(full).not.toContain('undefined');
  });

  it('发动 + 黑判：有技能行、判定行、未命中结果行；目标打出【闪】抵消，无跳过行、无伤害', async () => {
    const { computer, jink, logs } = await runScene(true, Suit.Spade);
    const texts = logs.map((entry) => entry.text);
    const iInvoke = texts.indexOf('马超 发动【铁骑】（目标：电脑1）');
    const iJudge = texts.findIndex((line) => line.startsWith('判定 · 马超 · 铁骑 · 判定牌 【桃】♠5 → 黑色，铁骑未命中'));
    const iMiss = texts.indexOf('马超 的【铁骑】未命中：电脑1 仍可正常使用【闪】响应此【杀】♠7');
    const iRespond = texts.findIndex((line) => line.startsWith('电脑1 打出了【闪】♥2（响应 马超 的【杀】♠7）'));
    expect(iInvoke).toBeGreaterThanOrEqual(0);
    expect(iJudge).toBeGreaterThan(iInvoke);
    expect(iMiss).toBeGreaterThan(iJudge);
    expect(iRespond).toBeGreaterThan(iMiss);
    expect(texts.some((line) => line.includes('跳过求闪'))).toBe(false);
    expect(logs.some((entry) => entry.kind === 'damage')).toBe(false);
    expect(computer.hp).toBe(4);
    expect(computer.hand).not.toContain(jink);
  });

  it('不发动：日志没有铁骑技能行/判定行/结果行，目标正常【闪】响应、无伤害', async () => {
    const { computer, jink, logs } = await runScene(false, Suit.Heart);
    const texts = logs.map((entry) => entry.text);
    // 未发动 → 任何含「铁骑」的日志行都不该出现（SkillDeclined 对铁骑不成行）
    expect(texts.some((line) => line.includes('铁骑'))).toBe(false);
    expect(texts.some((line) => line.includes('判定 · 马超'))).toBe(false);
    expect(texts.some((line) => line.includes('跳过求闪'))).toBe(false);
    expect(logs.some((entry) => entry.kind === 'skill' && entry.text.includes('放弃'))).toBe(false);
    expect(texts.some((line) => line.includes('打出了【闪】♥2'))).toBe(true);
    expect(logs.some((entry) => entry.kind === 'damage')).toBe(false);
    expect(computer.hp).toBe(4);
    expect(computer.hand).not.toContain(jink);
  });
});
