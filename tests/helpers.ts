import { AiAgent } from '../src/ai/ai-agent';
import { Player, Room, buildStandardDeck } from '../src/engine';
import type { Presenter } from '../src/engine/presenter';

/**
 * 把通知压成不含对象引用的字符串，便于 find/filter 断言与两局之间的 diff。
 * payload 里有 Player，直接 JSON.stringify 会因为 player.room.players 成环而炸。
 */
export interface Recorder extends Presenter {
  log: string[];
}

export function recorder(): Recorder {
  const log: string[] = [];
  return {
    log,
    onNotify(type, payload) {
      const p = (payload ?? {}) as {
        player?: { name: string };
        phase?: string;
        cards?: unknown[];
        turn?: number;
      };
      log.push(
        [type, p.player?.name ?? '', p.phase ?? '', p.cards?.length ?? '', p.turn ?? ''].join('|'),
      );
    },
  };
}

export interface MakeRoomOptions {
  turnLimit?: number;
  /** 建每个玩家之后调一次——造「有身份 / 有武将」的局面用 */
  init?: (player: Player, index: number) => void;
}

/**
 * 牌堆取真牌表的前 `deckSize` 张（108 = 整副官方牌堆），按 seed 洗好。
 * 摸空/洗回这类测试传小值造短牌堆。
 */
export function makeRoom(
  seed: number,
  names: string[],
  deckSize: number,
  options: MakeRoomOptions = {},
): { room: Room; presenter: Recorder } {
  const presenter = recorder();
  const room = new Room({
    seed,
    presenter,
    ...(options.turnLimit === undefined ? {} : { turnLimit: options.turnLimit }),
  });
  names.forEach((name, seat) => {
    const player = room.addPlayer(new Player(seat, seat, name, 4, new AiAgent()));
    options.init?.(player, seat);
  });
  room.setDrawPile(buildStandardDeck(room, deckSize));
  return { room, presenter };
}
