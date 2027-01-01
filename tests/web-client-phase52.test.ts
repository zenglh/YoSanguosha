import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ClientMessage, PromptBody, PromptHint, PromptTimer } from '../src/protocol';
import { parseServerMessage } from '../src/protocol';
import { buildPromptView, type PromptCore } from '../src/server/presentation/prompt-view';
import { skillLabel } from '../src/shared/names';
import { buildSkillDecisionDock, longSkillName, parseShortSkillInvoke } from '../src/web/client/decision-dock';
import { InteractionController } from '../src/web/client/interaction';
import { buildSkillButtons } from '../src/web/client/skills';
import { reduceClient, type ClientState } from '../src/web/client/store';
import { layoutTableStage } from '../src/web/client/table-layout';
import { startTimerAnchor, timerDisplay, type TimerDisplay } from '../src/web/client/timers';
import { buildViewModel } from '../src/web/client/view-model';
import { activePromptFrom, deliver, f, rawFixture, sessionWithPrompt } from './web-client-support';

/**
 * phase52 · 技能发动提示决策签（短句紧凑签 + P52-01 全部 invoke-skill 长说明变体）。
 * 纯模型 / 真实 prompt-view 文案路由 / 生命周期 / 静态合同；真实 Edge 截图与 computed 证据另存 tmp/phase52-decision-dock/。
 */

const FINITE_30: PromptTimer = { mode: 'finite', timeoutMs: 30000 };
const UNLIMITED: PromptTimer = { mode: 'unlimited' };

function displayOf(timer: PromptTimer, now: number, shownAt = 0): TimerDisplay {
  return timerDisplay(startTimerAnchor(timer, shownAt), now);
}

/** 以真实 prompt-invoke-skill fixture 为底座，只改 skill/横幅文字/计时器，仍过真实 parseServerMessage。 */
function invokePrompt(text: string, skill = 'ganglie', timer: PromptTimer = UNLIMITED): PromptBody {
  return activePromptFrom('prompt-invoke-skill', (prompt, raw) => {
    f(prompt).skill = skill;
    f(f(f(prompt).view).banner).text = text;
    raw.timer = timer.mode === 'finite' ? { mode: 'finite', timeoutMs: timer.timeoutMs } : { mode: 'unlimited' };
  }).prompt;
}

function invokeSession(text: string, skill: string, timer: PromptTimer = UNLIMITED, hint: PromptHint = {}) {
  const result = sessionWithPrompt('prompt-invoke-skill', (prompt, raw) => {
    f(prompt).skill = skill;
    f(prompt).hint = hint;
    f(f(f(prompt).view).banner).text = text;
    raw.timer = timer.mode === 'finite' ? { mode: 'finite', timeoutMs: timer.timeoutMs } : { mode: 'unlimited' };
  });
  const sent: ClientMessage[] = [];
  const controller = new InteractionController({ send: (message) => sent.push(message) });
  controller.syncPrompt(result.active);
  const view = (state: ClientState, now: number) => buildViewModel(state, controller.getState(), now);
  return { ...result, controller, sent, view };
}

function promptFrame(name: string, requestId: string, seq: number, mutate?: (prompt: Record<string, unknown>, raw: Record<string, unknown>) => void) {
  const raw = rawFixture(name);
  raw.seq = seq;
  raw.requestId = requestId;
  if (mutate) mutate(f(raw.prompt), raw);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'prompt') throw new Error(`prompt frame ${name} rejected`);
  return parsed.value;
}

function closedFrame(requestId: string, reason: 'answered' | 'timeout' | 'cancelled', seq: number) {
  const raw = rawFixture('promptClosed');
  raw.seq = seq;
  raw.requestId = requestId;
  raw.reason = reason;
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'promptClosed') throw new Error('promptClosed frame rejected');
  return parsed.value;
}

const answersOf = (sent: readonly ClientMessage[]) => sent.filter((m): m is Extract<ClientMessage, { t: 'answer' }> => m.t === 'answer');

// ── 真实 prompt-view 输出（直接调用服务端权威展示函数，不手写第二套文案） ────────────────────────────
const PROMPT_PLAYERS = [
  { seat: 0, name: '你', hp: 3, generalId: 'zhugeliang' },
  { seat: 1, name: '电脑1', hp: 4, generalId: 'zhangjiao' },
  { seat: 2, name: '电脑2', hp: 4, generalId: 'liubei' },
  { seat: 3, name: '电脑3', hp: 4, generalId: 'guanyu' },
  { seat: 4, name: '电脑4', hp: 4, generalId: 'xiahoudun' },
];

function realInvokeText(skill: string, hint: PromptHint = {}): string {
  return buildPromptView({ kind: 'invoke-skill', seat: 0, skill, hint } as PromptCore, PROMPT_PLAYERS).banner.text;
}

interface LongCase {
  readonly name: string;
  readonly skill: string;
  readonly hint: PromptHint;
}
/** prompt-view.ts:407-472 全部长说明分支（含动态玩家名/数量/阶段/有受益者），不是枚举技能白名单。 */
const REAL_LONG: readonly LongCase[] = [
  { name: 'huangtian-beneficiary', skill: 'huangtian', hint: { beneficiary: { kind: 'seat', seat: 1 } } },
  { name: 'shensu-1', skill: 'shensu', hint: { option: 1 } },
  { name: 'shensu-2', skill: 'shensu', hint: { option: 2, equipCount: 2 } },
  { name: 'jijiu-self', skill: 'jijiu', hint: { beneficiary: { kind: 'seat', seat: 0 } } },
  { name: 'jijiu-other', skill: 'jijiu', hint: { beneficiary: { kind: 'seat', seat: 3 } } },
  { name: 'luanwu', skill: 'luanwu', hint: {} },
  { name: 'guanxing', skill: 'guanxing', hint: {} },
  { name: 'tieqi-target', skill: 'tieqi', hint: { target: { kind: 'seat', seat: 2 } } },
  { name: 'tieqi-no-target', skill: 'tieqi', hint: {} },
  { name: 'songwei-beneficiary', skill: 'songwei', hint: { beneficiary: { kind: 'seat', seat: 1 } } },
  { name: 'niepan', skill: 'niepan', hint: {} },
  { name: 'jushou', skill: 'jushou', hint: {} },
  { name: 'fangzhu', skill: 'fangzhu', hint: {} },
  { name: 'beige', skill: 'beige', hint: { target: { kind: 'seat', seat: 4 } } },
  { name: 'fangquan', skill: 'fangquan', hint: {} },
  { name: 'qiaobian-judge', skill: 'qiaobian', hint: { phase: 'judge' } },
  { name: 'qiaobian-draw', skill: 'qiaobian', hint: { phase: 'draw' } },
  { name: 'qiaobian-play', skill: 'qiaobian', hint: { phase: 'play' } },
];
const REAL_LONG_TEXT = REAL_LONG.map((entry) => ({ ...entry, text: realInvokeText(entry.skill, entry.hint) }));

describe('phase52 · 短技能发动询问结构化识别（不按技能白名单/不硬编码刚烈）', () => {
  it('两种权威短问句：通用触发/装备技「是否发动技能：【X】？」与洛神续问「是否继续发动【X】？」；技能名原文完整保留', () => {
    expect(parseShortSkillInvoke('是否发动技能：【刚烈】？')).toEqual({ lead: '是否发动技能', skillName: '【刚烈】' });
    expect(parseShortSkillInvoke('是否继续发动【洛神】？')).toEqual({ lead: '是否继续发动', skillName: '【洛神】' });
    const names = ['刚烈', '反馈', '遗计', '奸雄', '洛神', '八阵', '八卦阵', '麒麟弓', '寒冰剑', '贯石斧', '丈八蛇矛', '连营', '枭姬', '再起', '英魂', '颂威', '护驾', '激将', 'mystery_skill', '未来技能'];
    for (const name of names) {
      expect(parseShortSkillInvoke(`是否发动技能：【${name}】？`), name).toEqual({ lead: '是否发动技能', skillName: `【${name}】` });
    }
    expect(parseShortSkillInvoke('是否发动技能：【丈八蛇矛】？')?.skillName).toBe('【丈八蛇矛】');
    expect(parseShortSkillInvoke('是否发动技能：【  spaced  】？')?.skillName).toBe('【  spaced  】');
  });

  it('非短句不匹配紧凑签正则（但仍会进入长说明变体）：带解释/成本/用法括号的长段询问、缺标点/嵌套括号/空名/其它句式全部返回 undefined', () => {
    const notShort = [
      '是否发动【据守】：摸三张牌，然后将你的武将牌翻面？（确定发动 / 取消不发动）',
      '是否发动限定技【乱武】？（确定发动 / 取消不发动；每局仅一次）',
      '是否发动【观星】：观看牌堆顶 X 张牌（X 为存活角色数，至多 5 张），将任意数量以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底？（确定发动 / 取消不发动）',
      '【铁骑】：是否发动判定？（确定发动 / 取消不发动）',
      '【铁骑】：是否对 电脑1 发动判定？（确定发动 / 取消不发动；判定为红色则其不能使用【闪】响应此【杀】）',
      '【悲歌】：是否弃置一张牌（手牌或装备区），令 电脑1 进行判定？（确定发动 / 取消不发动）',
      '你处于濒死：是否发动限定技【涅槃】？（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）',
      '是否发动技能：【刚烈】？（确定发动 / 取消不发动）',
      '是否发动技能：【刚烈】？ ',
      ' 是否发动技能：【刚烈】？',
      '是否发动技能：【刚烈】',
      '是否发动技能：【刚烈!】',
      '是否发动技能：【未闭合？',
      '是否发动技能：【A】【B】？',
      '是否发动技能：【】？',
      '是否发动技能：刚烈？',
      '是否发动技能：【刚烈】？！',
      '是否发动技能：【刚烈】？不限时',
      '',
      '请操作',
    ];
    for (const text of notShort) expect(parseShortSkillInvoke(text), text).toBeUndefined();
  });

  it('buildSkillDecisionDock 只接受 invoke-skill；短句取权威文本，技能 key 仅作 data 透传；全部 11 类 prompt fixture 仅 invoke-skill 进入', () => {
    const d30 = displayOf(FINITE_30, 0);
    const dock = buildSkillDecisionDock(invokePrompt('是否发动技能：【刚烈】？', 'ganglie', FINITE_30), d30, 'p9');
    expect(dock).toEqual({
      variant: 'short', requestId: 'p9', skill: 'ganglie', lead: '是否发动技能', skillName: '【刚烈】', text: '是否发动技能：【刚烈】？',
      timerLabel: '剩余 30 秒', timerMode: 'finite', countdownMs: 30000,
    });
    const unknown = buildSkillDecisionDock(invokePrompt('是否发动技能：【mystery_skill】？', 'mystery_skill'), displayOf(UNLIMITED, 0), 'u1');
    expect(unknown).toMatchObject({ variant: 'short', skill: 'mystery_skill', skillName: '【mystery_skill】', timerLabel: '不限时', timerMode: 'unlimited' });
    expect('countdownMs' in unknown!).toBe(false);
    expect(buildSkillDecisionDock(invokePrompt('是否发动技能：【洛神】？', 'luoshen', FINITE_30), displayOf(FINITE_30, 0, 0), 'x')?.timerLabel).toBe('剩余 30 秒');
    expect(buildSkillDecisionDock(invokePrompt('是否发动技能：【洛神】？', 'luoshen', FINITE_30), displayOf(FINITE_30, 12500, 0), 'x')?.timerLabel).toBe('剩余 18 秒');
    expect(buildSkillDecisionDock(invokePrompt('是否发动技能：【洛神】？', 'luoshen', FINITE_30), displayOf(FINITE_30, 30000, 0), 'x')?.timerLabel).toBe('剩余 0 秒');
    expect(buildSkillDecisionDock(undefined, d30, 'none')).toBeUndefined();
    // 真实 v3 fixture：prompt-invoke-skill（八阵）与 prompt-invoke-unknown 都是短句紧凑签；其它 9 类都不进入。
    for (const name of ['prompt-invoke-skill', 'prompt-invoke-unknown']) {
      const active = activePromptFrom(name);
      const model = buildSkillDecisionDock(active.prompt, d30, active.requestId);
      expect(model, name).toBeDefined();
      expect(model!.variant, name).toBe('short');
      expect(model!.text, name).toBe(active.prompt.view.banner.text);
      expect(model!.text, name).toBe(`${model!.lead}：${model!.skillName}？`);
    }
    const others = [
      'prompt-play', 'prompt-use-card', 'prompt-respond-card', 'prompt-select-cards', 'prompt-select-cards-single', 'prompt-discard',
      'prompt-choice', 'prompt-choose-player', 'prompt-choose-players', 'prompt-choose-card', 'prompt-guanxing',
    ];
    for (const name of others) expect(buildSkillDecisionDock(activePromptFrom(name).prompt, d30, 'r'), name).toBeUndefined();
  });
});

describe('phase52 P52-01 · 全部 invoke-skill 由决策签接管：真实 prompt-view 长说明 → 长变体', () => {
  it('真实 prompt-view：短句仍 short；huangtian有受益者/shensu①②/jijiu/luanwu/guanxing/tieqi/songwei/niepan/jushou/fangzhu/beige/fangquan/qiaobian 全部 long，正文逐字=权威全文', () => {
    // 真实短句样本（prompt-view 原文）仍走紧凑签，外观/行为不变。
    for (const [skill, hint, lead] of [
      ['ganglie', {}, '是否发动技能'],
      ['luoshen', { phase: 'invoke' }, '是否发动技能'],
      ['luoshen', { phase: 'continue' }, '是否继续发动'],
      ['bazhen', {}, '是否发动技能'],
    ] as const) {
      const text = realInvokeText(skill, hint);
      const dock = buildSkillDecisionDock(invokePrompt(text, skill), displayOf(UNLIMITED, 0), 's');
      expect(dock, text).toEqual({ variant: 'short', requestId: 's', skill, lead, skillName: `【${skillLabel(skill)}】`, text, timerLabel: '不限时', timerMode: 'unlimited' });
    }
    // 全部真实长说明分支 → long；标题取 skillLabel(skill)，正文任何字符不丢。
    for (const entry of REAL_LONG_TEXT) {
      expect(entry.text.length, entry.name).toBeGreaterThan(20);
      const dock = buildSkillDecisionDock(invokePrompt(entry.text, entry.skill, FINITE_30), displayOf(FINITE_30, 0), 'p');
      expect(dock, entry.name).toBeDefined();
      expect(dock!.variant, entry.name).toBe('long');
      expect(dock!.skill, entry.name).toBe(entry.skill);
      expect(dock!.lead, entry.name).toBe('是否发动技能');
      expect(dock!.skillName, entry.name).toBe(`【${skillLabel(entry.skill)}】`);
      expect(dock!.text, entry.name).toBe(entry.text); // 逐字完整，含玩家名/数量/阶段/括号提示
      expect(dock!.timerLabel, entry.name).toBe('剩余 30 秒');
      expect(dock!.timerMode, entry.name).toBe('finite');
    }
    // 最长真实句（观星 80 字）及关键动态片段/括号提示原样保留、未截断。
    const longest = REAL_LONG_TEXT.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    expect(longest.name).toBe('guanxing');
    expect(longest.text).toHaveLength(80);
    expect(longest.text).toBe('是否发动【观星】：观看牌堆顶 X 张牌（X 为存活角色数，至多 5 张），将任意数量以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底？（确定发动 / 取消不发动）');
    expect(longest.text.endsWith('（确定发动 / 取消不发动）')).toBe(true);
    const byName = (name: string) => REAL_LONG_TEXT.find((entry) => entry.name === name)!;
    expect(byName('huangtian-beneficiary').text).toBe('电脑1（张角）的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑1？（确定交出 / 取消拒绝）');
    expect(byName('shensu-2').text).toContain('（可弃装备 2 张；确定发动 / 取消不发动）');
    expect(byName('jijiu-self').text).toContain('使用（自救）？（确定发动 / 取消不发动）');
    expect(byName('qiaobian-play').text).toContain('跳过你的出牌阶段');
    expect(byName('niepan').text).toContain('（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）');
    expect(Math.max(...REAL_LONG_TEXT.map((entry) => entry.text.length))).toBe(80);
  });

  it('未知技能/未来新文案稳健回退：长句无匹配时仍 long，不 undefined、不丢正文；空 skill 从原文括号或通用标题兜底', () => {
    const futureText = '未来新技能【天工】：是否弃置一张装备牌并摸两张牌？（确定发动 / 取消不发动）';
    const future = buildSkillDecisionDock(invokePrompt(futureText, 'future_skill'), displayOf(UNLIMITED, 0), 'f');
    expect(future).toEqual({
      variant: 'long', requestId: 'f', skill: 'future_skill', lead: '是否发动技能', skillName: '【future_skill】', text: futureText, timerLabel: '不限时', timerMode: 'unlimited',
    });
    const raw: PromptBody = {
      kind: 'invoke-skill', seat: 0, skill: '', hint: {},
      view: { banner: { text: '未来文案：【星落】是否发动？', tone: 'act' }, cancelAllowed: true, singleClick: false },
    };
    expect(buildSkillDecisionDock(raw, displayOf(UNLIMITED, 0), 'e')).toMatchObject({ variant: 'long', skill: '', skillName: '【星落】', text: '未来文案：【星落】是否发动？' });
    expect(longSkillName('', '没有括号的纯说明文本')).toBe('技能');
    expect(longSkillName('   ', '')).toBe('技能');
    expect(longSkillName('mystery_long_skill', 'x')).toBe('【mystery_long_skill】');
  });

  it('真实 prompt-view 长句逐一经 fixture→store→InteractionController→view-model：全部仅出现于 decisionDock，中央 banner 缺省，确认/取消可用', () => {
    for (const entry of REAL_LONG_TEXT) {
      const h = invokeSession(entry.text, entry.skill, UNLIMITED, entry.hint);
      const vm = h.view(h.state, 0);
      expect(vm.table.banner, entry.name).toBeUndefined();
      expect(vm.table.decisionDock, entry.name).toEqual({
        variant: 'long', requestId: 'p9', skill: entry.skill, lead: '是否发动技能', skillName: `【${skillLabel(entry.skill)}】`, text: entry.text, timerLabel: '不限时', timerMode: 'unlimited',
      });
      expect(vm.table.confirmEnabled, entry.name).toBe(true);
      expect(vm.table.cancelEnabled, entry.name).toBe(true);
      expect(vm.table.submitting, entry.name).toBe(false);
    }
    // 非 invoke 的 10 类仍不出现决策签、banner 原文/既有直选轻提示不变（沿用真实 fixture）。
    for (const [name, expected] of [
      ['prompt-play', 'direct'], ['prompt-use-card', 'text'], ['prompt-respond-card', 'text'], ['prompt-select-cards', 'text'],
      ['prompt-discard', 'text'], ['prompt-choice', 'text'], ['prompt-choose-player', 'text'], ['prompt-choose-players', 'text'], ['prompt-choose-card', 'text'], ['prompt-guanxing', 'text'],
    ] as const) {
      const each = sessionWithPrompt(name);
      const ctl = new InteractionController({ send: () => undefined });
      ctl.syncPrompt(each.active);
      const model = buildViewModel(each.state, ctl.getState(), 0);
      expect(model.table.decisionDock, name).toBeUndefined();
      expect(model.table.banner, name).toBeDefined();
      if (expected === 'direct') expect(model.table.banner?.variant, name).toBe('direct');
      else expect(model.table.banner?.text, name).toBe(each.active.prompt.view.banner.text);
    }
  });

  it('长变体限时同源：观星 80 字全文在 t0/10.5s/30s 递减到 0 时仍逐字保留，零发送、不自行关闭', () => {
    const entry = REAL_LONG_TEXT.find((each) => each.name === 'guanxing')!;
    const h = invokeSession(entry.text, entry.skill, FINITE_30, entry.hint);
    const state = reduceClient(h.state, { type: 'local/markPromptShown', requestId: 'p9', shownAt: 1000 });
    expect(h.view(state, 1000).table.decisionDock).toMatchObject({ variant: 'long', skillName: '【观星】', text: entry.text, timerLabel: '剩余 30 秒', timerMode: 'finite', countdownMs: 30000 });
    expect(h.view(state, 11500).table.decisionDock).toMatchObject({ timerLabel: '剩余 20 秒', text: entry.text });
    const expired = h.view(state, 31000);
    expect(expired.timer).toMatchObject({ mode: 'finite', countdownLabel: '剩余 0 秒', expired: true });
    expect(expired.table.decisionDock).toMatchObject({ variant: 'long', timerLabel: '剩余 0 秒', text: entry.text });
    expect(expired.table.banner).toBeUndefined();
    expect(h.sent).toHaveLength(0);
    expect(expired.table.confirmEnabled).toBe(true);
  });

  it('长变体确认/取消/超时与原控制器一致：各只发原有单帧，promptClosed 后决策签隐藏清空', () => {
    const text = realInvokeText('niepan');
    const confirm = invokeSession(text, 'niepan', UNLIMITED);
    confirm.controller.confirm();
    expect(answersOf(confirm.sent)).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: true } }]);
    confirm.controller.confirm();
    confirm.controller.cancel();
    expect(confirm.sent).toHaveLength(1);
    expect(confirm.view(confirm.state, 0).table.decisionDock).toMatchObject({ variant: 'long', skillName: '【涅槃】', text });
    const closed = deliver(confirm.state, closedFrame('p9', 'answered', 4));
    confirm.controller.syncPrompt(undefined, { requestId: 'p9', reason: 'answered' });
    expect(confirm.view(closed, 0).table.decisionDock).toBeUndefined();
    expect(confirm.view(closed, 0).table.banner).toBeUndefined();

    const cancel = invokeSession(text, 'niepan', UNLIMITED);
    cancel.controller.cancel();
    expect(answersOf(cancel.sent)).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: false } }]);
    expect(cancel.sent.some((m) => m.t === 'cancel')).toBe(false);
    const cancelClosed = deliver(cancel.state, closedFrame('p9', 'answered', 4));
    cancel.controller.syncPrompt(undefined, { requestId: 'p9', reason: 'answered' });
    expect(cancel.view(cancelClosed, 0).table.decisionDock).toBeUndefined();

    const timeout = invokeSession(text, 'niepan', FINITE_30);
    let state = reduceClient(timeout.state, { type: 'local/markPromptShown', requestId: 'p9', shownAt: 0 });
    expect(timeout.view(state, 30000).table.decisionDock).toMatchObject({ variant: 'long', timerLabel: '剩余 0 秒', text });
    expect(timeout.sent).toHaveLength(0);
    state = deliver(state, closedFrame('p9', 'timeout', 4));
    timeout.controller.syncPrompt(undefined, { requestId: 'p9', reason: 'timeout' });
    expect(timeout.view(state, 30200).table.decisionDock).toBeUndefined();
    expect(timeout.view(state, 30200).table.banner).toBeUndefined();
    expect(timeout.sent).toHaveLength(0);
  });
});

describe('phase52 · view-model 路由：短问句只进右下决策签，中央提示条移除；其它询问原样', () => {
  it('刚烈不限时：banner 缺省、decisionDock 完整；确认/取消仍可用，submitting 不影响事实来源', () => {
    const h = invokeSession('是否发动技能：【刚烈】？', 'ganglie', UNLIMITED);
    const vm = h.view(h.state, 0);
    expect(vm.table.banner).toBeUndefined();
    expect(vm.table.decisionDock).toEqual({
      variant: 'short', requestId: 'p9', skill: 'ganglie', lead: '是否发动技能', skillName: '【刚烈】', text: '是否发动技能：【刚烈】？',
      timerLabel: '不限时', timerMode: 'unlimited',
    });
    expect('countdownMs' in (vm.table.decisionDock ?? {})).toBe(false);
    expect(vm.table.confirmEnabled).toBe(true);
    expect(vm.table.cancelEnabled).toBe(true);
    expect(vm.table.submitting).toBe(false);
    const xiahou = buildSkillButtons({ generalId: 'xiahoudun', isLord: false, equips: [] }, h.active.prompt, []).find((button) => button.skill === 'ganglie');
    expect(xiahou).toMatchObject({ action: 'invoke', enabled: true, label: '刚烈' });
  });

  it('短签限时 30 秒：同一 shownAt 锚点下 t0→10.5s→30s 标签持续递减到「剩余 0 秒」；到 0 仍只显示、零发送', () => {
    const h = invokeSession('是否发动技能：【洛神】？', 'luoshen', FINITE_30);
    const state = reduceClient(h.state, { type: 'local/markPromptShown', requestId: 'p9', shownAt: 1000 });
    expect(h.view(state, 1000).table.decisionDock).toMatchObject({ variant: 'short', timerLabel: '剩余 30 秒', timerMode: 'finite', countdownMs: 30000 });
    expect(h.view(state, 7000).table.decisionDock).toMatchObject({ timerLabel: '剩余 24 秒' });
    expect(h.view(state, 11500).table.decisionDock).toMatchObject({ timerLabel: '剩余 20 秒' });
    const expired = h.view(state, 31000);
    expect(expired.timer).toMatchObject({ mode: 'finite', countdownMs: 30000, countdownLabel: '剩余 0 秒', expired: true });
    expect(expired.table.decisionDock).toMatchObject({ timerLabel: '剩余 0 秒', skillName: '【洛神】', lead: '是否发动技能' });
    expect(expired.table.banner).toBeUndefined();
    expect(h.sent).toHaveLength(0);
    expect(expired.table.confirmEnabled).toBe(true);
    expect(expired.table.submitting).toBe(false);
  });

  it('长段涅槃不再回旧 banner：decisionDock=long/全文；其它 10 类 kind 仍无决策签、banner 原样', () => {
    const long = '你处于濒死：是否发动限定技【涅槃】？（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）';
    const { state, active } = sessionWithPrompt('prompt-invoke-skill', (prompt, raw) => {
      f(prompt).skill = 'niepan';
      f(f(f(prompt).view).banner).text = long;
      raw.timer = { mode: 'unlimited' };
    });
    const controller = new InteractionController({ send: () => undefined });
    controller.syncPrompt(active);
    const vm = buildViewModel(state, controller.getState(), 0);
    expect(vm.table.decisionDock).toEqual({
      variant: 'long', requestId: 'p9', skill: 'niepan', lead: '是否发动技能', skillName: '【涅槃】', text: long, timerLabel: '不限时', timerMode: 'unlimited',
    });
    expect(vm.table.banner).toBeUndefined();
    for (const [name, expected] of [
      ['prompt-play', 'direct'], ['prompt-use-card', 'text'], ['prompt-respond-card', 'text'], ['prompt-select-cards', 'text'],
      ['prompt-discard', 'text'], ['prompt-choice', 'text'], ['prompt-choose-player', 'text'], ['prompt-guanxing', 'text'],
    ] as const) {
      const each = sessionWithPrompt(name);
      const ctl = new InteractionController({ send: () => undefined });
      ctl.syncPrompt(each.active);
      const model = buildViewModel(each.state, ctl.getState(), 0);
      expect(model.table.decisionDock, name).toBeUndefined();
      expect(model.table.banner, name).toBeDefined();
      if (expected === 'direct') expect(model.table.banner?.variant, name).toBe('direct');
      else expect(model.table.banner?.text, name).toBe(each.active.prompt.view.banner.text);
    }
  });
});

describe('phase52 · 生命周期与原有确认/取消语义不变', () => {
  it('短签确认：只发原有 invoke true 一帧，重复点击/再取消不追加；promptClosed(answered) 后决策签与询问一起收起', () => {
    const h = invokeSession('是否发动技能：【刚烈】？', 'ganglie', UNLIMITED);
    h.controller.confirm();
    expect(answersOf(h.sent)).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: true } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.confirm();
    h.controller.cancel();
    expect(h.sent).toHaveLength(1);
    const submitted = h.view(h.state, 0);
    expect(submitted.table.confirmEnabled).toBe(false);
    expect(submitted.table.cancelEnabled).toBe(false);
    expect(submitted.table.decisionDock).toBeDefined();
    const closed = deliver(h.state, closedFrame('p9', 'answered', 4));
    h.controller.syncPrompt(undefined, { requestId: 'p9', reason: 'answered' });
    const after = h.view(closed, 0);
    expect(after.table.decisionDock).toBeUndefined();
    expect(after.table.banner).toBeUndefined();
    expect(after.table.confirmEnabled).toBe(false);
    expect(after.table.cancelEnabled).toBe(false);
    expect(answersOf(h.sent)).toHaveLength(1);
  });

  it('短签取消/超时：取消单帧 invoke false；超时零客户端发送、权威 promptClosed(timeout) 后隐藏', () => {
    const cancel = invokeSession('是否发动技能：【反馈】？', 'fankui', UNLIMITED);
    cancel.controller.cancel();
    expect(answersOf(cancel.sent)).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: false } }]);
    expect(cancel.sent.some((m) => m.t === 'cancel')).toBe(false);
    cancel.controller.cancel();
    cancel.controller.confirm();
    expect(cancel.sent).toHaveLength(1);
    const closed = deliver(cancel.state, closedFrame('p9', 'answered', 4));
    cancel.controller.syncPrompt(undefined, { requestId: 'p9', reason: 'answered' });
    expect(cancel.view(closed, 0).table.decisionDock).toBeUndefined();

    const timeout = invokeSession('是否发动技能：【遗计】？', 'yiji', FINITE_30);
    let state = reduceClient(timeout.state, { type: 'local/markPromptShown', requestId: 'p9', shownAt: 0 });
    expect(timeout.view(state, 30000).table.decisionDock?.timerLabel).toBe('剩余 0 秒');
    expect(timeout.sent).toHaveLength(0);
    state = deliver(state, closedFrame('p9', 'timeout', 4));
    timeout.controller.syncPrompt(undefined, { requestId: 'p9', reason: 'timeout' });
    const after = timeout.view(state, 30200);
    expect(after.table.decisionDock).toBeUndefined();
    expect(after.table.banner).toBeUndefined();
    expect(timeout.sent).toHaveLength(0);
  });

  it('切换新 prompt：短→短原位更新；短→长同签换 long/全文；长→短回紧凑；长→普通询问隐藏并恢复 banner，不残留上一问', () => {
    const h = invokeSession('是否发动技能：【刚烈】？', 'ganglie', UNLIMITED);
    expect(h.view(h.state, 0).table.decisionDock).toMatchObject({ variant: 'short', skillName: '【刚烈】' });
    const next = promptFrame('prompt-invoke-skill', 'p10', 4, (prompt, raw) => {
      f(prompt).skill = 'luoshen';
      f(f(f(prompt).view).banner).text = '是否继续发动【洛神】？';
      raw.timer = { mode: 'finite', timeoutMs: 60000 };
    });
    let state = deliver(h.state, next);
    h.controller.syncPrompt({ requestId: 'p10', prompt: next.prompt, timer: next.timer });
    let vm = h.view(state, 500);
    expect(vm.table.decisionDock).toEqual({
      variant: 'short', requestId: 'p10', skill: 'luoshen', lead: '是否继续发动', skillName: '【洛神】', text: '是否继续发动【洛神】？',
      timerLabel: '剩余 60 秒', timerMode: 'finite', countdownMs: 60000,
    });
    expect(vm.table.banner).toBeUndefined();
    // 短 → 长：同一决策签切换为 long，正文完整，旧短句不残留。
    const longText = realInvokeText('fangzhu');
    const longFrame = promptFrame('prompt-invoke-skill', 'p11', 5, (prompt, raw) => {
      f(prompt).skill = 'fangzhu';
      f(f(f(prompt).view).banner).text = longText;
      raw.timer = { mode: 'unlimited' };
    });
    state = deliver(state, longFrame);
    h.controller.syncPrompt({ requestId: 'p11', prompt: longFrame.prompt, timer: longFrame.timer });
    vm = h.view(state, 800);
    expect(vm.table.decisionDock).toEqual({
      variant: 'long', requestId: 'p11', skill: 'fangzhu', lead: '是否发动技能', skillName: '【放逐】', text: longText, timerLabel: '不限时', timerMode: 'unlimited',
    });
    expect(vm.table.banner).toBeUndefined();
    // 长 → 短：回紧凑签，全文旧内容清空。
    const back = promptFrame('prompt-invoke-skill', 'p12', 6, (prompt, raw) => {
      f(prompt).skill = 'fankui';
      f(f(f(prompt).view).banner).text = '是否发动技能：【反馈】？';
      raw.timer = { mode: 'unlimited' };
    });
    state = deliver(state, back);
    h.controller.syncPrompt({ requestId: 'p12', prompt: back.prompt, timer: back.timer });
    vm = h.view(state, 850);
    expect(vm.table.decisionDock).toEqual({ variant: 'short', requestId: 'p12', skill: 'fankui', lead: '是否发动技能', skillName: '【反馈】', text: '是否发动技能：【反馈】？', timerLabel: '不限时', timerMode: 'unlimited' });
    expect(vm.table.decisionDock?.text).not.toContain('放逐');
    // 短 → 普通弃牌：决策签隐藏，中央 banner 恢复该询问。
    const discard = promptFrame('prompt-discard', 'p13', 7);
    state = deliver(state, discard);
    h.controller.syncPrompt({ requestId: 'p13', prompt: discard.prompt, timer: discard.timer });
    vm = h.view(state, 900);
    expect(vm.table.decisionDock).toBeUndefined();
    expect(vm.table.banner?.text).toBe(discard.prompt.view.banner.text);
    expect(h.sent).toHaveLength(0);
  });
});

describe('phase52 · 布局锚点与样式静态合同', () => {
  it('dockBottomOffset 单源：fluid/dense 贴手牌滚动盒上缘之上 4px，narrow 单行横签位于信息条上方；高人数不漂移', () => {
    const owner = layoutTableStage(4, 1296, 812);
    const dense = layoutTableStage(4, 798.7, 640);
    const narrow = layoutTableStage(4, 580, 600);
    expect(owner.dockBottomOffset).toBe(183.6);
    expect(dense.dockBottomOffset).toBe(145.1);
    expect(narrow.dockBottomOffset).toBe(220);
    for (const [name, m, handBottom, handH, expectedGap] of [
      ['owner', owner, 7, 172.6, 4],
      ['dense', dense, 6, 135.1, 4],
    ] as const) {
      const dockBottom = m.stageHeight - m.dockBottomOffset;
      const handTop = m.stageHeight - handBottom - handH;
      expect(dockBottom, name).toBeLessThan(handTop);
      expect(handTop - dockBottom, name).toBe(expectedGap);
      expect(m.dockBottomOffset, name).toBeLessThan(m.selfbarH);
      expect(m.dockBottomOffset, name).toBeGreaterThan(0);
    }
    const narrowDockBottom = narrow.stageHeight - narrow.dockBottomOffset;
    const narrowInfoTop = narrow.stageHeight - narrow.selfbarH + 1 - narrow.infoH;
    expect(narrowDockBottom).toBe(380);
    expect(narrowInfoTop).toBe(383);
    expect(narrowInfoTop - narrowDockBottom).toBe(3);
    expect(narrowDockBottom).toBeLessThan(narrow.stageHeight - narrow.selfbarH);
    expect(narrowDockBottom).toBeGreaterThan(348.4);
    for (const count of [5, 6, 7]) {
      expect(layoutTableStage(count, 798.7, 640).dockBottomOffset).toBe(dense.dockBottomOffset);
      expect(layoutTableStage(count, 580, 600).dockBottomOffset).toBe(narrow.dockBottomOffset);
    }
  });

  it('样式合同（短签+长变体）：不透明暖纸、纯展示、30/28/24 标题、16/15 正文、独立13时限、无省略/裁剪/内滚；颜色对比全部≥4.5', () => {
    const css = readFileSync(fileURLToPath(new URL('../src/web/style.css', import.meta.url)), 'utf8');
    const start = css.indexOf('phase52 · 技能发动提示决策签');
    expect(start).toBeGreaterThan(0);
    const section = css.slice(start);
    expect(section).toContain('#app.table-live .decision-dock {');
    expect(section).toContain('#app.table-live .decision-dock[hidden] { display:none; }');
    expect(section).toContain('pointer-events:none');
    expect(section).toContain('linear-gradient(165deg, #fefbf3 0%, #faf5e8 58%, #f6eedc 100%)');
    expect(section).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(section).not.toMatch(/\.decision-dock[^{]*\.dd-skill[^{]*\{[^}]*overflow:\s*hidden/);
    expect(section).toMatch(/\.dd-skill \{[^}]*overflow-wrap:anywhere/);
    // 短签基础层级不变。
    expect(section).toMatch(/\.decision-dock \.dd-lead \{[^}]*font-size:15px/);
    expect(section).toMatch(/\.decision-dock \.dd-skill \{[^}]*font-size:28px/);
    expect(section).toMatch(/@media \(min-width:1500px\) and \(min-height:780px\) \{\s*#app\.table-live \.table\[data-p50-tier="fluid"\] \.decision-dock \.dd-skill \{ font-size:30px; \}/);
    expect(section).toMatch(/\[data-p50-tier="dense"\] \.decision-dock \.dd-lead \{ font-size:14px/);
    expect(section).toMatch(/\[data-p50-tier="dense"\] \.decision-dock \.dd-skill \{ font-size:24px/);
    expect(section).toMatch(/\[data-p50-tier="narrow"\] \.decision-dock \.dd-lead \{ font-size:14px/);
    expect(section).toMatch(/\[data-p50-tier="narrow"\] \.decision-dock \.dd-skill \{ font-size:24px/);
    expect(section).toMatch(/\[data-p50-tier="narrow"\] \.decision-dock \{ right:130px; flex-direction:row; align-items:center/);
    expect(section).toMatch(/\.decision-dock \.dd-timer \{[^}]*font-size:13px/);
    // P52-01 长变体：居中同纸签、正文16/1.65 fluid + 15/1.6 dense + 15/1.55 narrow，无隐藏溢出/内滚/截断，长变体激活让位中央非交互展示。
    const longStart = section.indexOf('phase52 P52-01 · 长说明变体');
    expect(longStart).toBeGreaterThan(0);
    const longCss = section.slice(longStart);
    expect(longCss).toContain('.decision-dock[data-variant="long"] .dd-body {');
    expect(longCss).toMatch(/\.decision-dock\[data-variant="long"\] \.dd-body \{[^}]*font-size:16px; font-weight:500; line-height:1\.65/);
    expect(longCss).toMatch(/\[data-p50-tier="dense"\] \.decision-dock\[data-variant="long"\] \.dd-body \{ font-size:15px; line-height:1\.6/);
    expect(longCss).toMatch(/\[data-p50-tier="narrow"\] \.decision-dock\[data-variant="long"\] \.dd-body \{[^}]*font-size:15px; line-height:1\.55/);
    expect(longCss).not.toMatch(/dd-body[^{]*\{[^}]*(overflow:\s*hidden|max-height|text-overflow:\s*ellipsis)/);
    expect(longCss).toMatch(/dd-body[^{]*\{[^}]*overflow-wrap:anywhere/);
    expect(longCss).toContain('left:calc(var(--p50-pile-x, var(--p50-pile-inset)) + var(--p50-pile-w) + 12px)');
    expect(longCss).toContain('[data-decision-variant="long"] .center .playzone');
    expect(longCss).toContain('[data-p50-tier="narrow"][data-decision-variant="long"] .center .piles { display:none; }');
    // 色彩对比：读取 CSS 实际色值，纸底三色渐变全采样；时限小签叠自身半透明 tint 合成；长正文墨蓝同测。
    const hex = (value: string): [number, number, number] => {
      const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
      if (!m) throw new Error(`bad hex ${value}`);
      return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
    };
    const channel = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const luminance = (rgb: readonly number[]): number => 0.2126 * channel(rgb[0]!) + 0.7152 * channel(rgb[1]!) + 0.0722 * channel(rgb[2]!);
    const contrast = (a: readonly number[], b: readonly number[]): number => {
      const la = luminance(a); const lb = luminance(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const blend = (fg: readonly number[], alpha: number, bg: readonly number[]): number[] => fg.map((v, i) => Math.round(v * alpha + bg[i]! * (1 - alpha)));
    const colorOf = (source: string, selector: RegExp): string => {
      const m = selector.exec(source);
      if (!m?.[1]) throw new Error(`color not found for ${selector}`);
      return m[1];
    };
    const gradient = /linear-gradient\(165deg, (#[0-9a-f]{6}) 0%, (#[0-9a-f]{6}) 58%, (#[0-9a-f]{6}) 100%\)/.exec(section);
    expect(gradient).not.toBeNull();
    const papers = [gradient![1]!, gradient![2]!, gradient![3]!].map(hex);
    const lead = hex(colorOf(section, /\.decision-dock \.dd-lead \{[^}]*color:(#[0-9a-f]{6})/));
    const skill = hex(colorOf(section, /\.decision-dock \.dd-skill \{[^}]*color:(#[0-9a-f]{6})/));
    const timerUnlimited = hex(colorOf(section, /\.dd-timer\[data-timer="unlimited"\] \{ color:(#[0-9a-f]{6})/));
    const timerFinite = hex(colorOf(section, /\.dd-timer\[data-timer="finite"\] \{ color:(#[0-9a-f]{6})/));
    const body = hex(colorOf(longCss, /\.decision-dock\[data-variant="long"\] \.dd-body \{[^}]*color:(#[0-9a-f]{6})/));
    for (const paper of papers) {
      expect(contrast(lead, paper)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(skill, paper)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(timerUnlimited, blend([47, 108, 114], 0.08, paper))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(timerFinite, blend([185, 71, 45], 0.07, paper))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(body, paper)).toBeGreaterThanOrEqual(4.5);
    }
    expect(Math.min(...papers.map((p) => contrast(skill, p)))).toBeGreaterThan(7);
    expect(Math.min(...papers.map((p) => contrast(lead, p)))).toBeGreaterThan(9);
    expect(Math.min(...papers.map((p) => contrast(body, p)))).toBeGreaterThan(10);
  });
});
