import rawGenerals from '../data/generals.json';
import { grantGeneralSkills } from './general-skills';
import { applyLordBonus } from './identity';
import { grantLordSkill } from './lord-skills';
import type { Player } from './player';
import type { Room } from './room';
import type { Gender, Kingdom } from './types';

/**
 * 武将元数据与选将流程。
 *
 * 数据本体在 `src/data/generals.json`（手写权威数据，入 git）——2026-12-28 owner 精简后
 * 将池 51 将：身份局经典标准 25 将 + 神话再临风火林山 26 人（魏 14、蜀 14、吴 14、群 9）。
 * 国战标准版新增的 9 人已从池中删除，见 `docs/decisions/20261228-武将池精简与马超技能.md`。
 * 本项目拿它当身份局将池用，不是官方身份局标准版名单；`maxHp` 取身份局经典体力
 * （关羽、吕布为 4），不取国战阴阳鱼折算。候选池仍是全池 51 将经 `room.rng` 随机，
 * 不设白名单、不缩池。
 * 技能绑定：4 个主公技的 key 由 `lordSkill` 字段承载（只有身份是主公才授予，见
 * `lord-skills.ts`）；已实装的一般武将技能由 `skills` 数组列出（`landGeneral` 经
 * `grantGeneralSkills` 授予，人人可得）。目前已实装马超 `["mashu", "tieqi"]` 与张飞
 * `["paoxiao"]`；其余武将这轮仍是白板——不为凑数伪造技能。
 *
 * 选将流程是**自写**的：参照仓库那一套是国战专属（双将、7 选 2、主公与其他人同数、
 * 暗将、珠联璧合），身份局那套它没有。
 */

export interface GeneralEntry {
  readonly objectName: string;
  readonly name: string;
  readonly kingdom: Kingdom;
  readonly maxHp: number;
  readonly gender: Gender;
  /** 该武将的主公技 key；没有主公技的武将不设此字段 */
  readonly lordSkill?: string;
  /**
   * 该武将已实装的一般技能 key 列表（进 `skills.json` 与 `general-skills.ts`）。
   * 没有已实装技能的武将不设此字段——不写空数组，也不写尚未实现的技能名。
   */
  readonly skills?: readonly string[];
}

export const GENERAL_TABLE: readonly GeneralEntry[] = rawGenerals as GeneralEntry[];

const byObjectName = new Map(GENERAL_TABLE.map((entry) => [entry.objectName, entry]));

/** 按 key 查武将；查不到返回 undefined */
export function generalOf(objectName: string): GeneralEntry | undefined {
  return byObjectName.get(objectName);
}

/**
 * 每人的候选张数：**主公 5、其他角色 4**；**2 人局（修订后 M0 的 1v1）双方各 5**。
 *
 * 这是**本项目的口径**，不是从哪份资料抄来的——biligame wiki 上没有身份局规则页
 * （检索过程记在 `docs/reference/wiki/modes/身份局规则-未找到.md`），参照仓库只有国战的
 * 「7 选 2、主公与其他人同数」。要改就是改这两个常量。
 */
const LORD_CHOICE = 5;
const OTHER_CHOICE = 4;

/**
 * 选将：**主公先选**，其余按传入顺序依次选；候选从**还没被选走**的池子里取。
 *
 * 候选池与洗牌都走房间的随机源（`room.rng`）——同一个种子选出同一批将。
 * 选项是武将的 `objectName`。
 *
 * shortcut: 应答方只拿得到 key，看不到中文名与势力（`ChoiceRequest` 的选项是字符串）。
 * 界面要显示牌面时**自己查表**（引擎导出的 `generalOf`）——不为此扩协议字段，
 * 见 `phase20` 的 design D4。
 */
export async function selectGenerals(room: Room, players: readonly Player[]): Promise<void> {
  const pool = room.rng.shuffle(GENERAL_TABLE.map((entry) => entry.objectName));
  const lord = players.find((player) => player.isLord);
  const order: Player[] = lord
    ? [lord, ...players.filter((player) => player !== lord)]
    : [...players];

  // 人比武将多时**按剩余池除以人数**给候选，保证最后一个人也有得选
  // （照参照 `assignGeneralsForPlayers` 的 `max_available = (total - existed) / to_assign.length()`）
  const perPlayer = Math.floor(pool.length / order.length);

  // 修订后 M0：1v1 双方各 5 个候选（口径见 docs/decisions/20261228-修订后M0的1v1人机验收口径.md）
  const oneVsOne = order.length === 2;
  for (const player of order) {
    const base = player === lord || oneVsOne ? LORD_CHOICE : OTHER_CHOICE;
    const size = Math.max(1, Math.min(base, perPlayer, pool.length));
    if (pool.length === 0) throw new Error('武将池空了，没有可选的武将了');

    const candidates = pool.slice(0, size);
    const chosen = await room.askForChoice(player, {
      skill: 'general-selection',
      choices: candidates,
    });
    const index = pool.indexOf(chosen);
    if (index >= 0) pool.splice(index, 1);
    landGeneral(player, chosen);
  }
}

/**
 * 把武将的属性写到角色身上：key / 势力 / 性别 / 体力上限（当前体力同步设为上限）。
 *
 * **主公的 +1 在最后**——它要等武将定了体力上限之后才谈得上（照官方：主公体力上限 +1
 * 且当前体力同时 +1）。
 */
export function landGeneral(player: Player, objectName: string): void {
  const entry = generalOf(objectName);
  if (!entry) throw new Error(`没有这个武将: ${objectName}`);

  player.generalId = entry.objectName;
  player.kingdom = entry.kingdom;
  player.gender = entry.gender;
  player.maxHp = entry.maxHp;
  player.setHp(entry.maxHp);

  applyLordBonus(player);
  // 「带不带主公技」是武将数据的事，归这里判；「主不主公、发不发」归 lord-skills
  grantLordSkill(player, entry.lordSkill);
  // 一般武将技能不看身份，选到这个武将就授予（马超：马术/铁骑；张飞：咆哮）
  grantGeneralSkills(player, entry.skills);
}
