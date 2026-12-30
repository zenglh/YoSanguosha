import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, Notify, Player, Room, Suit } from '../src/engine';
import { ScriptedAgent as HumanAgent } from './support/scripted-agent';
import { logEntries } from '../src/shared/log';
import { cardLabel, skillLabel } from '../src/shared/names';
import { askText } from './support/legacy-prompt-adapter';

/** 批次 6 界面文案、横幅、日志脱敏与人类强制选牌托管的纯函数测试（真实 DOM 呈现另见 tmp/m2-batch6/evidence） */

const P = (seat: number, name: string): Player => new Player(seat, seat, name, 4, new AiAgent());

describe('批次 6 中文名与横幅（不泄露英文 key）', () => {
  it('11 个新技能 key 全部翻成中文名，不回落成拼音键', () => {
    const expected: Record<string, string> = {
      quhu: '驱虎', lieren: '烈刃', tianyi: '天义', liuli: '流离', tianxiang: '天香',
      haoshi: '好施', dimeng: '缔盟', guzheng: '固政', wushuang: '无双', lijian: '离间', luanwu: '乱武',
    };
    for (const [key, name] of Object.entries(expected)) {
      expect(skillLabel(key), key).toBe(name);
      expect(skillLabel(key), key).not.toBe(key);
    }
  });

  it('技能询问：新技能横幅全部写中文名', () => {
    const me = P(0, '你');
    for (const skill of ['quhu', 'lieren', 'tianyi', 'tianxiang', 'haoshi', 'guzheng', 'lijian']) {
      const text = askText({ kind: 'skill-invoke', player: me, skill }, me).text;
      expect(text, skill).toBe(`是否发动技能：【${skillLabel(skill)}】？`);
      expect(text, skill).not.toContain(skill);
    }
    const luanwu = askText({ kind: 'skill-invoke', player: me, skill: 'luanwu' }, me).text;
    expect(luanwu).toContain('限定技【乱武】');
    expect(luanwu).toContain('每局仅一次');
    expect(luanwu).not.toContain('luanwu');
  });

  it('选牌横幅：拼点（普通/强制目标）、流离、天香、好施、离间的提示均为中文且不泄 key', () => {
    const me = P(0, '你'); const ai = P(1, '电脑1');
    const card = { id: 1, objectName: 'slash', suit: Suit.Spade, number: 7, type: CardType.Basic } as const;
    const base = { reason: 'pindian', candidates: [card], min: 1, max: 1, purpose: 'pick' as const };
    const init = askText({ kind: 'select-cards', player: me, req: base }, me);
    expect(init.tone).toBe('act');
    expect(init.text).toContain('【拼点】');
    expect(init.text).toContain('亮出拼点');
    expect(init.text).not.toContain('pindian');
    const forced = askText({ kind: 'select-cards', player: me, req: { ...base, forced: true, data: { role: 'target' } } }, me);
    expect(forced.text).toContain('必须亮出一张');
    expect(forced.text).toContain('【拼点】');
    const liuli = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'liuli', purpose: 'cost' } }, me).text;
    expect(liuli).toContain('【流离】');
    expect(liuli).toContain('手牌或装备区');
    expect(liuli).not.toContain('liuli');
    const tx = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'tianxiang', purpose: 'cost' } }, me).text;
    expect(tx).toContain('【天香】');
    expect(tx).toContain('红桃手牌');
    expect(tx).not.toContain('tianxiang');
    const hs = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'haoshi', min: 3, max: 3, purpose: 'give', forced: true } }, me).text;
    expect(hs).toContain('【好施】');
    expect(hs).toContain('3 张');
    expect(hs).toContain('强制,不能取消'.replace(',', '，'));
    expect(hs).not.toContain('haoshi');
    const lj = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'lijian', purpose: 'cost' } }, me).text;
    expect(lj).toContain('【离间】');
    expect(lj).not.toContain('lijian');
    // 等待他人时是等待态、无倒计时
    const wait = askText({ kind: 'select-cards', player: ai, req: base }, me);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain('等待 电脑1');
    expect(wait.countdownMs).toBeUndefined();
  });

  it('选人/选牌堆横幅：驱虎、天义、流离、天香、好施、缔盟、离间、乱武、固政全部中文，不出现英文 key', () => {
    const me = P(0, '你'); const ai = P(1, '电脑1'); const ai2 = P(2, '电脑2');
    const reasons = ['quhu', 'quhu-wolf', 'tianyi', 'liuli', 'tianxiang', 'haoshi', 'dimeng', 'lijian-target', 'lijian-user', 'luanwu'];
    for (const reason of reasons) {
      const r = askText({ kind: 'player-chosen', player: me, candidates: [ai, ai2], reason }, me);
      expect(r.tone, reason).toBe('act');
      expect(r.text, reason).toContain('【'); // 中文技能名横幅
      expect(r.text, reason).toMatch(/请选择|请指定/);
      expect(r.text, reason).not.toContain(reason);
      expect(r.text, reason).not.toMatch(/quhu|tianyi|liuli|tianxiang|haoshi|dimeng|lijian|luanwu/);
    }
    const vanish = askText({ kind: 'player-chosen', player: me, candidates: [ai], reason: 'quhu-wolf' }, me).text;
    expect(vanish).toContain('【驱虎】');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [ai], reason: 'lijian-target' }, me).text).toContain('【离间】');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [ai], reason: 'lijian-user' }, me).text).toContain('【离间】');
    // 固政从弃牌堆选牌：提示写清返还给谁、其余归你
    const gz = askText({ kind: 'card-chosen', player: me, req: { target: ai, visible: [], handCount: 0, reason: 'guzheng' } }, me);
    expect(gz.tone).toBe('act');
    expect(gz.text).toContain('【固政】');
    expect(gz.text).toContain('弃牌堆');
    expect(gz.text).toContain(ai.name);
    expect(gz.text).not.toContain('guzheng');
    // 乱武出牌询问
    const lw = askText({ kind: 'use-card', player: me, req: { candidates: [], purpose: 'luanwu', allowedTargets: [ai, ai2] } }, me);
    expect(lw.tone).toBe('act');
    expect(lw.text).toContain('乱武');
    expect(lw.text).toContain(ai.name);
    expect(lw.text).toContain('失去 1 点体力');
    expect(lw.text).not.toContain('luanwu');
    const lwWait = askText({ kind: 'use-card', player: ai, req: { candidates: [], purpose: 'luanwu', allowedTargets: [me] } }, me);
    expect(lwWait.tone).toBe('wait');
    expect(lwWait.text).toContain('响应【乱武】');
    expect(lwWait.text).not.toContain('luanwu');
  });

  it('日志：拼点/无双/离间/乱武/缔盟/固政等行全部中文；第三方日志不泄暗牌牌名', async () => {
    const room = new Room({ seed: 1, presenter: { onNotify() {} } });
    const a = room.addPlayer(P(0, '甲'));
    const b = room.addPlayer(P(1, '乙'));
    const c = a.room.createCard('slash', Suit.Spade, 13, CardType.Basic);
    const d = a.room.createCard('jink', Suit.Heart, 1, CardType.Basic);
    const pin = logEntries(Notify.Pindian, { skill: 'quhu', from: a, to: b, fromCard: c, toCard: d, success: true })[0]!;
    expect(pin.text).toContain('驱虎');
    expect(pin.text).toContain('拼点');
    expect(pin.text).toContain(cardLabel(c));
    expect(pin.text).toContain(cardLabel(d));
    expect(pin.text).toContain('赢');
    const wu = logEntries(Notify.SkillUsed, { player: a, skill: 'wushuang', detail: { mode: 'slash-result', target: b, card: c, jinks: 1, hit: true } })[0]!;
    expect(wu.text).toContain('无双');
    expect(wu.text).toContain('只使用了 1 张【闪】');
    expect(wu.text).not.toMatch(/wushuang|slash-result|undefined/);
    const lj = logEntries(Notify.SkillUsed, { player: a, skill: 'lijian', detail: { card: c, target: b, user: a } })[0]!;
    expect(lj.text).toContain('离间');
    expect(lj.text).toContain('无色【决斗】');
    expect(lj.text).toContain('不能被【无懈可击】响应');
    // 缔盟只写张数
    const dm = logEntries(Notify.SkillUsed, { player: a, skill: 'dimeng', detail: { phase: 'swap', a, b, handA: 4, handB: 1 } })[0]!;
    expect(dm.text).toContain('交换手牌');
    expect(dm.text).toContain('4 张 → 1 张');
    expect(dm.text).not.toContain('【杀】');
    // 固政：弃牌堆明牌公开
    const gz = logEntries(Notify.SkillUsed, { player: a, skill: 'guzheng', detail: { phase: 'return', target: b, card: d } })[0]!;
    expect(gz.text).toContain('固政');
    expect(gz.text).toContain(cardLabel(d));
    void c;
  });
});

describe('批次 6 人类强制选牌托管', () => {
  it('HumanAgent：forced 选牌超时取候选前 min 张（拼点目标必须亮牌/好施强制给牌）；普通选牌超时为 null 可取消', async () => {
    const me = P(0, '你');
    const room = new Room({ seed: 2, presenter: { onNotify() {} } });
    room.addPlayer(me);
    const cards = [
      room.createCard('slash', Suit.Spade, 1, CardType.Basic),
      room.createCard('jink', Suit.Heart, 2, CardType.Basic),
      room.createCard('peach', Suit.Club, 3, CardType.Basic),
    ];
    const timed = new HumanAgent(5); // 5ms 后托管
    const forced = await timed.askForCards(me, { reason: 'pindian', candidates: cards, min: 1, max: 1, purpose: 'pick', forced: true });
    // 批6追加修复：forced 托管按最优顺序——拼点亮点数最大的牌（桃♣3 点数 3 最大），不再机械取第一张
    expect(forced?.map((c) => c.id)).toEqual([cards[2]!.id]);
    const forced2 = await timed.askForCards(me, { reason: 'haoshi', candidates: cards, min: 2, max: 2, purpose: 'give', forced: true });
    expect(forced2?.map((c) => c.id)).toEqual([cards[0]!.id, cards[1]!.id]);
    const optional = await timed.askForCards(me, { reason: 'liuli', candidates: cards, min: 1, max: 1, purpose: 'cost' });
    expect(optional).toBeNull(); // 非强制：超时=取消，不扣成本
  });
});
