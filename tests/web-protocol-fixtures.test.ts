import { describe, expect, it } from 'vitest';
import { parseClientMessage, parseServerMessage, type PromptKind } from '../src/protocol';
import { InteractionController, createInteractionState } from '../src/web/client/interaction';
import { createClientState } from '../src/web/client/store';
import { buildViewModel } from '../src/web/client/view-model';
import {
  activePromptFrom,
  deliver,
  f,
  fixtureNames,
  parseClientFixture,
  rawFixture,
  sessionWithViewer,
} from './web-client-support';

const CLIENT_FIXTURES = [
  'ack',
  'answer-card',
  'answer-cards',
  'answer-choice',
  'answer-guanxing',
  'answer-hidden-hand',
  'answer-invoke',
  'answer-pass',
  'answer-seat',
  'answer-seats',
  'answer-skill',
  'answer-use',
  'cancel',
  'hello',
  'leave',
  'queryTargets',
  'restart',
  'resume',
  'start',
  'start-debug',
];

describe('web protocol fixtures v3 · 冻结形状消费（真实 parseServerMessage/parseClientMessage）', () => {
  it('54 个合法 fixture = 20 客户端 + 34 服务端？逐一由真实守卫分类，往返不丢字段；非法清单全部按 expected 拒绝', () => {
    const names = fixtureNames();
    const legal = names.filter((name) => name !== 'invalid-client' && name !== 'invalid-server');
    expect(legal).toHaveLength(54);
    const clientNames: string[] = [];
    const serverNames: string[] = [];
    for (const name of legal) {
      const raw = rawFixture(name);
      const asServer = parseServerMessage(raw);
      const asClient = parseClientMessage(raw);
      if (asServer.ok) {
        expect(asClient.ok).toBe(false);
        serverNames.push(name);
        expect(asServer.value).toEqual(raw);
        continue;
      }
      if (asClient.ok) {
        expect(asServer.ok).toBe(false);
        clientNames.push(name);
        expect(asClient.value).toEqual(raw);
        continue;
      }
      throw new Error(`fixture ${name} rejected by both parsers: server=${asServer.code} ${asServer.message}; client=${asClient.code} ${asClient.message}`);
    }
    expect(clientNames.sort()).toEqual([...CLIENT_FIXTURES].sort());
    // 服务端合法 fixture 34 个：hello-server/identity/started/event*/log/prompt*/promptClosed/gameOver/targets/error/bye
    expect(serverNames).toHaveLength(34);
    for (const expected of [
      'hello-server', 'identity', 'started', 'event', 'event-card-used-virtual', 'event-judge-finished', 'log', 'promptClosed',
      'gameOver', 'targets', 'error', 'bye',
      'prompt-choice', 'prompt-choose-card', 'prompt-choose-player', 'prompt-choose-players', 'prompt-discard',
      'prompt-guanxing', 'prompt-invoke-skill', 'prompt-invoke-unknown', 'prompt-play', 'prompt-respond-card',
      'prompt-select-cards', 'prompt-select-cards-single', 'prompt-use-card',
    ]) {
      expect(serverNames).toContain(expected);
    }
    // 非法服务端清单 102 条、客户端 36 条：逐条由对应守卫按 expected 错误码拒绝
    const invalidClient = rawFixture('invalid-client') as unknown as { name: string; expected: string; frame: unknown }[];
    const invalidServer = rawFixture('invalid-server') as unknown as { name: string; expected: string; frame: unknown }[];
    expect(invalidClient).toHaveLength(36);
    expect(invalidServer).toHaveLength(102);
    for (const entry of invalidClient) {
      const result = parseClientMessage(entry.frame);
      expect(result.ok, `invalid-client ${entry.name}`).toBe(false);
      if (!result.ok) expect(result.code, `invalid-client ${entry.name}`).toBe(entry.expected);
      // 反向解析器也不得宽松接受
      expect(parseServerMessage(entry.frame).ok, `invalid-client as server ${entry.name}`).toBe(false);
    }
    for (const entry of invalidServer) {
      const result = parseServerMessage(entry.frame);
      expect(result.ok, `invalid-server ${entry.name}`).toBe(false);
      if (!result.ok) expect(result.code, `invalid-server ${entry.name}`).toBe(entry.expected);
      expect(parseClientMessage(entry.frame).ok, `invalid-server as client ${entry.name}`).toBe(false);
    }
  });

  it('全部 11 类 prompt fixture 都能经 store→InteractionController→view-model 初始呈现（banner/chooser/guanxing/grace）', () => {
    const promptNames = fixtureNames().filter((name) => name.startsWith('prompt-'));
    expect(promptNames.length).toBeGreaterThanOrEqual(11);
    const kinds = new Set<PromptKind>();
    for (const name of promptNames) {
      const active = activePromptFrom(name);
      kinds.add(active.prompt.kind);
      expect(active.prompt.view.banner.text.length).toBeGreaterThan(0);
      expect(typeof active.prompt.view.cancelAllowed).toBe('boolean');
      expect(typeof active.prompt.view.singleClick).toBe('boolean');
      // 直接走 store（从真实 fixture 副本 seq=3）+ 控制器 + VM
      let state = sessionWithViewer();
      const raw = rawFixture(name);
      raw.seq = 3;
      const parsed = parseServerMessage(raw);
      if (!parsed.ok || parsed.value.t !== 'prompt') throw new Error(`prompt fixture ${name} rejected`);
      state = deliver(state, parsed.value);
      expect(state.game.activePrompt?.requestId).toBe(active.requestId);
      const controller = new InteractionController({ send: () => undefined });
      controller.syncPrompt({ requestId: parsed.value.requestId, prompt: parsed.value.prompt, timer: parsed.value.timer });
      const vm = buildViewModel(state, controller.getState(), 0);
      if (active.prompt.kind === 'play' && active.prompt.purpose === undefined) {
        // phase49 M3 §3.3.1：普通出牌用直选轻提示替代长 askText
        expect(vm.table.banner, name).toMatchObject({ variant: 'direct' });
        expect(vm.table.banner?.text, name).toBe(active.prompt.activeSkills.length > 0 ? '出牌阶段 · 请选一张牌或发动技能' : '出牌阶段 · 请选一张牌');
        expect(vm.table.decisionDock, name).toBeUndefined();
      } else if (active.prompt.kind === 'invoke-skill') {
        // phase52：两份真实 invoke-skill fixture 都是短是否问句 → 进入右下决策签；中央提示条不再重复显示。
        expect(vm.table.banner, name).toBeUndefined();
        expect(vm.table.decisionDock, name).toEqual({
          variant: 'short',
          requestId: parsed.value.requestId,
          skill: active.prompt.skill,
          lead: '是否发动技能',
          skillName: `【${active.prompt.skill === 'bazhen' ? '八阵' : active.prompt.skill}】`,
          text: active.prompt.view.banner.text,
          timerLabel: '剩余 30 秒',
          timerMode: 'finite',
          countdownMs: 30000,
        });
      } else {
        expect(vm.table.decisionDock, name).toBeUndefined();
        expect(vm.table.banner?.text, name).toBe(active.prompt.view.banner.text);
      }
      expect(vm.table.submitting).toBe(false);
      if (active.prompt.kind === 'choice') {
        expect(vm.chooser?.options.map((option) => option.value)).toEqual(active.prompt.choices);
        expect(vm.chooser?.options.map((option) => option.label)).toEqual(active.prompt.view.choiceLabels?.map((label) => label.label));
      } else if (active.prompt.kind === 'choose-card') {
        // phase49 M3：全部 choose-card 退出旧 chooser，改走中央选牌/五谷纯模型
        expect(vm.chooser).toBeUndefined();
        expect(vm.pick?.scene, name).toBe(active.prompt.reason === 'amazing_grace' ? 'grace' : 'card');
        expect(vm.pick?.options.length, name).toBe(active.prompt.options.length + (active.prompt.reason === 'amazing_grace' ? 0 : active.prompt.handCount));
      } else if (active.prompt.kind === 'guanxing') {
        expect(vm.guanxing?.top.count).toBe(active.prompt.cards.length);
        expect(controller.getState().guanxing).toEqual({ top: active.prompt.cards.map((card) => card.optionId), bottom: [] });
      } else {
        expect(vm.chooser).toBeUndefined();
      }
    }
    expect([...kinds].sort()).toEqual([
      'choice', 'choose-card', 'choose-player', 'choose-players', 'discard', 'guanxing',
      'invoke-skill', 'play', 'respond-card', 'select-cards', 'use-card',
    ]);
  });

  it('客户端合法 fixture 直接发送形状可经 parseClientMessage；store 初始状态与事件/提示帧形状对齐', () => {
    for (const name of CLIENT_FIXTURES) {
      const message = parseClientFixture(name);
      expect(message.v).toBe(3);
      expect(parseClientMessage(message).ok).toBe(true);
    }
    const start = parseClientFixture('start.json');
    expect(start).toEqual({ v: 3, t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const state = createClientState();
    expect(state.connection).toEqual({ epoch: 0, phase: 'idle' });
    expect(state.wire).toEqual({ lastQueuedSeq: 0, appliedSeq: 0, ackedSeq: 0 });
    expect(state.game.logs).toEqual([]);
    // 真实 prompt-play fixture 的 viewAs/skill 字段形状可直接被 plans 消费
    const play = activePromptFrom('prompt-play');
    expect(play.prompt.kind).toBe('play');
    if (play.prompt.kind === 'play') {
      expect(play.prompt.candidates.map((candidate) => candidate.viewAs?.skill)).toEqual(['wusheng', undefined, 'Spear']);
      expect(play.prompt.activeSkills).toEqual([{ skill: 'zhiheng', label: '制衡' }]);
    }
    expect(f(rawFixture('prompt-play')).requestId).toBe('p1');
    void createInteractionState;
  });
});
