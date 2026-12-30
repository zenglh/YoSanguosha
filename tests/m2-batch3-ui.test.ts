import { describe, expect, it } from 'vitest';
import { CardType, Notify, Player, Role, Suit, landGeneral } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import { choiceLabel, skillLabel } from '../src/shared/names';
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
const C = (name: string, suit: Suit, n: number, type: CardType = CardType.Basic) => ({ id: n, objectName: name, suit, number: n, type });

describe('M2 批3中文名、摘要、横幅与日志', () => {
  it('8 个新 key 中文名；摘要按已装项中文列出（多技能将全列；批6已补乱武/烈刃，批7已补放权/悲歌/断肠，不含度势/若愚等未装或仅主公项）', () => {
    const names: Record<string, string> = {
      tuxi: '突袭', shensu: '神速', xiangle: '享乐', wansha: '完杀',
      huoshou: '祸首', zaiqi: '再起', juxiang: '巨象', yinghun: '英魂',
    };
    for (const [key, label] of Object.entries(names)) {
      expect(skillLabel(key), key).toBe(label);
      expect(skillLabel(key), key).not.toContain(key);
    }
    const { room } = makeRoom(8, ['张辽', '夏侯渊', '刘禅', '贾诩', '孟获', '祝融', '孙坚', '徐晃'], 30);
    const ps = room.players as Player[];
    for (const p of ps) p.role = Role.Rebel;
    ps[7]!.role = Role.Lord;
    const ids = ['zhangliao', 'xiahouyuan', 'liushan', 'jiaxu', 'menghuo', 'zhurong', 'sunjian', 'xuhuang'];
    ps.forEach((p, i) => landGeneral(p, ids[i]!));
    const logs = logEntries(Notify.GameStart, { players: ps, seed: 3, first: ps[7]! }, { human: ps[0]! });
    const line = (n: string) => logs.find((e) => e.text.startsWith(`${n}：`))?.text ?? '';
    expect(line('张辽')).toContain('已实装技能：突袭');
    expect(line('夏侯渊')).toContain('已实装技能：神速');
    expect(line('刘禅')).toContain('已实装技能：享乐、放权'); // 批7补全放权
    expect(line('刘禅')).not.toContain('若愚'); // 若愚是主公技，非主公不授予
    expect(line('贾诩')).toContain('已实装技能：帷幕、完杀、乱武'); // 批6补齐乱武（贾诩完整）
    expect(line('孟获')).toContain('已实装技能：祸首、再起');
    expect(line('祝融')).toContain('已实装技能：巨象、烈刃'); // 批6补齐烈刃（祝融完整）
    expect(line('孙坚')).toContain('已实装技能：英魂');
    expect(line('徐晃')).toContain('已实装技能：断粮'); // 批8 补齐断粮后不再有白板
    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(tuxi|shensu|xiangle|wansha|huoshou|zaiqi|juxiang|yinghun|undefined|NaN)\b/);
  });

  it('人类多选/选项/选目标中文横幅；非人类等待态；二选一选项中文映射', () => {
    const me = P(0, '你'); const ai = P(1, '电脑1');
    const multi = askText({ kind: 'players-chosen', player: me, candidates: [ai], min: 1, max: 2, reason: 'tuxi' }, me);
    expect(multi.tone).toBe('act');
    expect(multi.text).toBe('请选择 1–2 名有手牌的其他角色（选好后点确定）');
    expect(multi.countdownMs).toBeGreaterThan(0);
    const wait = askText({ kind: 'players-chosen', player: ai, candidates: [me], min: 1, max: 2, reason: 'tuxi' }, me);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain('等待 电脑1');
    expect(wait.countdownMs).toBeUndefined();
    expect(askText({ kind: 'player-chosen', player: me, candidates: [ai], reason: 'shensu' }, me).text).toBe('请选择【神速】的目标');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [ai], reason: 'yinghun' }, me).text).toBe('请选择【英魂】的目标');
    const x = askText({ kind: 'choice', player: ai, req: { skill: 'xiangle', choices: ['discard', 'giveUp'] } }, me);
    expect(x.tone).toBe('wait'); expect(x.text).toContain('电脑1');
    const xm = askText({ kind: 'choice', player: me, req: { skill: 'xiangle', choices: ['discard', 'giveUp'] } }, me);
    expect(xm.text).toContain('享乐'); expect(xm.text).toContain('弃置一张基本牌'); expect(xm.text).toContain('不弃置');
    const y = askText({ kind: 'choice', player: me, req: { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { x: 2 } } }, me);
    // 批3复验修：英魂选项/横幅代入当前已损体力 X（不再显示字面 X）
    expect(y.text).toContain('英魂'); expect(y.text).toContain('摸2张牌'); expect(y.text).toContain('弃置2张牌');
    expect(y.text).not.toContain('摸X张牌');
    expect(choiceLabel('xiangle', 'giveUp')).toBe('不弃置（此【杀】对刘禅无效）');
    expect(choiceLabel('yinghun', 'd1tx')).toBe('令目标摸1张牌，然后弃置X张牌');
    expect(choiceLabel('yinghun', 'dxt1', 3)).toBe('令目标摸3张牌，然后弃置1张牌');
    expect(choiceLabel('yinghun', 'd1tx', 3)).toBe('令目标摸1张牌，然后弃置3张牌');
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'zaiqi' }, me).text).toBe('是否发动技能：【再起】？');
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'shensu', data: { option: 2 } }, me).text).toContain('神速');
  });

  it('8 技能中文日志行、再起亮牌公开、无英文key/undefined/NaN', () => {
    const owner = P(0, '孟获'); const other = P(1, '电脑1');
    const line = (skill: string, detail: Record<string, unknown>, player: Player = owner, target?: Player) =>
      logEntries(Notify.SkillUsed, { player, skill, detail, ...(target ? { target } : {}) })[0]?.text ?? '';
    const texts = [
      line('tuxi', { targets: [{ target: other, handBefore: 3, handAfter: 2 }] }, P(0, '张辽')),
      line('tuxi', { phase: 'result', targets: [{ target: other, handBefore: 3, handAfter: 2 }] }, P(0, '张辽')),
      line('shensu', { option: 1, target: other, card: C('slash', Suit.Club, 7) }, P(0, '夏侯渊'), other),
      line('shensu', { option: 2, target: other, card: C('slash', Suit.Club, 7), discarded: C('Crossbow', Suit.Club, 1, CardType.Equip) }, P(0, '夏侯渊'), other),
      line('xiangle', { target: other, mode: 'discard', card: C('peach', Suit.Heart, 3) }, P(0, '刘禅'), other),
      line('xiangle', { target: other, mode: 'nullified', card: C('slash', Suit.Club, 8) }, P(0, '刘禅'), other),
      line('xiangle', { target: other, mode: 'no-basic', card: C('slash', Suit.Club, 8) }, P(0, '刘禅'), other),
      line('wansha', { dying: other }, P(0, '贾诩')),
      line('huoshou', { mode: 'immune', card: C('savage_assault', Suit.Spade, 7, CardType.Trick) }, P(0, '孟获')),
      line('huoshou', { mode: 'source', target: other, from: P(2, '使用者'), card: C('savage_assault', Suit.Spade, 7, CardType.Trick) }, P(0, '孟获'), other),
      line('zaiqi', { phase: 'invoke', x: 2 }, P(0, '孟获')),
      line('zaiqi', { phase: 'result', x: 2, hearts: 1, recovered: 1, gained: 1 }, P(0, '孟获')),
      line('juxiang', { card: C('savage_assault', Suit.Spade, 7, CardType.Trick) }, P(0, '祝融')),
      line('juxiang', { mode: 'immune' }, P(0, '祝融')),
      line('yinghun', { target: other, x: 2, mode: 'dxt1', drawCount: 2, discardWanted: 1 }, P(0, '孙坚'), other),
      line('yinghun', { phase: 'result', target: other, x: 2, mode: 'dxt1', drawCount: 2, discardCount: 1 }, P(0, '孙坚'), other),
    ];
    expect(texts[0]).toBe('张辽 发动【突袭】放弃摸牌，从 电脑1 随机获得一张手牌');
    expect(texts[1]).toContain('手牌 3 → 2');
    expect(texts[2]).toContain('跳过判定阶段和摸牌阶段');
    expect(texts[2]).toContain('视为对 电脑1 使用【杀】');
    expect(texts[3]).toContain('弃置装备【诸葛连弩】♣A');
    expect(texts[4]).toContain('弃置基本牌【桃】♥3，此【杀】继续生效');
    expect(texts[5]).toContain('未弃置基本牌');
    expect(texts[6]).toContain('没有基本牌');
    expect(texts[7]).toContain('【完杀】生效');
    expect(texts[8]).toBe('孟获 的【祸首】生效：【南蛮入侵】对 孟获 无效');
    expect(texts[9]).toContain('伤害来源视为 孟获');
    expect(texts[10]).toContain('放弃摸牌');
    expect(texts[11]).toContain('回复 1 点体力');
    expect(texts[12]).toContain('发动【巨象】获得【南蛮入侵】');
    expect(texts[13]).toContain('对 祝融 无效');
    expect(texts[14]).toContain('令 电脑1 执行');
    expect(texts[15]).toContain('实际摸 2 张、弃置 1 张');
    for (const t of texts) expect(t).not.toMatch(/tuxi|shensu|xiangle|wansha|huoshou|zaiqi|juxiang|yinghun|undefined|NaN/);
    // 再起公开亮牌
    const rev = logEntries(Notify.CardsRevealed, { cards: [C('peach', Suit.Heart, 3), C('slash', Suit.Spade, 7)], by: owner, reason: 'zaiqi' })[0]?.text ?? '';
    expect(rev).toBe('孟获 的【再起】亮出牌堆顶 2 张：【桃】♥3、【杀】♠7');
    expect(rev).not.toContain('undefined');
  });
});
