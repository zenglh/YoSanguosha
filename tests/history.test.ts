import { describe, expect, it } from 'vitest';
import { Phase, Player } from '../src/engine';
import { Room } from '../src/engine/room';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

const makePlayer = () => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const player = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
  return { room, player };
};

describe('出牌历史', () => {
  it('记录一次、同键累加', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;

    player.addHistory('slash');
    expect(player.usedTimes('slash')).toBe(1);
    player.addHistory('slash');
    expect(player.usedTimes('slash')).toBe(2);

    for (let i = 0; i < 3; i++) player.addHistory('slash');
    expect(player.usedTimes('slash')).toBe(5);
  });

  it('重复使用同一个牌型只占一个键', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    player.addHistory('jink');
    player.addHistory('jink');
    expect([...player.history.keys()]).toEqual(['jink']);
    expect(player.usedTimes('jink')).toBe(2);
  });

  it('未记录过的牌型查询返回 0 与假', () => {
    const { player } = makePlayer();
    expect(player.usedTimes('peach')).toBe(0);
    expect(player.hasUsed('peach')).toBe(false);
  });

  it('清空全部', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    player.addHistory('slash');
    player.addHistory('jink');

    player.clearHistory();
    expect(player.usedTimes('slash')).toBe(0);
    expect(player.usedTimes('jink')).toBe(0);
    expect(player.history.size).toBe(0);
  });

  it('只清一个键', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    player.addHistory('slash');
    player.addHistory('jink');

    player.clearHistory('slash');
    expect(player.usedTimes('slash')).toBe(0);
    expect(player.usedTimes('jink')).toBe(1);
  });

  it('只在出牌阶段记录，别的阶段被忽略', () => {
    const { player } = makePlayer();

    for (const phase of [Phase.NotActive, Phase.Draw, Phase.Discard, Phase.Start]) {
      player.phase = phase;
      player.addHistory('slash');
    }
    expect(player.usedTimes('slash')).toBe(0);

    player.phase = Phase.Play;
    player.addHistory('slash');
    expect(player.usedTimes('slash')).toBe(1);
  });

  it('清空不受阶段限制', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    player.addHistory('slash');
    player.phase = Phase.NotActive;
    player.clearHistory();
    expect(player.usedTimes('slash')).toBe(0);
  });

  it('查询不改状态', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    player.addHistory('slash');
    const snapshot = [...player.history];
    player.usedTimes('slash');
    player.hasUsed('slash');
    player.slashCount();
    expect([...player.history]).toEqual(snapshot);
  });
});

describe('【杀】计数的聚合', () => {
  it('多个【杀】类键求和', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    // M1a 只有标准的 slash 是【杀】类；直接塞一个相变键模拟军争篇加入后的样子
    player.addHistory('slash');
    player.history.set('thunder_slash', 1);
    expect(player.slashCount()).toBe(2);
  });

  it('别的牌型不计入', () => {
    const { player } = makePlayer();
    player.phase = Phase.Play;
    player.addHistory('jink');
    player.addHistory('jink');
    player.addHistory('peach');
    expect(player.slashCount()).toBe(0);
  });
});
