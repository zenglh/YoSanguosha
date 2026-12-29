import { describe, expect, it } from 'vitest';
import {
  CardType, Notify, Player, Role, Suit, landGeneral,
} from '../src/engine';
import type { Card } from '../src/engine';
import { formatLog, logEntries } from '../src/web/log';
import { choiceLabel, skillLabel } from '../src/web/names';
import { askText, narrowRequest } from '../src/web/request';
import { canConfirmCards, emptyDiscard, toggleDiscardCard } from '../src/web/selection';
import { makeRoom } from './helpers';
import { emptyPlay } from '../src/web/selection';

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
const C = (name: string, suit: Suit, n: number, type: CardType = CardType.Basic): Card => ({ id: n, objectName: name, suit, number: n, type });

describe('M2 批5：中文名、开局摘要、横幅与收窄', () => {
  it('8 个新 key 中文名；摘要按已装项中文列出新技能（孙权/黄盖/周瑜/孙尚香/张昭＆张纮/华佗/典韦/刘备），无英文 key', () => {
    const names: Record<string, string> = {
      zhiheng: '制衡', kurou: '苦肉', fanjian: '反间', jieyin: '结姻',
      zhijian: '直谏', qingnang: '青囊', qiangxi: '强袭', rende: '仁德',
    };
    for (const [key, label] of Object.entries(names)) {
      expect(skillLabel(key), key).toBe(label);
      expect(skillLabel(key), key).not.toBe(key);
    }
    const { room } = makeRoom(8, ['孙权', '黄盖', '周瑜', '孙尚香', '张昭＆张纮', '华佗', '典韦', '刘备'], 30);
    const ps = room.players as Player[];
    for (const p of ps) p.role = Role.Rebel;
    ps[7]!.role = Role.Lord;
    const ids = ['sunquan', 'huanggai', 'zhouyu', 'sunshangxiang', 'erzhang', 'huatuo', 'dianwei', 'liubei'];
    ps.forEach((p, i) => landGeneral(p, ids[i]!));
    const logs = logEntries(Notify.GameStart, { players: ps, seed: 3, first: ps[7]! }, { human: ps[0]! });
    const line = (n: string) => logs.find((e) => e.text.startsWith(`${n}：`))?.text ?? '';
    expect(line('孙权')).toContain('已实装技能：制衡');
    expect(line('黄盖')).toContain('已实装技能：苦肉');
    expect(line('周瑜')).toContain('已实装技能：英姿、反间');
    expect(line('孙尚香')).toContain('已实装技能：枭姬、结姻');
    expect(line('张昭＆张纮')).toContain('已实装技能：直谏');
    expect(line('华佗')).toContain('已实装技能：急救、青囊');
    expect(line('典韦')).toContain('已实装技能：强袭');
    expect(line('刘备')).toContain('仁德');
    expect(line('刘备')).toContain('激将'); // 主公：激将与仁德并存
    // 刘备非主公时只有仁德；孙权非主公时只有制衡
    expect(line('孙权')).not.toContain('救援');
    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(zhiheng|kurou|fanjian|jieyin|zhijian|qingnang|qiangxi|rende|undefined|NaN)\b/);
  });

  it('人类/等待态横幅：选牌（8 技能）、反间四花色中文、强袭成本中文、选目标原因、带技能按钮的出牌提示', () => {
    const me = P(0, '你'); const ai = P(1, '电脑1');
    // 选牌
    const sel = (reason: string) => askText({ kind: 'select-cards', player: me, req: { reason, candidates: [], min: 1, max: 3, purpose: 'cost' } }, me);
    expect(sel('zhiheng').tone).toBe('act');
    expect(sel('zhiheng').countdownMs).toBeGreaterThan(0);
    expect(sel('zhiheng').text).toContain('【制衡】');
    expect(sel('zhiheng').text).toContain('任意张');
    expect(sel('zhiheng').text).toContain('装备区');
    expect(sel('zhiheng').text).toContain('确定');
    expect(sel('zhiheng').text).toContain('取消');
    expect(sel('rende').text).toContain('要交出的手牌');
    const waitSel = askText({ kind: 'select-cards', player: ai, req: { reason: 'zhiheng', candidates: [], min: 1, max: 3 } }, me);
    expect(waitSel.tone).toBe('wait');
    expect(waitSel.countdownMs).toBeUndefined();
    expect(waitSel.text).toContain('等待 电脑1');
    expect(waitSel.text).toContain('制衡');
    // 恰好 N 张的措辞
    const ex = (reason: string) => askText({ kind: 'select-cards', player: me, req: { reason, candidates: [], min: 2, max: 2, purpose: 'cost' } }, me).text;
    expect(ex('jieyin')).toContain('2 张手牌弃置');
    expect(askText({ kind: 'select-cards', player: me, req: { reason: 'jieyin', candidates: [], min: 2, max: 2, purpose: 'cost' } }, me).text).toContain('弃置');
    expect(askText({ kind: 'select-cards', player: me, req: { reason: 'zhijian', candidates: [], min: 1, max: 1, purpose: 'pick' } }, me).text).toContain('装备牌');
    expect(askText({ kind: 'select-cards', player: me, req: { reason: 'qingnang', candidates: [], min: 1, max: 1, purpose: 'cost' } }, me).text).toContain('1 张手牌弃置');
    expect(askText({ kind: 'select-cards', player: me, req: { reason: 'rende', candidates: [], min: 1, max: 3, purpose: 'give' } }, me).text).toContain('至少 1 张');
    // 反间四花色
    expect(['spade', 'heart', 'club', 'diamond'].map((s) => choiceLabel('fanjian', s))).toEqual(['黑桃', '红桃', '梅花', '方块']);
    const fj = askText({ kind: 'choice', player: me, req: { skill: 'fanjian', choices: ['spade', 'heart', 'club', 'diamond'], data: { from: ai } } }, me);
    expect(fj.tone).toBe('act');
    expect(fj.text).toContain('【反间】');
    expect(fj.text).toContain('电脑1');
    expect(fj.text).toContain('黑桃');
    expect(fj.text).toContain('红桃');
    expect(fj.text).toContain('梅花');
    expect(fj.text).toContain('方块');
    expect(fj.text).not.toMatch(/\b(spade|heart|club|diamond)\b/);
    const fjWait = askText({ kind: 'choice', player: ai, req: { skill: 'fanjian', choices: ['spade', 'heart', 'club', 'diamond'], data: { from: me } } }, me);
    expect(fjWait.tone).toBe('wait');
    expect(fjWait.text).toContain('等待 电脑1');
    expect(fjWait.text).toContain('花色');
    // 强袭成本
    expect(choiceLabel('qiangxi', 'loseHp')).toBe('失去1点体力');
    expect(choiceLabel('qiangxi', 'discardWeapon')).toBe('弃置一张武器牌（手牌或装备区）');
    expect(choiceLabel('qiangxi', 'cancel')).toBe('取消（不发动）');
    const qx = askText({ kind: 'choice', player: me, req: { skill: 'qiangxi', choices: ['cancel', 'loseHp', 'discardWeapon'], data: { canLoseHp: true, canDiscardWeapon: true } } }, me);
    expect(qx.text).toContain('【强袭】');
    expect(qx.text).toContain('失去1点体力');
    expect(qx.text).toContain('弃置一张武器牌（手牌或装备区）');
    expect(qx.text).not.toContain('loseHp');
    expect(askText({ kind: 'choice', player: ai, req: { skill: 'qiangxi', choices: ['cancel', 'loseHp', 'discardWeapon'] } }, me).tone).toBe('wait');
    // 选目标原因
    const targetTexts: Array<[string, string]> = [
      ['fanjian', '【反间】'], ['jieyin', '已受伤的其他男性'], ['zhijian', '槽位为空'], ['qingnang', '【青囊】'], ['qiangxi', '攻击范围'], ['rende', '【仁德】'],
    ];
    for (const [reason, want] of targetTexts) {
      const t = askText({ kind: 'player-chosen', player: me, candidates: [ai], reason }, me);
      expect(t.tone, reason).toBe('act');
      expect(t.text, reason).toContain(want);
      const w = askText({ kind: 'player-chosen', player: ai, candidates: [me], reason }, me);
      expect(w.tone, reason).toBe('wait');
    }
    // 出牌提示带技能按钮
    const withSkill = askText({ kind: 'use-card', player: me, req: { candidates: [], activeSkills: [{ skill: 'zhiheng' }] } }, me);
    expect(withSkill.text).toContain('技能按钮');
    expect(askText({ kind: 'use-card', player: me, req: { candidates: [] } }, me).text).toBe('轮到你出牌：选一张牌，再点目标');
  });

  it('narrowRequest 收窄选牌询问；负载不全不猜；选牌确定状态 min..max', () => {
    const me = P(0, '你');
    const req = { reason: 'zhiheng', candidates: [C('slash', Suit.Spade, 7)], min: 1, max: 2 };
    const narrowed = narrowRequest(Notify.SelectCardsAsked, { player: me, req });
    expect(narrowed).toMatchObject({ kind: 'select-cards', player: me });
    expect(narrowRequest(Notify.SelectCardsAsked, { player: me, req: { reason: 'zhiheng', candidates: [] } })).toBeUndefined();
    expect(narrowRequest(Notify.SelectCardsAsked, { player: me })).toBeUndefined();
    expect(narrowRequest(Notify.CardsDrawn, { player: me })).toBeUndefined();
    // 选牌状态
    let st = emptyDiscard;
    expect(canConfirmCards(st, 1, 3)).toBe(false);
    st = toggleDiscardCard(req.candidates, st, req.candidates[0]!);
    expect(canConfirmCards(st, 1, 3)).toBe(true);
    const three = [C('a', Suit.Spade, 1), C('b', Suit.Heart, 2), C('c', Suit.Club, 3)];
    expect(canConfirmCards({ cards: three }, 1, 2)).toBe(false);
    expect(canConfirmCards({ cards: three }, 1, 3)).toBe(true);
    expect(emptyPlay.card).toBeNull();
  });

  it('8 技能中文日志行、HpLost、反间公开亮牌、仁德暗牌按观察者脱敏、恢复来源；无英文 key/undefined/NaN', () => {
    const owner = P(0, '你'); const other = P(1, '电脑1');
    const line = (skill: string, detail: Record<string, unknown>, player: Player = owner, target?: Player) =>
      logEntries(Notify.SkillUsed, { player, skill, detail, ...(target ? { target } : {}) })[0]?.text ?? '';
    const c = (name: string, suit: Suit, n: number, type: CardType = CardType.Basic) => C(name, suit, n, type);
    const texts = [
      line('zhiheng', { count: 3 }, P(0, '孙权')),
      line('kurou', {}, P(0, '黄盖')),
      line('fanjian', { phase: 'invoke', target: other }, P(0, '周瑜'), other),
      line('fanjian', { phase: 'result', target: other, suit: 'spade', chosen: 'heart', match: false }, P(0, '周瑜'), other),
      line('fanjian', { phase: 'result', target: other, suit: 'heart', chosen: 'heart', match: true }, P(0, '周瑜'), other),
      line('jieyin', { target: other, cards: [c('peach', Suit.Heart, 3), c('jink', Suit.Diamond, 4)], count: 2 }, P(0, '孙尚香'), other),
      line('zhijian', { target: other, card: c('Crossbow', Suit.Club, 1, CardType.Equip), slot: 'weapon' }, P(0, '张昭＆张纮'), other),
      line('qingnang', { target: other, card: c('slash', Suit.Spade, 7) }, P(0, '华佗'), other),
      line('qingnang', { phase: 'result', target: other, card: c('slash', Suit.Spade, 7), recovered: 0 }, P(0, '华佗'), other),
      line('qiangxi', { mode: 'loseHp', target: other }, P(0, '典韦'), other),
      line('qiangxi', { mode: 'discardWeapon', target: other, card: c('KylinBow', Suit.Heart, 5, CardType.Equip) }, P(0, '典韦'), other),
      line('rende', { target: other, count: 2, givenBefore: 0, givenAfter: 2, thresholdReached: true, recovered: 1 }, P(0, '刘备'), other),
    ];
    expect(texts[0]).toBe('孙权 发动【制衡】：弃置 3 张牌，然后摸 3 张牌');
    expect(texts[1]).toBe('黄盖 发动【苦肉】，失去 1 点体力');
    expect(texts[2]).toBe('周瑜 对 电脑1 发动【反间】');
    expect(texts[3]).toContain('电脑1 展示的牌为黑桃');
    expect(texts[3]).toContain('红桃');
    expect(texts[3]).toContain('不同');
    expect(texts[3]).toContain('周瑜 对其造成 1 点伤害');
    expect(texts[4]).toContain('相同');
    expect(texts[4]).toContain('不造成伤害');
    expect(texts[5]).toContain('孙尚香 发动【结姻】（目标：电脑1）');
    expect(texts[5]).toContain('弃置两张手牌');
    expect(texts[6]).toBe('张昭＆张纮 发动【直谏】，将手牌【诸葛连弩】♣A置入 电脑1 的装备区（武器），然后摸一张牌');
    expect(texts[7]).toBe('华佗 发动【青囊】，弃置手牌【杀】♠7，令 电脑1 回复 1 点体力');
    expect(texts[8]).toContain('体力已满');
    expect(texts[8]).toContain('未实际回复体力');
    expect(texts[9]).toBe('典韦 发动【强袭】（目标：电脑1），失去 1 点体力');
    expect(texts[10]).toContain('弃置装备区的武器【麒麟弓】♥5');
    expect(texts[11]).toBe('刘备 的【仁德】累计首次达到 2 张，回复 1 点体力');
    expect(texts[11]).not.toContain('【杀】');
    expect(line('rende', { target: other, count: 2, givenBefore: 0, givenAfter: 2, thresholdReached: true, recovered: 0 }, P(0, '刘备'), other)).toBe('刘备 的【仁德】累计首次达到 2 张，但体力已满，未实际回复体力');
    expect(line('rende', { target: other, count: 1, givenBefore: 0, givenAfter: 1, thresholdReached: false, recovered: 0 }, P(0, '刘备'), other)).toBe('');
    for (const t of texts) {
      expect(t).not.toMatch(/\b(zhiheng|kurou|fanjian|jieyin|zhijian|qingnang|qiangxi|rende|undefined|NaN)\b/);
      expect(t).not.toContain('【制衡】】');
    }
    // HpLost
    expect(logEntries(Notify.HpLost, { player: owner, amount: 1, hpBefore: 4, hpAfter: 3 })[0]?.text).toBe('你 失去 1 点体力（体力 4 → 3）');
    // 反间公开亮牌（任何观察者都看到牌面）
    expect(logEntries(Notify.CardsRevealed, { cards: [c('slash', Suit.Spade, 7)], player: other, from: owner, reason: 'fanjian' })[0]?.text)
      .toBe('电脑1 获得并展示了 你 的一张手牌：【杀】♠7（反间）');
    expect(logEntries(Notify.CardsObtained, { player: other, cards: [c('slash', Suit.Spade, 7)], from: owner, place: 'hand', skill: 'fanjian' })).toEqual([]);
    // 仁德暗牌（H1-01）：给牌者（owner）与受赠者（other）见牌名；第三方（third）与无观察者只见张数
    const third = P(2, '电脑2');
    const rendeObtained = { player: other, cards: [c('slash', Suit.Spade, 7), c('jink', Suit.Diamond, 4)], from: owner, place: 'hand', skill: 'rende', givenAfter: 2 };
    const rendeText = (viewer?: Player) => logEntries(Notify.CardsObtained, rendeObtained, viewer ? { human: viewer } : {})[0]?.text ?? '';
    expect(rendeText(owner)).toBe('你 发动【仁德】，将手牌【杀】♠7、【闪】♦4交给 电脑1（本阶段累计给出 2 张）');
    expect(rendeText(other)).toBe(rendeText(owner));
    expect(rendeText(third)).toBe('你 将 2 张手牌交给 电脑1（本阶段累计给出 2 张）');
    expect(rendeText()).toBe('你 将 2 张手牌交给 电脑1（本阶段累计给出 2 张）');
    for (const leaked of ['【杀】', '【闪】', '♠7', '♦4', 'slash', 'jink']) expect(rendeText(third)).not.toContain(leaked);
    expect(logEntries(Notify.CardsObtained, { player: other, cards: [c('slash', Suit.Spade, 7)], from: owner, place: 'hand', skill: 'fanjian' })).toEqual([]);
    // 回复来源中文
    for (const [source, want] of [['jieyin', '【结姻】'], ['qingnang', '【青囊】'], ['rende', '【仁德】']] as const) {
      const t = logEntries(Notify.HpRecovered, { player: other, amount: 1, requested: 1, hpBefore: 2, hpAfter: 3, source })[0]?.text ?? '';
      expect(t, source).toContain(want);
      expect(t).toContain('体力 2 → 3');
    }
    // 选择结果：反间花色/强袭成本/英魂动态 X
    expect(logEntries(Notify.ChoiceMade, { player: other, skill: 'fanjian', choice: 'heart' })[0]?.text).toBe('电脑1 的选择：红桃（反间）');
    expect(logEntries(Notify.ChoiceMade, { player: other, skill: 'qiangxi', choice: 'discardWeapon' })[0]?.text).toBe('电脑1 的选择：弃置一张武器牌（手牌或装备区）（强袭）');
    expect(logEntries(Notify.ChoiceMade, { player: other, skill: 'yinghun', choice: 'd1tx', x: 3 })[0]?.text).toBe('电脑1 的选择：令目标摸1张牌，然后弃置3张牌（英魂）');
  });
});
