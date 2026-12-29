import { buildStandardDeck } from './deck';
import { selectGenerals } from './general';
import { assignRoles } from './identity';
import { Notify } from './presenter';
import type { Player } from './player';
import type { Room } from './room';

/**
 * 开一局：把前面那些零件按**正确顺序**串起来。
 *
 * 它只做编排——分身份、选将、发牌、开始这几件事各自的实现都在别处，且都已单测。
 * 这一层存在的理由是**顺序**：`assignRoles` 与 `selectGenerals` 都消费房间的随机源，
 * 顺序或时机一变，同一种子跑出来的整局就变了。
 *
 * **它不接收也不构造 `Agent`**：引擎层不依赖 AI 层，人机怎么配由调用方决定
 * （`src/web/main.ts` 或测试）。调用方负责先把玩家 `addPlayer` 进房间。
 */

/**
 * 起始手牌的张数。
 *
 * **本项目确认的口径**：参照仓库里那一行是**国战**构建的开局，数字相同但不能当身份局出处；
 * 而 wiki 上没有身份局规则页（检索过程记在 `docs/reference/wiki/modes/身份局规则-未找到.md`）。
 * 与「选将候选 5/4 张」同属本项目自定的口径，据实标注，不假借来源。
 */
export const START_HAND = 4;

/**
 * 开一局并跑到结束。
 *
 * 顺序：装配牌堆 → 分配身份 → 选择武将 → **发开局通知** → 发起手牌 → 开始。
 *
 * 两处顺序是硬约束：
 *
 * - **开局通知在发牌之前**。发牌本身会发出「有人摸牌」，通知若在其后，界面会先收到摸牌、
 *   再收到开局——开局那一帧按「手上还没牌」渲染，等于把起手牌丢了。
 * - **起手牌在开始之前**。「开始」是一个一直跑到分出胜负的循环，没有「之后」。
 */
export async function startSession(room: Room, players: readonly Player[]): Promise<void> {
  room.setDrawPile(buildStandardDeck(room));

  // 5–8 人：不传 `lordSeat`，主公固定在第一个玩家（既有身份局行为）。
  // 2 人（修订后 M0 的 1v1）：**先后手由房间随机源决定**——随机抽一人当主公，主公先手。
  // 消费随机数的时机固定在牌堆洗牌之后、选将之前，同种子可复现。
  const lordSeat =
    players.length === 2 ? room.rng.pick(players.map((player) => player.seat)) : undefined;
  assignRoles(room, players, lordSeat);
  assertLordGoesFirst(room);

  await selectGenerals(room, players);

  const first = room.startOrder()[0];
  if (!first) throw new Error('开局编排错了：一个玩家都没有');
  await room.notify(Notify.GameStart, {
    players: [...room.players],
    seed: room.seed,
    first,
    lordSeat: first.seat,
  });

  for (const player of players) await room.drawCards(player, START_HAND);

  await room.start();
}

/**
 * 首回合必须是主公——`Room.start()` 按 `room.startOrder()` 起跑（有主公时从主公起）。
 * 编排与起跑顺序不一致时首回合就不是主公，而没有任何测试会红，所以在这里断言。
 */
function assertLordGoesFirst(room: Room): void {
  const first = room.startOrder()[0];
  if (!first?.isLord) {
    throw new Error('开局编排错了：第一个回合必须是主公，但起跑顺序的第一位不是主公');
  }
}
