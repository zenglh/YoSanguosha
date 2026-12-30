import { describe, expect, it } from 'vitest';
import type { ServerMessage, ViewerState } from '../../src/protocol';
import { createMemoryHost } from './support/memory-client';
import { ProtocolBot } from './support/protocol-bot';

/**
 * phase48：选将前权威身份投影（v3 `identity` 帧）。
 * 只经真实 SessionHost/引擎/协议路径：started → identity（先于任何 prompt，dependsOnSeq 包含它）→ 选将 prompt；
 * identity 只含观察者可见角色（本人/主公/已阵亡），隐藏角色一律 null；不写日志、不占引擎回合。
 */

function identityState(frame: Record<string, unknown>): ViewerState {
  return frame.state as ViewerState;
}

describe('phase48 选将前 identity 投影帧（真实引擎 + SessionHost）', () => {
  it('5 人局人类非主公（debug.seat=2）：started 无角色 → identity seq2 只给本人与主公角色 → ack 覆盖 identity 才释放选将 prompt', async () => {
    const { connect } = createMemoryHost();
    const client = connect();
    client.hello();
    await client.waitForType('hello');
    client.send({ t: 'start', setup: { mode: 'identity5', timer: 'unlimited', seed: 7, debug: { seat: 2 } } });

    const started = await client.waitForType('started');
    expect(started.seq).toBe(1);
    expect(started.viewerSeat).toBe(2);
    // started 保持原形状：座位名单只有 seat/name/controller，不夹带角色
    for (const p of started.players as Record<string, unknown>[]) {
      expect(Object.keys(p).sort()).toEqual(['controller', 'name', 'seat']);
    }
    expect(JSON.stringify(started)).not.toContain('role');

    const identity = await client.waitForType('identity');
    expect(identity.seq).toBe(2);
    expect(identity.v).toBe(3);
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(0);
    expect(client.frames.filter((f) => f.t === 'log')).toHaveLength(0);

    const state = identityState(identity);
    expect(Object.keys(state).sort()).toEqual(['hand', 'players', 'turnSeat', 'viewerAttackRange'].sort());
    expect(state.turnSeat).toBeNull();
    expect(state.hand).toEqual([]);
    const bySeat = new Map(state.players.map((p) => [p.seat, p]));
    expect([...bySeat.keys()].sort()).toEqual([0, 1, 2, 3, 4]);
    // 主公公开（seat0 电脑主公）
    expect(bySeat.get(0)).toMatchObject({ seat: 0, name: '电脑0', controller: 'ai', role: 'lord', isLord: true, alive: true });
    // 本人真实身份可见（非主公）
    expect(bySeat.get(2)).toMatchObject({ seat: 2, name: '你', controller: 'human', isLord: false, alive: true });
    expect(['loyalist', 'rebel', 'renegade']).toContain(bySeat.get(2)!.role);
    // 其余存活对手一律隐藏：role null, isLord false
    for (const seat of [1, 3, 4]) {
      expect(bySeat.get(seat)).toMatchObject({ seat, role: null, isLord: false, alive: true });
      expect(bySeat.get(seat)!.controller).toBe('ai');
    }
    // 选将前武将/手牌尚未分配
    for (const p of state.players) {
      expect(p.generalId).toBeNull();
      expect(p.kingdom).toBeNull();
      expect(p.handCount).toBe(0);
    }
    // 其他存活座位有服务端派生距离；本人没有
    for (const p of state.players) {
      if (p.seat === 2) expect('distanceFromViewer' in p).toBe(false);
      else expect(typeof p.distanceFromViewer).toBe('number');
    }
    expect(typeof state.viewerAttackRange).toBe('number');

    // 只 ack started 不释放选将 prompt；ack 覆盖 identity 才释放 seq3
    client.ack(1);
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(0);
    client.ack(2);
    const prompt = await client.waitForType('prompt');
    expect(prompt).toMatchObject({ seq: 3, requestId: 'p1', timer: { mode: 'unlimited' } });
    expect(prompt.prompt).toMatchObject({ kind: 'choice', seat: 2, skill: 'general-selection' });
    expect(prompt.prompt).toMatchObject({ view: { panelTitle: '选择你的武将' } });
    client.disconnect();
  });

  it('1v1 seed=42 人类主公：identity 显示本人主公；电脑反贼隐藏 role=null；1v1 seed=0 电脑主公：本人反贼 + 电脑主公均真实可见', async () => {
    const { connect } = createMemoryHost();
    const lordHuman = connect();
    lordHuman.hello();
    await lordHuman.waitForType('hello');
    lordHuman.send({ t: 'start', setup: { mode: '1v1', timer: 'unlimited', seed: 42 } });
    await lordHuman.waitForType('started');
    const idA = identityState(await lordHuman.waitForType('identity'));
    expect(idA.players.map((p) => [p.seat, p.role, p.isLord])).toEqual([[0, 'lord', true], [1, null, false]]);
    expect(idA.players[1]).toMatchObject({ name: '电脑1', controller: 'ai', alive: true });
    lordHuman.disconnect();

    const aiLord = connect();
    aiLord.hello();
    await aiLord.waitForType('hello');
    aiLord.send({ t: 'start', setup: { mode: '1v1', timer: 'unlimited', seed: 0 } });
    await aiLord.waitForType('started');
    const idB = identityState(await aiLord.waitForType('identity'));
    expect(idB.players.map((p) => [p.seat, p.role, p.isLord])).toEqual([[0, 'rebel', false], [1, 'lord', true]]);
    aiLord.disconnect();
  });

  it('真实整局重开：每次 started 后都紧跟新的 identity（新 gameId/新种子），旧局标记空间与新局无共享（服务端无本地标记概念）', async () => {
    const { connect } = createMemoryHost();
    const client = connect();
    client.hello();
    await client.waitForType('hello');
    const bot1 = new ProtocolBot(client, {});
    const running1 = bot1.run();
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const r1 = await running1;
    expect(r1.outcome.revealedRoles).toHaveLength(2);
    const uniq = (msgs: readonly ServerMessage[]) => msgs.filter((m): m is Extract<ServerMessage, { t: 'identity' }> => m.t === 'identity');
    const started1 = bot1.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    expect(uniq(bot1.messages)).toHaveLength(1);
    expect(uniq(bot1.messages)[0]!.seq).toBe(Number(started1.seq) + 1);
    const oldMaxSeq = bot1.messages.reduce((max, m) => ('seq' in m ? Math.max(max, m.seq) : max), 0);
    const oldGameId = started1.gameId;

    const bot2 = new ProtocolBot(client, {});
    const running2 = bot2.run();
    client.send({ t: 'restart' });
    const r2 = await running2;
    expect(r2.outcome.revealedRoles).toHaveLength(2);
    const started2 = bot2.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    const identities2 = uniq(bot2.messages);
    expect(started2.gameId).not.toBe(oldGameId);
    expect(started2.seq).toBe(oldMaxSeq + 1);
    expect(identities2).toHaveLength(1);
    expect(identities2[0]!.seq).toBe(Number(started2.seq) + 1);
    // 新局 identity 仍是白名单投影：非主公视角下电脑主公公开，其余隐藏
    expect(identities2[0]!.state.players.every((p) => p.role === null || p.role === 'lord' || p.seat === started2.viewerSeat)).toBe(true);
    client.disconnect();
  });
});
