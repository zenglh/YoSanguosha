import { describe, expect, it } from 'vitest';
import {
  CARD_TABLE,
  EQUIP_TABLE,
  GENERAL_TABLE,
  EquipSlot,
  Gender,
  Kingdom,
  Role,
  equipOf,
  generalOf,
  landGeneral,
} from '../src/engine';
import rawSkills from '../src/data/skills.json';
import { makeRoom } from './helpers';

/**
 * 标准版数据回归（2026-12-28 官方核对后新增；口径见
 * `docs/decisions/20261228-标准版数据口径与纠错.md`）。
 *
 * 面向数据事实：牌表组成、牌面文案的关键规则、装备槽位与坐骑方向、将池来源与经典标准
 * 25 将属性、主公技文案。规则行为仍由各自的引擎用例覆盖，这里不改也不重复实现判据。
 */

const countBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
};

const cardsOf = (objectName: string) => CARD_TABLE.filter((card) => card.objectName === objectName);

/** 同一 objectName 的所有实体共用一份 desc；返回它并顺带核对副本一致。 */
const descOf = (objectName: string): string => {
  const entries = cardsOf(objectName);
  expect(entries.length, `${objectName} 不在牌表里`).toBeGreaterThan(0);
  const desc = entries[0]?.desc ?? '';
  for (const entry of entries) {
    expect(entry.desc, `${objectName} 的副本 desc 不一致`).toBe(desc);
  }
  return desc;
};

const skillDesc = (objectName: string): string => {
  const entries = rawSkills as Array<{ objectName: string; name: string; desc: string }>;
  return entries.find((entry) => entry.objectName === objectName)?.desc ?? '';
};

describe('标准版数据：108 张牌表', () => {
  it('总计 108 张：基本 53 / 锦囊 36 / 装备 19；杀 30 / 闪 15 / 桃 8', () => {
    expect(CARD_TABLE).toHaveLength(108);
    expect(Object.fromEntries(countBy(CARD_TABLE, (card) => card.type))).toEqual({
      basic: 53,
      trick: 36,
      equip: 19,
    });
    expect(Object.fromEntries(countBy(CARD_TABLE, (card) => card.suit))).toEqual({
      spade: 27,
      heart: 27,
      club: 27,
      diamond: 27,
    });
    expect(cardsOf('slash')).toHaveLength(30);
    expect(cardsOf('jink')).toHaveLength(15);
    expect(cardsOf('peach')).toHaveLength(8);
  });

  it('32 个牌型逐个计数与官方标准版 108 张（含 4 张 EX）一致', () => {
    expect(Object.fromEntries(countBy(CARD_TABLE, (card) => card.objectName))).toEqual({
      // 基本牌 53
      slash: 30,
      jink: 15,
      peach: 8,
      // 锦囊牌 36（普通非延时 31 + 延时 5）
      dismantlement: 6,
      snatch: 5,
      ex_nihilo: 4,
      nullification: 4,
      savage_assault: 3,
      duel: 3,
      indulgence: 3,
      collateral: 2,
      amazing_grace: 2,
      lightning: 2,
      god_salvation: 1,
      archery_attack: 1,
      // 装备牌 19（武器 10 + 防具 3 + 坐骑 6）
      Crossbow: 2,
      EightDiagram: 2,
      DoubleSword: 1,
      IceSword: 1,
      QinggangSword: 1,
      Blade: 1,
      Spear: 1,
      Axe: 1,
      Halberd: 1,
      KylinBow: 1,
      RenwangShield: 1,
      JueYing: 1,
      DiLu: 1,
      ZhuaHuangFeiDian: 1,
      ChiTu: 1,
      DaYuan: 1,
      ZiXing: 1,
    });
  });

  it('32 个牌型的 desc 全部非空；同 objectName 副本完全一致；无模板占位残留', () => {
    expect(new Set(CARD_TABLE.map((card) => card.objectName)).size).toBe(32);
    const byName = new Map<string, Set<string>>();
    for (const card of CARD_TABLE) {
      expect(card.desc.trim().length, `${card.objectName} 的 desc 为空`).toBeGreaterThan(0);
      expect(card.desc, `${card.objectName} 残留模板占位`).not.toMatch(/An|Bn|目标角色的序号/);
      const descs = byName.get(card.objectName) ?? new Set<string>();
      descs.add(card.desc);
      byName.set(card.objectName, descs);
    }
    expect(byName.size).toBe(32);
    for (const [objectName, descs] of byName) {
      expect(descs.size, `${objectName} 的副本 desc 应完全一致`).toBe(1);
    }
  });
});

describe('标准版数据：牌面文案按官方经典标准纠正', () => {
  it('桃：出牌阶段只能对自己使用；对他人使用只在濒死时', () => {
    expect(cardsOf('peach')).toHaveLength(8);
    const desc = descOf('peach');
    expect(desc).not.toContain('包括你在内');
    expect(desc).toContain(
      '使用方法Ⅰ：\n使用时机：出牌阶段。\n使用目标：你（须已受伤）。\n作用效果：你回复1点体力。',
    );
    expect(desc).toContain(
      '使用方法Ⅱ：\n使用时机：当一名角色处于濒死状态时。\n使用目标：一名处于濒死状态的角色。\n作用效果：目标角色回复1点体力。',
    );
  });

  it('无中生有：只对自己使用，自己摸两张', () => {
    expect(cardsOf('ex_nihilo')).toHaveLength(4);
    const desc = descOf('ex_nihilo');
    expect(desc).toBe('使用时机：出牌阶段。\n使用目标：你。\n作用效果：你摸两张牌。');
    expect(desc).not.toContain('包括你在内');
    expect(desc).not.toContain('目标角色摸两张牌');
  });

  it('无懈可击：抵消锦囊效果，也能抵消另一张【无懈可击】（反无懈链）', () => {
    expect(cardsOf('nullification')).toHaveLength(4);
    const desc = descOf('nullification');
    expect(desc).toBe(
      '使用时机：当一张锦囊牌对一名角色生效前，或当另一张【无懈可击】生效前。\n使用目标：此牌。\n作用效果：抵消此牌对该角色产生的效果；或抵消另一张【无懈可击】的效果。',
    );
    expect(desc).toContain('抵消另一张【无懈可击】的效果');
    expect(desc).not.toContain('作用效果：抵消此锦囊牌。');
  });

  it('闪电：延时置入自己判定区；按持有者判定，命中弃置，未命中移交给下一位角色', () => {
    expect(cardsOf('lightning')).toHaveLength(2);
    const desc = descOf('lightning');
    expect(desc).toBe(
      '使用时机：出牌阶段。\n使用类型：延时锦囊。\n使用目标：你。\n作用效果：将此【闪电】置入你的判定区。在此牌持有者的判定阶段进行判定：若结果为黑桃2~9，当前回合角色（即持有者）受到3点无来源的雷电伤害，将此【闪电】置入弃牌堆；否则将此【闪电】移动到下一位角色的判定区。',
    );
    expect(desc).toContain('使用类型：延时锦囊');
    expect(desc).toContain('使用目标：你');
    expect(desc).toContain('将此【闪电】置入你的判定区');
    expect(desc).toContain('在此牌持有者的判定阶段进行判定');
    expect(desc).toContain('当前回合角色（即持有者）受到3点无来源的雷电伤害');
    expect(desc).toContain('将此【闪电】置入弃牌堆');
    expect(desc).toContain('否则将此【闪电】移动到下一位角色的判定区');
    expect(desc).not.toContain('在你的判定阶段进行判定');
  });

  it('乐不思蜀：延时置入目标判定区，其判定阶段判定，不为红桃跳过下一个出牌阶段', () => {
    expect(cardsOf('indulgence')).toHaveLength(3);
    const desc = descOf('indulgence');
    expect(desc).toContain('使用类型：延时锦囊');
    expect(desc).toContain('使用目标：一名其他角色');
    expect(desc).toContain('将此【乐不思蜀】置入其判定区');
    expect(desc).toContain('在其判定阶段进行判定');
    expect(desc).toContain('若结果不为红桃，其跳过下一个出牌阶段');
  });

  it('闪：需要使用或打出【闪】时响应，抵消以你为目标的【杀】或【万箭齐发】等', () => {
    expect(cardsOf('jink')).toHaveLength(15);
    const desc = descOf('jink');
    expect(desc).toContain('当你需要使用或打出【闪】时');
    expect(desc).toContain('万箭齐发');
    expect(desc).toMatch(/抵消以你为目标的【杀】或【万箭齐发】等效果/);
    expect(desc).not.toContain('作用效果：抵消此【杀】。');
  });

  it('杀：目标是攻击范围内的一名其他角色；保留出牌阶段限一次与 1 点伤害', () => {
    expect(cardsOf('slash')).toHaveLength(30);
    const desc = descOf('slash');
    expect(desc).toBe(
      '使用时机：出牌阶段限一次。\n使用目标：你攻击范围内的一名其他角色。\n作用效果：你对目标角色造成1点伤害。',
    );
    expect(desc).not.toContain('使用目标：你攻击范围内的一名角色。');
  });

  it('诸葛连弩：锁定技，使用【杀】无次数限制；攻击范围 1 保留', () => {
    expect(cardsOf('Crossbow')).toHaveLength(2);
    const desc = descOf('Crossbow');
    expect(desc).toContain('攻击范围：1');
    expect(desc).toContain('锁定技，你使用【杀】无次数限制');
  });

  it('方天画戟：锁定技；最后手牌【杀】额定目标数上限+2；攻击范围 4 保留', () => {
    expect(cardsOf('Halberd')).toHaveLength(1);
    const desc = descOf('Halberd');
    expect(desc).toBe(
      '攻击范围：4\n技能：锁定技，当你使用【杀】时，若你使用的【杀】是你最后的手牌，此【杀】额定目标数上限+2。',
    );
    expect(desc).toContain('锁定技');
    expect(desc).toContain('额定目标数上限+2');
    expect(desc).not.toContain('技能：当你使用【杀】时');
  });

  it('六匹坐骑 desc 非空，方向与槽位一致且不写反', () => {
    for (const horse of ['JueYing', 'DiLu', 'ZhuaHuangFeiDian']) {
      expect(equipOf(horse)?.slot, horse).toBe(EquipSlot.DefensiveHorse);
      const desc = descOf(horse);
      expect(desc, horse).toBe('其他角色计算与你的距离时，始终+1。');
      expect(desc, horse).not.toContain('-1');
    }
    for (const horse of ['ChiTu', 'DaYuan', 'ZiXing']) {
      expect(equipOf(horse)?.slot, horse).toBe(EquipSlot.OffensiveHorse);
      const desc = descOf(horse);
      expect(desc, horse).toBe('你计算与其他角色的距离时，始终-1。');
      expect(desc, horse).not.toContain('+1');
    }
  });

  it('五谷丰登：从牌堆顶亮出现存角色数 X 张，每名目标角色选择并获得其中一张，余牌进弃牌堆', () => {
    expect(cardsOf('amazing_grace')).toHaveLength(2);
    const desc = descOf('amazing_grace');
    expect(desc).toBe(
      '使用时机：出牌阶段。\n使用目标：所有角色。\n执行动作：当你使用此牌时，你从牌堆顶亮出X张牌（X为现存角色数）。\n作用效果：每名目标角色选择并获得其中一张。结算结束时，未被获得的亮出牌置入弃牌堆。',
    );
    expect(desc).toContain('你从牌堆顶亮出X张牌（X为现存角色数）');
    expect(desc).toContain('每名目标角色选择并获得其中一张');
    expect(desc).toContain('结算结束时，未被获得的亮出牌置入弃牌堆');
    expect(desc).not.toContain('全场角色数');
    expect(desc).not.toContain('你从亮出牌堆顶');
  });

  it('借刀杀人：自然牌面文字写清武器、杀目标（可指定自己）与不出的代价；无 An/Bn 占位', () => {
    expect(cardsOf('collateral')).toHaveLength(2);
    const desc = descOf('collateral');
    expect(desc).toBe(
      '使用时机：出牌阶段。\n使用目标：一名装备区里有武器牌的其他角色（其攻击范围内须有另一名可成为【杀】目标的角色）。\n作用效果：你指定其攻击范围内的另一名角色（该角色可以是使用者自己）为【杀】的目标，令其对该角色使用【杀】；若其未使用【杀】，则其将装备区里的武器牌交给你。',
    );
    expect(desc).not.toMatch(/An|Bn|目标角色的序号/);
    expect(desc).toContain('装备区里有武器牌');
    expect(desc).toContain('攻击范围内');
    expect(desc).toContain('可成为【杀】目标');
    expect(desc).toContain('你指定其攻击范围内的另一名角色（该角色可以是使用者自己）为【杀】的目标');
    expect(desc).toContain('令其对该角色使用【杀】');
    expect(desc).toContain('若其未使用【杀】');
    expect(desc).toContain('武器牌交给你');
  });
});

describe('标准版数据：装备元数据', () => {
  it('17 个装备牌型：9 武器 / 2 防具 / 3 防御马 / 3 进攻马；牌表 19 张装备实体', () => {
    expect(EQUIP_TABLE).toHaveLength(17);
    expect(Object.fromEntries(countBy(EQUIP_TABLE, (entry) => entry.slot))).toEqual({
      weapon: 9,
      armor: 2,
      defensiveHorse: 3,
      offensiveHorse: 3,
    });
    expect(CARD_TABLE.filter((card) => card.type === 'equip')).toHaveLength(19);
    const equipNames = EQUIP_TABLE.map((entry) => entry.objectName).sort();
    const cardEquipNames = [
      ...new Set(CARD_TABLE.filter((card) => card.type === 'equip').map((card) => card.objectName)),
    ].sort();
    expect(cardEquipNames).toEqual(equipNames);
  });
});

/**
 * 身份局经典标准版 25 将（四国 7/7/8/3）：`[key, 势力, 性别, 体力上限, 主公技]`。
 * 体力取身份局经典值，不取国战 2.5 阴阳鱼折算——关羽、吕布都是 4，不是 5。
 */
const CLASSIC_25: [string, Kingdom, Gender, number, string][] = [
  ['caocao', 'wei', 'male', 4, 'hujia'],
  ['simayi', 'wei', 'male', 3, ''],
  ['xiahoudun', 'wei', 'male', 4, ''],
  ['zhangliao', 'wei', 'male', 4, ''],
  ['xuchu', 'wei', 'male', 4, ''],
  ['guojia', 'wei', 'male', 3, ''],
  ['zhenji', 'wei', 'female', 3, ''],
  ['liubei', 'shu', 'male', 4, 'jijiang'],
  ['guanyu', 'shu', 'male', 4, ''],
  ['zhangfei', 'shu', 'male', 4, ''],
  ['zhugeliang', 'shu', 'male', 3, ''],
  ['zhaoyun', 'shu', 'male', 4, ''],
  ['machao', 'shu', 'male', 4, ''],
  ['huangyueying', 'shu', 'female', 3, ''],
  ['sunquan', 'wu', 'male', 4, 'jiuyuan'],
  ['ganning', 'wu', 'male', 4, ''],
  ['lvmeng', 'wu', 'male', 4, ''],
  ['huanggai', 'wu', 'male', 4, ''],
  ['zhouyu', 'wu', 'male', 3, ''],
  ['daqiao', 'wu', 'female', 3, ''],
  ['luxun', 'wu', 'male', 3, ''],
  ['sunshangxiang', 'wu', 'female', 3, ''],
  ['huatuo', 'qun', 'male', 3, ''],
  ['lvbu', 'qun', 'male', 4, ''],
  ['diaochan', 'qun', 'female', 3, ''],
];

/**
 * 神话再临风火林山 26 人：风 7（含张角）、火 8、林 7、山 4。owner 2026-12-28 精简后，
 * 将池 = 经典标准 25 + 风火林山 26 = 51；国战标准版新增 9 人已删除。
 */
const FENGHUOLINSHAN_26: string[] = [
  // 风 7
  'xiahouyuan', 'caoren', 'huangzhong', 'weiyan', 'xiaoqiao', 'zhoutai', 'zhangjiao',
  // 火 8
  'dianwei', 'xunyu', 'pangtong', 'wolong', 'taishici', 'yuanshao', 'yanliangwenchou', 'pangde',
  // 林 7
  'xuhuang', 'caopi', 'menghuo', 'zhurong', 'sunjian', 'lusu', 'jiaxu',
  // 山 4
  'zhanghe', 'liushan', 'erzhang', 'caiwenji',
];

/** 已从将池删除的 9 名国战标准版新增将（objectName 以数据为准） */
const REMOVED_9: string[] = [
  'yuejin', 'ganfuren', 'dingfeng', 'mateng', 'kongrong', 'jiling', 'tianfeng', 'panfeng', 'zoushi',
];

describe('标准版数据：武将池与体力上限', () => {
  it('将池 51 人：魏 14、蜀 14、吴 14、群 9（经典标准 25 + 风火林山 26）', () => {
    expect(GENERAL_TABLE).toHaveLength(51);
    expect(Object.fromEntries(
      Object.values(Kingdom).map((kingdom) => [
        kingdom,
        GENERAL_TABLE.filter((entry) => entry.kingdom === kingdom).length,
      ]),
    )).toEqual({ wei: 14, shu: 14, wu: 14, qun: 9 });
    expect(new Set(GENERAL_TABLE.map((entry) => entry.objectName)).size).toBe(51);
    // 25 + 26 恰好组成 51，两份名单互不相交、无遗漏无多出
    const classicKeys = CLASSIC_25.map(([key]) => key);
    expect(FENGHUOLINSHAN_26).toHaveLength(26);
    expect(new Set(FENGHUOLINSHAN_26).size).toBe(26);
    expect(classicKeys.filter((key) => FENGHUOLINSHAN_26.includes(key))).toEqual([]);
    expect([...GENERAL_TABLE.map((entry) => entry.objectName)].sort()).toEqual(
      [...classicKeys, ...FENGHUOLINSHAN_26].sort(),
    );
  });

  it('被删的 9 名国战新增将不在池里；张角（风包）保留；于吉/董卓/邓艾/姜维/孙策/左慈本就不补', () => {
    expect(REMOVED_9).toHaveLength(9);
    for (const key of REMOVED_9) {
      expect(generalOf(key), key).toBeUndefined();
      expect(GENERAL_TABLE.some((entry) => entry.objectName === key), key).toBe(false);
    }
    expect(generalOf('zhangjiao')?.name).toBe('张角');
    for (const key of ['yuji', 'dongzhuo', 'dengai', 'jiangwei', 'sunce', 'zuoci']) {
      expect(generalOf(key), key).toBeUndefined();
    }
  });

  it('身份局经典标准 25 将全部仍在且逐人属性正确：关羽、吕布 maxHp=4，其余 23 人同官方', () => {
    expect(CLASSIC_25).toHaveLength(25);
    for (const [key, kingdom, gender, maxHp, lordSkill] of CLASSIC_25) {
      const entry = generalOf(key);
      expect(entry, key).toBeDefined();
      expect(entry?.kingdom, key).toBe(kingdom);
      expect(entry?.gender, key).toBe(gender);
      expect(entry?.maxHp, key).toBe(maxHp);
      expect(entry?.lordSkill ?? '', key).toBe(lordSkill);
      // 经典标准 25 将里批1后已绑定一般技能者（其余仍待后续批次）
            const expectedSkills: Record<string, string[]> = {
        caocao: ['jianxiong'],
        simayi: ['fankui', 'guicai'],
        xiahoudun: ['ganglie'],
        xuchu: ['luoyi'],
        guojia: ['tiandu', 'yiji'],
        zhenji: ['luoshen', 'qingguo'],
        zhangfei: ['paoxiao'],
        zhugeliang: ['kongcheng', 'guanxing'],
        machao: ['mashu', 'tieqi'],
        huangyueying: ['qicai', 'jizhi'],
        lvmeng: ['keji'],
        zhouyu: ['yingzi', 'fanjian'],
        luxun: ['qianxun', 'lianying'],
        diaochan: ['biyue', 'lijian'],
        xiaoqiao: ['hongyan', 'tianxiang'],
        sunshangxiang: ['xiaoji', 'jieyin'],
        caopi: ['xingshang'],
        xunyu: ['jieming', 'quhu'],
        dianwei: ['qiangxi'],
        liubei: ['rende'],
        sunquan: ['zhiheng'],
        huanggai: ['kurou'],
        guanyu: ['wusheng'],
        zhaoyun: ['longdan'],
        lvbu: ['wushuang'],
        ganning: ['qixi'],
        daqiao: ['guose', 'liuli'],
        huatuo: ['jijiu', 'qingnang'],
        yuanshao: ['luanji'],
        jiaxu: ['weimu', 'wansha', 'luanwu'],
        zhangliao: ['tuxi'],
        xiahouyuan: ['shensu'],
        sunjian: ['yinghun'],
      };
      expect(entry?.skills, key).toEqual(expectedSkills[key]);
    }
    expect(generalOf('guanyu')?.maxHp).toBe(4);
    expect(generalOf('lvbu')?.maxHp).toBe(4);
    expect(generalOf('machao')?.name).toBe('马超');
    expect(generalOf('machao')?.maxHp).toBe(4);
    expect(generalOf('machao')?.skills).toEqual(['mashu', 'tieqi']);
    expect(generalOf('zhangfei')?.name).toBe('张飞');
    expect(generalOf('zhangfei')?.maxHp).toBe(4);
    expect(generalOf('zhangfei')?.skills).toEqual(['paoxiao']);
  });

  it('51 将体力分布：3 体力 22 人、4 体力 29 人、无 5 体力', () => {
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp === 3)).toHaveLength(22);
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp === 4)).toHaveLength(29);
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp === 5)).toEqual([]);
    expect(GENERAL_TABLE.filter((entry) => entry.maxHp !== 3 && entry.maxHp !== 4)).toEqual([]);
  });

  it('风火林山 26 将的体力/势力与风火林山归属一致（抽查边界将：张角、庞德、蔡文姬、卧龙）', () => {
    expect(generalOf('zhangjiao')).toMatchObject({ kingdom: 'qun', maxHp: 3, lordSkill: 'huangtian' });
    expect(generalOf('pangde')).toMatchObject({ kingdom: 'qun', maxHp: 4 });
    expect(generalOf('caiwenji')).toMatchObject({ kingdom: 'qun', maxHp: 3, gender: 'female' });
    expect(generalOf('wolong')).toMatchObject({ kingdom: 'shu', maxHp: 3 });
    expect(generalOf('erzhang')).toMatchObject({ kingdom: 'wu', maxHp: 3 });
    expect(generalOf('xiahouyuan')).toMatchObject({ kingdom: 'wei', maxHp: 4 });
  });

  const landed = (key: string, role?: Role) => {
    const { room } = makeRoom(1, ['P0'], 10);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');
    if (role !== undefined) player.role = role;
    landGeneral(player, key);
    return player;
  };

  it('关羽、吕布非主公落地：体力上限与当前体力都是 4，不带任何主公技', () => {
    for (const key of ['guanyu', 'lvbu']) {
      const player = landed(key, Role.Rebel);
      expect(player.generalId, key).toBe(key);
      expect(player.isLord, key).toBe(false);
      expect(player.maxHp, key).toBe(4);
      expect(player.hp, key).toBe(4);
      expect(player.skills.map((x) => x.name), key).toEqual(key === 'guanyu' ? ['wusheng'] : ['wushuang']); // 关羽有武圣、吕布有无双（批6）；均无主公技
      for (const skill of ['hujia', 'jijiang', 'jiuyuan', 'huangtian']) {
        expect(player.hasSkill(skill), `${key} 不该有 ${skill}`).toBe(false);
      }
    }
  });

  it('关羽、吕布当主公：只吃通用的身份主公 +1（4→5），仍不获得任何主公技', () => {
    for (const key of ['guanyu', 'lvbu']) {
      const player = landed(key, Role.Lord);
      expect(player.isLord, key).toBe(true);
      expect(player.maxHp, key).toBe(5);
      expect(player.hp, key).toBe(5);
      expect(player.skills.map((x) => x.name), key).toEqual(key === 'guanyu' ? ['wusheng'] : ['wushuang']); // 无任何主公技；一般技能武圣/无双照常
    }
  });
});

describe('标准版数据：已实装一般武将技能（批7后 80 条）', () => {
  it('skills.json：七主公技 + 78 个一般技能 key（共 85 条，无重复，中文名/经典描述齐全）', () => {
    const entries = rawSkills as Array<{ objectName: string; name: string; desc: string }>;
    expect(entries).toHaveLength(85);
        expect(entries.map((entry) => entry.objectName)).toEqual([
      'hujia', 'jijiang', 'jiuyuan', 'huangtian', 'mashu', 'tieqi', 'paoxiao', 'fankui', 'tiandu', 'qicai',
      'liegong', 'kuanggu', 'mengjin', 'yingzi', 'biyue', 'keji', 'kongcheng', 'qianxun', 'weimu', 'xueyi',
      'guicai', 'guidao', 'jianxiong', 'ganglie', 'luoyi', 'yiji', 'luoshen', 'jizhi', 'jieming', 'leiji',
      'hongyan', 'xingshang', 'xiaoji', 'lianying', 'tuxi', 'shensu', 'xiangle', 'wansha', 'huoshou',
      'zaiqi', 'juxiang', 'yinghun', 'qingguo', 'wusheng', 'longdan', 'bazhen', 'kanpo', 'qixi', 'guose',
      'jijiu', 'luanji', 'shuangxiong',
      'zhiheng', 'kurou', 'fanjian', 'jieyin', 'zhijian', 'qingnang', 'qiangxi', 'rende',
      'quhu', 'lieren', 'tianyi', 'liuli', 'tianxiang', 'haoshi', 'dimeng', 'guzheng', 'wushuang', 'lijian', 'luanwu',
      'songwei', 'ruoyu', 'niepan', 'fangzhu', 'jushou', 'beige', 'duanchang', 'fangquan', 'qiaobian',
      'buqu', 'guanxing', 'duanliang', 'lianhuan', 'huoji',
    ]);
    const byKey = new Map(entries.map((entry) => [entry.objectName, entry]));
    expect(byKey.get('mashu')).toEqual({ objectName: 'mashu', name: '马术', desc: '锁定技，你与其他角色的距离-1。' });
    expect(byKey.get('tieqi')).toEqual({
      objectName: 'tieqi',
      name: '铁骑',
      desc: '每当你使用【杀】指定一个目标后，你可以判定，若结果为红色，其不能使用【闪】响应此【杀】。',
    });
    expect(byKey.get('paoxiao')).toEqual({ objectName: 'paoxiao', name: '咆哮', desc: '锁定技，你使用【杀】无次数限制。' });
    const batch2a: Record<string, string> = {
      guicai: '鬼才', guidao: '鬼道', jianxiong: '奸雄', ganglie: '刚烈', luoyi: '裸衣',
      yiji: '遗计', luoshen: '洛神', jizhi: '集智', jieming: '节命', leiji: '雷击',
    };
    for (const [key, name] of Object.entries(batch2a)) {
      const entry = byKey.get(key);
      expect(entry?.name, key).toBe(name);
      expect(entry?.desc.length, key).toBeGreaterThan(8);
      expect(entry?.desc, key).not.toMatch(/[a-z]{3,}/);
    }
    expect(byKey.get('yiji')?.desc).toContain('摸两张牌');
    expect(byKey.get('luoshen')?.desc).toContain('立即获得');
    expect(byKey.get('jizhi')?.desc).toContain('非延时类锦囊');
    expect(byKey.get('jieming')?.desc).toContain('体力上限');
    expect(byKey.get('leiji')?.desc).toContain('2点雷电伤害');
    // key 沿用参照仓库：tieqi（不是 tieji）/ mashu / paoxiao
    const batch7: Record<string, string> = {
      songwei: '颂威', ruoyu: '若愚', niepan: '涅槃', fangzhu: '放逐', jushou: '据守',
      beige: '悲歌', duanchang: '断肠', fangquan: '放权', qiaobian: '巧变',
    };
    for (const [key, name] of Object.entries(batch7)) {
      const entry = byKey.get(key);
      expect(entry?.name, key).toBe(name);
      expect(entry?.desc.length, key).toBeGreaterThan(8);
      expect(entry?.desc, key).not.toMatch(/[a-z]{3,}/);
    }
    const batch8: Record<string, string> = {
      buqu: '不屈', guanxing: '观星', duanliang: '断粮', lianhuan: '连环', huoji: '火计',
    };
    for (const [key, name] of Object.entries(batch8)) {
      const entry = byKey.get(key);
      expect(entry?.name, key).toBe(name);
      expect(entry?.desc.length, key).toBeGreaterThan(12);
      expect(entry?.desc, key).not.toMatch(/[a-z]{3,}/);
    }
    expect(generalOf('tieji')).toBeUndefined();
    expect(entries.some((entry) => entry.objectName === 'tieji')).toBe(false);
  });

  it('批8后 51 将全部绑定一般 skills（多技能将列全已装项）；无白板；7 个 lordSkill 由 lordSkill 承载', () => {
    const bound = GENERAL_TABLE.filter((entry) => entry.skills?.length);
    expect(bound).toHaveLength(51);
        expect(Object.fromEntries(bound.map((entry) => [entry.objectName, entry.skills]))).toEqual({
      caocao: ['jianxiong'],
      simayi: ['fankui', 'guicai'],
      xiahoudun: ['ganglie'],
      zhangliao: ['tuxi'],
      xuchu: ['luoyi'],
      guojia: ['tiandu', 'yiji'],
      zhenji: ['luoshen', 'qingguo'],
      xiahouyuan: ['shensu'],
      xunyu: ['jieming', 'quhu'],
      caopi: ['xingshang', 'fangzhu'],
      caoren: ['jushou'],
      caiwenji: ['beige', 'duanchang'],
      pangtong: ['lianhuan', 'niepan'],
      zhanghe: ['qiaobian'],
      guanyu: ['wusheng'],
      zhangfei: ['paoxiao'],
      zhugeliang: ['kongcheng', 'guanxing'],
      zhaoyun: ['longdan'],
      machao: ['mashu', 'tieqi'],
      huangyueying: ['qicai', 'jizhi'],
      huangzhong: ['liegong'],
      weiyan: ['kuanggu'],
      wolong: ['bazhen', 'kanpo', 'huoji'],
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
      sunjian: ['yinghun'],
      xiaoqiao: ['hongyan', 'tianxiang'],
      huatuo: ['jijiu', 'qingnang'],
      dianwei: ['qiangxi'],
      liubei: ['rende'],
      lusu: ['haoshi', 'dimeng'],
      erzhang: ['zhijian', 'guzheng'],
      diaochan: ['biyue', 'lijian'],
      lvbu: ['wushuang'],
      yuanshao: ['luanji'],
      yanliangwenchou: ['shuangxiong'],
      jiaxu: ['weimu', 'wansha', 'luanwu'],
      pangde: ['mashu', 'mengjin'],
      zhangjiao: ['leiji', 'guidao'],
      xuhuang: ['duanliang'],
      zhoutai: ['buqu'],
    });
    expect(GENERAL_TABLE.filter((entry) => !entry.skills?.length).map((entry) => entry.objectName).sort()).toEqual([]);
    expect(generalOf('yuanshao')?.lordSkill).toBe('xueyi');
    expect(generalOf('yuanshao')?.skills).toEqual(['luanji']); // 袁绍主公有血裔，亦有一般技能乱击
    // 张角：一般技能 leiji/guidao 与主公技 huangtian 并存、各归各字段
    expect(generalOf('zhangjiao')?.lordSkill).toBe('huangtian');
    expect(generalOf('zhangjiao')?.skills).toEqual(['leiji', 'guidao']);
    // 曹操：非主公时也有奸雄（普通装进 skills），护驾仍只在 lordSkill
    expect(generalOf('caocao')?.lordSkill).toBe('hujia');
    expect(generalOf('caocao')?.skills).toEqual(['jianxiong']);
    const lordSkills = GENERAL_TABLE.map((entry) => entry.lordSkill).filter(Boolean);
    expect(lordSkills.sort()).toEqual(['huangtian', 'hujia', 'jijiang', 'jiuyuan', 'ruoyu', 'songwei', 'xueyi']);
    // 批7 新主公技与一般技能并存、各归各字段
    expect(generalOf('caopi')).toMatchObject({ lordSkill: 'songwei', skills: ['xingshang', 'fangzhu'] });
    expect(generalOf('liushan')).toMatchObject({ lordSkill: 'ruoyu', skills: ['xiangle', 'fangquan'] });
    for (const entry of GENERAL_TABLE) {
      for (const key of entry.skills ?? []) {
        expect(skillDesc(key), `${key} 应有 skills.json 条目`).not.toBe('');
      }
    }
  });
});

describe('标准版数据：主公技文案', () => {
  it('护驾：官方经典全量，含「需要使用或打出【闪】」两支', () => {
    const desc = skillDesc('hujia');
    expect(desc).toContain('主公技。');
    expect(desc).toContain('当你需要使用或打出【闪】时');
    expect(desc).toContain('令所有其他魏势力角色依次选择是否打出一张【闪】');
    expect(desc).toContain('视为你使用或打出一张【闪】');
  });

  it('激将：官方经典全量，含「需要使用或打出【杀】」两支', () => {
    const desc = skillDesc('jijiang');
    expect(desc).toContain('主公技。');
    expect(desc).toContain('当你需要使用或打出【杀】时');
    expect(desc).toContain('令所有其他蜀势力角色依次选择是否打出一张【杀】');
    expect(desc).toContain('视为你使用或打出此【杀】');
  });

  it('救援、黄天文案保持原样', () => {
    expect(skillDesc('jiuyuan')).toBe('主公技，锁定技。其他吴势力角色对你使用的【桃】回复值 +1。');
    expect(skillDesc('huangtian')).toBe(
      '主公技。其他群势力角色于其出牌阶段限一次，可以交给你一张【闪】或【闪电】。',
    );
  });
});
