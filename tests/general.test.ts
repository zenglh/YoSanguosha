import { describe, expect, it } from 'vitest';
import {
  GENERAL_TABLE,
  Gender,
  Kingdom,
  Role,
  generalOf,
  selectGenerals,
} from '../src/engine';
import type { Agent, ChoiceRequest, Player } from '../src/engine';
import { makeRoom } from './helpers';

const seats = (count: number) => Array.from({ length: count }, (_, index) => `P${index}`);

/** 只控制「选将」这一问的 agent；其余询问走最小合法。**不要用对象展开包 AiAgent**——
 * 展开类实例拿不到原型上的方法。 */
const pickAgent = (pick: (req: ChoiceRequest, asker: Player) => string): Agent => ({
  askForCard: async () => null,
  askForUseCard: async () => null,
  askForChoice: async (player, req) => pick(req, player),
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
});

/** 逐条期望值：`[objectName, 中文名, 势力, 体力上限, 性别, 主公技]`，无主公技写 `''`。
 *
 * 2026-12-28 owner 精简将池后为 **51 将**：身份局经典标准 25 将 + 神话再临风火林山 26 人
 * （魏 14、蜀 14、吴 14、群 9）。原《三国杀·国战》标准版 60 将里的 9 名国战新增
 * （乐进、甘夫人、丁奉、马腾、孔融、纪灵、田丰、潘凤、邹氏）已删除，不在本清单里。
 * 2026-12-28 按官方身份局经典标准核对并纠错：`maxHp` 取身份局经典体力，不取国战阴阳鱼
 * 折算——关羽、吕布为 4，其余保留武将同官方身份局经典值。
 * `generals.json` 是手写数据、又是 M2 技能的基准，逐条清单挡得住集群不变量抓不到的
 * 「成对互换」（如把 zhangliao 的 4 体力与 guojia 的 3 体力对调，四项聚合统计全不变）。
 */
const EXPECTED: [string, string, Kingdom, number, Gender, string][] = [
  ['caocao', '曹操', 'wei', 4, 'male', 'hujia'],
  ['simayi', '司马懿', 'wei', 3, 'male', ''],
  ['xiahoudun', '夏侯惇', 'wei', 4, 'male', ''],
  ['zhangliao', '张辽', 'wei', 4, 'male', ''],
  ['xuchu', '许褚', 'wei', 4, 'male', ''],
  ['guojia', '郭嘉', 'wei', 3, 'male', ''],
  ['zhenji', '甄姬', 'wei', 3, 'female', ''],
  ['xiahouyuan', '夏侯渊', 'wei', 4, 'male', ''],
  ['zhanghe', '张郃', 'wei', 4, 'male', ''],
  ['xuhuang', '徐晃', 'wei', 4, 'male', ''],
  ['caoren', '曹仁', 'wei', 4, 'male', ''],
  ['dianwei', '典韦', 'wei', 4, 'male', ''],
  ['xunyu', '荀彧', 'wei', 3, 'male', ''],
  ['caopi', '曹丕', 'wei', 3, 'male', 'songwei'],
  ['liubei', '刘备', 'shu', 4, 'male', 'jijiang'],
  ['guanyu', '关羽', 'shu', 4, 'male', ''],
  ['zhangfei', '张飞', 'shu', 4, 'male', ''],
  ['zhugeliang', '诸葛亮', 'shu', 3, 'male', ''],
  ['zhaoyun', '赵云', 'shu', 4, 'male', ''],
  ['machao', '马超', 'shu', 4, 'male', ''],
  ['huangyueying', '黄月英', 'shu', 3, 'female', ''],
  ['huangzhong', '黄忠', 'shu', 4, 'male', ''],
  ['weiyan', '魏延', 'shu', 4, 'male', ''],
  ['pangtong', '庞统', 'shu', 3, 'male', ''],
  ['wolong', '卧龙诸葛亮', 'shu', 3, 'male', ''],
  ['liushan', '刘禅', 'shu', 3, 'male', 'ruoyu'],
  ['menghuo', '孟获', 'shu', 4, 'male', ''],
  ['zhurong', '祝融', 'shu', 4, 'female', ''],
  ['sunquan', '孙权', 'wu', 4, 'male', 'jiuyuan'],
  ['ganning', '甘宁', 'wu', 4, 'male', ''],
  ['lvmeng', '吕蒙', 'wu', 4, 'male', ''],
  ['huanggai', '黄盖', 'wu', 4, 'male', ''],
  ['zhouyu', '周瑜', 'wu', 3, 'male', ''],
  ['daqiao', '大乔', 'wu', 3, 'female', ''],
  ['luxun', '陆逊', 'wu', 3, 'male', ''],
  ['sunshangxiang', '孙尚香', 'wu', 3, 'female', ''],
  ['sunjian', '孙坚', 'wu', 4, 'male', ''],
  ['xiaoqiao', '小乔', 'wu', 3, 'female', ''],
  ['taishici', '太史慈', 'wu', 4, 'male', ''],
  ['zhoutai', '周泰', 'wu', 4, 'male', ''],
  ['lusu', '鲁肃', 'wu', 3, 'male', ''],
  ['erzhang', '张昭＆张纮', 'wu', 3, 'male', ''],
  ['huatuo', '华佗', 'qun', 3, 'male', ''],
  ['lvbu', '吕布', 'qun', 4, 'male', ''],
  ['diaochan', '貂蝉', 'qun', 3, 'female', ''],
  ['yuanshao', '袁绍', 'qun', 4, 'male', 'xueyi'],
  ['yanliangwenchou', '颜良＆文丑', 'qun', 4, 'male', ''],
  ['jiaxu', '贾诩', 'qun', 3, 'male', ''],
  ['pangde', '庞德', 'qun', 4, 'male', ''],
  ['zhangjiao', '张角', 'qun', 3, 'male', 'huangtian'],
  ['caiwenji', '蔡文姬', 'qun', 3, 'female', ''],
];

describe('武将数据', () => {
  it('51 条逐条与核定清单一致（经典标准 25 + 风火林山 26；已删 9 名国战新增将）', () => {
    expect(EXPECTED).toHaveLength(51);
    expect(
      GENERAL_TABLE.map((entry) => [
        entry.objectName,
        entry.name,
        entry.kingdom,
        entry.maxHp,
        entry.gender,
        entry.lordSkill ?? '',
      ]),
    ).toEqual(EXPECTED);
  });

  it('四国 14/14/14/9，共 51', () => {
    expect(GENERAL_TABLE).toHaveLength(51);
    expect(Object.fromEntries(
      Object.values(Kingdom).map((kingdom) => [
        kingdom,
        GENERAL_TABLE.filter((entry) => entry.kingdom === kingdom).length,
      ]),
    )).toEqual({ wei: 14, shu: 14, wu: 14, qun: 9 });
  });

  it('被删的 9 名国战新增将（按 objectName）一个都不在池里', () => {
    for (const key of ['yuejin', 'ganfuren', 'dingfeng', 'mateng', 'kongrong', 'jiling', 'tianfeng', 'panfeng', 'zoushi']) {
      expect(generalOf(key), key).toBeUndefined();
    }
    // 张角是风包武将、保留（黄天）；左慈等本就不在池里，不补
    expect(generalOf('zhangjiao')?.lordSkill).toBe('huangtian');
    expect(generalOf('zuoci')).toBeUndefined();
  });

  it('key 不重复，字段取值合法', () => {
    const keys = new Set<string>();
    for (const entry of GENERAL_TABLE) {
      expect(keys.has(entry.objectName), `${entry.objectName} 重复`).toBe(false);
      keys.add(entry.objectName);
      expect(Object.values(Kingdom)).toContain(entry.kingdom);
      expect(Object.values(Gender)).toContain(entry.gender);
      expect(Number.isInteger(entry.maxHp)).toBe(true);
      expect(entry.maxHp).toBeGreaterThan(0);
      expect(entry.name.length).toBeGreaterThan(0);
    }
  });

  it('体力分布按官方身份局经典值（3 体力 22 个、4 体力 29 个、无 5 体力；关羽/吕布为 4）', () => {
    // 删去 9 人后：3 体力少了甘夫人/孔融/田丰/邹氏 4 人（26→22），4 体力少了 5 人（34→29）
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp === 3)).toHaveLength(22);
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp === 4)).toHaveLength(29);
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp === 5)).toEqual([]);
    expect(generalOf('guanyu')?.maxHp).toBe(4);
    expect(generalOf('lvbu')?.maxHp).toBe(4);
  });

  it('女性 8 个（删去甘夫人、邹氏 2 人）', () => {
    expect(GENERAL_TABLE.filter((entry) => entry.gender === 'female')).toHaveLength(8);
  });

  it('技能绑定：批8后 51 将全部绑定已实装一般技能（含庞德复用 mashu）；无白板武将', () => {
        const expected: Record<string, string[]> = {
      caocao: ['jianxiong'],
      simayi: ['fankui', 'guicai'],
      xiahoudun: ['ganglie'],
      zhangliao: ['tuxi'],
      xuchu: ['luoyi'],
      dianwei: ['qiangxi'],
      liubei: ['rende'],
      guojia: ['tiandu', 'yiji'],
      zhenji: ['luoshen', 'qingguo'],
      xiahouyuan: ['shensu'],
      xunyu: ['jieming', 'quhu'],
      caopi: ['xingshang', 'fangzhu'],
      caoren: ['jushou'],
      caiwenji: ['beige', 'duanchang'],
      guanyu: ['wusheng'],
      zhangfei: ['paoxiao'],
      zhugeliang: ['kongcheng', 'guanxing'],
      zhaoyun: ['longdan'],
      machao: ['mashu', 'tieqi'],
      huangyueying: ['qicai', 'jizhi'],
      huangzhong: ['liegong'],
      weiyan: ['kuanggu'],
      wolong: ['bazhen', 'kanpo', 'huoji'],
      pangtong: ['lianhuan', 'niepan'],
      zhanghe: ['qiaobian'],
      liushan: ['xiangle', 'fangquan'],
      menghuo: ['huoshou', 'zaiqi'],
      zhurong: ['juxiang', 'lieren'],
      ganning: ['qixi'],
      lvmeng: ['keji'],
      zhouyu: ['yingzi', 'fanjian'],
      huanggai: ['kurou'],
      sunquan: ['zhiheng'],
      taishici: ['tianyi'],
      daqiao: ['guose', 'liuli'],
      luxun: ['qianxun', 'lianying'],
      sunshangxiang: ['xiaoji', 'jieyin'],
      erzhang: ['zhijian', 'guzheng'],
      sunjian: ['yinghun'],
      xiaoqiao: ['hongyan', 'tianxiang'],
      huatuo: ['jijiu', 'qingnang'],
      lusu: ['haoshi', 'dimeng'],
      diaochan: ['biyue', 'lijian'],
      lvbu: ['wushuang'],
      yuanshao: ['luanji'],
      yanliangwenchou: ['shuangxiong'],
      jiaxu: ['weimu', 'wansha', 'luanwu'],
      pangde: ['mashu', 'mengjin'],
      zhangjiao: ['leiji', 'guidao'],
      xuhuang: ['duanliang'],
      zhoutai: ['buqu'],
    };
    const bound = Object.fromEntries(
      GENERAL_TABLE.filter((entry) => entry.skills !== undefined).map((entry) => [entry.objectName, entry.skills]),
    );
    expect(bound).toEqual(expected);
    expect(GENERAL_TABLE.filter((entry) => entry.skills !== undefined)).toHaveLength(51);
    expect(Object.keys(expected)).toHaveLength(51);
    expect(GENERAL_TABLE.filter((entry) => entry.skills === undefined).map((entry) => entry.objectName).sort()).toEqual([]);
  });

  it('批7后恰好 7 个武将有主公技：魏两个（护驾/颂威）、蜀两个（激将/若愚）、吴一个、群两个', () => {
    const lords = GENERAL_TABLE.filter((entry) => entry.lordSkill);
    expect(lords).toHaveLength(7);
    expect(Object.fromEntries(
      [...new Set(lords.map((entry) => entry.kingdom))].map((kingdom) => [
        kingdom,
        lords.filter((entry) => entry.kingdom === kingdom).length,
      ]),
    )).toEqual({ wei: 2, shu: 2, wu: 1, qun: 2 });
    expect(lords.map((entry) => `${entry.objectName}:${entry.lordSkill}`).sort()).toEqual([
      'caocao:hujia',
      'caopi:songwei',
      'liubei:jijiang',
      'liushan:ruoyu',
      'sunquan:jiuyuan',
      'yuanshao:xueyi',
      'zhangjiao:huangtian',
    ]);
  });

  it('按 key 查得到，查不到返回 undefined', () => {
    expect(generalOf('caocao')?.name).toBe('曹操');
    expect(generalOf('caocao')?.lordSkill).toBe('hujia');
    expect(generalOf('not-a-general')).toBeUndefined();
  });
});

describe('选将', () => {
  const setup = (count: number, seed = 1, lordSeat = 0) => {
    const context = makeRoom(seed, seats(count), 40, {
      init: (player, index) => {
        player.role = index === lordSeat ? Role.Lord : Role.Loyalist;
      },
    });
    // 记录每次询问的候选与**被问者**，供断言（「先问谁」只能靠后者验）
    const asked: ChoiceRequest[] = [];
    const askedBy: Player[] = [];
    for (const player of context.room.players) {
      player.agent = pickAgent((req, asker) => {
        asked.push(req);
        askedBy.push(asker);
        return req.choices[0] ?? '';
      });
    }
    return { ...context, asked, askedBy };
  };

  it('主公先选且候选 5 张，其余各 4 张', async () => {
    const { room, asked } = setup(3);

    await selectGenerals(room, room.players);

    expect(asked).toHaveLength(3);
    expect(asked[0]?.choices).toHaveLength(5);
    expect(asked[1]?.choices).toHaveLength(4);
    expect(asked[2]?.choices).toHaveLength(4);
  });

  it('主公不在 0 号位时也先被问，且候选 5 张', async () => {
    // 上面那条用例的主公恰好坐在 0 号位，此时「主公先选」的重排恒等于不重排。
    // 这条把主公挪到 1 号位，「先问谁」才真正可证伪。
    const { room, asked, askedBy } = setup(3, 1, 1);

    await selectGenerals(room, room.players);

    expect(room.players[1]?.isLord).toBe(true);
    expect(askedBy[0]).toBe(room.players[1]);
    expect(asked[0]?.choices).toHaveLength(5);
    expect(asked[1]?.choices).toHaveLength(4);
  });

  it('选走的不再出现在别人的候选里', async () => {
    const { room, asked } = setup(3);

    await selectGenerals(room, room.players);

    const picked = asked.map((req) => req.choices[0]);
    const second = asked[1]?.choices ?? [];
    const third = asked[2]?.choices ?? [];
    expect(second).not.toContain(picked[0]);
    expect(third).not.toContain(picked[0]);
    expect(third).not.toContain(picked[1]);
  });

  it('同一个种子选出同一批将', async () => {
    const a = setup(4, 9);
    const b = setup(4, 9);

    await selectGenerals(a.room, a.room.players);
    await selectGenerals(b.room, b.room.players);

    expect(a.asked.map((req) => req.choices)).toEqual(b.asked.map((req) => req.choices));
    expect(a.room.players.map((player) => player.generalId)).toEqual(
      b.room.players.map((player) => player.generalId),
    );
  });

  it('属性落位：key / 势力 / 性别 / 体力', async () => {
    const { room, asked } = setup(2);

    await selectGenerals(room, room.players);

    // 不去强求抽到某个具体武将（那是洗牌的事），对**实际抽到的**断言落位
    const lord = room.players[0]!;
    const other = room.players[1]!;
    const lordPick = asked[0]?.choices[0] ?? '';
    const otherPick = asked[1]?.choices[0] ?? '';
    const lordEntry = generalOf(lordPick);
    const otherEntry = generalOf(otherPick);

    expect(lord.generalId).toBe(lordPick);
    expect(lord.kingdom).toBe(lordEntry?.kingdom);
    expect(lord.gender).toBe(lordEntry?.gender);
    // 主公在武将的上限之上多 1（`applyLordBonus`）
    expect(lord.maxHp).toBe((lordEntry?.maxHp ?? 0) + 1);
    expect(lord.hp).toBe(lord.maxHp);

    expect(other.generalId).toBe(otherPick);
    expect(other.kingdom).toBe(otherEntry?.kingdom);
    expect(other.gender).toBe(otherEntry?.gender);
    expect(other.maxHp).toBe(otherEntry?.maxHp); // 非主公不加
    expect(other.hp).toBe(other.maxHp);
  });

  it('主公的体力上限比同一个武将的非主公多 1', async () => {
    // **单人局 + 同种子**：只有一个玩家时询问顺序不会变，候选的前几张相同 → 抽到同一个武将。
    // （若用两人局对调身份，询问顺序也会跟着换，抽到的将就不同了——不能用那种对照。）
    const asLord = setup(1, 9);
    const asPlain = setup(1, 9);
    asPlain.room.players[0]!.role = Role.Loyalist;

    await selectGenerals(asLord.room, asLord.room.players);
    await selectGenerals(asPlain.room, asPlain.room.players);

    const lord = asLord.room.players[0]!;
    const plain = asPlain.room.players[0]!;
    expect(lord.generalId).toBe(plain.generalId);
    expect(lord.maxHp).toBe(plain.maxHp + 1);
    expect(lord.hp).toBe(lord.maxHp);
    expect(plain.hp).toBe(plain.maxHp);
  });

  it('人比武将多时按剩余量给，且每人至少还能选到一个', async () => {
    // 20 人 × 4~5 张 > 51 张池子 → 后段一定遇到「池子不够」
    const { room, asked } = setup(20);

    await expect(selectGenerals(room, room.players)).resolves.toBeUndefined();

    expect(asked).toHaveLength(20);
    // 每人 2 张（floor(51 / 20) = 2），主公也不例外——先保证「人人有得选」
    for (const req of asked) expect(req.choices.length).toBe(2);
    expect(room.players.every((player) => player.generalId !== '')).toBe(true);
    // 选出的 20 个互不重复且都来自 51 将池
    const picked = room.players.map((player) => player.generalId);
    expect(new Set(picked).size).toBe(20);
    expect(picked.every((key) => generalOf(key) !== undefined)).toBe(true);
  });

  it('全池随机：1v1 的候选不缩池、不设主公白名单——多个种子能抽到非主公将，也能抽到四大主公将', async () => {
    const seen = new Set<string>();
    let nonLordCandidates = 0;
    for (let seed = 0; seed < 60; seed += 1) {
      const { room, asked } = setup(2, seed, seed % 2);
      await selectGenerals(room, room.players);
      for (const req of asked) {
        expect(req.choices).toHaveLength(5);
        for (const choice of req.choices) {
          seen.add(choice);
          if (!generalOf(choice)?.lordSkill) nonLordCandidates += 1;
        }
      }
    }
    // 60 个种子 × 2 人 × 5 候选，足够覆盖全池 51 将
    expect(nonLordCandidates).toBeGreaterThan(0);
    expect([...seen].sort()).toEqual(GENERAL_TABLE.map((entry) => entry.objectName).sort());
  });

  it('最小 AI 也能完成选将', async () => {
    const { room } = makeRoom(3, seats(3), 40, {
      init: (player, index) => {
        player.role = index === 0 ? Role.Lord : Role.Loyalist;
      },
    });
    // 全部用默认 AiAgent（askForChoice 是 rng.pick）
    await selectGenerals(room, room.players);

    for (const player of room.players) {
      expect(player.generalId).not.toBe('');
      expect(player.kingdom).toBeDefined();
      expect(player.maxHp).toBeGreaterThan(0);
    }
  });
});
