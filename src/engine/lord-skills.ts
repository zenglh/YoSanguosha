import { obtainCard } from './card-moves';
import { sortByActionOrder } from './card-use';
import { defineSkill, Event } from './event';
import type { TriggerSkill } from './event';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import { CardType, CardUseReason, Color, colorOf, Frequency, HandlingMethod, MoveReason, Phase } from './types';
import type { CardAskedStruct, CardEffectStruct, JudgeStruct } from './types';
import type { Card } from './types';

/**
 * 主公技：护驾（曹操/魏）、激将（刘备/蜀）、救援（孙权/吴）、黄天（张角/群）、
 * 血裔（袁绍/群 · 主公技 + 锁定技，手牌上限 +2/其他存活同势力角色）、
 * 颂威（曹丕/魏）、若愚（刘禅/蜀 · 主公技 + 觉醒技）。
 *
 * **规则来源**：参照仓库工作树（国战版）里这些技能已被移除（`src/package/**` 零命中），
 * 护驾/激将/救援/黄天规则取自 **git tag `Chibi`（2011）的老实现**（`standard-generals.cpp`
 * 的护驾/激将/救援、`wind.cpp` 的黄天、`thicket.cpp` 的颂威、`mountainpackage.cpp` 的若愚）
 * 与 biligame wiki 的「经典技能描述」；血裔取自 Chibi `firepackage.cpp:565`（`"xueyi$"` Compulsory）。
 * 老实现是另一套 API，这里是**按规则重写**，不是移植。
 *
 * **技能按持有者造实例**（`createLordSkill(key, owner)` 闭包捕获持有者），不做单例注册表：
 * `Room.trigger` 不把「技能属于谁」传给技能（`triggerable` 收到的是事件的**当事角色**），
 * 而同一个实例可能挂在多个玩家身上——装备技能因此在 phase14 改成了房间级规则 + 区域判据。
 * 主公技没那层必要：全局只有一个主公，闭包最简单。见 change 的 design D3。
 *
 * 技能文本在 `src/data/skills.json`。
 */

/**
 * 向持有者的同势力队友依次要一张 `pattern`（护驾/激将共用）。返回第一个提供的队友，
 * 以及内层真正生成这张牌的技能（`wusheng` / `longdan` / `Spear` 等；真实牌为 undefined）。
 *
 * **只问不动牌**：把牌移走是调用方的活。上下文写明受益者是主公（`liege`）——AI 据此
 * 拒绝资敌，人类横幅据此说明来源。
 */
async function askLiegeProvide(
  room: Room,
  owner: Player,
  name: string,
  pattern: string,
  prompt: string,
): Promise<{ card: Card; liege: Player; innerSkill?: string } | null> {
  const lieges = sortByActionOrder(
    room,
    room.players.filter((player) => player !== owner && player.alive && player.kingdom === owner.kingdom),
  );
  for (const liege of lieges) {
    if (!liege.alive) continue;
    // 手里没有这张牌**且**没有转化技能/装备能变出它，就不问
    const candidates = liege.matchingCards(pattern, HandlingMethod.Response);
    if (!candidates.length && !room.canProvide(liege, pattern)) continue;
    const detailed = await room.askForCardDetailed(liege, {
      pattern,
      prompt,
      candidates,
      method: 'response',
      context: { kind: 'liege', target: owner, skill: name },
    });
    if (detailed.card) {
      return {
        card: detailed.card,
        liege,
        ...(detailed.providedBySkill ? { innerSkill: detailed.providedBySkill } : {}),
      };
    }
  }
  return null;
}

/**
 * 护驾：当曹操（或持有者）需要打出【闪】时，同势力队友依次决定是否打出一张【闪】提供，
 * 有人提供则视为持有者打出。响应支（`CardAsked`）与激将同构。
 */
function hujia(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'hujia',
    events: [Event.CardAsked],
    frequency: Frequency.NotFrequent,
    // `CardAsked` 是引擎**每一次**问牌都要过的热路径，两条判据都放前面。
    // 「是不是主公」不必再判：只有主公拿得到这个技能（`grantLordSkill`）。
    triggerable: (_ev, payload: CardAskedStruct, _room, target) =>
      target === owner && payload.pattern === 'jink' ? [owner] : [],
    effect: async (_ev, payload: CardAskedStruct, room) => {
      const hasLiege = room.players.some(
        (player) => player !== owner && player.alive && player.kingdom === owner.kingdom,
      );
      // 没有队友就不问「要不要发动」——那个询问无论如何都得不到牌
      if (!hasLiege) return false;
      if (!(await room.askForSkillInvoke(owner, 'hujia'))) return false;

      const provided = await askLiegeProvide(room, owner, 'hujia', 'jink', 'hujia-jink');
      if (provided) {
        const { card, liege, innerSkill } = provided;
        // 外层提供方式 = 护驾；内层真正生成牌的是装备技能（八卦阵）时另存 providedVia
        payload.provided = card;
        payload.provider = liege;
        payload.providedBySkill = 'hujia';
        if (innerSkill) payload.providedVia = innerSkill;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'hujia',
          detail: {
            target: owner,
            providedBy: liege,
            card,
            ...(innerSkill ? { providedVia: innerSkill } : {}),
            ...(innerSkill && card.subcards?.length
              ? {
                  subcards: card.subcards
                    .map((id) => room.getCard(id))
                    .filter((each): each is Card => each !== undefined),
                }
              : {}),
          },
        });
        return true;
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'hujia',
        detail: { target: owner, provided: false },
      });
      return false;
    },
  });
}

/** 激将预筛：`player` 此刻能否对「要一张【杀】」作出应答（真实【杀】或武圣/龙胆/丈八等转化） */
export function jijiangCanProvide(room: Room, player: Player): boolean {
  return (
    player.alive &&
    (player.matchingCards('slash', HandlingMethod.Response).length > 0 || room.canProvide(player, 'slash'))
  );
}

/** 激将主动使用支的合法【杀】目标：次数、禁限、攻击范围、禁止判据都按普通【杀】现算 */
export function jijiangLegalTargets(room: Room, owner: Player): Player[] {
  if (!owner.alive) return [];
  // 纯探针：只看合法目标，不进任何区域
  const probe = room.createVirtualCard('slash', CardType.Basic, []);
  probe.viewAsSkill = 'jijiang';
  if (owner.slashCount() >= 1 + room.correctSlashLimit(owner)) return [];
  if (owner.isCardLimited(probe, HandlingMethod.Use)) return [];
  return sortByActionOrder(
    room,
    room.players.filter((target) => target.alive && target !== owner && owner.canSlash(target, probe, true)),
  );
}

/**
 * 激将（旧经典 Chibi 2011）：主公技。当你需要使用（或打出）一张【杀】时，你可以令其他蜀势力
 * 角色按行动顺序依次选择是否打出一张【杀】提供给你（视为由你使用/打出），直到有人提供或全部拒绝。
 *
 * - **响应支**（`CardAsked`）：保持既有行为，补上「按行动顺序」。
 * - **主动使用支**（`active`，批次 7）：出牌阶段出现【激将】按钮（零张牌虚拟【杀】入口）：
 *   先选合法目标（次数/距离/禁止判据按普通【杀】），再按行动顺序询问其他存活蜀势力角色；
 *   第一个提供者（真实【杀】或武圣/龙胆/丈八蛇矛等转化）的实体子牌组成外层虚拟【杀】
 *   `viewAsSkill='jijiang'`，以**持有者**为使用者走完整 `useCard`（计次数、伤害来源=持有者、
 *   铁骑/烈弓/无双等按持有者与目标照常结算）。
 * - 无人提供：本次不发动、不扣任何牌，写 `SkillUsed {provided:false}` 日志；**引擎不写失败
 *   冷却**（Chibi 无此限制），按钮仍随 `Slash::IsAvailable` / 有可提供蜀臣而可用。若中途有
 *   蜀臣获得【杀】等可提供牌，同一出牌阶段可再次发动。防重复空点由 AiAgent 自身记忆负责。
 * - 刘禅若愚觉醒后永久获得的就是这个完整实例（主动 + 响应两支都可用）。
 */
function jijiang(owner: Player): TriggerSkill {
  const otherShuWithSlash = (room: Room): Player[] =>
    room.players.filter(
      (player) =>
        player !== owner &&
        player.alive &&
        owner.kingdom !== undefined &&
        player.kingdom === owner.kingdom &&
        jijiangCanProvide(room, player),
    );

  return defineSkill({
    name: 'jijiang',
    events: [Event.CardAsked],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, payload: CardAskedStruct, _room, target) =>
      target === owner && payload.pattern === 'slash' ? [owner] : [],
    effect: async (_ev, payload: CardAskedStruct, room) => {
      if (!otherShuWithSlash(room).length) return false;
      if (!(await room.askForSkillInvoke(owner, 'jijiang'))) return false;

      const provided = await askLiegeProvide(room, owner, 'jijiang', 'slash', 'jijiang-slash');
      if (provided) {
        const { card, liege, innerSkill } = provided;
        payload.provided = card;
        payload.provider = liege;
        payload.providedBySkill = 'jijiang';
        if (innerSkill) payload.providedVia = innerSkill;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'jijiang',
          detail: {
            target: owner,
            providedBy: liege,
            card,
            ...(innerSkill ? { providedVia: innerSkill } : {}),
            ...(innerSkill && card.subcards?.length
              ? {
                  subcards: card.subcards
                    .map((id) => room.getCard(id))
                    .filter((each): each is Card => each !== undefined),
                }
              : {}),
          },
        });
        return true;
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'jijiang',
        detail: { target: owner, provided: false },
      });
      return false;
    },
    active: {
      canInvoke: (room, player) => {
        if (player !== owner || !owner.alive || owner.phase !== Phase.Play) return false;
        if (!jijiangLegalTargets(room, owner).length) return false;
        return otherShuWithSlash(room).length > 0;
      },
      invoke: async (room) => {
        if (!owner.alive || owner.phase !== Phase.Play) return;
        const targets = jijiangLegalTargets(room, owner);
        if (!targets.length) return;
        const target = await room.askForPlayerChosen(owner, targets, 'jijiang');
        if (!target || !target.alive || !targets.includes(target)) return;

        const provided = await askLiegeProvide(room, owner, 'jijiang', 'slash', 'jijiang-slash');
        if (!provided) {
          // 不写全局失败标记：Chibi 无失败冷却，蜀臣中途拿到【杀】后本阶段仍可再发动（G3-02）
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'jijiang',
            detail: { mode: 'use', provided: false, target },
          });
          return;
        }
        const { card: original, liege, innerSkill } = provided;
        // 外层虚拟【杀】由提供牌的实体子牌组成：真实牌 → 自己；转化牌 → 它的实体子牌
        const entities =
          original.id < 0
            ? (original.subcards ?? [])
                .map((id) => room.getCard(id))
                .filter((each): each is Card => each !== undefined)
            : [original];
        const virtual = room.createVirtualCard('slash', CardType.Basic, entities);
        virtual.viewAsSkill = 'jijiang';
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'jijiang',
          detail: {
            mode: 'use',
            target,
            providedBy: liege,
            card: original,
            ...(innerSkill ? { providedVia: innerSkill } : {}),
            ...(innerSkill && entities.length ? { subcards: entities } : {}),
          },
        });
        if (!target.alive) return;
        await room.useCard({ from: owner, card: virtual, to: [target], reason: CardUseReason.Play });
      },
    },
  });
}

/**
 * 救援：**锁定技**——其他同势力（吴）角色对持有者使用的【桃】多回 1 点。
 *
 * 三条判据：是【桃】、使用者与持有者同势力、使用者不是本人。
 * 参照还多判了一条「持有者正在濒死」（`sunquan->hasFlag("dying")`），本项目**不需要**：
 * 【桃】的目标判据在引擎层就要求「自己或濒死者」（`cards/basic.ts` 的 `peach.targetFilter`），
 * 「他人对孙权用桃」只可能发生在濒死求桃那条路上，那条判据恒真。
 */
function jiuyuan(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'jiuyuan',
    events: [Event.CardEffected],
    frequency: Frequency.Compulsory,
    triggerable: (_ev, _payload, _room, target) => (target === owner ? [owner] : []),
    effect: async (_ev, payload: CardEffectStruct, room) => {
      if (payload.from === owner) return false;
      if (payload.card.objectName !== 'peach') return false;
      if (payload.from.kingdom !== owner.kingdom) return false;
      // shortcut: M1 的【桃】不可被无懈可击（`peach` 没声明 `isCancelable`），
      // 这条当前不可达；等哪天桃可被无懈再回来补。
      if (payload.nullified) return false;

      // 额外回复照官方是「回复值 +1」；这里用一次 `recover(1)`（上钳到上限）等价实现。
      // 事件发在牌型自己的生效回调**之前**，所以这 1 点先于【桃】的 1 点——两次回复的
      // 先后不影响结论（都钳上限），见 change 的 design D5。
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'jiuyuan',
        detail: { from: payload.from, card: payload.card },
      });
      await room.recover(owner, 1, 'jiuyuan');
      return false;
    },
  });
}

/** 黄天能交的牌型（照官方：一张手牌【闪】或【闪电】） */
const HUANGTIAN_PATTERN = 'jink,lightning';

/**
 * 黄天（旧经典 Chibi 2011，批次 7 补全）：主公技。其他群势力角色于其各自的出牌阶段**任意时点
 * 限一次**，可将一张**手牌**里的【闪】或【闪电】交给张角。
 *
 * 实现形状：技能实例仍只挂在张角（主公）身上；通过 `TriggerSkill.grantedActive` 把主动行动
 * 租给其他群势力角色——`Room.activeSkillsOf(群角色)` 在其出牌阶段任何时点都会列出【黄天】按钮，
 * 中途才拿到【闪】也交得出去。`invoke` 用 `askForCards` 选一张实体手牌；这是**明牌公开**移动
 * （Chibi `obtainCard` 默认公开），`obtainCard` 移入张角手牌，`CardsObtained` 的牌名对所有
 * 观察者可见，并 `addHistory('huangtian')` 记本出牌阶段已用。旧版「阶段开始自动询问一次」已删除，
 * 不再双倍询问。
 */
function huangtian(owner: Player): TriggerSkill {
  const eligible = (actor: Player): boolean =>
    actor !== owner &&
    actor.alive &&
    owner.alive &&
    owner.isLord &&
    owner.kingdom === 'qun' &&
    actor.kingdom === owner.kingdom &&
    owner.hasSkill('huangtian');
  const handCards = (actor: Player): Card[] => actor.matchingCards(HUANGTIAN_PATTERN, HandlingMethod.Use);

  return defineSkill({
    name: 'huangtian',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    grantedActive: (room, actor) => {
      if (!eligible(actor) || room.finished) return undefined;
      return {
        canInvoke: (_room, who) =>
          who === actor &&
          eligible(actor) &&
          who.phase === Phase.Play &&
          !who.hasUsed('huangtian') &&
          handCards(who).length > 0,
        invoke: async (r, who) => {
          if (who !== actor || !eligible(actor) || who.phase !== Phase.Play || who.hasUsed('huangtian')) return;
          const candidates = handCards(who);
          if (!candidates.length) return;
          // 受益者是张角：AI 据此拒绝资敌；人类横幅写明交给谁。取消（null）不扣牌。
          const chosen = await r.askForCards(who, {
            reason: 'huangtian',
            candidates,
            min: 1,
            max: 1,
            purpose: 'give',
            data: { beneficiary: owner },
          });
          const card = chosen?.[0];
          if (!card || chosen.length !== 1 || !candidates.some((each) => each.id === card.id)) return;
          if (!owner.alive) return;
          await obtainCard(r, owner, card, {
            reason: MoveReason.Give,
            playerId: who.name,
            skillName: 'huangtian',
          });
          // 黄天交牌是明牌公开移动（不是暗牌），日志对任意观察者列出牌名。
          // **必须显式记**：黄天走 `obtainCard`，不经过 `useCard` 的自动记账（design D6）。
          // 「每回合一次」靠它——`history` 进出出牌阶段各清一次，天然是「本出牌阶段限一次」。
          who.addHistory('huangtian');
        },
      };
    },
  });
}

/**
 * 颂威（曹丕，主公技，旧经典 Chibi 2011）：其他魏势力角色的判定牌结果为黑桃或梅花且生效后，
 * 该角色可以令曹丕摸一张牌。
 *
 * 挂在 `FinishJudge`（全部改判之后、判定牌入弃牌堆之前）：`who` 是判定者（触发时 `target`），
 * 必须是**其他**存活魏势力角色；黑色按**最终判定牌的有效花色**判（`effectiveSuit`——小乔的
 * 红颜把黑桃视为红桃，改判后的牌也在此刻现读）。由判定者选择是否发动，曹丕存活且为主公。
 */
function songwei(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'songwei',
    events: [Event.FinishJudge],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, judging: JudgeStruct, room, target) => {
      if (target !== judging.who) return [];
      const who = judging.who;
      if (!owner.alive || !owner.isLord || !owner.hasSkill('songwei')) return [];
      if (who === owner || !who.alive) return [];
      if (who.kingdom !== owner.kingdom) return [];
      const card = judging.card;
      if (!card) return [];
      // 最终有效花色（红颜等）：黑桃/梅花 → 黑色；红桃/方块或无色不触发
      return colorOf(room.effectiveSuit(card, who)) === Color.Black ? [who] : [];
    },
    // 由判定者（其他魏势力角色）决定；受益者是曹丕，AI 对敌方主公拒绝
    cost: async (_ev, judging: JudgeStruct, room, askWho) =>
      room.askForSkillInvoke(askWho, 'songwei', { beneficiary: owner, card: judging.card }),
    effect: async (_ev, judging: JudgeStruct, room, askWho) => {
      if (!askWho || !owner.alive) return false;
      await room.notify(Notify.SkillUsed, {
        player: askWho,
        skill: 'songwei',
        detail: { target: owner, card: judging.card },
      });
      await room.drawCards(owner, 1);
      return false;
    },
  });
}

/**
 * 若愚（刘禅，主公技 + 觉醒技，旧经典 Chibi 2011）：回合开始阶段（准备阶段）开始时，若你的
 * 体力是全场最少的（或之一，并列也算），你**须**增加 1 点体力上限、回复 1 点体力，并永久获得
 * 技能【激将】。强制、不问、每局一次（闭包标记）；只对主公刘禅授予（数据 `lordSkill:"ruoyu"`）。
 * 获得的【激将】是 `createLordSkill('jijiang', owner)` 的完整实例（主动 + 响应两支）。
 */
function ruoyu(owner: Player): TriggerSkill {
  let awakened = false;
  return defineSkill({
    name: 'ruoyu',
    events: [Event.PhaseStart],
    frequency: Frequency.Compulsory,
    triggerable: (_ev, _payload, room, target) => {
      if (target !== owner || !owner.alive || !owner.isLord || awakened) return [];
      if (owner.phase !== Phase.Start) return [];
      // 体力为全场最少（或之一）：所有其他存活角色体力都 ≥ 自己（并列也算）
      const least = room.players.filter((p) => p !== owner && p.alive).every((p) => owner.hp <= p.hp);
      return least ? [undefined] : [];
    },
    effect: async (_ev, _payload, room) => {
      if (awakened || !owner.alive) return false;
      awakened = true;
      const hpBefore = owner.hp;
      const maxHpBefore = owner.maxHp;
      owner.maxHp += 1;
      const hpAfter = Math.min(hpBefore + 1, owner.maxHp);
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'ruoyu',
        detail: {
          maxHpBefore,
          maxHpAfter: owner.maxHp,
          hpBefore,
          hpAfter,
          gainedSkill: 'jijiang',
          awakened: true,
        },
      });
      await room.recover(owner, 1, 'ruoyu');
      if (!owner.hasSkill('jijiang')) owner.addSkill(createLordSkill('jijiang', owner));
      return false;
    },
  });
}

/**
 * 血裔（袁绍，主公技 + 锁定技）：每有一名其他存活的同势力（群）角色，手牌上限 +2。
 * 只影响手牌上限（`Player.handLimit` / 弃牌阶段），不直接摸牌；`grantLordSkill` 只发给主公。
 */
function xueyi(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'xueyi',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    handLimitBonus: (self) => {
      if (self !== owner || !owner.alive || !owner.kingdom) return 0;
      const others = owner.room.players.filter(
        (player) => player !== owner && player.alive && player.kingdom === owner.kingdom,
      ).length;
      return others * 2;
    },
  });
}

/** 技能 key → 造实例的工厂。`createLordSkill` 只认这张表里的 key */
const FACTORIES: Readonly<Record<string, (owner: Player) => TriggerSkill>> = {
  hujia,
  jijiang,
  jiuyuan,
  huangtian,
  xueyi,
  songwei,
  ruoyu,
};

/** 按 key 造一个属于 `owner` 的主公技实例；没实现的 key 抛错（不静默给个空技能） */
export function createLordSkill(key: string, owner: Player): TriggerSkill {
  const factory = FACTORIES[key];
  if (!factory) throw new Error(`没有实现的主公技: ${key}`);
  return factory(owner);
}

/**
 * 授予主公技：**只有身份是主公**才发，且**已有同名技能就不再发**
 * （每次授予都造一个新实例，重复授予会拿到两个）。
 *
 * `key` 由调用方从武将数据里取（`general.ts` 的 `landGeneral`）——「这个武将带不带主公技」
 * 是武将数据的问题，归 `general.ts` 管，这样两个模块之间不必互相 import。
 */
export function grantLordSkill(player: Player, key: string | undefined): void {
  if (!key) return;
  if (!player.isLord) return;
  if (player.hasSkill(key)) return;
  player.addSkill(createLordSkill(key, player));
}
