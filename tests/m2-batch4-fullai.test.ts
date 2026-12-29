// 批次4 全 AI 固定上阵覆盖（正式回归，源自 tmp/m2-batch4-fix/fullai.probe.ts）：162 局强制上阵，十技能自然出现、不资敌、不看破自拆非闪电牌。
import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  Notify, Player, Role, Room, assignRoles, buildStandardDeck, landGeneral,
} from '../src/engine';
import type { Card } from '../src/engine';

const OUR = new Set(['qingguo', 'wusheng', 'longdan', 'bazhen', 'kanpo', 'jijiu', 'qixi', 'guose', 'luanji', 'shuangxiong']);

interface Tally {
  games: number; finished: number; errors: string[]; turns: number[];
  invokeAsked: Record<string, number>; cardUsed: Record<string, number>; responded: Record<string, number>;
  providedVia: Record<string, number>; nullified: Record<string, number>;
  kanpoTotal: number; kanpoSelfCancel: number; kanpoAllyHarmfulCancel: number;
  liegeEnemyProvided: number; liegeTotal: number;
  activeSubcards: Record<string, Record<string, number>>;
  responseSubcards: Record<string, Record<string, number>>;
  kanpoSelfSamples: Record<string, number>;
  kanpoAllySamples: Record<string, number>;
}
const empty = (): Tally => ({ games: 0, finished: 0, errors: [], turns: [], invokeAsked: {}, cardUsed: {}, responded: {}, providedVia: {}, nullified: {}, kanpoSelfSamples: {}, kanpoAllySamples: {}, kanpoTotal: 0, kanpoSelfCancel: 0, kanpoAllyHarmfulCancel: 0, liegeEnemyProvided: 0, liegeTotal: 0, activeSubcards: {}, responseSubcards: {} });
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

function forcedLive(count: number, seed: number, generals: readonly string[]) {
  interface ProbePayload {
    player: Player; card: Card; against: { from?: Player; to?: Player; card?: Card }; by: Player;
    skill: string; providedVia?: string; detail: { providedBy?: Player }; [key: string]: unknown;
  }
  const notes: Array<{ type: Notify; payload: ProbePayload }> = [];
  const room = new Room({ seed, presenter: { onNotify: (type, payload) => void notes.push({ type, payload: payload as ProbePayload }) }, turnLimit: 1600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, new AiAgent())));
  room.setDrawPile(buildStandardDeck(room, 108));
  assignRoles(room, players, 0);
  for (let s = 0; s < count; s += 1) landGeneral(players[s]!, generals[s] ?? 'lvbu');
  return { room, players, notes };
}

async function runOne(t: Tally, count: number, seed: number, generals: readonly string[]) {
  t.games += 1;
  try {
    const g = forcedLive(count, seed, generals);
    for (const p of g.players) await g.room.drawCards(p, 4);
    await g.room.start();
    if (g.room.finished) t.finished += 1;
    t.turns.push(g.room.turnCount);
    for (const n of g.notes) {
      const p = n.payload;
      if (n.type === Notify.SkillInvokeAsked && OUR.has(p.skill)) bump(t.invokeAsked, p.skill);
      if (n.type === Notify.CardUsed && p.card?.viewAsSkill && OUR.has(p.card.viewAsSkill)) {
        const skill = p.card.viewAsSkill as string;
        bump(t.cardUsed, skill);
        t.activeSubcards[skill] ??= {};
        for (const id of p.card.subcards ?? []) {
          const sub = g.room.getCard(id);
          const place = g.room.getCardPlace(id);
          bump(t.activeSubcards[skill]!, `${sub?.objectName ?? '?'}:${sub?.type ?? '?'}:${place}`);
        }
      }
      if (n.type === Notify.CardResponded) {
        const skill = (p.providedVia ?? p.skill) as string | undefined;
        if (skill && OUR.has(skill)) bump(t.responded, skill);
        if (p.providedVia && OUR.has(p.providedVia)) bump(t.providedVia, p.providedVia);
        // P4A-R1：响应式 ViewAs 的源牌子牌也纳入统计（不只看主动 CardUsed）
        if (skill && OUR.has(skill) && p.card?.subcards?.length) {
          t.responseSubcards[skill] ??= {};
          for (const id of p.card.subcards) {
            const sub = g.room.getCard(id);
            bump(t.responseSubcards[skill]!, `${sub?.objectName ?? '?'}:${sub?.type ?? '?'}:${g.room.getCardPlace(id)}`);
          }
        }
      }
      if (n.type === Notify.Nullified) {
        const skill = (p.card?.viewAsSkill ?? 'real') as string;
        bump(t.nullified, skill);
        if (skill === 'kanpo') {
          t.kanpoTotal += 1;
          const harm = ['slash', 'duel', 'savage_assault', 'archery_attack', 'indulgence', 'lightning'].includes(p.against?.card?.objectName ?? '');
          if (p.against?.from === p.by) {
            t.kanpoSelfCancel += 1;
            bump(t.kanpoSelfSamples, `${p.against?.card?.objectName}:toSelf=${p.against?.to === p.by}:byRole=${p.by?.role}:toRole=${p.against?.to?.role}:toLord=${p.against?.to?.isLord}:enemyTo=${p.against?.to ? relationEnemy(p.by, p.against.to) : null}`);
          }
          const target = p.against?.to as Player | undefined;
          if (target && target !== p.by && target.isLord && (p.by?.role === Role.Loyalist) && !harm) {
            t.kanpoAllyHarmfulCancel += 1;
            bump(t.kanpoAllySamples, `${p.against?.card?.objectName}:from=${p.against?.from?.name}:by=${p.by?.name}:to=${target.name}:fromRole=${p.against?.from?.role}`);
          }
        }
      }
      if (n.type === Notify.SkillUsed && (p.skill === 'hujia' || p.skill === 'jijiang') && p.detail?.providedBy) {
        t.liegeTotal += 1;
        const provider = p.detail.providedBy as Player;
        const owner = p.player as Player;
        if (relationEnemy(provider, owner)) t.liegeEnemyProvided += 1;
      }
    }
  } catch (e) {
    t.errors.push(`seed=${seed}:${generals.join(',')}: ${String(e)}`);
  }
}
function relationEnemy(me: Player, target: Player): boolean {
  if (target === me) return false;
  if (me.room.players.length === 2 && me.room.players.some((p) => p.role === Role.Lord) && me.room.players.some((p) => p.role === Role.Rebel)) return true;
  if (!target.isLord) return false;
  return me.role === Role.Rebel || me.role === Role.Renegade;
}

describe('批次4 全 AI 固定上阵覆盖', () => {
  it('多种子强制上阵：收敛、无错误、十技能覆盖与不资敌/不自拆统计', async () => {
    const t = empty();
    const gens = ['zhenji', 'guanyu', 'zhaoyun', 'wolong', 'huatuo', 'ganning', 'daqiao', 'yuanshao', 'yanliangwenchou'];
    let k = 0;
    for (let i = 0; i < gens.length; i += 1) {
      for (let j = i + 1; j < gens.length; j += 1) {
        for (const seed of [3, 7, 11, 19]) {
          k += 1;
          await runOne(t, 2, seed * 131 + k, [gens[i]!, gens[j]!]);
        }
      }
    }
    // 5 人两套 + 8 人一套，多种子
    for (const seed of [3, 7, 11, 19, 23, 29]) await runOne(t, 5, seed, ['zhenji', 'guanyu', 'zhaoyun', 'wolong', 'huatuo']);
    for (const seed of [5, 13, 17, 41, 43, 47]) await runOne(t, 5, seed, ['ganning', 'daqiao', 'yuanshao', 'yanliangwenchou', 'wolong']);
    for (const seed of [3, 7, 11, 19, 23, 29]) await runOne(t, 8, seed, ['zhenji', 'guanyu', 'zhaoyun', 'wolong', 'huatuo', 'ganning', 'daqiao', 'yanliangwenchou']);
    expect(t.errors).toEqual([]);
    expect(t.games).toBe(162);
    expect(t.finished).toBe(t.games);
    // 十条技能在固定种子的强制上阵里都自然出现（主动转化 / 响应 / 询问）
    expect(t.cardUsed.wusheng ?? 0).toBeGreaterThan(0);
    expect(t.responded.wusheng ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.longdan ?? 0).toBeGreaterThan(0);
    expect(t.responded.longdan ?? 0).toBeGreaterThan(0);
    expect(t.invokeAsked.qingguo ?? 0).toBeGreaterThan(0);
    expect(t.responded.qingguo ?? 0).toBeGreaterThan(0);
    expect(t.invokeAsked.bazhen ?? 0).toBeGreaterThan(0);
    expect(t.responded.bazhen ?? 0).toBeGreaterThan(0);
    expect(t.invokeAsked.kanpo ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.kanpo ?? 0).toBeGreaterThan(0);
    expect(t.invokeAsked.jijiu ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.jijiu ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.qixi ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.guose ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.luanji ?? 0).toBeGreaterThan(0);
    expect(t.cardUsed.shuangxiong ?? 0).toBeGreaterThan(0);
    // 主动转化不吃禁烧子牌：桃/无懈/无中生有/桃园结义、所有正收益锦囊（P4B-01 共享保护名单）与任何装备都不被烧；
    // 奇袭/国色/双雄也不烧闪
    const forbidden = [
      'peach', 'nullification', 'ex_nihilo', 'god_salvation',
      'amazing_grace', 'snatch', 'dismantlement', 'duel', 'savage_assault', 'archery_attack',
      'indulgence', 'lightning', 'collateral',
    ];
    let subcardTotal = 0;
    for (const skill of ['wusheng', 'longdan', 'qixi', 'guose', 'luanji', 'shuangxiong']) {
      for (const key of Object.keys(t.activeSubcards[skill] ?? {})) {
        subcardTotal += 1;
        const [name, type] = key.split(':');
        expect(forbidden, `${skill} 烧了 ${key}`).not.toContain(name);
        expect(type, `${skill} 烧了装备 ${key}`).not.toBe('equip');
        expect(type, `${skill} 烧了锦囊 ${key}`).not.toBe('trick');
        if (skill === 'qixi' || skill === 'guose' || skill === 'shuangxiong') expect(name, `${skill} 烧了闪 ${key}`).not.toBe('jink');
      }
    }
    expect(subcardTotal).toBeGreaterThan(0);
    // P4A-R1：响应式 ViewAs（武圣/龙胆/倾国/看破）同样不得烧桃/正收益锦囊/装备；低值【闪】【杀】优先。
    // 急救（jijiu）单列口径：濒死时救命优先，受保护的红色牌允许在无更便宜源牌时最后动用，不列入禁烧断言。
    for (const skill of ['wusheng', 'longdan', 'qingguo', 'kanpo']) {
      for (const key of Object.keys(t.responseSubcards[skill] ?? {})) {
        const [name, type] = key.split(':');
        expect(forbidden, `${skill} 响应烧了 ${key}`).not.toContain(name);
        expect(type, `${skill} 响应烧了装备 ${key}`).not.toBe('equip');
        expect(type, `${skill} 响应烧了锦囊 ${key}`).not.toBe('trick');
      }
    }
    expect(t.responded.wusheng ?? 0).toBeGreaterThan(0);
    // 看破 126 次里没有一次抵消自己的非闪电牌：全部 14 次「by===from」都是闪电自救/救友（r4 例外）
    expect(t.kanpoTotal).toBeGreaterThan(0);
    expect(Object.keys(t.kanpoSelfSamples).length).toBeGreaterThan(0);
    for (const key of Object.keys(t.kanpoSelfSamples)) expect(key.startsWith('lightning:'), key).toBe(true);
    // 自然人机局中护驾/激将为 0 次（无对应主公上阵）；资敌拒绝由受控单测覆盖
    expect(t.liegeEnemyProvided).toBe(0);
  }, 60000);
});
