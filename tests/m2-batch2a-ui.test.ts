import { describe, expect, it } from 'vitest';
import { CardType, Notify, Place, Player, Role, Suit, landGeneral } from '../src/engine';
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

const C = (name: string, suit: Suit, number: number) => ({
  id: 1,
  objectName: name,
  suit,
  number,
  type: CardType.Basic,
});

describe('M2 批2a中文名、摘要与交互文案', () => {
  it('10 个新 key 中文名映射，不回落英文键', () => {
    const names: Record<string, string> = {
      guicai: '鬼才', guidao: '鬼道', jianxiong: '奸雄', ganglie: '刚烈', luoyi: '裸衣',
      yiji: '遗计', luoshen: '洛神', jizhi: '集智', jieming: '节命', leiji: '雷击',
    };
    for (const [key, label] of Object.entries(names)) {
      expect(skillLabel(key), key).toBe(label);
      expect(skillLabel(key), key).not.toContain(key);
    }
  });

  it('开局摘要多技能将列全已装中文技能：司马懿/郭嘉/黄月英/张角（主公含黄天）/曹操主公有护驾+奸雄', () => {
    const { room } = makeRoom(6, ['司马懿', '郭嘉', '黄月英', '张角', '曹操', '徐晃'], 30);
    const [sima, guo, hy, zhang, cao, daqiao] = room.players as [Player, Player, Player, Player, Player, Player];
    sima.role = Role.Rebel;
    guo.role = Role.Rebel;
    hy.role = Role.Rebel;
    zhang.role = Role.Lord;
    cao.role = Role.Rebel;
    daqiao.role = Role.Loyalist;
    landGeneral(sima, 'simayi');
    landGeneral(guo, 'guojia');
    landGeneral(hy, 'huangyueying');
    landGeneral(zhang, 'zhangjiao');
    landGeneral(cao, 'caocao');
    landGeneral(daqiao, 'xuhuang');
    const logs = logEntries(Notify.GameStart, { players: room.players, seed: 27, first: zhang }, { human: sima });
    const line = (n: string) => logs.find((e) => e.text.startsWith(`${n}：`))?.text ?? '';
    expect(line('司马懿')).toContain('已实装技能：反馈、鬼才');
    expect(line('郭嘉')).toContain('已实装技能：天妒、遗计');
    expect(line('黄月英')).toContain('已实装技能：奇才、集智');
    expect(line('张角')).toContain('已实装技能：黄天、雷击、鬼道');
    expect(line('曹操')).toContain('已实装技能：奸雄');
    expect(line('曹操')).not.toContain('护驾'); // 非主公没有主公技
    expect(line('徐晃')).toContain('已实装技能：断粮'); // 批8 补齐断粮后不再有白板
    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(guicai|guidao|jianxiong|ganglie|luoyi|yiji|luoshen|jizhi|jieming|leiji|simayi|huangyueying)\b/);
    expect(full).not.toContain('undefined');
  });

  it('改判选牌横幅：鬼才手牌 / 鬼道黑色手牌或装备牌，写明目标与确认取消；洛神继续询问；刚烈二选一中文化', () => {
    const me = P(0, '你');
    const other = P(1, '电脑1');
    const card = C('slash', Suit.Spade, 7);
    const reqBase = { pattern: '.', prompt: 'guicai', candidates: [], method: 'use' as const };
    const raw = askText({ kind: 'card', player: me, req: { ...reqBase, context: { kind: 'retrial', target: other, card, skill: 'guicai' } } }, me);
    expect(raw.tone).toBe('act');
    expect(raw.text).toContain('【鬼才】');
    expect(raw.text).toContain('请选择一张手牌替换 电脑1 的判定牌');
    expect(raw.text).toContain('确定打出 / 取消不发动');
    expect(raw.text).not.toContain('guicai');
    const equipReq = askText({ kind: 'card', player: me, req: { pattern: '.|black', prompt: 'guidao', candidates: [], method: 'use', context: { kind: 'retrial', target: other, card, skill: 'guidao' } } }, me);
    expect(equipReq.text).toContain('【鬼道】');
    expect(equipReq.text).toContain('黑色手牌或装备牌');
    const wait = askText({ kind: 'card', player: other, req: { ...reqBase, context: { kind: 'retrial', target: me, card, skill: 'guicai' } } }, me);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toBe('等待 电脑1 决定是否改判 你 的判定');

    expect(askText({ kind: 'skill-invoke', player: me, skill: 'luoshen', data: { phase: 'invoke' } }, me).text).toBe('是否发动技能：【洛神】？');
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'luoshen', data: { phase: 'continue' } }, me).text).toBe('是否继续发动【洛神】？');
    const choice = askText({ kind: 'choice', player: other, req: { skill: 'ganglie', choices: ['discard', 'damage'] } }, me);
    expect(choice.tone).toBe('wait');
    const myChoice = askText({ kind: 'choice', player: me, req: { skill: 'ganglie', choices: ['discard', 'damage'] } }, me);
    expect(myChoice.text).toContain('弃置两张手牌');
    expect(myChoice.text).toContain('受到1点伤害');
    expect(myChoice.text).toContain('刚烈');
  });
});

describe('M2 批2a技能日志文案（纯函数）', () => {
  const owner = P(0, '司马懿');
  const target = P(1, '电脑1');
  const line = (skill: string, detail: Record<string, unknown>, player: Player = owner) =>
    logEntries(Notify.SkillUsed, { player, skill, detail })[0]?.text ?? '';

  it('改判/奸雄/刚烈/裸衣/遗计/洛神/集智/节命/雷击中文行，无英文键/undefined', () => {
    const oldCard = C('slash', Suit.Spade, 7);
    const newCard = C('peach', Suit.Heart, 5);
    expect(line('guicai', { previous: oldCard, card: newCard, reason: 'tieqi', who: target })).toBe(
      '司马懿 发动【鬼才】，以 【桃】♥5 替换判定牌 【杀】♠7（铁骑，判定者：电脑1）',
    );
    const zhangjiao = P(0, '张角');
    expect(line('guidao', { previous: oldCard, card: C('Crossbow', Suit.Club, 1), reason: 'luoshen', who: zhangjiao, fromPlace: Place.Equip }, zhangjiao)).toContain(
      '张角 发动【鬼道】，以装备区的 【诸葛连弩】♣A 替换判定牌 【杀】♠7（洛神，判定者：张角）',
    );
    expect(line('jianxiong', { cards: [oldCard] }, P(0, '曹操'))).toBe('曹操 发动【奸雄】，获得造成伤害的牌 【杀】♠7');
    expect(line('ganglie', { target, mode: 'discard' }, P(0, '夏侯惇'))).toBe('夏侯惇 的【刚烈】生效：电脑1 选择弃置两张手牌');
    expect(line('ganglie', { target, mode: 'forced-damage' }, P(0, '夏侯惇'))).toContain('无法弃置两张手牌，受到 夏侯惇 对其造成的 1 点伤害');
    expect(line('luoyi', { phase: 'draw' }, P(0, '许褚'))).toContain('许褚 发动【裸衣】：本回合少摸一张牌');
    expect(line('luoyi', { card: oldCard, target, before: 1, after: 2 }, P(0, '许褚'))).toBe('许褚 的【裸衣】生效：【杀】♠7 伤害 +1（1 → 2）');
    expect(line('yiji', { phase: 'invoke', point: 1, total: 2 }, P(0, '郭嘉'))).toBe('郭嘉 发动【遗计】：摸两张牌并分配（第 1/2 点伤害）');
    expect(line('yiji', { phase: 'give', to: target }, P(0, '郭嘉'))).toBe('郭嘉 将一张牌交给 电脑1（遗计）');
    expect(line('yiji', { phase: 'give', to: owner, kept: true }, P(0, '郭嘉'))).toBe('郭嘉 将一张牌留给自己（遗计）');
    expect(line('luoshen', { phase: 'invoke' }, P(0, '甄姬'))).toBe('甄姬 发动【洛神】');
    expect(line('luoshen', { phase: 'gain', card: oldCard }, P(0, '甄姬'))).toBe('甄姬 的【洛神】立即获得判定牌 【杀】♠7');
    expect(line('jizhi', {}, P(0, '黄月英'))).toBe('黄月英 发动【集智】摸一张牌');
    expect(line('jieming', { target, count: 2, handBefore: 1, handAfter: 3 }, P(0, '荀彧'))).toBe('荀彧 发动【节命】（目标：电脑1）令其摸 2 张牌（手牌 1 → 3）');
    expect(line('leiji', { target }, P(0, '张角'))).toBe('张角 发动【雷击】（目标：电脑1）');
    for (const [skill, detail, player] of [
      ['guicai', { previous: oldCard, card: newCard, reason: 'leiji', who: target }, owner],
      ['guidao', { previous: oldCard, card: newCard, reason: 'leiji', who: target }, owner],
      ['jianxiong', { cards: [oldCard] }, owner],
      ['ganglie', { target, mode: 'discard' }, owner],
      ['luoyi', { card: oldCard, target, before: 1, after: 2 }, owner],
      ['yiji', { phase: 'invoke', point: 1, total: 1 }, owner],
      ['luoshen', { phase: 'gain', card: oldCard }, owner],
      ['jizhi', {}, owner],
      ['jieming', { target, count: 2, handBefore: 1, handAfter: 3 }, owner],
      ['leiji', { target }, owner],
    ] as const) {
      const text = line(skill, detail, player);
      expect(text, skill).not.toMatch(new RegExp(`${skill}|undefined|NaN`));
    }
  });

  it('判定结论文案：刚烈/洛神/雷击', () => {
    const who = P(0, 'P0');
    const j = (reason: string, good: boolean, card = C('slash', Suit.Spade, 7)) =>
      logEntries(Notify.JudgeFinished, { who, pattern: '.', good, reason, card }).find((e) => e.kind === 'judge')?.text ?? '';
    expect(j('ganglie', true)).toContain('不为红桃，刚烈生效');
    expect(j('ganglie', false)).toContain('红桃，刚烈不生效');
    expect(j('luoshen', true)).toContain('黑色，洛神生效，立即获得此判定牌');
    expect(j('luoshen', false)).toContain('红色，洛神结束');
    expect(j('leiji', true)).toContain('黑桃，雷击命中');
    expect(j('leiji', false)).toContain('不是黑桃，雷击未命中');
  });
});
