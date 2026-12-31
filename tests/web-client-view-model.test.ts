import { describe, expect, it } from 'vitest';
import type { PlayerView, ServerMessage, ViewerState } from '../src/protocol';
import { buildGraceView } from '../src/web/client/grace';
import {
  equipmentTooltip,
  generalCandidateTooltip,
  generalTooltip,
  judgmentTooltip,
  skillDescription,
} from '../src/web/client/info';
import {
  InteractionController,
  createInteractionState,
  type ActivePrompt,
  type InteractionState,
} from '../src/web/client/interaction';
import type { PickOptionView } from '../src/web/client/pick';
import { deriveViewAsPlans, viewAsBannerText, viewAsIntentOptions } from '../src/web/client/plans';
import {
  buildSkillButtons,
  canArmWeapon,
  equippedActiveWeapon,
  judgeTapAttrs,
  spearCandidates,
} from '../src/web/client/skills';
import { reduceClient, type ClientState } from '../src/web/client/store';
import {
  buildViewModel,
  handHeaderText,
  ordinalsFrom,
  seatFrameFor,
  seatTitle,
  type ViewModel,
} from '../src/web/client/view-model';
import {
  activePromptFrom,
  deliver,
  f,
  l,
  parseServerFixture,
  parseServerVariant,
  rawFixture,
  sessionWithPrompt,
  sessionWithViewer,
  startedMessage,
  viewerStateFromEventFixture,
} from './web-client-support';

type F2 = { [key: string]: unknown };
const obj = (value: unknown): F2 => f(value);
const arr = (value: unknown): F2[] => l(value) as F2[];

interface Ctrl {
  readonly controller: InteractionController;
  readonly sent: ReturnType<typeof collect>;
}
function collect(): Array<import('../src/protocol').ClientMessage> {
  return [];
}

function controllerFor(active: ActivePrompt): Ctrl {
  const sent = collect();
  let q = 0;
  const controller = new InteractionController({ send: (message) => sent.push(message), nextQueryId: () => `q${++q}` });
  controller.syncPrompt(active);
  return { controller, sent };
}

function promptMessage(name: string, seq: number, variant?: (prompt: F2, raw: F2) => void): Extract<ServerMessage, { t: 'prompt' }> {
  const raw = rawFixture(name);
  raw.seq = seq;
  if (variant) variant(f(raw.prompt), raw);
  const parsed = parseServerVariant(name, (copy) => {
    copy.seq = seq;
    if (variant) variant(f(copy.prompt), copy);
  });
  void raw;
  if (parsed.value.t !== 'prompt') throw new Error('expected prompt');
  return parsed.value;
}

/** 会话：started1 + event2（viewer 你 caocao）+ 自定义 prompt seq3 */
function withPrompt(name: string, variant?: (prompt: F2, raw: F2) => void, viewerVariant?: (raw: F2) => void): { state: ClientState; active: ActivePrompt } {
  let state = sessionWithViewer(viewerVariant);
  const msg = promptMessage(name, 3, variant);
  state = deliver(state, msg);
  return { state, active: { requestId: msg.requestId, prompt: msg.prompt, timer: msg.timer } };
}

function view(state: ClientState, draft: InteractionState, now = 0): ViewModel {
  return buildViewModel(state, draft, now);
}

describe('web client view-model · 基础牌桌/座位/手牌/技能按钮', () => {
  it('无询问基线：viewer 手牌只读 DTO、距离/范围来自投影、回合/字幕来自回放反馈、无活对象', () => {
    const state = sessionWithViewer();
    const vm = view(state, createInteractionState(), 0);
    expect(vm.phase).toBe('playing');
    expect(vm.epoch).toBe(1);
    expect(vm.fault).toBeUndefined();
    expect(vm.timer).toEqual({ mode: 'none', expired: false });
    expect(vm.submitting).toBe(false);
    expect(vm.table.played).toEqual([]);
    expect(vm.table.subtitle).toBe('你 的回合');
    expect(vm.table.turnSeat).toBe(0);
    expect(vm.table.arrows).toEqual([]);
    expect(vm.table.effect).toBeUndefined();
    expect(vm.table.banner).toBeUndefined();
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.weaponMode).toBe(false);
    expect(vm.table.weaponCanArm).toBe(false);
    expect(vm.table.grace).toBeUndefined();
    expect(vm.reveal).toBeUndefined();
    expect(vm.chooser).toBeUndefined();
    expect(vm.guanxing).toBeUndefined();
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, false, false],
      [2, false, false],
    ]);
    expect(vm.table.seats).toHaveLength(2);
    expect(vm.table.seats[0]).toMatchObject({ selectable: false, targeted: false });
    expect(vm.table.seats[0]!.player.seat).toBe(0);
    expect(vm.table.seats[0]!.title).toBeUndefined();
    expect(vm.table.seats[0]!.ordinal).toBeUndefined();
    expect(vm.table.seats[1]).toMatchObject({
      selectable: false,
      targeted: false,
      title: '距离 1 · 你的攻击范围 1',
      ordinal: '一',
    });
    expect(vm.table.seats[1]!.frame).toBeUndefined();
    // DTO 纯值：序列化只含协议字段，不藏 Player/Room 方法
    expect(() => JSON.stringify(vm)).not.toThrow();
    expect(vm.table.skillButtons.map((button) => button.skill)).toEqual(['jianxiong', 'hujia']);
    expect(vm.table.skillButtons.every((button) => !button.enabled && button.action === 'disabled')).toBe(true);
    expect(vm.table.skillButtons.every((button) => button.reason.length > 0 && button.description.length > 0)).toBe(true);
    expect(Object.keys(vm.table.equipStates)).toEqual([]);
  });

  it('座位 frame/title/ordinal：回合角色、距离/范围缺失不显示、SOS 仅濒死且 hp<=0、顺序无关', () => {
    const turnOther = sessionWithViewer((raw) => {
      const event = obj(raw.event);
      event.seat = 1;
      obj(event.state).turnSeat = 1;
    });
    const vm = view(turnOther, createInteractionState());
    expect(vm.table.turnSeat).toBe(1);
    expect(vm.table.subtitle).toBe('电脑1 的回合');
    expect(vm.table.seats[1]!.frame).toBe('playing');
    expect(vm.table.seats[0]!.frame).toBeUndefined();

    const missing = sessionWithViewer((raw) => {
      const state = obj(obj(raw.event).state);
      const players = arr(state.players);
      delete obj(players[1]).distanceFromViewer;
      delete state.viewerAttackRange;
      obj(players[1]).alive = false;
    });
    const vmMissing = view(missing, createInteractionState());
    expect(vmMissing.table.seats[1]!.title).toBeUndefined();
    expect(vmMissing.table.seats[1]!.frame).toBeUndefined();

    const sosState = sessionWithViewer((raw) => {
      const players = arr(obj(obj(raw.event).state).players);
      const p1 = obj(players[1]);
      p1.alive = true;
      p1.dying = true;
      p1.hp = 0;
      delete p1.distanceFromViewer;
      obj(obj(raw.event).state).turnSeat = 1;
      obj(raw.event).seat = 1;
    });
    const vmSos = view(sosState, createInteractionState());
    expect(vmSos.table.seats[1]!.frame).toBe('sos'); // SOS 优先于 playing
    expect(vmSos.table.seats[0]!.frame).toBeUndefined();

    expect(seatFrameFor({ alive: true, dying: true, hp: 0 } as Pick<PlayerView, 'alive' | 'dying' | 'hp'>)).toBe('sos');
    expect(seatFrameFor({ alive: true, dying: true, hp: -1 } as Pick<PlayerView, 'alive' | 'dying' | 'hp'>)).toBe('sos');
    expect(seatFrameFor({ alive: true, dying: false, hp: 0 } as Pick<PlayerView, 'alive' | 'dying' | 'hp'>)).toBeUndefined();
    expect(seatFrameFor({ alive: true, dying: false, hp: -1 } as Pick<PlayerView, 'alive' | 'dying' | 'hp'>)).toBeUndefined();
    expect(seatFrameFor({ alive: false, dying: true, hp: 0 } as Pick<PlayerView, 'alive' | 'dying' | 'hp'>)).toBeUndefined();

    expect(seatTitle({ seat: 1, alive: true, distanceFromViewer: 2 }, 0, 3)).toBe('距离 2 · 你的攻击范围 3');
    expect(seatTitle({ seat: 0, alive: true, distanceFromViewer: 2 }, 0, 3)).toBe('');
    expect(seatTitle({ seat: 1, alive: false, distanceFromViewer: 2 }, 0, 3)).toBe('');
    expect(seatTitle({ seat: 1, alive: true }, 0, 3)).toBe('');
    expect(seatTitle({ seat: 1, alive: true, distanceFromViewer: 2 }, 0, undefined)).toBe('');

    // 5 人序号：从自己下家起顺时针一、二、三、四（自己不在内）
    const base = viewerStateFromEventFixture();
    const players = arr(base.players);
    const p1 = obj(players[1]);
    const five = { ...base, players: [players[0], players[1], { ...p1, seat: 2, name: '电脑2' }, { ...p1, seat: 3, name: '电脑3' }, { ...p1, seat: 4, name: '电脑4' }] } as unknown as ViewerState;
    expect([...ordinalsFrom(five, 0).entries()]).toEqual([[1, '一'], [2, '二'], [3, '三'], [4, '四']]);
    expect([...ordinalsFrom(five, 2).entries()]).toEqual([[3, '一'], [4, '二'], [0, '三'], [1, '四']]);
    expect(handHeaderText([{ card: vm.table.hand[0]!.card, selectable: false, selected: false }])).toBe('手牌 1');
    expect(handHeaderText([])).toBe('手牌 0');
  });

  it('技能按钮：静态目录 + PlayerView + 候选 viewAs；active label 用服务端；invoke/pressed/长坂/丈八入口/判定横置', () => {
    const play = activePromptFrom('prompt-play');
    const playPrompt = play.prompt;
    if (playPrompt.kind !== 'play') throw new Error('fixture');
    const candidates = playPrompt.candidates;
    // 关羽：wusheng 有 viewAs 候选可用；服务端 activeSkills label 优先
    const guan = { generalId: 'guanyu', isLord: false, equips: [] } as Pick<PlayerView, 'generalId' | 'isLord' | 'equips'>;
    const buttons = buildSkillButtons(guan, playPrompt, candidates);
    expect(buttons.map((button) => [button.skill, button.action, button.enabled])).toEqual([
      ['wusheng', 'viewAs', true],
      ['zhiheng', 'active', true],
    ]);
    expect(buttons[0]).toMatchObject({ label: '武圣', pressed: false });
    expect(buttons[0]!.reason).toContain('进入【武圣】模式');
    expect(buttons[1]).toMatchObject({ label: '制衡' });
    expect('pressed' in buttons[1]!).toBe(false);
    expect(buttons[1]!.reason).toBe('点击或按 Q 发动【制衡】');
    const pressed = buildSkillButtons(guan, playPrompt, candidates, 'wusheng');
    expect(pressed[0]).toMatchObject({ pressed: true });
    expect(pressed[0]!.reason).toContain('模式进行中');
    // 服务端 activeSkills label 直接采用（即使与目录名不同）
    const customLabel = activePromptFrom('prompt-play', (prompt) => {
      obj(arr(obj(prompt).activeSkills)[0]).label = '服务器制衡';
    });
    const customButtons = buildSkillButtons(guan, customLabel.prompt, candidates);
    expect(customButtons.find((button) => button.skill === 'zhiheng')?.label).toBe('服务器制衡');
    // 孙权：拥有 zhiheng；主公身份才追加 jiuyuan；非主公不追加
    const sunNoLord = buildSkillButtons({ generalId: 'sunquan', isLord: false, equips: [] }, playPrompt, candidates);
    expect(sunNoLord.map((button) => button.skill)).toEqual(['zhiheng']);
    expect(sunNoLord[0]).toMatchObject({ action: 'active', enabled: true });
    const sunLord = buildSkillButtons({ generalId: 'sunquan', isLord: true, equips: [] }, playPrompt, candidates);
    expect(sunLord.map((button) => button.skill)).toEqual(['zhiheng', 'jiuyuan']);
    expect(sunLord[1]).toMatchObject({ action: 'disabled', enabled: false });
    // 赵云龙胆：无候选时置灰且特别说明；被动技说明
    const zhao = buildSkillButtons({ generalId: 'zhaoyun', isLord: false, equips: [] }, playPrompt, candidates);
    expect(zhao[0]).toMatchObject({ skill: 'longdan', action: 'disabled', enabled: false });
    expect(zhao[0]!.reason).toContain('当前没有可转化的牌');
    const cao = buildSkillButtons({ generalId: 'caocao', isLord: false, equips: [] }, activePromptFrom('prompt-choose-player').prompt, []);
    expect(cao.every((button) => button.action === 'disabled' && button.reason.includes('当前不可发动'))).toBe(true);
    // invoke-skill：当前询问的技能可点确认
    const invoke = activePromptFrom('prompt-invoke-skill', (prompt) => { obj(prompt).skill = 'guanxing'; });
    const zhuge = buildSkillButtons({ generalId: 'zhugeliang', isLord: false, equips: [] }, invoke.prompt, []);
    expect(zhuge.map((button) => [button.skill, button.action, button.enabled])).toEqual([
      ['kongcheng', 'disabled', false],
      ['guanxing', 'invoke', true],
    ]);
    expect(zhuge[1]!.reason).toBe('点击或按 Q 确认发动【观星】');
    // 未知/空白武将 → 无按钮
    expect(buildSkillButtons({ generalId: null, isLord: false, equips: [] }, playPrompt, candidates)).toEqual([]);
    expect(buildSkillButtons({ generalId: 'nobody', isLord: true, equips: [] }, playPrompt, candidates)).toEqual([]);
    // activeSkills 里若出现武将目录外的 key 也追加显示（服务端权威询问）
    const extraActive = activePromptFrom('prompt-play', (prompt) => {
      arr(obj(prompt).activeSkills).push({ skill: 'jiuyuan', label: '救援' });
    });
    const extra = buildSkillButtons({ generalId: 'caocao', isLord: false, equips: [] }, extraActive.prompt, candidates);
    expect(extra.find((button) => button.skill === 'jiuyuan')).toMatchObject({ action: 'active', enabled: true, label: '救援' });

    // 丈八蛇矛入口：仅装备 weapon=Spear 且当前 play/use-card 候选有 viewAs.skill=Spear
    const spearPlayer = {
      generalId: 'guanyu',
      isLord: false,
      equips: [{ slot: 'weapon', card: { id: 99, objectName: 'Spear', suit: 'spade', number: 12, type: 'equip' } }],
    } as Pick<PlayerView, 'generalId' | 'isLord' | 'equips'>;
    const crossbowPlayer = {
      generalId: 'guanyu',
      isLord: false,
      equips: [{ slot: 'weapon', card: { id: 21, objectName: 'Crossbow', suit: 'club', number: 1, type: 'equip' } }],
    } as Pick<PlayerView, 'generalId' | 'isLord' | 'equips'>;
    expect(equippedActiveWeapon(spearPlayer)?.objectName).toBe('Spear');
    expect(equippedActiveWeapon(crossbowPlayer)).toBeUndefined();
    expect(equippedActiveWeapon({ equips: [{ slot: 'armor', card: { id: 99, objectName: 'Spear', suit: 'spade', number: 12, type: 'equip' } }] })).toBeUndefined();
    expect(spearCandidates(candidates).map((candidate) => candidate.optionId)).toEqual(['c2']);
    expect(canArmWeapon(spearPlayer, playPrompt, candidates)).toBe(true);
    expect(canArmWeapon(crossbowPlayer, playPrompt, candidates)).toBe(false);
    expect(canArmWeapon(spearPlayer, activePromptFrom('prompt-respond-card').prompt, candidates)).toBe(false);
    const noSpearCandidates = candidates.filter((candidate) => candidate.viewAs?.skill !== 'Spear');
    expect(canArmWeapon(spearPlayer, playPrompt, noSpearCandidates)).toBe(false);
    expect(canArmWeapon(spearPlayer, undefined, candidates)).toBe(false);
    expect(judgeTapAttrs()).toEqual({ className: 'judge-tapped', orientation: 'tapped-90' });
  });
});

describe('web client view-model · 出牌/目标/ViewAs/Spear 交互态', () => {
  const playTargetVariant = (prompt: F2) => {
    const c1 = arr(prompt.candidates)[1]!;
    c1.card = { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' };
    c1.requiresTargets = true;
    c1.minTargets = 1;
  };

  it('普通出牌：手牌可选/已选、目标 queryTargets 前缀状态、确认/取消/submitting 锁；无询问清空', () => {
    const parsedPlay = withPrompt('prompt-play', playTargetVariant);
    let state = parsedPlay.state;
    const active = parsedPlay.active;
    const { controller, sent } = controllerFor(active);
    let vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, true, false],
      [2, false, false],
    ]);
    expect(vm.table.seats.map((seat) => seat.selectable)).toEqual([false, false]);
    // phase49 M3 §3.3.1：普通 play 用一行直选轻提示替代长 askText；计时仍来自同一 display。
    expect(vm.table.banner).toEqual({
      text: '出牌阶段 · 请选一张牌或发动技能',
      tone: 'act',
      variant: 'direct',
      countdownMs: 30000,
      countdownLabel: '剩余 30 秒',
    });
    expect(vm.pick).toBeUndefined();
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    expect(vm.table.skillButtons.find((button) => button.skill === 'zhiheng')).toMatchObject({ action: 'active', enabled: true });
    controller.clickCard(1);
    expect(sent).toHaveLength(1);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, true, true],
      [2, false, false],
    ]);
    expect(vm.table.banner?.text).toBe('杀 · 请点选一名其他角色');
    expect(vm.table.banner?.variant).toBe('direct');
    expect(vm.table.seats.map((seat) => seat.selectable)).toEqual([false, false]);
    expect(vm.table.confirmEnabled).toBe(false);
    controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c1', legalSeats: [1] });
    vm = view(state, controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.player.seat, seat.selectable, seat.targeted])).toEqual([
      [0, false, false],
      [1, true, false],
    ]);
    expect(vm.table.confirmEnabled).toBe(false);
    controller.clickSeat(1);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.selectable, seat.targeted])).toEqual([[false, false], [true, true]]);
    expect(vm.table.confirmEnabled).toBe(false);
    controller.handleTargets({ queryId: 'q2', requestId: 'p1', optionId: 'c1', legalSeats: [] });
    vm = view(state, controller.getState(), 0);
    expect(vm.table.confirmEnabled).toBe(true);
    expect(vm.table.submitting).toBe(false);
    // 目标已足可确认：轻提示改为提醒显式确认/右键，不自动提交（仍只有先前的 queryTargets 帧）
    expect(vm.table.banner?.text).toBe('杀 · 已选 1 个目标，点确认或右键已选牌');
    expect(sent.filter((m) => m.t === 'answer')).toHaveLength(0);
    controller.confirm();
    vm = view(state, controller.getState(), 0);
    expect(vm.table.submitting).toBe(true);
    expect(vm.submitting).toBe(true);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[false, true], [false, false]]);
    expect(vm.table.seats[1]).toMatchObject({ selectable: false, targeted: true });
    expect(vm.table.skillButtons.find((button) => button.skill === 'zhiheng')).toMatchObject({ enabled: false, reason: '操作已提交，等待服务端回复' });
    expect(vm.table.banner?.text).toBe('杀 · 已提交，等待服务端处理');
    controller.syncPrompt(undefined);
    state = deliver(state, parseServerVariant('promptClosed', (raw) => {
      raw.seq = 4;
      raw.requestId = 'p1';
      raw.reason = 'answered';
    }).value);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.banner).toBeUndefined();
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[false, false], [false, false]]);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.skillButtons.map((button) => button.skill)).toEqual(['jianxiong', 'hujia']);
  });

  it('ViewAs 原位手牌：意图未选无可选源/无按钮按下，选意图后高亮、选中、匹配查询、唯一目标预选、横幅/意图按钮由同一状态派生', () => {
    const variant = (prompt: F2) => {
      const card = { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' };
      for (const candidate of arr(prompt.candidates)) {
        const c = candidate;
        const cardView = obj(c.card);
        cardView.subcards = [1];
        cardView.subcardViews = [card];
        c.viewAs = { ...obj(c.viewAs), sourceCardIds: [1] };
      }
    };
    const { state, active } = withPrompt('prompt-use-card', variant);
    const { controller } = controllerFor(active);
    const prompt = active.prompt;
    if (prompt.kind !== 'use-card') throw new Error('fixture');
    const plans = deriveViewAsPlans(prompt.candidates);
    controller.clickSkill('lianhuan');
    let vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, false, false],
      [2, false, false],
    ]);
    expect(vm.table.equipStates).toEqual({});
    expect(vm.table.viewAsIntents).toEqual([
      { intent: 'use', label: '使用【铁索连环】', pressed: false },
      { intent: 'recast', label: '重铸【铁索连环】（弃置并摸一张牌）', pressed: false },
    ]);
    expect(vm.table.viewAsIntents).toEqual(viewAsIntentOptions(plans, { skill: 'lianhuan', pickedIds: [] }).map((o) => ({ intent: o.intent, label: o.label, pressed: o.pressed })));
    expect(vm.table.weaponMode).toBe(false);
    expect(vm.table.weaponCanArm).toBe(false);
    expect(vm.table.banner).toEqual({
      text: viewAsBannerText(plans, { skill: 'lianhuan', pickedIds: [] }, { selectedTargets: 0, confirmable: false }),
      tone: 'act',
      countdownLabel: '不限时',
    });
    expect('countdownMs' in (vm.table.banner ?? {})).toBe(false);
    expect(vm.timer).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    // 选「使用」→ 源牌 1 高亮；use 按钮按下
    controller.setViewAsIntent('use');
    vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, true, false],
      [2, false, false],
    ]);
    expect(vm.table.viewAsIntents.map((button) => button.pressed)).toEqual([true, false]);
    // 选中 1 → 匹配 c1（需目标）→ 查询 pending；手牌保持已选可取消；横幅预览非可确认
    controller.clickCard(1);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, true, true],
      [2, false, false],
    ]);
    const draft1 = controller.getState();
    expect(vm.table.banner?.text).toBe(viewAsBannerText(plans, draft1.play.viewAs!, { selectedTargets: 0, confirmable: false }));
    expect(vm.table.confirmEnabled).toBe(false);
    // 合法下一目标唯一 → 预选 seat1 并再查其前缀
    controller.handleTargets({ queryId: 'q1', requestId: 'p2', optionId: 'c1', legalSeats: [1] });
    vm = view(state, controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.selectable, seat.targeted])).toEqual([[false, false], [true, true]]);
    expect(vm.table.confirmEnabled).toBe(false);
    const draft2 = controller.getState();
    expect(draft2.play.targets).toEqual([1]);
    expect(vm.table.banner?.text).toBe(viewAsBannerText(plans, draft2.play.viewAs!, { selectedTargets: 1, confirmable: false }));
    controller.handleTargets({ queryId: 'q2', requestId: 'p2', optionId: 'c1', legalSeats: [] });
    vm = view(state, controller.getState(), 0);
    expect(vm.table.confirmEnabled).toBe(true);
    const draft3 = controller.getState();
    expect(vm.table.banner?.text).toBe(viewAsBannerText(plans, draft3.play.viewAs!, { selectedTargets: 1, confirmable: true }));
    expect(vm.table.banner?.text).toContain('可右键确认或点击确定');
  });

  it('Spear 武器模式：装备 Spear 且候选有 Spear 才可 armed；进入后 weaponMode=true、退出恢复；viewAsIntents 唯一意图不显示', () => {
    let state = sessionWithViewer((raw) => {
      const self = obj(arr(obj(obj(raw.event).state).players)[0]);
      arr(self.equips)[0] = {
        slot: 'weapon',
        card: { id: 99, objectName: 'Spear', suit: 'spade', number: 12, type: 'equip' },
      };
    });
    const msg = promptMessage('prompt-play', 3);
    state = deliver(state, msg);
    const active: ActivePrompt = { requestId: msg.requestId, prompt: msg.prompt, timer: msg.timer };
    const { controller } = controllerFor(active);
    let vm = view(state, controller.getState(), 0);
    expect(vm.table.weaponCanArm).toBe(true);
    expect(vm.table.weaponMode).toBe(false);
    expect(vm.table.viewAsIntents).toEqual([]);
    controller.clickEquip(99, 'Spear');
    vm = view(state, controller.getState(), 0);
    expect(vm.table.weaponMode).toBe(true);
    expect(vm.table.weaponCanArm).toBe(true);
    expect(vm.table.viewAsIntents).toEqual([]);
    expect(vm.table.hand.every((entry) => !entry.selectable && !entry.selected)).toBe(true);
    expect(vm.table.equipStates).toEqual({}); // 装备的 Spear 不在本次消耗源 [13,14] 内
    const prompt = active.prompt;
    if (prompt.kind !== 'play') throw new Error('fixture');
    const plans = deriveViewAsPlans(prompt.candidates);
    const draft0 = controller.getState();
    expect(vm.table.banner?.text).toBe(viewAsBannerText(plans, draft0.play.viewAs!, { selectedTargets: 0, confirmable: false }));
    expect(vm.table.banner?.text).toContain('再次点击丈八蛇矛退出');
    controller.clickCard(13);
    controller.clickCard(14);
    vm = view(state, controller.getState(), 0);
    const draft = controller.getState();
    expect(draft.play.optionId).toBe('c2');
    expect(vm.table.banner?.text).toBe(viewAsBannerText(plans, draft.play.viewAs!, { selectedTargets: 0, confirmable: false }));
    controller.clickEquip(99, 'Spear');
    vm = view(state, controller.getState(), 0);
    expect(vm.table.weaponMode).toBe(false);
    expect(vm.table.banner?.text).not.toContain('丈八蛇矛');
  });
});

describe('web client view-model · 选牌/弃牌/响应/选人/面板/观星', () => {
  it('select-cards singleClick 即交锁定；多选顺序/上限/取消/确认与选中态', () => {
    const single = withPrompt('prompt-select-cards-single');
    const sc = controllerFor(single.active);
    let vm = view(single.state, sc.controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable])).toEqual([[1, true], [2, true]]);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    expect(vm.table.banner).toEqual({
      text: single.active.prompt.view.banner.text,
      tone: 'act',
      countdownMs: 30000,
      countdownLabel: '剩余 30 秒',
    });
    sc.controller.clickCard(1);
    vm = view(single.state, sc.controller.getState(), 0);
    expect(vm.table.submitting).toBe(true);
    expect(vm.table.hand.every((entry) => !entry.selectable)).toBe(true);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(sc.sent).toHaveLength(1);

    const multi = withPrompt('prompt-select-cards', (prompt) => {
      prompt.min = 1;
      prompt.max = 2;
      prompt.forced = false;
      obj(prompt.view).singleClick = false;
      obj(prompt.view).cancelAllowed = true;
    });
    const mc = controllerFor(multi.active);
    vm = view(multi.state, mc.controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[true, false], [true, false]]);
    expect(vm.table.cancelEnabled).toBe(true);
    mc.controller.clickCard(1);
    vm = view(multi.state, mc.controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[true, true], [true, false]]);
    expect(vm.table.confirmEnabled).toBe(true);
    mc.controller.clickCard(2);
    vm = view(multi.state, mc.controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[true, true], [true, true]]);
    expect(vm.table.confirmEnabled).toBe(true);
    mc.controller.clickCard(1); // 取消 c0：剩 c1；达上限状态解除
    vm = view(multi.state, mc.controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[true, false], [true, true]]);
    expect(vm.table.confirmEnabled).toBe(true);
    mc.controller.confirm();
    expect(mc.sent.filter((m) => m.t === 'answer')).toEqual([
      { v: 3, t: 'answer', requestId: 'p4', answer: { kind: 'cards', optionIds: ['c1'] } },
    ]);
    vm = view(multi.state, mc.controller.getState(), 0);
    expect(vm.table.submitting).toBe(true);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.hand.map((entry) => [entry.selectable, entry.selected])).toEqual([[false, false], [false, true]]);
  });

  it('discard 装备槽原位三态：装备与手牌同层、选中/确认/顺序、submitting 锁；未涉及的槽不出现', () => {
    const variant = (prompt: F2) => {
      const opts = arr(prompt.options);
      obj(opts[1]).card = { id: 21, objectName: 'Crossbow', suit: 'club', number: 1, type: 'equip' };
      prompt.count = 2;
      obj(prompt.view).singleClick = false;
    };
    const { state, active } = withPrompt('prompt-discard', variant);
    const { controller, sent } = controllerFor(active);
    let vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, true, false],
      [2, false, false],
    ]);
    expect(vm.table.equipStates).toEqual({ weapon: { selectable: true, selected: false } });
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    controller.clickEquip(21, 'Crossbow');
    vm = view(state, controller.getState(), 0);
    expect(vm.table.equipStates).toEqual({ weapon: { selectable: true, selected: true } });
    expect(vm.table.hand[0]).toMatchObject({ selectable: true, selected: false });
    expect(vm.table.confirmEnabled).toBe(false);
    controller.clickCard(1);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.hand[0]).toMatchObject({ selectable: true, selected: true });
    expect(vm.table.equipStates).toEqual({ weapon: { selectable: true, selected: true } });
    expect(vm.table.confirmEnabled).toBe(true);
    expect(vm.table.cancelEnabled).toBe(true);
    controller.confirm();
    expect(sent.filter((m) => m.t === 'answer')).toEqual([
      { v: 3, t: 'answer', requestId: 'p5', answer: { kind: 'cards', optionIds: ['c1', 'c0'] } },
    ]);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.submitting).toBe(true);
    expect(vm.table.equipStates).toEqual({ weapon: { selectable: false, selected: true } });
    expect(vm.table.hand[0]).toMatchObject({ selectable: false, selected: true });
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);

    // 普通弃牌：allowCancel=false 但 view.cancelAllowed=true → cancelEnabled 仍为真（取消发协议 cancel）
    const plain = withPrompt('prompt-discard', (prompt) => {
      prompt.allowCancel = false;
      delete prompt.purpose;
      delete prompt.asCard;
      delete prompt.reason;
      prompt.count = 1;
      prompt.options = [arr(prompt.options)[0]];
    });
    const pv = view(plain.state, createInteractionState(), 0);
    expect(pv.table.cancelEnabled).toBe(true);
    expect(pv.table.hand.map((entry) => entry.selectable)).toEqual([true, false]);
  });

  it('respond-card：手牌只标候选、点牌仅选中不自动提交、确认/取消启用；120 秒提示条同源', () => {
    const { state, active } = withPrompt('prompt-respond-card');
    const { controller, sent } = controllerFor(active);
    let vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, false, false],
      [2, true, false],
    ]);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    expect(vm.timer).toEqual({
      mode: 'finite',
      countdownMs: 120000,
      countdownLabel: '剩余 120 秒',
      remainingMs: 120000,
      progress: 1,
      expired: false,
    });
    expect(vm.table.banner).toMatchObject({ text: active.prompt.view.banner.text, tone: 'act', countdownMs: 120000, countdownLabel: '剩余 120 秒' });
    controller.clickCard(2);
    expect(sent).toHaveLength(0);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.hand.map((entry) => [entry.card.id, entry.selectable, entry.selected])).toEqual([
      [1, false, false],
      [2, true, true],
    ]);
    expect(vm.table.confirmEnabled).toBe(true);
    controller.confirm();
    expect(sent.filter((m) => m.t === 'answer')).toEqual([
      { v: 3, t: 'answer', requestId: 'p3', answer: { kind: 'card', optionId: 'c0' } },
    ]);
  });

  it('choose-player / choose-players：候选座位可选、已选 targeted、达 max 未选置灰、submitting 禁用、取消策略', () => {
    const player = withPrompt('prompt-choose-player');
    const pc = controllerFor(player.active);
    let vm = view(player.state, pc.controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.player.seat, seat.selectable, seat.targeted])).toEqual([
      [0, true, false],
      [1, true, false],
    ]);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    expect(vm.table.banner).toMatchObject({ text: player.active.prompt.view.banner.text, countdownMs: 30000, countdownLabel: '剩余 30 秒' });
    pc.controller.clickSeat(1);
    vm = view(player.state, pc.controller.getState(), 0);
    expect(vm.table.submitting).toBe(true);
    expect(vm.table.seats.map((seat) => [seat.selectable, seat.targeted])).toEqual([[false, false], [false, false]]);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);

    // 4 座位 viewer 测 choose-players（p8 candidates 1,2,3 min1 max2）
    let state4 = sessionWithViewer((raw) => {
      const event = obj(raw.event);
      const players = arr(obj(event.state).players);
      const base = obj(players[1]);
      players.push({ ...base, seat: 2, name: '电脑2' });
      players.push({ ...base, seat: 3, name: '电脑3' });
    });
    const msg = promptMessage('prompt-choose-players', 3);
    state4 = deliver(state4, msg);
    const active: ActivePrompt = { requestId: msg.requestId, prompt: msg.prompt, timer: msg.timer };
    const mc = controllerFor(active);
    vm = view(state4, mc.controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.player.seat, seat.selectable, seat.targeted])).toEqual([
      [0, false, false],
      [1, true, false],
      [2, true, false],
      [3, true, false],
    ]);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    mc.controller.clickSeat(1);
    vm = view(state4, mc.controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.selectable, seat.targeted])).toEqual([[false, false], [true, true], [true, false], [true, false]]);
    expect(vm.table.confirmEnabled).toBe(true);
    mc.controller.clickSeat(3);
    vm = view(state4, mc.controller.getState(), 0);
    // 已达 max2：未选的 seat2 置灰；已选 1/3 保持可点以取消
    expect(vm.table.seats.map((seat) => [seat.selectable, seat.targeted])).toEqual([[false, false], [true, true], [false, false], [true, true]]);
    expect(vm.table.confirmEnabled).toBe(true);
    mc.controller.clickSeat(1);
    vm = view(state4, mc.controller.getState(), 0);
    expect(vm.table.seats.map((seat) => [seat.selectable, seat.targeted])).toEqual([[false, false], [true, false], [true, false], [true, true]]);
    expect(vm.table.confirmEnabled).toBe(true);
    // 取消：发 pass，上锁
    mc.controller.cancel();
    expect(mc.sent.at(-1)).toEqual({ v: 3, t: 'answer', requestId: 'p8', answer: { kind: 'pass' } });
    vm = view(state4, mc.controller.getState(), 0);
    expect(vm.table.submitting).toBe(true);
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
  });

  it('choice / general-selection / choose-card 面板 chooser 模型：服务端标签、静态武将目录 tooltip、暗牌哨兵与子标题', () => {
    const choice = withPrompt('prompt-choice');
    let vm = view(choice.state, createInteractionState(), 0);
    expect(vm.chooser).toEqual({
      title: '请选择',
      options: [
        { label: '令目标摸2张牌，然后弃置1张牌', value: 'dxt1' },
        { label: '令目标摸1张牌，然后弃置2张牌', value: 'd1tx' },
      ],
      timer: vm.timer,
    });
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.banner?.text).toBe(choice.active.prompt.view.banner.text);
    const cc = controllerFor(choice.active);
    cc.controller.choose('d1tx');
    vm = view(choice.state, cc.controller.getState(), 0);
    expect(vm.submitting).toBe(true);
    expect(vm.chooser?.options).toHaveLength(2);

    const general = withPrompt('prompt-choice', (prompt) => {
      prompt.skill = 'general-selection';
      prompt.choices = ['caocao', 'unknown'];
      prompt.hint = {};
      obj(prompt.view).panelTitle = '选择你的武将';
      obj(prompt.view).choiceLabels = [
        { value: 'caocao', label: '曹操' },
        { value: 'unknown', label: '未知武将' },
      ];
    });
    vm = view(general.state, createInteractionState(), 0);
    expect(vm.chooser?.title).toBe('选择你的武将');
    // phase49 M1：general-selection 走极简牌阵 + 本机草稿；初始不预选，确认禁用。
    expect(vm.chooser).toMatchObject({ presentation: 'general-lineup', confirmEnabled: false, locked: false });
    const [caocao, unknown] = vm.chooser!.options;
    expect(caocao).toMatchObject({
      label: '曹操',
      sub: '魏 · 4 体力',
      image: '/assets/image/general/caocao.jpg',
      value: 'caocao',
      selected: false,
    });
    expect(caocao!.info).toMatchObject({ kind: '武将 · 候选', title: '曹操', subtitle: '势力 魏 · 体力上限 4' });
    expect(caocao!.info?.sections.map((section) => section.heading)).toEqual(['奸雄', '护驾（主公技）']);
    expect(unknown).toEqual({ label: '未知武将', value: 'unknown', selected: false });
    expect(JSON.stringify(vm.chooser)).not.toContain('function');
    const gc = controllerFor(general.active);
    gc.controller.choose('caocao');
    expect(gc.sent, '选将草稿不发帧').toEqual([]);
    vm = view(general.state, gc.controller.getState(), 0);
    expect(vm.chooser).toMatchObject({ presentation: 'general-lineup', confirmEnabled: true, locked: false });
    expect(vm.chooser?.options.map((option) => option.selected)).toEqual([true, false]);
    expect(vm.table.confirmEnabled).toBe(true);
    gc.controller.confirm();
    expect(gc.sent).toEqual([{ v: 3, t: 'answer', requestId: general.active.requestId, answer: { kind: 'choice', value: 'caocao' } }]);
    vm = view(general.state, gc.controller.getState(), 0);
    expect(vm.chooser).toMatchObject({ confirmEnabled: false, locked: true });
    expect(vm.chooser?.options[0]?.selected).toBe(true);

    // phase49 M3：所有 choose-card 退出旧全屏 chooser，改由中央选牌纯模型 pick 输出。
    const guzheng = withPrompt('prompt-choose-card', (prompt) => {
      prompt.reason = 'guzheng';
      prompt.handCount = 2;
    });
    vm = view(guzheng.state, createInteractionState(), 0);
    expect(vm.chooser).toBeUndefined();
    expect(vm.pick).toMatchObject({
      presentation: 'central-pick', scene: 'card', reason: 'guzheng', title: '固政', confirmLabel: '确认返还',
      caption: '选你弃牌堆一张牌', confirmEnabled: false, submitting: false, hiddenHandCount: 2, phase: 'choosing',
    });
    const gzFace = (option: PickOptionView): [string, string, string] => {
      const face = option.face;
      if (face.kind === 'hidden-hand') return ['hidden-hand', face.key, face.backing];
      if (face.kind === 'card') return ['card', face.optionId, face.image];
      return ['taken', String(face.cardId), face.image];
    };
    expect(vm.pick!.options.map(gzFace)).toEqual([
      ['card', 'c0', '/assets/image/big-card/slash.png'],
      ['card', 'c1', '/assets/image/big-card/jink.png'],
      ['hidden-hand', 'hidden-hand:1', '/assets/image/system/card-back.png'],
      ['hidden-hand', 'hidden-hand:2', '/assets/image/system/card-back.png'],
    ]);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.confirmEnabled).toBe(false);
    // 草稿只改模型选中/确认态；未确认前不提交
    const gz = controllerFor(guzheng.active);
    gz.controller.pick('hidden-hand:2');
    vm = view(guzheng.state, gz.controller.getState(), 0);
    expect(vm.pick!.options.map((option) => option.selected)).toEqual([false, false, false, true]);
    expect(vm.pick!.confirmEnabled).toBe(true);
    expect(vm.table.confirmEnabled, '中央选牌期间底部旧确认钮不成为第二入口').toBe(false);
    expect(vm.table.hand.every((entry) => !entry.selectable)).toBe(true);
    expect(vm.table.skillButtons.every((button) => !button.enabled)).toBe(true);
    const qiaobian = withPrompt('prompt-choose-card', (prompt) => {
      prompt.reason = 'qiaobian';
      prompt.handCount = 0;
    });
    vm = view(qiaobian.state, createInteractionState(), 0);
    expect(vm.chooser).toBeUndefined();
    expect(vm.pick).toMatchObject({ scene: 'card', reason: 'qiaobian', title: '巧变', confirmLabel: '确认移走', caption: '选你区域里的一张牌', hiddenHandCount: 0 });
    expect(vm.pick!.options.map((option) => [option.face.kind === 'hidden-hand' ? option.face.ordinal : option.face.kind === 'taken' ? 0 : option.face.cardId, option.ariaLabel])).toEqual([
      [1, '【杀】♠7'], [2, '【闪】♥2'],
    ]);
  });

  it('观星模型：初始 top 原序/bottom 空、title/heading/计数/按钮状态/图片/无 more 可点、move/send 后重排、提交锁', () => {
    const { state, active } = withPrompt('prompt-guanxing');
    const { controller, sent } = controllerFor(active);
    let vm = view(state, controller.getState(), 0);
    const gx = vm.guanxing!;
    expect(gx.title).toBe('【观星】牌堆顶 3 张牌：置顶的牌按下列顺序依次摸到（第一张最先摸到），其余置底');
    expect(gx.confirmLabel).toBe('确定排序');
    expect(gx.cancelLabel).toBe('取消（原样全部置顶）');
    expect(gx.timer).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    expect(vm.table.banner).toEqual({ text: active.prompt.view.banner.text, tone: 'act', countdownLabel: '不限时' });
    expect(gx.top).toEqual({
      side: 'top',
      heading: '牌堆顶',
      count: 3,
      cards: [
        { optionId: 'c0', card: expect.objectContaining({ id: 1 }), label: '【杀】♠7', image: '/assets/image/card/slash.png', index: 0, canUp: false, canDown: true, transferLabel: '置底' },
        { optionId: 'c1', card: expect.objectContaining({ id: 2 }), label: '【闪】♥2', image: '/assets/image/card/jink.png', index: 1, canUp: true, canDown: true, transferLabel: '置底' },
        { optionId: 'c2', card: expect.objectContaining({ id: 3 }), label: '【桃】♥3', image: '/assets/image/card/peach.png', index: 2, canUp: true, canDown: false, transferLabel: '置底' },
      ],
    });
    expect(gx.bottom).toEqual({ side: 'bottom', heading: '牌堆底', count: 0, cards: [] });
    expect(vm.chooser).toBeUndefined();
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(true);
    expect(vm.table.banner?.countdownLabel).toBe('不限时');
    expect('countdownMs' in (vm.table.banner ?? {})).toBe(false);
    controller.gxMove('top', 0, 1);
    vm = view(state, controller.getState(), 0);
    expect(vm.guanxing!.top.cards.map((card) => [card.optionId, card.index, card.canUp, card.canDown])).toEqual([
      ['c1', 0, false, true],
      ['c0', 1, true, true],
      ['c2', 2, true, false],
    ]);
    controller.gxSend('top', 0); // c1 → bottom
    vm = view(state, controller.getState(), 0);
    expect(vm.guanxing!.top.cards.map((card) => card.optionId)).toEqual(['c0', 'c2']);
    expect(vm.guanxing!.bottom).toMatchObject({ count: 1 });
    expect(vm.guanxing!.bottom.cards.map((card) => [card.optionId, card.label, card.image, card.index, card.canUp, card.canDown, card.transferLabel])).toEqual([
      ['c1', '【闪】♥2', '/assets/image/card/jink.png', 0, false, false, '置顶'],
    ]);
    controller.gxConfirm();
    expect(sent.filter((m) => m.t === 'answer')).toEqual([
      { v: 3, t: 'answer', requestId: 'p11', answer: { kind: 'guanxing', top: ['c0', 'c2'], bottom: ['c1'] } },
    ]);
    vm = view(state, controller.getState(), 0);
    expect(vm.submitting).toBe(true);
  });

  it('五谷公共区模型：只由 v2 事件/乐观 UI 层叠加；已选标人、乐观灰化、INVALID_ANSWER 回滚、timeout 不伪作已选、finished 清场', () => {
    const viewer = viewerStateFromEventFixture();
    let state = sessionWithViewer();
    const reveal = parseServerVariant('event-state-grace-distribution', (raw) => {
      raw.seq = 3;
      raw.event = {
        kind: 'cards-revealed',
        cards: (l(viewer.hand) as Record<string, unknown>[]).map((card) => ({ ...card })),
        reason: 'amazing_grace',
        state: viewer,
      };
    }).value;
    state = deliver(state, reveal);
    const picked = parseServerVariant('event-state-grace-distribution', (raw) => {
      raw.seq = 4;
      raw.event = {
        kind: 'grace-picked',
        seat: 1,
        card: { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' },
        state: viewer,
      };
    }).value;
    state = deliver(state, picked);
    // 加一条批次内 log 到 store.logs（展示模型不直接读日志，但保留）
    const promptRaw = parseServerVariant('prompt-choose-card', (raw) => { raw.seq = 5; });
    if (promptRaw.value.t !== 'prompt') throw new Error('prompt');
    const promptMsg = promptRaw.value;
    state = deliver(state, promptMsg);
    const active: ActivePrompt = { requestId: promptMsg.requestId, prompt: promptMsg.prompt, timer: promptMsg.timer };
    const { controller, sent } = controllerFor(active);
    let vm = view(state, controller.getState(), 0);
    expect(vm.table.grace).toEqual({
      cards: [
        {
          card: expect.objectContaining({ id: 1 }),
          takenBy: { seat: 1, name: '电脑1' },
          selectable: false,
          optionId: 'c0',
        },
        {
          card: expect.objectContaining({ id: 2 }),
          selectable: true,
          optionId: 'c1',
        },
      ],
    });
    expect(vm.chooser).toBeUndefined(); // 五谷不走全屏面板
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.banner).toMatchObject({ text: '请在五谷区选择一张亮出的牌', countdownMs: 30000, countdownLabel: '剩余 30 秒' });
    // phase49 M3：中央五谷模型（亮出两张，第一张已被电脑1选走）
    expect(vm.pick).toMatchObject({ scene: 'grace', reason: 'amazing_grace', title: '五谷丰登', confirmLabel: '确认获得', phase: 'choosing', confirmEnabled: false, hiddenHandCount: 0 });
    expect(vm.pick!.caption).toBe('2 张明牌，选一张获得');
    expect(vm.pick!.timerLabel).toBe('剩余 30 秒');
    expect(vm.pick!.timerMode).toBe('finite');
    expect(vm.pick!.options[0]).toMatchObject({ selected: false, disabled: true, selectable: false, face: { kind: 'taken', cardId: 1, takenByName: '电脑1' } });
    expect(vm.pick!.options[1]).toMatchObject({ selected: false, disabled: false, selectable: true, face: { kind: 'card', cardId: 2, objectName: 'jink', optionId: 'c1', image: '/assets/image/big-card/jink.png' } });
    // 已选牌 pick 被拒；点未选的 c1 只改本机草稿（零帧、不提前标人/不提交）
    controller.pick('c0', state.game.grace!, 0);
    expect(sent).toHaveLength(0);
    expect(controller.getState().pick).toEqual({ kind: 'grace' });
    controller.pick('c1', state.game.grace!, 0);
    expect(sent, '确认前不得发帧').toHaveLength(0);
    expect(controller.getState().graceOptimistic).toBeUndefined();
    expect(controller.getState().submitting).toBe(false);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.submitting).toBe(false);
    expect(vm.pick!.options.map((option) => option.selected)).toEqual([false, true]);
    expect(vm.pick!.confirmEnabled).toBe(true);
    expect(vm.table.grace!.cards[1]!.takenBy, '草稿不写入权威 grace').toBeUndefined();
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.hand.every((entry) => !entry.selectable)).toBe(true);
    // 唯一确认：恰一帧 + 乐观灰化 + 提交锁
    controller.confirm(state.game.grace!, 0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } });
    expect(controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    vm = view(state, controller.getState(), 0);
    expect(vm.table.grace!.cards.map((card) => [card.card.id, card.takenBy, card.selectable, card.optionId])).toEqual([
      [1, { seat: 1, name: '电脑1' }, false, 'c0'],
      [2, { seat: 0, name: '你' }, false, 'c1'],
    ]);
    expect(vm.table.submitting).toBe(true);
    expect(vm.pick).toMatchObject({ phase: 'submitting', submitting: true, confirmEnabled: false });
    expect(vm.pick!.caption).toBe('已选，等待其他角色选择');
    expect(vm.pick!.options[1]).toMatchObject({ selected: false, disabled: true, face: { kind: 'taken', cardId: 2, takenByName: '你' } });
    expect(vm.pick!.options.every((option) => option.disabled)).toBe(true);
    // 旧 requestId 的乐观标记不叠加到当前询问
    const staleOpt = { ...controller.getState(), graceOptimistic: { requestId: 'old', optionId: 'c1', cardId: 2 }, submitting: false };
    const staleView = view(state, staleOpt, 0);
    expect(staleView.table.grace!.cards[1]!.takenBy).toBeUndefined();
    expect(staleView.table.grace!.cards[1]!.selectable).toBe(true);
    // INVALID_ANSWER 回滚乐观与锁（不伪作已选），保留草稿高亮可重试
    controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p10' });
    vm = view(state, controller.getState(), 0);
    expect(vm.table.submitting).toBe(false);
    expect(vm.table.grace!.cards.map((card) => [card.card.id, card.takenBy, card.selectable])).toEqual([
      [1, { seat: 1, name: '电脑1' }, false],
      [2, undefined, true],
    ]);
    expect(controller.getState().pick?.selected).toBe('c1');
    expect(vm.pick).toMatchObject({ phase: 'choosing', confirmEnabled: true });
    expect(vm.pick!.options[1]).toMatchObject({ selected: true, selectable: true });
    // timeout：再次提交后服务端 promptClosed → 清 prompt/草稿与乐观，五谷已选仍按权威保留，超时未选不伪作「你」
    controller.confirm(state.game.grace!, 0);
    expect(sent).toHaveLength(2);
    controller.syncPrompt(undefined);
    const closed = serverVariant('promptClosed', (raw) => {
      raw.seq = 6;
      raw.requestId = 'p10';
      raw.reason = 'timeout';
    });
    state = deliver(state, closed);
    vm = view(state, controller.getState(), 0);
    expect(vm.table.banner).toBeUndefined();
    expect(vm.table.submitting).toBe(false);
    expect(vm.table.grace!.cards.map((card) => [card.card.id, card.takenBy, card.selectable, card.optionId])).toEqual([
      [1, { seat: 1, name: '电脑1' }, false, undefined],
      [2, undefined, false, undefined],
    ]);
    expect(controller.getState().pick).toBeUndefined();
    // 亮牌仍在、人类询问已关闭（AI 选择中）：中央明牌进入可读等待态，无可确认、无计时
    expect(vm.pick).toMatchObject({ scene: 'grace', phase: 'waiting', confirmEnabled: false, timerMode: 'none' });
    expect('timerLabel' in vm.pick!).toBe(false);
    expect(vm.pick!.caption).toBe('亮出 2 张 · 等待其他角色选择');
    expect(vm.pick!.options.every((option) => option.disabled)).toBe(true);
    // grace-finished → 清场（table.grace 与 pick 都消失）
    const finished = parseServerVariant('event-state-grace-distribution', (raw) => {
      raw.seq = 7;
      raw.event = { kind: 'grace-finished', state: viewer };
    }).value;
    state = deliver(state, finished);
    vm = view(state, controller.getState(), 7);
    expect(vm.table.grace).toBeUndefined();
    expect(vm.pick).toBeUndefined();
  });
});

describe('web client view-model · 交互反馈透传（C1 缺口修正）', () => {
  it('InteractionState.notice 透传为 ViewModel.notice；无提示时不带该键，不进协议/不伪造 prompt', () => {
    const { state } = withPrompt('prompt-play');
    const clean = view(state, createInteractionState(), 0);
    expect(clean.notice).toBeUndefined();
    expect('notice' in clean).toBe(false);
    const draft: InteractionState = { ...createInteractionState(), notice: '操作未被接受，请重试' };
    const vm = view(state, draft, 0);
    expect(vm.notice).toBe('操作未被接受，请重试');
    expect(vm.table.banner?.text).toBe('出牌阶段 · 请选一张牌或发动技能');
    expect(JSON.stringify(vm)).toContain('操作未被接受，请重试');
  });
});

describe('web client view-model · 终局揭晓 / 断开 / 计时快照 / 静态目录 tooltip', () => {
  it('reveal：outcome 驱动标题/逐人身份+武将副标题+头像；保留最后 viewer；终局无 banner/chooser', () => {
    let state = sessionWithViewer();
    const over = parseServerVariant('gameOver', (raw) => {
      raw.seq = 3;
      raw.outcome = {
        winnerSeats: [0],
        revealedRoles: [
          { seat: 0, role: 'lord' },
          { seat: 1, role: 'rebel' },
        ],
        turn: 5,
      };
    }).value;
    state = deliver(state, over);
    const vm = view(state, createInteractionState(), 0);
    expect(vm.reveal).toEqual({
      title: '你 胜',
      lines: [
        { seat: 0, label: '你（主公）', sub: '曹操 · 4 体力', image: '/assets/image/general/caocao.jpg' },
        { seat: 1, label: '电脑1（反贼）', sub: '刘备 · 4 体力', image: '/assets/image/general/liubei.jpg' },
      ],
    });
    expect(vm.table.banner).toBeUndefined();
    expect(vm.chooser).toBeUndefined();
    expect(vm.guanxing).toBeUndefined();
    expect(vm.timer.mode).toBe('none');
    expect(vm.phase).toBe('finished');
    expect(vm.table.hand).toHaveLength(2); // 保留最后 ViewerState
    // 多胜者用「、」连接
    let multi = sessionWithViewer();
    multi = deliver(
      multi,
      parseServerVariant('gameOver', (raw) => {
        raw.seq = 3;
        raw.outcome = {
          winnerSeats: [0, 1],
          revealedRoles: [
            { seat: 0, role: 'lord' },
            { seat: 1, role: 'loyalist' },
          ],
        };
      }).value,
    );
    expect(view(multi, createInteractionState()).reveal?.title).toBe('你、电脑1 胜');
  });

  it('断开/协议错误：fault 文案与遮罩态；清 banner/confirm/cancel/timer；保留最后 viewer 手牌不可操作', () => {
    const { state } = sessionWithPrompt('prompt-play');
    const down = reduceClient(state, { type: 'local/disconnect', reason: 'socket closed' });
    let vm = view(down, createInteractionState(), 0);
    expect(vm.phase).toBe('disconnected');
    expect(vm.fault).toEqual({ phase: 'disconnected', reason: 'socket closed', text: '连接已断开，本局已结束，不会自动恢复' });
    expect(vm.table.banner).toBeUndefined();
    expect(vm.timer).toEqual({ mode: 'none', expired: false });
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.table.cancelEnabled).toBe(false);
    expect(vm.table.submitting).toBe(false);
    expect(vm.table.hand).toHaveLength(2);
    expect(vm.table.hand.every((entry) => !entry.selectable)).toBe(true);
    expect(vm.table.skillButtons.every((button) => !button.enabled || button.action === 'active')).toBe(true);
    const proto = reduceClient(sessionWithViewer(), { type: 'local/protocolError', reason: 'seq-gap: expected 2, got 4' });
    vm = view(proto, createInteractionState(), 0);
    expect(vm.phase).toBe('protocol-error');
    expect(vm.fault).toEqual({ phase: 'protocol-error', reason: 'seq-gap: expected 2, got 4', text: '协议错误：服务端帧顺序异常，本局已停止' });
    expect(vm.table.banner).toBeUndefined();
  });

  it('计时显示：有限档从 shownAt 起算、ceil、到 0 仍只显示 0；banner/gx 同源；无限时稳定「不限时」无进度条总时长', () => {
    let { state, active } = withPrompt('prompt-play');
    expect(active.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    state = reduceClient(state, { type: 'local/markPromptShown', requestId: 'p1', shownAt: 1000 });
    let vm = view(state, createInteractionState(), 11500);
    expect(vm.timer).toMatchObject({ mode: 'finite', countdownMs: 30000, countdownLabel: '剩余 20 秒', remainingMs: 19500, expired: false });
    expect(vm.timer.progress).toBeCloseTo(0.65, 10);
    expect(vm.table.banner).toMatchObject({ countdownMs: 30000, countdownLabel: '剩余 20 秒' });
    vm = view(state, createInteractionState(), 31000);
    expect(vm.timer).toMatchObject({ countdownMs: 30000, countdownLabel: '剩余 0 秒', remainingMs: 0, progress: 0, expired: true });
    expect(vm.table.banner).toMatchObject({ countdownMs: 30000, countdownLabel: '剩余 0 秒' });
    // 到 0 不改变任何交互状态/不提交
    expect(vm.table.confirmEnabled).toBe(false);
    expect(vm.submitting).toBe(false);
    // 60/120 秒
    state = reduceClient(state, { type: 'local/markPromptShown', requestId: 'p1', shownAt: 1000 });
    // 展示锚点更新为新值（新 prompt 才有新 timer；同 prompt 刷新显示）
    const vm120 = buildViewModel({ ...state, game: { ...state.game, activePrompt: { ...state.game.activePrompt!, timer: { mode: 'finite', timeoutMs: 120000 } } } }, createInteractionState(), 1000 + 60000);
    expect(vm120.timer).toMatchObject({ countdownMs: 120000, countdownLabel: '剩余 60 秒', expired: false });
    // 观星无限时：面板 timer 与底部 banner 同源
    const gx = withPrompt('prompt-guanxing');
    vm = view(gx.state, createInteractionState(), 9_999_999);
    expect(vm.timer).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    expect(vm.guanxing?.timer).toEqual(vm.timer);
    expect(vm.table.banner).toMatchObject({ countdownLabel: '不限时' });
    expect('countdownMs' in (vm.table.banner ?? {})).toBe(false);
    active = gx.active;
    expect(active.timer.mode).toBe('unlimited');
  });

  it('info 直查静态 JSON：武将/候选/装备/判定 tooltip 模型纯字符串；Spear 主动使用说明；未知安全', () => {
    expect(skillDescription('zhiheng')).toContain('弃置');
    const lord = generalTooltip({ generalId: 'caocao', name: '你', hp: 3, maxHp: 4, isLord: true });
    expect(lord).toMatchObject({ kind: '武将 · 主公', title: '曹操', subtitle: '势力 魏 · 体力 3 / 4' });
    expect(lord?.sections.map((section) => section.heading)).toEqual(['奸雄', '护驾']);
    expect(lord?.sections.every((section) => section.text.length > 0)).toBe(true);
    const plain = generalTooltip({ generalId: 'caocao', name: '你', hp: -2, maxHp: 4, isLord: false });
    expect(plain).toMatchObject({ kind: '武将', subtitle: '势力 魏 · 体力 0 / 4' });
    expect(plain?.sections.map((section) => section.heading)).toEqual(['奸雄']);
    expect(generalTooltip({ generalId: null, name: 'x', hp: 1, maxHp: 1, isLord: false })).toBeUndefined();
    expect(generalTooltip({ generalId: 'nobody', name: 'x', hp: 1, maxHp: 1, isLord: false })).toBeUndefined();
    const candidate = generalCandidateTooltip('caocao');
    expect(candidate).toMatchObject({ kind: '武将 · 候选', title: '曹操', subtitle: '势力 魏 · 体力上限 4' });
    expect(candidate?.sections.map((section) => section.heading)).toEqual(['奸雄', '护驾（主公技）']);
    expect(generalCandidateTooltip('nobody')).toBeUndefined();
    const spear = equipmentTooltip('Spear');
    expect(spear).toMatchObject({ kind: '装备牌', title: '丈八蛇矛' });
    expect(spear.subtitle).toContain('武器 · 攻击范围 3');
    expect(spear.sections.map((section) => section.heading)).toEqual(['牌面效果', '主动使用']);
    expect(spear.sections[1]!.text).toContain('点击你装备区的丈八蛇矛');
    const crossbow = equipmentTooltip('Crossbow');
    expect(crossbow).toMatchObject({ kind: '装备牌', title: '诸葛连弩', subtitle: '武器 · 攻击范围 1' });
    expect(crossbow.sections.map((section) => section.heading)).toEqual(['牌面效果']);
    const judge = judgmentTooltip('supply_shortage');
    expect(judge.kind).toBe('判定牌 · 延时锦囊');
    expect(judge.title.length).toBeGreaterThan(0);
    expect(judge.sections[0]?.heading).toBe('判定效果');
    expect(JSON.stringify({ lord, candidate, spear, crossbow, judge })).not.toContain('function');
  });
});

function serverVariant(name: string, mutate: (raw: F2) => void): ServerMessage {
  return parseServerVariant(name, mutate).value;
}

// 参考：确保 helper 依赖仍被使用
void parseServerFixture;
void startedMessage;
void buildGraceView;
void seatTitle;
