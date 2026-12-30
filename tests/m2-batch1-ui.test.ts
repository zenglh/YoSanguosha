import { describe, expect, it } from 'vitest';
import {
  CardType,
  Notify,
  Player,
  Role,
  Suit,
  landGeneral,
} from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import { skillLabel } from '../src/shared/names';
import { askText } from './support/legacy-prompt-adapter';
import { makeRoom } from './helpers';

const P = (seat: number, name: string) => new Player(seat, seat, name, 4, {
  askForCard: async () => null,
  askForUseCard: async () => null,
  askForChoice: async (_p, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_p, req) => req.visible[0] ?? null,
});

const C = (name: string, suit: Suit, number: number) => ({
  id: 1,
  objectName: name,
  suit,
  number,
  type: CardType.Basic,
});

describe('M2 批1中文名与开局摘要', () => {
  it('13 个新技能 key → 中文名，全部不回落英文键', () => {
    const names: Record<string, string> = {
      fankui: '反馈', tiandu: '天妒', qicai: '奇才', liegong: '烈弓', kuanggu: '狂骨',
      mengjin: '猛进', yingzi: '英姿', biyue: '闭月', keji: '克己', kongcheng: '空城',
      qianxun: '谦逊', weimu: '帷幕', xueyi: '血裔',
    };
    for (const [key, label] of Object.entries(names)) {
      expect(skillLabel(key), key).toBe(label);
      expect(skillLabel(key), key).not.toContain(key);
    }
    expect(skillLabel('paoxiao')).toBe('咆哮');
    expect(skillLabel('mashu')).toBe('马术');
  });

  it('开局摘要：各将列出已实装中文技能（含庞德双技能、袁绍主公技血裔、部分实装只列已装项、白板仍标白板）', () => {
    const { room } = makeRoom(7, ['庞德', '袁绍', '司马懿', '黄忠', '诸葛亮', '徐晃', '张飞'], 30);
    const [pangde, yuanshao, simayi, huangzhong, zhugeliang, xuhuang, zhangfei] = room.players as [
      Player, Player, Player, Player, Player, Player, Player,
    ];
    yuanshao.role = Role.Lord;
    landGeneral(pangde, 'pangde');
    landGeneral(yuanshao, 'yuanshao');
    landGeneral(simayi, 'simayi');
    landGeneral(huangzhong, 'huangzhong');
    landGeneral(zhugeliang, 'zhugeliang');
    landGeneral(xuhuang, 'xuhuang'); // 批6后仍为白板的武将（吕布已实装无双）
    landGeneral(zhangfei, 'zhangfei');
    const logs = logEntries(Notify.GameStart, { players: room.players, seed: 26, first: yuanshao }, { human: pangde });
    const line = (prefix: string) => logs.find((e) => e.text.startsWith(prefix))?.text ?? '';
    expect(line('庞德：')).toContain('已实装技能：马术、猛进');
    expect(line('袁绍：')).toContain('已实装技能：血裔');
    expect(line('司马懿：')).toContain('已实装技能：反馈、鬼才'); // 批2a 补全鬼才后两个都列
    // 批8 收官：诸葛亮补齐观星、徐晃补齐断粮，全部武将均有已实装一般技能（不再有白板）
    expect(line('黄忠：')).toContain('已实装技能：烈弓');
    expect(line('诸葛亮：')).toContain('已实装技能：空城、观星');
    expect(line('徐晃：')).toContain('已实装技能：断粮');
    expect(line('徐晃：')).not.toContain('无已实装武将技能（白板）');
    expect(line('张飞：')).toContain('已实装技能：咆哮');
    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(fankui|tiandu|qicai|liegong|kuanggu|mengjin|yingzi|biyue|keji|kongcheng|qianxun|weimu|xueyi|paoxiao|zhangfei|xuhuang)\b/);
    expect(full).not.toContain('undefined');
  });

  it('可选技能询问横幅走通用中文「是否发动技能：【中文名】？」，不露英文 key', () => {
    const me = P(0, '你');
    for (const [key, label] of [
      ['fankui', '反馈'], ['tiandu', '天妒'], ['liegong', '烈弓'], ['mengjin', '猛进'],
      ['yingzi', '英姿'], ['biyue', '闭月'], ['keji', '克己'],
    ] as const) {
      const banner = askText({ kind: 'skill-invoke', player: me, skill: key }, me);
      expect(banner.tone, key).toBe('act');
      expect(banner.countdownMs, key).toBe(30000);
      expect(banner.text, key).toBe(`是否发动技能：【${label}】？`);
      expect(banner.text, key).not.toContain(key);
    }
  });
});

describe('M2 批1技能日志文案（纯函数）', () => {
  const p0 = P(0, '司马懿');
  const p1 = P(1, '电脑1');
  const line = (skill: string, player: Player, detail: Record<string, unknown>) =>
    logEntries(Notify.SkillUsed, { player, skill, detail })[0];

  it('反馈：装备明牌写区域+牌名；暗抽手牌只写一张手牌（不泄密）', () => {
    const equip = { ...C('Crossbow', Suit.Club, 1), type: CardType.Equip };
    expect(line('fankui', p0, { target: p1, place: 'equip', card: equip })).toEqual({
      kind: 'skill',
      text: '司马懿 发动【反馈】，获得 电脑1 的装备区【诸葛连弩】♣A',
    });
    const hidden = line('fankui', p0, { target: p1, place: 'hand' });
    expect(hidden?.text).toBe('司马懿 发动【反馈】，获得 电脑1 的一张手牌');
    expect(hidden?.text).not.toContain('手牌【');
    expect(hidden?.text).not.toMatch(/♠|♥|♣|♦/);
    expect(hidden?.text).not.toMatch(/fankui|undefined/);
  });

  it('天妒、烈弓（条件/跳过）、狂骨（回复/满血未回）、猛进、英姿、闭月、克己', () => {
    expect(line('tiandu', p0, { card: C('slash', Suit.Heart, 7) })?.text).toBe(
      '司马懿 发动【天妒】，获得判定牌 【杀】♥7',
    );
    expect(line('liegong', p0, {
      target: p1, card: C('slash', Suit.Spade, 7), handCount: 4, hp: 4, attackRange: 1,
      byHandGteHp: true, byHandLteRange: false,
    })?.text).toBe(
      '司马懿 发动【烈弓】（目标：电脑1；条件：目标手牌数≥黄忠体力值；目标手牌 4，黄忠体力 4，攻击范围 1）',
    );
    expect(line('liegong', p0, {
      target: p1, card: C('slash', Suit.Spade, 7), handCount: 1, hp: 4, attackRange: 4,
      byHandGteHp: false, byHandLteRange: true,
    })?.text).toContain('条件：目标手牌数≤黄忠攻击范围');
    expect(line('liegong', p0, { target: p1, card: C('slash', Suit.Spade, 7), skipped: true })?.text).toBe(
      '电脑1 因【烈弓】不能使用【闪】响应 司马懿 的【杀】♠7，跳过求闪',
    );
    expect(line('kuanggu', p0, { target: p1, amount: 1, recovered: 1, hpBefore: 2, hpAfter: 3 })?.text).toBe(
      '司马懿 的【狂骨】生效：对 电脑1 造成伤害后回复 1 点体力（体力 2 → 3）',
    );
    expect(line('kuanggu', p0, { target: p1, amount: 1, recovered: 0, hpBefore: 4, hpAfter: 4 })?.text).toContain(
      '体力已满，未回复体力',
    );
    expect(line('mengjin', p0, { target: p1 })?.text).toBe('司马懿 发动【猛进】：弃置 电脑1 的一张牌');
    expect(line('yingzi', p0, {})?.text).toBe('司马懿 发动【英姿】：本阶段额外摸一张牌');
    expect(line('biyue', p0, {})?.text).toBe('司马懿 发动【闭月】摸一张牌');
    expect(line('keji', p0, {})?.text).toBe('司马懿 发动【克己】跳过弃牌阶段');
    for (const skill of ['tiandu', 'liegong', 'kuanggu', 'mengjin', 'yingzi', 'biyue', 'keji']) {
      const out = line(skill, p0, {
        target: p1, card: C('slash', Suit.Spade, 7), handCount: 1, hp: 4, attackRange: 1,
        byHandGteHp: false, byHandLteRange: true, amount: 1, recovered: 1, hpBefore: 1, hpAfter: 2,
      });
      expect(out?.text, skill).not.toMatch(new RegExp(`${skill}|undefined|NaN`));
    }
    // 烈弓拒绝发动：与铁骑同口径不产生技能行
    expect(logEntries(Notify.SkillDeclined, { player: p0, skill: 'liegong', data: { target: p1 } })).toEqual([]);
  });
});
