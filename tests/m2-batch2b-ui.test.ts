import { describe, expect, it } from 'vitest';
import { CardType, MoveReason, Notify, Place, Player, Role, Suit, landGeneral } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import { skillLabel } from '../src/shared/names';
import { askText } from './support/legacy-prompt-adapter';
import { makeRoom } from './helpers';

const P = (seat: number, name: string) =>
  new Player(seat, seat, name, 4, {
    askForCard: async () => null,
    askForUseCard: async () => null,
    askForChoice: async (_p, req) => req.choices[0] ?? '',
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async () => false,
    askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
    askForCardChosen: async (_p, req) => req.visible[0] ?? null,
  }) as Player;

describe('M2 批2b中文名、摘要、横幅与日志', () => {
  it('4 个新 key 中文名与开局摘要（红颜/行殇/枭姬/陆逊谦逊+连营；只列已装项）', () => {
    const names: Record<string, string> = { hongyan: '红颜', xingshang: '行殇', xiaoji: '枭姬', lianying: '连营' };
    for (const [key, label] of Object.entries(names)) {
      expect(skillLabel(key), key).toBe(label);
      expect(skillLabel(key), key).not.toContain(key);
    }
    const { room } = makeRoom(5, ['小乔', '曹丕', '孙尚香', '陆逊', '徐晃'], 30);
    const [xq, cp, ssx, lx, dq] = room.players as [Player, Player, Player, Player, Player];
    for (const p of [xq, cp, ssx, lx]) p.role = Role.Rebel;
    dq.role = Role.Lord;
    landGeneral(xq, 'xiaoqiao');
    landGeneral(cp, 'caopi');
    landGeneral(ssx, 'sunshangxiang');
    landGeneral(lx, 'luxun');
    landGeneral(dq, 'xuhuang');
    const logs = logEntries(Notify.GameStart, { players: room.players, seed: 28, first: dq }, { human: xq });
    const line = (n: string) => logs.find((e) => e.text.startsWith(`${n}：`))?.text ?? '';
    expect(line('小乔')).toContain('已实装技能：红颜、天香'); // 批6补全天香
    expect(line('曹丕')).toContain('已实装技能：行殇');
    expect(line('曹丕')).not.toContain('无已实装武将技能（白板）');
    expect(line('孙尚香')).toContain('已实装技能：枭姬');
    expect(line('陆逊')).toContain('已实装技能：谦逊、连营');
    expect(line('陆逊')).not.toContain('度势');
    expect(line('徐晃')).toContain('已实装技能：断粮'); // 批8 补齐断粮后不再有白板
    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(hongyan|xingshang|xiaoji|lianying|xiaoqiao|caopi|sunshangxiang|luxun|undefined|NaN)\b/);
  });

  it('可选横幅：行殇/枭姬/连营「是否发动技能：【…】？」；放弃行中文；红颜锁定无询问', () => {
    const me = P(0, '你');
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'xingshang' }, me).text).toBe('是否发动技能：【行殇】？');
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'xiaoji' }, me).text).toBe('是否发动技能：【枭姬】？');
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'lianying' }, me).text).toBe('是否发动技能：【连营】？');
    for (const skill of ['xingshang', 'xiaoji', 'lianying']) {
      const declined = logEntries(Notify.SkillDeclined, { player: me, skill })[0]?.text ?? '';
      expect(declined, skill).toContain('放弃发动');
      expect(declined, skill).not.toMatch(new RegExp(`${skill}|undefined|NaN`));
    }
    const declinedLine = formatLog(logEntries(Notify.SkillDeclined, { player: me, skill: 'xingshang' }));
    expect(declinedLine).toContain('行殇');
    expect(declinedLine).not.toContain('xingshang');
  });

  it('红颜判定日志展示有效红桃并给出一致结论；行殇日志公开装备/判定、不列暗手牌；枭姬/连营中文行', () => {
    const xq = P(0, '小乔');
    const cp = P(1, '曹丕');
    const victim = P(2, '死者');
    const card = { id: 1, objectName: 'slash', suit: Suit.Spade, number: 5, type: CardType.Basic };
    const jlog = logEntries(Notify.JudgeFinished, { who: xq, pattern: '.|spade|2~9', good: true, reason: 'lightning', card, effectiveSuit: Suit.Heart })[0]?.text ?? '';
    expect(jlog).toContain('判定牌 【杀】♥5');
    expect(jlog).not.toContain('♠5');
    expect(jlog).toContain('未命中（不是黑桃 2~9），闪电传给下家');
    const ind = logEntries(Notify.JudgeFinished, { who: xq, pattern: '.|heart', good: true, reason: 'indulgence', card, effectiveSuit: Suit.Heart })[0]?.text ?? '';
    expect(ind).toContain('♥5');
    expect(ind).toContain('红桃，乐不思蜀不生效');
    // 无 effectiveSuit 的普通人判定仍显示黑桃
    const normal = logEntries(Notify.JudgeFinished, { who: cp, pattern: '.|spade|2~9', good: false, reason: 'lightning', card })[0]?.text ?? '';
    expect(normal).toContain('【杀】♠5');
    expect(normal).toContain('命中（黑桃 2~9），闪电落下造成 3 点雷电伤害');

    const peach = { id: 2, objectName: 'peach', suit: Suit.Heart, number: 3, type: CardType.Basic };
    const equip = { id: 3, objectName: 'Crossbow', suit: Suit.Club, number: 1, type: CardType.Equip };
    const judge = { id: 4, objectName: 'indulgence', suit: Suit.Club, number: 6, type: CardType.Trick };
    const xs = logEntries(Notify.SkillUsed, {
      player: cp, skill: 'xingshang',
      detail: { target: victim, handCount: 1, equips: [equip], judgeZone: [judge] },
    })[0]?.text ?? '';
    expect(xs).toBe('曹丕 发动【行殇】，获得 死者 的所有牌：手牌 1 张、装备区 【诸葛连弩】♣A、判定区 【乐不思蜀】♣6');
    expect(xs).not.toContain('桃');
    expect(xs).not.toContain('♥3');
    // 第三方观察者看 AI 曹丕拿 AI 死者的暗手牌：既有获得日志只写「一张手牌」、不写牌名
    const observer = P(9, '旁观');
    const hidden = logEntries(Notify.CardsObtained, {
      player: cp, from: victim, cards: [peach], place: Place.Hand,
      reason: { reason: MoveReason.GetCard, playerId: cp.name, skillName: 'xingshang' },
    }, { human: observer });
    const hiddenText = formatLog(hidden);
    expect(hiddenText).not.toContain('桃');
    expect(hiddenText).toContain('手牌');
    expect(hiddenText).not.toMatch(/xingshang|undefined|NaN/);
    // 获得者本人可见牌名
    const own = formatLog(logEntries(Notify.CardsObtained, {
      player: cp, from: victim, cards: [peach], place: Place.Hand,
      reason: { reason: MoveReason.GetCard, playerId: cp.name, skillName: 'xingshang' },
    }, { human: cp }));
    expect(own).toContain('【桃】♥3');
    const xj = logEntries(Notify.SkillUsed, { player: P(0, '孙尚香'), skill: 'xiaoji', detail: { index: 1, total: 1 } })[0]?.text ?? '';
    expect(xj).toBe('孙尚香 发动【枭姬】摸两张牌');
    const ly = logEntries(Notify.SkillUsed, { player: P(0, '陆逊'), skill: 'lianying', detail: {} })[0]?.text ?? '';
    expect(ly).toBe('陆逊 发动【连营】摸一张牌');
    for (const t of [xs, hiddenText, own, xj, ly]) expect(t).not.toMatch(/undefined|NaN/);
  });
});
