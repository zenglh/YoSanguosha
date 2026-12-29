import { defaultCardDef, registerCardDef } from '../card-def';
import type { CardDef } from '../card-def';
import { Event } from '../event';
import { Notify } from '../presenter';
import { DamageNature, EquipSlot, HandlingMethod } from '../types';
import type { CardEffectStruct } from '../types';
import type { Room } from '../room';

/**
 * 三张基本牌：【杀】【闪】【桃】。
 *
 * **这个文件的注册只在 `src/engine/index.ts` 被引入时生效**——注册表是模块级全局
 * （`card-def.ts`），没有任何自动发现机制。web 层与测试都从 `../src/engine` 进，因此
 * 正常路径都会触发；**直连 `../src/engine/room` 而不碰 index 的入口会静默拿到默认牌型**
 * （表现是「牌不生效」而不是报错）。新加牌型时记得同步这里的引入。
 *
 * 行为来源：参照仓库 `standard-basics.cpp`（`Slash` `:25-370`、`Jink` `:399-411`、
 * `Peach` `:413-443`）与 `gamerule.cpp:659-713`（杀的三段事件）。
 */

/**
 * 【杀】。目标须在自己攻击范围内、每回合一次——两条判据都在 `Player.canSlash` 里，
 * 所以 `targetFilter` 只委托给它，不另写一遍。
 *
 * 结算走参照的三段事件。「杀生效前」是技能令这张【杀】对该目标失效的挂点（仁王盾），
 * 取消**看负载字段不看返回值**，与 `CardEffected` 同一约定。
 */
const slash: CardDef = {
  ...defaultCardDef,
  /**
   * 「本回合还能不能再出【杀】」是**能不能主动出**这一层的事（候选判据），放在这里。
   *
   * **不能放进 `targetFilter`**：青龙偃月刀的追刀不占本回合的次数，而目标校验会跑
   * `targetFilter`——把次数写在那里会让追刀在**校验**处被拒（实施时踩过）。
   */
  isAvailable(this: CardDef, player, card) {
    return (
      !player.isCardLimited(card, this.getHandlingMethod()) &&
      player.slashCount() < 1 + player.room.correctSlashLimit(player)
    );
  },
  // 目标数上限默认 1，方天画戟的钩子把它加到 3；**不看次数**（次数在 isAvailable 里判）
  targetFilter: (selected, candidate, self, card) =>
    selected.length < 1 + self.room.correctTargetLimit(self, card) &&
    self.canSlash(candidate, card, true),
  async onEffect(room: Room, effect: CardEffectStruct) {
    // 共享 extras：铁骑在 TargetChosen、烈弓在 SlashProceeding、防具/求闪链路都读写同一份
    const sharedExtras = (effect.extras ??= {});
    const slashEffect: CardEffectStruct = {
      from: effect.from,
      to: effect.to,
      card: effect.card,
      extras: sharedExtras,
    };
    // 三段事件的**当事角色不统一**（照 `room.cpp:567` 与 `:583-592`）：
    // 「杀生效前」是**目标**（挂这里的仁王盾属于被打的人；八卦阵挂的是「询问前可被提供牌」），
    // 「杀命中」与「杀被闪避」是**使用者**（麒麟弓/贯石斧属于出杀的人）。
    await room.trigger(Event.SlashEffected, slashEffect, effect.to);
    // 青釭剑是锁定技、没有触发体：在这里把「无视了哪件防具」记进日志（phase23）
    const ignoredArmor = effect.to.equips.get(EquipSlot.Armor);
    if (
      ignoredArmor &&
      effect.from.equips.get(EquipSlot.Weapon)?.objectName === 'QinggangSword' &&
      effect.to.alive
    ) {
      await room.notify(Notify.SkillUsed, {
        player: effect.from,
        skill: 'QinggangSword',
        detail: { target: effect.to, armor: ignoredArmor },
      });
    }
    // 取消看负载字段、不看返回值——与 `CardEffected` 同一约定。**注意这与参照的写法不同**：
    // 参照的防具是 `return true`（`standard-equips.cpp:389-402` 的仁王盾），
    // 照抄过来会得到「不生效也不报错」的防具
    if (slashEffect.nullified) return;

    // 目标已阵亡就不再往下走：不问【闪】、不发命中/闪避。两道守卫都在参照那一侧：
    // 「不问闪」在 `gamerule.cpp:680` 的存活检查，「不发命中」在 `room.cpp:583`。
    // 【杀】是唯一能穿过「单目标结算的死亡门」的牌（它的伤害由伤害链自己在入口丢弃），
    // 穿过来之后就在这里收尾
    if (!effect.to.alive) return;

    // 杀对每名目标生效前：仁王盾/青釭等无效判定已过、尚未求【闪】；烈弓在此按当前手牌现算
    await room.trigger(Event.SlashProceeding, slashEffect, effect.from);
    // 享乐等可在求【闪】前将此【杀】置为无效（不命中、不询问闪、不触发烈弓封闪行）
    if (slashEffect.nullified) return;

    // 铁骑（红色判定命中）：该目标不能使用【闪】响应此【杀】。在**引擎**里整段跳过求闪——
    // 真实手牌【闪】、八卦阵/丈八蛇矛等虚拟或装备提供的【闪】、护驾同势力代出、AI 应答
    // 都走 `respondCard` 这条询问，不问它就全都出不了。状态只属于这次用牌的 `extras`，
    // 不影响其他目标、其他【杀】或其他牌。
    const blockedByNoJink = slashEffect.extras?.noJink?.includes(effect.to) === true;
    // 无双（吕布，锁定技）：持有者使用的【杀】，每名目标需连续使用两张【闪】才能抵消。
    // 仁王盾/享乐等先令此【杀】无效时已在上方返回（不问）；铁骑/烈弓写入 noJink 则整段跳过（一张也不问）。
    const neededJinks = effect.from.hasSkill('wushuang') ? 2 : 1;
    let jinkCount = 0;
    if (blockedByNoJink) {
      // 归因：铁骑 / 烈弓（未来技能写入 noJinkBy；缺省兼容 tieqi）
      const bySkill = slashEffect.extras?.noJinkBy?.[effect.to.seat] ?? 'tieqi';
      await room.notify(Notify.SkillUsed, {
        player: effect.from,
        skill: bySkill,
        detail: { target: effect.to, card: effect.card, skipped: true },
      });
    } else {
      if (neededJinks > 1) {
        await room.notify(Notify.SkillUsed, {
          player: effect.from,
          skill: 'wushuang',
          detail: { mode: 'slash', target: effect.to, card: effect.card },
        });
      }
      // 逐张询问、逐张结算：第一张【闪】不足以抵消无双的【杀】，仍要问第二张；
      // 只出了第一张（第二张没出/没有）则已出的那张照样进弃牌堆，此【杀】仍命中。
      for (let round = 0; round < neededJinks; round += 1) {
        if (!effect.to.alive) break;
        const jink = await room.respondCard(effect.to, {
          pattern: 'jink',
          prompt: neededJinks > 1 ? `wushuang-jink-${round + 1}` : 'slash-jink',
          candidates: effect.to.matchingCards('jink', HandlingMethod.Response),
          method: 'response',
          // 带上使用者：八卦阵要在「询问前」判来源身上有没有青釭剑（无视防具）
          from: effect.from,
          against: effect.card,
        });
        if (!jink) break;
        jinkCount += 1;
      }
      if (neededJinks > 1) {
        await room.notify(Notify.SkillUsed, {
          player: effect.from,
          skill: 'wushuang',
          detail: {
            mode: 'slash-result',
            target: effect.to,
            card: effect.card,
            jinks: jinkCount,
            needed: neededJinks,
            hit: jinkCount < neededJinks,
          },
        });
      }
    }

    if (jinkCount >= neededJinks) {
      await room.trigger(Event.SlashMissed, slashEffect, effect.from);
      // 贯石斧可以在被闪避时弃两张牌把这次改判为命中（负载字段约定，同 `nullified`）
      if (!slashEffect.forced) return;
    }

    await room.trigger(Event.SlashHit, slashEffect, effect.from);
    await room.damage({
      from: effect.from,
      to: effect.to,
      damage: 1,
      nature: DamageNature.Normal,
      card: effect.card,
      chain: false,
    });
  },
};

/**
 * 【闪】。**永不可主动使用**（照 `Jink::isAvailable` 恒假）——它的全部效果就是「被响应
 * 路径返回了」。因此它没有结算回调，处理方式是「响应」（响应路径按这个查禁限）。
 *
 * `targetFixed` 照参照（`standard-basics.cpp:401`）声明为真：它的目标由被杀者自己承担，
 * 不经过选择。**当前一切都不可达**（可使用性恒假），写出来是为了万一将来有技能让它能被
 * 主动使用时，目标语义不会突然变成「要选一个人」。
 *
 * 副作用记一笔：默认的 `targetsFeasible` 读 `targetFixed`，所以 `useCard(闪, [])` 从
 * 「抛错」变成「通过」。同样不可达（`useCard` 的两个调用点都不会拿【闪】来用），但这是一处
 * **信任边界的放宽**——真要收紧就显式覆写 `targetsFeasible`。
 */
const jink: CardDef = {
  ...defaultCardDef,
  isAvailable: () => false,
  targetFixed: () => true,
  getHandlingMethod: () => HandlingMethod.Response,
};

/**
 * 【桃】。目标固定（主动使用时只能指向自己），仅自己已受伤时可用。
 *
 * 参照的 `Peach::onUse` 在目标为空时补自己（`standard-basics.cpp:423-428`）——这就是
 * `CardDef.onUse` 存在的意义：目标固定的牌靠它把目标填出来，用牌主流程才有的可结算。
 */
const peach: CardDef = {
  ...defaultCardDef,
  targetFixed: () => true,
  isAvailable(this: CardDef, player, card) {
    return player.isWounded() && !player.isCardLimited(card, this.getHandlingMethod());
  },
  // 主动使用时只能对自己；**濒死时可以对濒死者用**（phase10 的求桃就是走这条显式目标）。
  // 一条判据同时表达两条规则：非濒死时 `candidate === self`，濒死时濒死者身上带标志。
  // 注意目标固定的牌**照样过这道判据**，所以「拿【桃】去治未濒死的他人」在引擎层被拒。
  targetFilter: (selected, candidate, self) =>
    selected.length === 0 && (candidate === self || candidate.dying),
  async onUse(_room: Room, use) {
    if (!use.to.length) use.to.push(use.from);
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    await room.recover(effect.to, 1, 'peach');
  },
};

registerCardDef('slash', slash);
registerCardDef('jink', jink);
registerCardDef('peach', peach);
