import { describe, expect, it } from 'vitest';
import { CardType, Notify, Phase, Place, Player, Suit } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { cardLabel, skillLabel } from '../src/shared/names';
import { askText } from './support/legacy-prompt-adapter';
import { give, table } from './m2-batch6-helpers';

/**
 * 批次 7 中文名 / 横幅 / 日志纯函数测试（真实浏览器证据另见 tmp/m2-batch7/evidence）。
 * 所有新技能、新询问、新通知的玩家可见文本都不得出现英文 key / undefined / NaN。
 */

const textOf = (type: Notify, payload: unknown): string => logEntries(type, payload).map((e) => e.text).join('\n');
const NO_LEAK = /\b(songwei|ruoyu|niepan|fangzhu|jushou|beige|duanchang|fangquan|qiaobian|jijiang|huangtian|jushui|undefined|NaN|null)\b/;

describe('批次 7 中文名（不回落成拼音 key）', () => {
  it('9 个新 key + 既有激将/黄天全部翻成中文名', () => {
    const expected: Record<string, string> = {
      songwei: '颂威', ruoyu: '若愚', niepan: '涅槃', fangzhu: '放逐', jushou: '据守',
      beige: '悲歌', duanchang: '断肠', fangquan: '放权', qiaobian: '巧变',
      jijiang: '激将', huangtian: '黄天',
    };
    for (const [key, name] of Object.entries(expected)) {
      expect(skillLabel(key), key).toBe(name);
      expect(skillLabel(key), key).not.toBe(key);
    }
  });
});

describe('批次 7 横幅（askText）全中文、不泄英文 key', () => {
  const setup = () => {
    const a = table(3, 801);
    const [me, other, third] = a.players as [Player, Player, Player];
    const card = give(a.room, me, 'slash', Suit.Spade, 7);
    return { ...a, me, other, third, card };
  };

  it('select-cards：悲歌 / 放权 / 巧变 / 黄天 的中文提示', () => {
    const { me, other, card } = setup();
    const base = { candidates: [card], min: 1, max: 1, purpose: 'cost' as const };
    const beige = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'beige' } }, me);
    expect(beige.tone).toBe('act');
    expect(beige.text).toContain('【悲歌】');
    expect(beige.text).toContain('手牌或装备区');
    expect(beige.text).not.toContain('beige');
    expect(beige.text).toContain('取消则不发动且不扣成本');

    const fq = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'fangquan' } }, me);
    expect(fq.text).toContain('【放权】');
    expect(fq.text).toContain('额外回合');
    expect(fq.text).not.toContain('fangquan');

    const qb = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'qiaobian', data: { phase: Phase.Play } } }, me);
    expect(qb.text).toContain('【巧变】');
    expect(qb.text).toContain('跳过出牌阶段');
    expect(qb.text).not.toContain('qiaobian');

    const ht = askText({ kind: 'select-cards', player: me, req: { ...base, reason: 'huangtian', purpose: 'give', data: { beneficiary: other } } }, me);
    expect(ht.text).toContain('【黄天】');
    expect(ht.text).toContain(other.name);
    expect(ht.text).toContain('【闪】或【闪电】');
    expect(ht.text).not.toContain('huangtian');

    const wait = askText({ kind: 'select-cards', player: other, req: { ...base, reason: 'beige' } }, me);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain(`等待 ${other.name}`);
    expect(wait.text).not.toContain('beige');
  });

  it('player-chosen：激将 / 放逐 / 放权 / 巧变（牌源、落点）中文提示', () => {
    const { me, other, third } = setup();
    const reasons = ['jijiang', 'fangzhu', 'fangquan', 'qiaobian-source', 'qiaobian-target'] as const;
    for (const reason of reasons) {
      const r = askText({ kind: 'player-chosen', player: me, candidates: [other, third], reason }, me);
      expect(r.tone, reason).toBe('act');
      expect(r.text, reason).toContain('【');
      expect(r.text, reason).toMatch(/请选择/);
      expect(r.text, reason).not.toContain(reason);
      expect(r.text, reason).not.toMatch(/jijiang|fangzhu|fangquan|qiaobian/);
    }
    expect(askText({ kind: 'player-chosen', player: me, candidates: [other], reason: 'jijiang' }, me).text).toContain('【激将】');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [other], reason: 'fangzhu' }, me).text).toContain('【放逐】');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [other], reason: 'fangquan' }, me).text).toContain('【放权】');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [other], reason: 'qiaobian-source' }, me).text).toContain('装备区或判定区');
    expect(askText({ kind: 'player-chosen', player: me, candidates: [other], reason: 'qiaobian-target' }, me).text).toContain('合法位置');
    const wait = askText({ kind: 'player-chosen', player: other, candidates: [me], reason: 'fangzhu' }, me);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain(`等待 ${other.name}`);
  });

  it('card-chosen：巧变选牌中文提示', () => {
    const { me, other } = setup();
    const r = askText({ kind: 'card-chosen', player: me, req: { target: other, visible: [], handCount: 0, reason: 'qiaobian' } }, me);
    expect(r.tone).toBe('act');
    expect(r.text).toContain('【巧变】');
    expect(r.text).toContain(other.name);
    expect(r.text).toContain('装备区或判定区');
    expect(r.text).not.toContain('qiaobian');
    const w = askText({ kind: 'card-chosen', player: other, req: { target: me, visible: [], handCount: 0, reason: 'qiaobian' } }, me);
    expect(w.tone).toBe('wait');
    expect(w.text).toContain('【巧变】');
  });

  it('skill-invoke：颂威 / 涅槃 / 据守 / 放逐 / 悲歌 / 放权 / 巧变 的横幅全部中文不泄 key', () => {
    const { me, other } = setup();
    const cases: Array<{ skill: string; data?: unknown; must: string[]; tone?: string }> = [
      { skill: 'songwei', data: { beneficiary: other }, must: ['【颂威】', other.name, '摸一张牌'] },
      { skill: 'niepan', must: ['限定技【涅槃】', '每局仅一次', '体力回复至 3 点'], tone: 'danger' },
      { skill: 'jushou', must: ['【据守】', '摸三张牌', '翻面'] },
      { skill: 'fangzhu', must: ['【放逐】', '已损失的体力值', '翻面'] },
      { skill: 'beige', data: { target: other }, must: ['【悲歌】', other.name, '判定'] },
      { skill: 'fangquan', must: ['【放权】', '跳过你的出牌阶段', '额外的回合'] },
      { skill: 'qiaobian', data: { phase: Phase.Draw }, must: ['【巧变】', '跳过你的摸牌阶段', '各随机抽取一张手牌'] },
      { skill: 'qiaobian', data: { phase: Phase.Play }, must: ['【巧变】', '跳过你的出牌阶段', '合理位置'] },
    ];
    for (const c of cases) {
      const r = askText({ kind: 'skill-invoke', player: me, skill: c.skill, data: c.data }, me);
      expect(r.tone).toBe(c.tone ?? 'act');
      expect(r.countdownMs).toBeGreaterThan(0);
      for (const m of c.must) expect(r.text, `${c.skill}: ${r.text}`).toContain(m);
      expect(r.text, c.skill).not.toMatch(/songwei|niepan|jushou|fangzhu|beige|fangquan|qiaobian/);
      expect(r.text, c.skill).not.toMatch(/\bundefined\b|\bNaN\b/);
    }
    // 等其他人决定时是等待态、无倒计时、中文
    for (const skill of ['songwei', 'niepan', 'jushou', 'fangzhu', 'beige', 'fangquan', 'qiaobian']) {
      const w = askText({ kind: 'skill-invoke', player: other, skill, data: { target: me, beneficiary: me } }, me);
      expect(w.tone, skill).toBe('wait');
      expect(w.countdownMs, skill).toBeUndefined();
      expect(w.text, skill).toContain(`等待 ${other.name}`);
      expect(w.text, skill).not.toMatch(/songwei|niepan|jushou|fangzhu|beige|fangquan|qiaobian/);
    }
  });
});

describe('批次 7 日志行（logEntries）中文明确、无英文 key/undefined', () => {
  const setup = () => {
    const a = table(3, 811);
    const [p0, p1, p2] = a.players as [Player, Player, Player];
    return { ...a, p0, p1, p2 };
  };

  it('翻面 TurnedOver：翻至背面 / 翻回正面 / 回合开始跳回合三种文案', () => {
    const { p0 } = setup();
    expect(textOf(Notify.TurnedOver, { player: p0, faceDown: true, reason: 'jushou' })).toBe(
      `${p0.name} 将武将牌翻至背面（下回合翻回正面并跳过该回合）`,
    );
    expect(textOf(Notify.TurnedOver, { player: p0, faceDown: false, reason: 'niepan' })).toBe(`${p0.name} 将武将牌翻回正面`);
    expect(textOf(Notify.TurnedOver, { player: p0, faceDown: false, reason: 'turn-skip' })).toBe(
      `${p0.name} 的武将牌翻回正面，跳过整个回合`,
    );
  });

  it('额外回合 TurnStart/TurnEnd 醒目标识；普通回合文案不变', () => {
    const { p0 } = setup();
    expect(textOf(Notify.TurnStart, { player: p0, turn: 7, extra: true })).toBe(`— ${p0.name} 的额外回合（第 7 回合） —`);
    expect(textOf(Notify.TurnEnd, { player: p0, turn: 7, extra: true })).toBe(`— ${p0.name} 的额外回合结束 —`);
    expect(textOf(Notify.TurnStart, { player: p0, turn: 7 })).toBe(`— ${p0.name} 的回合（第 7 回合） —`);
    expect(textOf(Notify.TurnEnd, { player: p0, turn: 7 })).toBe(`— ${p0.name} 的回合结束 —`);
  });

  it('SkillUsed：颂威 / 若愚 / 涅槃 / 放逐 / 据守 / 悲歌四花色（含有无来源）/ 断肠 / 放权 / 巧变', () => {
    const { room, p0, p1, p2 } = setup();
    const card = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const otherCard = room.createCard('jink', Suit.Club, 4, CardType.Basic);
    const virtual = room.createVirtualCard('slash', CardType.Basic, [card]);

    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'songwei', detail: { target: p1, card } })).toBe(
      `${p0.name} 发动【颂威】：黑色判定生效，令 ${p1.name} 摸一张牌`,
    );
    const ruoyu = textOf(Notify.SkillUsed, {
      player: p0, skill: 'ruoyu', detail: { maxHpBefore: 4, maxHpAfter: 5, hpBefore: 2, hpAfter: 3, gainedSkill: 'jijiang' },
    });
    expect(ruoyu).toContain(`${p0.name} 的【若愚】觉醒`);
    expect(ruoyu).toContain('体力上限 4 → 5');
    expect(ruoyu).toContain('回复 1 点体力（体力 2 → 3）');
    expect(ruoyu).toContain('永久获得技能【激将】');

    const niepan = textOf(Notify.SkillUsed, {
      player: p0, skill: 'niepan', detail: { limited: true, hpBefore: 0, hpAfter: 3, maxHp: 3, cardCount: 5, wasFaceDown: true },
    });
    expect(niepan).toContain(`${p0.name} 发动限定技【涅槃】`);
    expect(niepan).toContain('弃置区域内所有牌（5 张）');
    expect(niepan).toContain('重置武将牌为正面');
    expect(niepan).toContain('摸三张牌');
    expect(niepan).toContain('体力回复至 3 点（体力 0 → 3）');
    expect(niepan).not.toContain('undefined');

    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'fangzhu', detail: { target: p1, x: 2 } })).toBe(
      `${p0.name} 发动【放逐】，令 ${p1.name} 摸 2 张牌（${p0.name} 已损失 2 点体力），然后将其武将牌翻面`,
    );
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'jushou', detail: { count: 3 } })).toBe(
      `${p0.name} 发动【据守】：摸三张牌，然后将武将牌翻面`,
    );

    const beigeBase = { phase: 'invoke', target: p1, source: p2, card: otherCard, judged: card };
    const heart = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Heart, sourceAlive: true, sourceCardCount: 3 } });
    expect(heart).toBe(`${p0.name} 发动【悲歌】，弃置${cardLabel(otherCard)}，令 ${p1.name} 进行判定（红桃）：${p1.name} 回复 1 点体力`);
    const diamond = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Diamond, sourceAlive: true, sourceCardCount: 3 } });
    expect(diamond).toContain('（方块）：');
    expect(diamond).toContain(`${p1.name} 摸两张牌`);
    const club = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Club, sourceAlive: true, sourceCardCount: 3 } });
    expect(club).toContain('（梅花）：');
    expect(club).toContain(`${p2.name} 弃置 2 张牌`);
    const clubOne = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Club, sourceAlive: true, sourceCardCount: 1 } });
    expect(clubOne).toContain(`${p2.name} 弃置 1 张牌`);
    const clubDead = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Club, sourceAlive: false } });
    expect(clubDead).toContain('（梅花）：伤害来源已不在场，无效果');
    const spade = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Spade, sourceAlive: true, sourceCardCount: 3 } });
    expect(spade).toContain('（黑桃）：');
    expect(spade).toContain(`${p2.name} 将武将牌翻面`);
    const spadeDead = textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { ...beigeBase, suit: Suit.Spade, sourceAlive: false } });
    expect(spadeDead).toContain('（黑桃）：伤害来源已不在场，无效果');

    const dc = textOf(Notify.SkillUsed, { player: p0, skill: 'duanchang', detail: { target: p1, lostSkills: ['mashu', 'tieqi'] } });
    expect(dc).toBe(`${p0.name} 的【断肠】生效：${p1.name} 失去当前所有技能（马术、铁骑），直到游戏结束`);

    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'fangquan', detail: { phase: 'skip' } })).toBe(`${p0.name} 发动【放权】，跳过出牌阶段`);
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'fangquan', detail: { phase: 'grant', target: p1, card: otherCard } })).toBe(
      `${p0.name} 发动【放权】，弃置手牌${cardLabel(otherCard)}，令 ${p1.name} 进行一个额外回合`,
    );

    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'qiaobian', detail: { phase: 'skip', skipped: Phase.Judge, card: otherCard } })).toBe(
      `${p0.name} 发动【巧变】，弃置手牌${cardLabel(otherCard)}，跳过判定阶段`,
    );
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'qiaobian', detail: { phase: 'skip', skipped: Phase.Discard, card: otherCard } })).toContain('跳过弃牌阶段');
    const qbDraw = textOf(Notify.SkillUsed, {
      player: p0, skill: 'qiaobian',
      detail: { phase: 'result', skipped: Phase.Draw, card: otherCard, targets: [{ target: p1, handBefore: 3, handAfter: 2 }, { target: p2, handBefore: 2, handAfter: 1 }] },
    });
    expect(qbDraw).toContain(`${p0.name} 的【巧变】跳过摸牌阶段`);
    expect(qbDraw).toContain(`从 ${p1.name}、${p2.name} 手里各随机抽取一张手牌`);
    expect(qbDraw).toContain(`${p1.name} 手牌 3 → 2`);
    const crossbow = room.createCard('Crossbow', Suit.Club, 1, CardType.Equip);
    const qbPlay = textOf(Notify.SkillUsed, {
      player: p0, skill: 'qiaobian',
      detail: { phase: 'invoke', skipped: Phase.Play, card: otherCard, from: p1, to: p2, movedCard: crossbow, place: Place.Equip },
    });
    expect(qbPlay).toContain(`${p0.name} 发动【巧变】，弃置手牌${cardLabel(otherCard)}，跳过出牌阶段`);
    expect(qbPlay).toContain(`将 ${p1.name} 装备区的${cardLabel(crossbow)}移到 ${p2.name} 的装备区`);
    const qbTrick = textOf(Notify.SkillUsed, {
      player: p0, skill: 'qiaobian',
      detail: { phase: 'invoke', skipped: Phase.Play, card: otherCard, from: p1, to: p2, movedCard: card, place: Place.DelayedTrick },
    });
    expect(qbTrick).toContain(`将 ${p1.name} 判定区的${cardLabel(card)}移到 ${p2.name} 的判定区`);

    // 激将主动使用支：视为「使用」；响应支仍为「打出」；武圣转化子牌写明；无人提供
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'jijiang', detail: { mode: 'use', target: p2, providedBy: p1, card } })).toBe(
      `${p0.name} 发动【激将】，${p1.name} 打出了${cardLabel(card)}（视为 ${p0.name} 使用）`,
    );
    const inner = textOf(Notify.SkillUsed, {
      player: p0, skill: 'jijiang', detail: { mode: 'use', target: p2, providedBy: p1, card: virtual, providedVia: 'wusheng', subcards: [card] },
    });
    expect(inner).toContain(`${p1.name} 发动【武圣】，将 ${cardLabel(card)} 当作【杀】使用`);
    expect(inner).toContain(`（视为 ${p0.name} 使用）`);
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'jijiang', detail: { mode: 'use', target: p2, provided: false } })).toBe(
      `${p0.name} 发动【激将】，但无人提供【杀】`,
    );
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'jijiang', detail: { target: p0, providedBy: p1, card } })).toBe(
      `${p0.name} 发动【激将】，${p1.name} 打出了${cardLabel(card)}（视为 ${p0.name} 打出）`,
    );
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'hujia', detail: { target: p0, providedBy: p1, card } })).toContain('（视为');
    expect(textOf(Notify.SkillUsed, { player: p0, skill: 'huangtian', detail: {} })).toBe(`${p0.name} 发动【黄天】`);
  });

  it('判定区移动日志：闪电保留「（闪电传递）」，其他延时锦囊（巧变）标「（巧变）」', () => {
    const { room, p0, p1 } = setup();
    const lightning = room.createCard('lightning', Suit.Spade, 1, CardType.Trick);
    const indulgence = room.createCard('indulgence', Suit.Spade, 6, CardType.Trick);
    expect(textOf(Notify.DelayedTrickMoved, { card: lightning, from: p0, to: p1 })).toContain('（闪电传递）');
    expect(textOf(Notify.DelayedTrickMoved, { card: indulgence, from: p0, to: p1 })).toBe(
      `${cardLabel(indulgence)} 从 ${p0.name} 的判定区移到 ${p1.name} 的判定区（巧变）`,
    );
  });

  it('全批次 7 日志行扫描：无英文技能 key / undefined / NaN / null / [object Object]', () => {
    const { room, p0, p1, p2 } = setup();
    const card = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const virtual = room.createVirtualCard('slash', CardType.Basic, [card]);
    const lines: string[] = [
      textOf(Notify.TurnedOver, { player: p0, faceDown: true, reason: 'jushou' }),
      textOf(Notify.TurnedOver, { player: p0, faceDown: false, reason: 'turn-skip' }),
      textOf(Notify.TurnStart, { player: p0, turn: 3, extra: true }),
      textOf(Notify.TurnEnd, { player: p0, turn: 3, extra: true }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'songwei', detail: { target: p1, card } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'ruoyu', detail: { maxHpBefore: 4, maxHpAfter: 5, hpBefore: 2, hpAfter: 3, gainedSkill: 'jijiang' } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'niepan', detail: { hpBefore: 0, hpAfter: 3, cardCount: 2, wasFaceDown: false } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'fangzhu', detail: { target: p1, x: 1 } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'jushou', detail: { count: 3 } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'beige', detail: { phase: 'invoke', target: p1, source: p2, card, judged: card, suit: Suit.Club, sourceAlive: true, sourceCardCount: 2 } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'duanchang', detail: { target: p1, lostSkills: ['mashu', 'tieqi'] } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'fangquan', detail: { phase: 'grant', target: p1, card } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'qiaobian', detail: { phase: 'result', skipped: Phase.Draw, card, targets: [{ target: p1, handBefore: 2, handAfter: 1 }] } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'qiaobian', detail: { phase: 'invoke', skipped: Phase.Play, card, from: p1, to: p2, movedCard: card, place: Place.DelayedTrick } }),
      textOf(Notify.SkillUsed, { player: p0, skill: 'jijiang', detail: { mode: 'use', target: p2, providedBy: p1, card: virtual, providedVia: 'wusheng', subcards: [card] } }),
    ];
    const all = lines.join('\n');
    expect(all).not.toMatch(NO_LEAK);
    expect(all).not.toContain('[object Object]');
    for (const line of lines) expect(line.length).toBeGreaterThan(0);
  });
});
