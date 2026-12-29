import { getSubcards, isVirtualCard } from './card';
import { cardDefOf } from './card-def';
import type { CardDef } from './card-def';
import { moveCardsAtomic } from './card-moves';
import { Event } from './event';
import { isSlashKey } from './player';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import { CardUseReason, EquipSlot, MoveReason, Place } from './types';
import type { Card, CardUseStruct } from './types';

/**
 * 「用一张牌」的唯一入口，外加「此刻能出什么牌」的候选计算。
 *
 * 参照仓库的链条是
 * `Room::useCard → Card::onUse → GameRule 的 CardUsed 处理器 → Card::use → 逐目标 cardEffect`
 * （`room.cpp:3119` / `card.cpp:676` / `gamerule.cpp:393-461` / `card.cpp:753`）。本项目没有
 * 「牌对象带方法」这回事，链条压平成这里的顺序步骤（见 change 的 design.md D1）。
 */

/**
 * 一张能出的牌 + 它此刻的合法目标集合。
 * 字段名 `targets` 与 phase07 的询问应答 `{card, targets}` 对齐。
 */
export interface CardCandidate {
  readonly card: Card;
  readonly targets: Player[];
  /** 至少要点选几个目标才能确定（仅多目标牌给出；省略即 1）。见 `CardDef.minTargets` */
  readonly minTargets?: number;
}

/**
 * 把目标排成行动顺序：**从当前回合玩家起、按座位顺时针**。
 *
 * 照参照 `Room::sortByActionOrder`（`room.cpp:6062`）→ `ServerPlayer::CompareByActionOrder`
 * → `Room::getFront`（`:3513`），而 `getFront` 取的是 `getAllPlayers(true)`——那个函数会把
 * 列表**从 `current`（当前回合玩家）起轮转**（`room.cpp:196-215`），所以参照的顺序起点就是
 * 当前回合玩家。本项目没有 `current` 时就退化成座位序。
 *
 * 死亡角色照参照一并参与排序（`getFront` 传 `include_dead = true`）；要剔除由调用方自己过滤。
 */
export function sortByActionOrder(room: Room, targets: readonly Player[]): Player[] {
  const players = room.players;
  // 照参照：当前回合玩家查不到就整列不轮转（`room.cpp:200-202` 对 `index == -1` 同样早退）
  const index = room.currentPlayer ? players.indexOf(room.currentPlayer) : -1;
  const origin = index < 0 ? 0 : index;
  const rank = (player: Player): number => {
    const at = players.indexOf(player);
    // 不在座次表里的排到最后（不该出现，但别让它把整列顺序搅乱）
    return at < 0 ? players.length : (at - origin + players.length) % players.length;
  };
  return [...targets].sort((a, b) => rank(a) - rank(b));
}

/**
 * 目标重定向（流离）：把正在用牌的目标列表里的 `from` 就地换成 `to`。
 *
 * 安全约束：`from` 必须在 `use.to` 里；`to` 不能是 `from` 自己，也不能已是本次用牌的其他目标
 * （否则同一张牌会对同一角色结算两次）。替换保持原来的位置（结算顺序不变），只改这一份
 * 用牌上下文对象上的 `to` 数组，不碰其他字段。返回是否替换成功。
 *
 * 注意：重定向后的新目标**不再重跑** `targetFilter`/`isProhibited`（流离的合法目标是
 * 大乔攻击范围内的角色，不要求在原【杀】使用者的攻击范围内——Chibi LiuliCard 口径）。
 * 逐目标结算时仍走完整的 `cardEffect`（含新目标自己的防具/享乐/求闪等）。
 */
export function redirectTarget(use: CardUseStruct, from: Player, to: Player): boolean {
  const index = use.to.indexOf(from);
  if (index < 0) return false;
  if (to === from || use.to.includes(to)) return false;
  const next = [...use.to];
  next[index] = to;
  use.to = next;
  return true;
}

/**
 * 一次用牌的完整流程：
 * 使用前 → 牌移到桌面 → 使用 → 四个目标事件 → 逐目标生效 → 牌进弃牌堆 → 结束。
 *
 * 牌的三段位置（使用者区域 → 桌面 → 弃牌堆）全部走 `moveCardsAtomic`，因此每一段
 * 都能被 `BeforeCardsMove` / `CardsMoveOneTime` 的技能看见或改写。
 *
 * 合法性由**引擎**强制校验（本项目唯一一处有意偏离参照，见
 * `docs/decisions/20261012-目标合法性放引擎校验.md`）：非法输入是调用方的 bug，直接抛错。
 * 调用方传进来的 `CardUseStruct` **不被改写**——照 `card.cpp:677` 的 `CardUseStruct card_use = use`。
 */
export async function useCard(room: Room, input: CardUseStruct): Promise<void> {
  const def = cardDefOf(input.card.objectName);
  // 禁限早退，照 `room.cpp:3138-3140`。判据是**这张牌自己的处理方式**
  // （`CardDef.getHandlingMethod`），所以响应式的牌查的是响应禁限。
  //
  // 这里**只查禁限，不用 `CardDef.isAvailable`**：那个是「此刻能不能主动出」的宽判据
  // （参照里 `ExNihilo::isAvailable` 连 `isProhibited` 都并了进去），属于**候选生成**的口径。
  // 拿它当 `useCard` 的门槛，phase09 的牌型往里加血量/阶段判定后会拒掉合法使用。
  if (input.from.isCardLimited(input.card, def.getHandlingMethod())) {
    throw new Error(`${input.from.name} 不能使用 ${input.card.objectName}：被禁限`);
  }
  // 最少目标数校验放在 `onUse` 之前：像【借刀杀人】这类牌 `onUse` 会把两个目标收敛成一个，
  // 之后再看就晚了；直接调用 useCard 的脚本化 Agent 也不能只给一个目标让它空放。
  // 目标固定的牌不适用（它们的空目标集合由 `onUse` 自己填）。
  const minTargets = def.minTargets?.() ?? 0;
  if (minTargets > 1 && !def.targetFixed() && input.to.length < minTargets) {
    throw new Error(
      `${input.from.name} 用 ${input.card.objectName} 至少需要 ${minTargets} 个目标，实得 ${input.to.length}`,
    );
  }
  // 初始目标集合的整组校验也在 `onUse` 之前：重复目标对任何牌都不成立；超出牌型上限的目标
  // （如借刀 3 个）不能被 `onUse` 静默丢掉多余项。**只校验调用方实际给了目标的集合**：
  // 空集合仍按既有契约先跑 `onUse`（由牌型自己填目标，例如目标固定的牌与测试牌型），
  // 之后 `assertTargetsSelectable` 再校验最终目标；有下限的牌（借刀=2）上面已拦下空集合。
  if (input.to.length > 0) {
    if (new Set(input.to.map((target) => target.seat)).size !== input.to.length) {
      throw new Error(`${input.from.name} 用 ${input.card.objectName} 指定了重复目标`);
    }
    if (!def.targetsFeasible(input.to, input.from)) {
      throw new Error(
        `${input.from.name} 用 ${input.card.objectName} 的目标集合不成立：${input.to.length} 个目标`,
      );
    }
  }

  // 调用方**显式给了目标**的非固定目标牌：在牌型的「使用时」回调之前就把原始目标逐个完整校验一遍
  // （存活 / 禁止判据 / 牌型 targetFilter 的顺序累积）。否则像【借刀杀人】这种在 `onUse` 里把
  // `to` 从 [杀手, 靶子] 收敛成 [杀手] 的牌，第二目标（靶子）在收敛后再也不会被复核，越界或
  // 非法的靶子会被静默接受（P4A-N2）。不合法在这里直接抛错——尚未进 try，零副作用。
  if (input.to.length > 0 && !def.targetFixed()) {
    assertTargetsSelectable(room, def, { from: input.from, card: input.card, to: [...input.to] });
  }

  // 目标数组拷一份：下面牌型的「使用时」回调可能会往里填目标，不能改到调用方的数组
  const use: CardUseStruct = { ...input, to: [...input.to] };

  // 从「使用时」回调起就进 try：`onUse` 可能已经把一些牌从容器里取出来交给这次用牌
  // （五谷丰登的牌池就是），**此后任何一步抛错都要让牌型自己收尾**，否则那些牌既不在
  // 任何容器、位置记录也还写着原处——从牌局里静默消失。
  let finished = false;
  try {
    const ids = cardIdList(use.card);

    // 每张牌在「使用时」回调**之前**的位置快照：回调可以合法地把牌挪去别处
    // （延时锦囊放进判定区、装备安装进装备区），主流程据此判断哪些还该由它搬。
    const placeBeforeUse = new Map(
      ids.map((id) => [id, { owner: room.getCardOwner(id), place: room.getCardPlace(id) }] as const),
    );

    // 牌型的「使用时」回调。**必须在目标校验之前**：目标固定的牌（桃、无中生有、南蛮…）
    // 就是在这里把自己的目标填出来的（见 change 的 design D1——这是与参照相反的顺序，
    // 参照先校验再回调，且对目标固定的牌直接放行。
    // 有副作用的 onUse（仅延时锦囊会把牌移入判定区）之前先校验目标，避免抛错后牌留在判定区；
  // 其他牌（桃园/五谷/借刀等）保持 onUse 后再校验，由下方 try/finally 收尾已摆出的牌。
  const DELAYED_TRICK_KEYS = new Set(['indulgence', 'lightning', 'supply_shortage']);
  if (DELAYED_TRICK_KEYS.has(use.card.objectName)) {
    if (use.to.length > 0) {
      assertTargetsSelectable(room, def, { ...use, to: [...use.to] });
    } else if (def.targetFixed() && def.targetFilter([], use.from, use.from, use.card) && room.isProhibited(use.from, use.from, use.card)) {
      throw new Error(`${use.from.name} 被禁止对自己使用 ${use.card.objectName}`);
    }
  }
  await def.onUse(room, use);

    use.to = sortByActionOrder(room, use.to);
    assertTargetsSelectable(room, def, use);

    // 方天画戟：**最后一张手牌是【杀】**且指定了多个目标——锁定技没有触发体，在这里记日志。
    // 必须同时满足三个判据（与技能 `targetLimitExtra` 的判据一致）：武器是方天画戟、正在用的
    // 是【杀】类、手牌恰好只剩这一张。只看目标数会把五谷丰登/桃园结义的多个目标误记成方天生效。
    if (
      use.to.length >= 2 &&
      isSlashKey(use.card.objectName) &&
      use.from.equips.get(EquipSlot.Weapon)?.objectName === 'Halberd' &&
      use.from.hand.length === 1 &&
      use.from.hand[0]?.id === use.card.id
    ) {
      await room.notify(Notify.SkillUsed, {
        player: use.from,
        skill: 'Halberd',
        detail: { targets: [...use.to], card: use.card },
      });
    }

    // 次数写入历史。两道条件里的「在出牌阶段」由 `Player.addHistory` 自己过滤；
    // 另一道「本次计入历史」在参照里是调用方传的 `add_history` 标志（`room.cpp:3153`）。
    // 响应/被迫的用牌（借刀迫使、青龙偃月刀追刀走 reason ResponseUse/forcedBy；无懈等也是
    // ResponseUse）不是出牌阶段的主动使用，SHALL NOT 计入出牌阶段次数——否则普通将的
    // 本回合那一次会被追刀/响应占掉，张飞的 slashCount 也会虚增（phase25）。
    const countsTowardPlayHistory =
      use.reason !== CardUseReason.ResponseUse && use.reason !== CardUseReason.Response;
    if (countsTowardPlayHistory && room.correctSlashRecordExempt(use.from, use.card)) {
      // 诸葛连弩：本回合已出过【杀】仍记为豁免——锁定技生效在日志可见
      await room.notify(Notify.SkillUsed, {
        player: use.from,
        skill: 'Crossbow',
        detail: { used: use.from.slashCount() },
      });
    } else if (countsTowardPlayHistory) {
      use.from.addHistory(use.card.objectName);
    }

    await room.trigger(Event.PreCardUsed, use, use.from);

    // **只搬、只结算「位置与会话开始时相同的牌」**：牌型的「使用时」回调（或刚发的那道
    // 事件）可能已经把牌挪去了别处——延时锦囊就是把牌放进目标的判定区。照旧无条件搬到
    // 桌面会把它从判定区**拽回来**，而它在判定区才是归宿。
    //
    // 判据是**与「使用时」回调之前的快照相同**，不是「owner 还是使用者」：闪电这类
    // 「目标就是自己」的延时锦囊，牌放进的是**自己**的判定区，owner 仍然等于使用者——
    // 按 owner 判会把它当成还在手里（那正是实施时踩过的坑）。
    //
    // 这一份同时给下面的逐目标结算用：牌被挪走的，说明它不是「用完即结算」的牌
    // （延时锦囊的生效在判定阶段），不该在这里结算、也不该在这里问无懈。
    const stillMine = ids.filter((id) => {
      const before = placeBeforeUse.get(id);
      return (
        before !== undefined &&
        room.getCardOwner(id) === before.owner &&
        room.getCardPlace(id) === before.place
      );
    });

    if (stillMine.length) {
      await moveCardsAtomic(room, {
        cardIds: stillMine,
        toPlace: Place.Table,
        // 两处移动原因**各写一份**：共享同一个对象会让技能改一处时串到另一处
        // （照参照在两处各自新建，`card.cpp:715-720` / `:769-771`）
        reason: { reason: MoveReason.Use, playerId: use.from.name },
      });
    }

    // 通知界面「谁对谁用了什么牌」。**必须发在这里**（Event.CardUsed 触发与结算之前、无条件）：
    // 被抵消的牌与把牌放进判定区的延时锦囊**都走不到结算**，发在结算之后会让界面
    // 看到「有人的牌凭空少了一张」；先日志使用行，再触发集智等「使用时」技能（避免因果倒置）。
    await room.notify(Notify.CardUsed, {
      player: use.from,
      card: use.card,
      targets: [...use.to],
      ...(use.reason ? { reason: use.reason } : {}),
      ...(use.forcedBy ? { forcedBy: use.forcedBy } : {}),
      ...(use.extras?.collateralVictim ? { collateralVictim: use.extras.collateralVictim } : {}),
      ...(use.card.id < 0 ? { subcards: resolveSubcards(room, use.card) } : {}),
    });

    await room.trigger(Event.CardUsed, use, use.from);

    // 延时锦囊在 `onUse` 里已被放进判定区（不走桌面/结算）——补一条「置入判定区」。
    // 必须发在 `CardUsed` 之后：日志先写「使用了【乐不思蜀】」，再写它去了哪。
    const delayedTarget = room.players.find(
      (player) =>
        player.judgeZone.some((each) => each.id === use.card.id) &&
        room.getCardPlace(use.card.id) === Place.DelayedTrick,
    );
    if (delayedTarget) {
      await room.notify(Notify.DelayedTrickPlaced, {
        card: use.card,
        from: use.from,
        to: delayedTarget,
      });
    }
    // 五谷丰登的牌池在 `onUse` 里已从牌堆顶取出并亮出——全员公开，紧接着报出来
    if (use.extras?.pool?.length) {
      await room.notify(Notify.CardsRevealed, {
        cards: [...use.extras.pool],
        by: use.from,
        reason: 'amazing_grace',
      });
    }

    // ── 四个目标事件：粒度各不相同（design.md D2），照 `gamerule.cpp:397-448` ──
    await room.trigger(Event.TargetChoosing, use, use.from);

    // 逐目标确认。遍历的是**进入循环时的快照**，每轮之后重看 `use.to`：前面的技能可能
    // 把后面的目标摘掉了，摘掉的不再确认，摘空了直接停（照 `gamerule.cpp:412-421`）。
    for (const target of [...use.to]) {
      if (!use.to.includes(target)) continue;
      await room.trigger(Event.TargetConfirming, use, target);
      if (!use.to.length) break;
    }

    // 目标被改空这一支不单独处理：参照会在这里把牌以 `S_REASON_NATURAL_ENTER` 直送弃牌堆并
    // 跳过后续（`gamerule.cpp:424-433`），本项目照常走到底，反正落点相同（只差移动原因）。
    if (use.to.length) {
      await room.trigger(Event.TargetChosen, use, use.from);
      // 遍历在场**存活**全员各一次，不是逐目标——这一条最反直觉（`gamerule.cpp:445`）。
      // 顺序同样是参照 `getAllPlayers()` 的轮转序，只是这次滤掉了死亡角色。
      for (const player of sortByActionOrder(room, room.players.filter((p) => p.alive))) {
        await room.trigger(Event.TargetConfirmed, use, player);
      }
    }

    // 逐目标生效。走单目标结算入口——那里才有「可被抵消」的判定（phase06）。
    // 被抵消的目标只是不生效：循环照走、牌照进弃牌堆、结束事件照发。
    //
    // 附加信息（借刀的靶子、五谷的牌池）在这里**按引用透传**：结算回调收到的是单目标
    // 负载、看不到用牌上下文，而某个目标的结算可能要改那个袋子给后面的目标看（见 `UseExtras`）。
    //
    // 牌已被「使用时」回调挪走的，不在这里结算（见上面 `stillMine` 的注释）
    // 无实体子牌的纯虚拟牌（神速的虚拟【杀】）没有移动记录，需视为在场照常逐目标结算
    const virtualWithoutSubcards = isVirtualCard(use.card) && ids.length === 0;
    const toSettle = virtualWithoutSubcards || stillMine.length ? [...use.to] : [];
    for (const target of toSettle) {
      await room.cardEffect({
        from: use.from,
        to: target,
        card: use.card,
        ...(use.extras ? { extras: use.extras } : {}),
      });
    }

    // 全部目标都结算完了。给牌型一个收尾的挂点（如五谷丰登清掉没人取的剩牌）——
    // 参照对应的是各牌型自己覆写的 `Card::use` 尾部
    await def.onUsed?.(room, use);
    // **紧跟调用置位**：后面还有弃牌移动与结束通知，它们抛错时不该让收尾再跑一遍
    finished = true;

    // 牌进弃牌堆。只搬**还在桌面上**的——技能可能已经把它挪走了（照 `getCardIdsOnTable`）
    const onTable = ids.filter((id) => room.getCardPlace(id) === Place.Table);
    if (onTable.length) {
      await moveCardsAtomic(room, {
        cardIds: onTable,
        from: use.from,
        toPlace: Place.DiscardPile,
        reason: { reason: MoveReason.Use, playerId: use.from.name },
      });
    }

    await room.trigger(Event.CardFinished, use, use.from);
  } finally {
    // 异常路径：只要还没走到收尾，就让牌型收一次尾（正常路径已经在上面调过了）
    if (!finished) await def.onUsed?.(room, use);
  }
}

/**
 * 候选：这名玩家此刻能出的牌，每项带**已算好的合法目标集合**。
 *
 * 由引擎算这一份是人类与 AI 共用的（参照仓库把这件事留给客户端 UI，见 design.md D3）。
 * 一个合法目标都算不出来的牌不进候选；被禁限的牌也不进。
 *
 * 代价是每张手牌 × 每个在场角色调一次 `targetFilter`（8 人局约 32 次纯函数调用）——
 * 不缓存，缓存要处理失效，成本高于收益。
 */
export function usableCardsOf(room: Room, player: Player): CardCandidate[] {
  const candidates: CardCandidate[] = [];
  // 手牌之后接上技能产出的转化候选（丈八蛇矛）。目标照常由牌型算，这里不特殊对待
  for (const card of [...player.hand, ...room.extraUsableCards(player)]) {
    // 重铸候选（连环，批次 8）：直接可出、不选目标；playPhase 见 recast 标记走 Room.recast，
    // 不进 useCard，因此不套牌型的可用性/目标判据。
    if (card.recast === true) {
      candidates.push({ card, targets: [] });
      continue;
    }
    const def = cardDefOf(card.objectName);
    if (!def.isAvailable(player, card)) continue;
    // 目标固定的牌**不选目标**：它的目标由「使用时」回调自己填，这里给空集合即可。
    // 若照常贪心算，会算出一堆「碰巧通过 `targetFilter`」的目标，再被应答方原样传回。
    // 但「以自己为目标」的固定牌（闪电、无中生有等）仍要过禁止判据：贾诩的帷幕禁止他
    // 成为黑色锦囊牌目标，黑色闪电不该作为候选/被 AI 选中（用了也过不了 useCard 校验）。
    if (def.targetFixed() && def.targetFilter([], player, player, card) && room.isProhibited(player, player, card)) {
      continue;
    }
    const targets = def.targetFixed() ? [] : legalTargetsOf(room, def, player, card);
    // 与 `useCard` 用**同一个谓词**判「算不算能出」——不另加「目标非空」这种额外条件，
    // 否则目标固定的牌（`targetsFeasible` 对它恒真）永远进不了候选。
    if (!def.targetsFeasible(targets, player)) continue;
    const minTargets = def.minTargets?.() ?? 1;
    candidates.push({ card, targets, ...(minTargets > 1 ? { minTargets } : {}) });
  }
  return candidates;
}

/**
 * 这名玩家此刻能不能被选为 `card` 的**下一个目标**（`selected` 是已经选好的）。
 *
 * `usableCardsOf` 给出的是**贪心**集合：最多目标的牌只收前 N 个（AI 原样交回）。
 * 界面要「每个合法座位都能点」就必须按当前选择逐座现算——这是同一套判据的第二个入口。
 */
export function canSelectTarget(
  room: Room,
  self: Player,
  card: Card,
  selected: readonly Player[],
  candidate: Player,
): boolean {
  if (!candidate.alive) return false;
  if (room.isProhibited(self, candidate, card)) return false;
  return cardDefOf(card.objectName).targetFilter(selected, candidate, self, card);
}

/**
 * 贪心算出某张牌此刻的合法目标集合：按行动顺序逐个考察，通过 `targetFilter` 就收进来，
 * 后面的候选在「已选中」的基础上继续判——与 UI 逐次点击是同一个语义。
 *
 * **注意它对「最多一个目标」的牌只收第一个合法目标**：调用方若需要「针对某个指定目标」
 * 的候选（借刀杀人问杀手出杀就是），不要用它过滤，直接按目标构造（见 `cards/tricks.ts`）。
 *
 * 只考察存活角色（照参照 `Player::canSlash` 等实现各自查存活的共同前提）。
 */
function legalTargetsOf(room: Room, def: CardDef, self: Player, card: Card): Player[] {
  const selected: Player[] = [];
  const alive = sortByActionOrder(room, room.players.filter((p) => p.alive));
  // 多轮贪心：单目标牌第一轮就收满（之后的 `targetFilter` 会因 `selected.length` 拒绝）；
  // 多目标牌（借刀杀人：杀手 → 其攻击范围内的挨打者）需要第二轮才收得到第二个目标——
  // 1v1 里那个挨打者就是使用者自己（行动序上排第一、第一轮当杀手被跳过）。只看一轮会让
  // 借刀的候选恒缺第二目标，AI 与界面都给出空放的牌（phase23 修）。
  let added = true;
  while (added) {
    added = false;
    for (const candidate of alive) {
      if (selected.includes(candidate)) continue;
      if (room.isProhibited(self, candidate, card)) continue;
      if (!def.targetFilter(selected, candidate, self, card)) continue;
      selected.push(candidate);
      added = true;
    }
  }
  return selected;
}

/**
 * 引擎侧校验。牌被禁限、目标已死亡、整组不成立、任一目标不可选中或被禁止指定，都抛错——
 * 错误信息里带上「谁、用什么牌、哪个目标、为什么」，否则调用方的 bug 会表现成一堆难以
 * 定位的后续现象。
 *
 * 注意 `targetFilter` 的 `selected` 是**逐目标累积**的：与 UI 选目标的过程一致。
 *
 * **目标固定的牌也跑 `targetFilter`**：只是它们的玩家不「选」目标（候选里目标为空，由
 * 「使用时」回调自己填），填出来的目标一样要过这一道。这一条是本项目对参照的**有意收紧**：
 * 参照的 `CardUseStruct::isValid` 对目标固定的牌直接放行，于是一个坏掉的调用方可以拿【桃】
 * 去治疗任意角色（出牌阶段桃只能对自己）。
 */
function assertTargetsSelectable(room: Room, def: CardDef, use: CardUseStruct): void {
  if (!def.targetsFeasible(use.to, use.from)) {
    throw new Error(
      `${use.from.name} 用 ${use.card.objectName} 的目标集合不成立：${use.to.length} 个目标`,
    );
  }
  const selected: Player[] = [];
  for (const target of use.to) {
    if (!target.alive) {
      throw new Error(`${use.from.name} 用 ${use.card.objectName} 不能指定已阵亡的 ${target.name}`);
    }
    if (room.isProhibited(use.from, target, use.card)) {
      throw new Error(`${use.from.name} 被禁止对 ${target.name} 使用 ${use.card.objectName}`);
    }
    if (!def.targetFilter(selected, target, use.from, use.card)) {
      throw new Error(
        `${use.from.name} 用 ${use.card.objectName} 不能指定 ${target.name} 为目标`,
      );
    }
    selected.push(target);
  }
}

/** 本次要搬的实体牌 id：虚拟牌展开成子牌（照 `room.cpp:3124-3127`） */
function cardIdList(card: Card): number[] {
  return isVirtualCard(card) ? [...getSubcards(card)] : [card.id];
}

/** 虚拟牌的子牌实体对象（日志写「由哪两张牌转化」用）；解析不到的忽略 */
function resolveSubcards(room: Room, card: Card): Card[] {
  const out: Card[] = [];
  for (const id of card.subcards ?? []) {
    const sub = room.getCard(id);
    if (sub) out.push(sub);
  }
  return out;
}