import { describe, expect, it } from 'vitest';
import { CardType, Suit } from '../src/engine';
import type { Card, Player } from '../src/engine';
import { chooserOptions } from '../src/web/answer';
import { skillLabel } from '../src/web/names';
import { HUMAN_TIMEOUT_MS, askText } from '../src/web/request';
import type { UiRequest } from '../src/web/request';

/** 界面残留键名（phase23）：技能提示、二选一、区域明牌、主公技横幅全部走中文映射 */

const player = (seat: number, name = `P${seat}`, generalId?: string): Player =>
  ({ seat, name, ...(generalId ? { generalId } : {}) }) as Player;
const card = (id: number, objectName: string, type: CardType = CardType.Basic): Card =>
  ({ id, objectName, suit: Suit.Spade, number: 13, type }) as Card;

describe('技能中文名', () => {
  it('装备技能用装备牌的中文名，主公技用 skills.json', () => {
    expect(skillLabel('EightDiagram')).toBe('八卦阵');
    expect(skillLabel('IceSword')).toBe('寒冰剑');
    expect(skillLabel('Axe')).toBe('贯石斧');
    expect(skillLabel('Spear')).toBe('丈八蛇矛');
    expect(skillLabel('KylinBow')).toBe('麒麟弓');
    expect(skillLabel('Crossbow')).toBe('诸葛连弩');
    expect(skillLabel('hujia')).toBe('护驾');
    expect(skillLabel('huangtian')).toBe('黄天');
    expect(skillLabel('jiuyuan')).toBe('救援');
  });

  it('「是否发动技能」提示是中文名', () => {
    const me = player(0, '你');
    for (const [skill, label] of [
      ['KylinBow', '麒麟弓'],
      ['IceSword', '寒冰剑'],
      ['EightDiagram', '八卦阵'],
      ['Spear', '丈八蛇矛'],
      ['Axe', '贯石斧'],
    ] as const) {
      const banner = askText({ kind: 'skill-invoke', player: me, skill }, me);
      expect(banner.text).toContain(`【${label}】`);
      expect(banner.text).not.toContain(skill);
    }
  });
});

describe('选择面板的中文选项', () => {
  const me = player(0, '你');

  it('从区域里选明牌：选项是中文牌名 + 花色点数，不是 objectName', () => {
    const request: UiRequest = {
      kind: 'card-chosen',
      player: me,
      req: { target: player(1), visible: [card(7, 'Crossbow', CardType.Equip)], handCount: 0, reason: 'dismantlement' },
    };
    const options = chooserOptions(request);
    expect(options?.[0]?.label).toBe('【诸葛连弩】♠K');
    expect(options?.[0]?.label).not.toContain('Crossbow');
  });

  it('雌雄双股剑的二选一是中文动作', () => {
    const request: UiRequest = {
      kind: 'choice',
      player: me,
      req: { skill: 'DoubleSword', choices: ['draw', 'discard'] },
    };
    expect(chooserOptions(request)?.map((option) => option.label)).toEqual([
      '令对方（雌雄双股剑使用者）摸一张牌',
      '弃置自己一张手牌',
    ]);
  });

  it('麒麟弓选马是中文选项', () => {
    const request: UiRequest = {
      kind: 'choice',
      player: me,
      req: { skill: 'KylinBow', choices: ['offensiveHorse', 'defensiveHorse'] },
    };
    expect(chooserOptions(request)?.map((option) => option.label)).toEqual(['弃置进攻马', '弃置防御马']);
  });

  it('二选一横幅写清是哪个技能在选择', () => {
    const banner = askText({ kind: 'choice', player: me, req: { skill: 'DoubleSword', choices: ['draw', 'discard'] } }, me);
    expect(banner.text).toContain('雌雄双股剑');
    expect(banner.tone).toBe('act');
  });
});

describe('主公技询问横幅：来源与受益者', () => {
  const me = player(0, '你');
  const ai = player(1, '电脑1');
  const lord = player(1, '曹操');

  it('护驾：人类被敌方主公要【闪】时写明谁发动了什么、为谁出', () => {
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'jink',
          prompt: 'hujia-jink',
          candidates: [],
          method: 'response',
          context: { kind: 'liege', target: lord, skill: 'hujia' },
        },
      },
      me,
    );
    expect(banner.tone).toBe('act');
    expect(banner.countdownMs).toBe(HUMAN_TIMEOUT_MS);
    expect(banner.text).toContain('曹操');
    expect(banner.text).toContain('【护驾】');
    expect(banner.text).toContain('【闪】');
    expect(banner.text).toContain('视为 曹操 打出');
  });

  it('激将：同样是来源 + 受益者 + 要打的牌', () => {
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'slash',
          prompt: 'jijiang-slash',
          candidates: [],
          method: 'response',
          context: { kind: 'liege', target: player(1, '刘备'), skill: 'jijiang' },
        },
      },
      me,
    );
    expect(banner.text).toContain('刘备');
    expect(banner.text).toContain('【激将】');
    expect(banner.text).toContain('【杀】');
  });

  it('黄天给牌选择：写清是交给哪位受益者；不再出现 jink,lightning 原文', () => {
    const zhangjiao = player(1, '电脑1', 'zhangjiao');
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'jink,lightning',
          prompt: 'huangtian-give',
          candidates: [],
          method: 'use',
          context: { kind: 'tribute', target: zhangjiao, skill: 'huangtian' },
        },
      },
      me,
    );
    expect(banner.text).toContain('请选择要交给电脑1的【闪】或【闪电】');
    expect(banner.text).not.toContain('发动');
    expect(banner.text).not.toContain('jink');
  });

  it('黄天的「是否发动」询问：是**人类自己**发动给持有者，受益者写「电脑1（张角）」', () => {
    const zhangjiao = player(1, '电脑1', 'zhangjiao');
    const banner = askText(
      { kind: 'skill-invoke', player: me, skill: 'huangtian', data: { beneficiary: zhangjiao } },
      me,
    );
    expect(banner.text).toBe('电脑1（张角）的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑1？（确定交出 / 取消拒绝）');
    expect(banner.text).not.toContain('电脑1 发动【黄天】');
    expect(banner.text).not.toContain('huangtian');
    // 受益者即使名字不叫「张角」也要出现玩家名与武将名；现实里持有者是电脑，不是人类
    const nobody = player(1, '电脑1');
    const plain = askText({ kind: 'skill-invoke', player: me, skill: 'huangtian', data: { beneficiary: nobody } }, me);
    expect(plain.text).toContain('电脑1的【黄天】：是否由你发动');
  });

  it('黄天发给别人的非本人视角：等待时写清向谁交牌', () => {
    const zhangjiao = player(1, '电脑1', 'zhangjiao');
    const banner = askText(
      {
        kind: 'card',
        player: ai,
        req: {
          pattern: 'jink,lightning',
          prompt: 'huangtian-give',
          candidates: [],
          method: 'use',
          context: { kind: 'tribute', target: zhangjiao, skill: 'huangtian' },
        },
      },
      me,
    );
    expect(banner.tone).toBe('wait');
    expect(banner.text).toContain('电脑1');
    expect(banner.text).toContain('【闪】或【闪电】');
  });

  it('等待他人响应时也写清来源（AI 被问）', () => {
    const banner = askText(
      {
        kind: 'card',
        player: ai,
        req: {
          pattern: 'jink',
          prompt: 'hujia-jink',
          candidates: [],
          method: 'response',
          context: { kind: 'liege', target: lord, skill: 'hujia' },
        },
      },
      me,
    );
    expect(banner.tone).toBe('wait');
    expect(banner.text).toContain('曹操');
    expect(banner.text).toContain('【护驾】');
  });
});

describe('复验修订：濒死自救 / 被问无懈 / 五谷选牌 / 雌雄措辞一致', () => {
  const me = player(0, '你');
  const ai = player(1, '电脑1');

  it('自己濒死求桃用「请对自己使用【桃】」', () => {
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'peach',
          prompt: 'ask-for-peach',
          candidates: [],
          method: 'use',
          context: { kind: 'rescue', target: me },
        },
      },
      me,
    );
    expect(banner.tone).toBe('danger');
    expect(banner.text).toContain('请对自己使用【桃】');
    expect(banner.text).not.toContain('对其');
    // 等待别人出桃救自己时不自称「其」
    const waiting = askText(
      {
        kind: 'card',
        player: ai,
        req: { pattern: 'peach', prompt: 'ask-for-peach', candidates: [], method: 'use', context: { kind: 'rescue', target: ai } },
      },
      me,
    );
    expect(waiting.text).toContain('自救');
  });

  it('被问无懈可击写清要抵消谁的哪张牌', () => {
    const duel = card(11, 'duel', CardType.Trick);
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'nullification',
          prompt: 'nullification',
          candidates: [],
          method: 'response',
          from: ai,
          context: { kind: 'nullify', target: me, card: duel, from: ai },
        },
      },
      me,
    );
    expect(banner.text).toBe('电脑1 对 你 使用了【决斗】♠K：是否使用【无懈可击】？');
    expect(banner.tone).toBe('act');
    // 无懈友方受益的牌（目标不是自己）
    const ally = player(2, '电脑2');
    const saved = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'nullification',
          prompt: 'nullification-counter',
          candidates: [],
          method: 'response',
          from: ai,
          context: { kind: 'nullify', target: ally, card: card(12, 'god_salvation', CardType.Trick), from: ai },
        },
      },
      me,
    );
    expect(saved.text).toContain('电脑1 对 电脑2 使用了【桃园结义】♠K：是否使用【无懈可击】？');
  });

  it('五谷丰登选牌不写成「从你的区域选一张牌」，选项副标题写「五谷亮出的明牌」', () => {
    const request: UiRequest = {
      kind: 'card-chosen',
      player: me,
      req: { target: me, visible: [card(7, 'slash')], handCount: 0, reason: 'amazing_grace' },
    };
    const banner = askText(request, me);
    expect(banner.text).toBe('请从五谷丰登亮出的牌中选择一张');
    expect(banner.text).not.toContain('区域');
    const options = chooserOptions(request);
    expect(options?.[0]?.label).toBe('【杀】♠K');
    expect(options?.[0]?.sub).toBe('五谷亮出的明牌');
    // 其他 reason 仍写目标区域
    const normal: UiRequest = {
      kind: 'card-chosen',
      player: me,
      req: { target: ai, visible: [], handCount: 2, reason: 'dismantlement' },
    };
    expect(askText(normal, me).text).toBe('请从 电脑1 的区域选一张牌');
  });

  it('雌雄双股剑：横幅、面板、日志共用同一套选项措辞', () => {
    const request: UiRequest = { kind: 'choice', player: me, req: { skill: 'DoubleSword', choices: ['draw', 'discard'] } };
    const labels = chooserOptions(request)?.map((option) => option.label) ?? [];
    const banner = askText(request, me);
    expect(labels).toEqual(['令对方（雌雄双股剑使用者）摸一张牌', '弃置自己一张手牌']);
    for (const label of labels) expect(banner.text).toContain(label);
  });
});

describe('借刀杀人 / 追刀 的出牌询问横幅', () => {
  const me = player(0, '你');

  it('借刀：写清要对谁出【杀】、取消即交出武器', () => {
    const banner = askText(
      { kind: 'use-card', player: me, req: { candidates: [], purpose: 'collateral', subject: player(1, '电脑1') } },
      me,
    );
    expect(banner.text).toContain('借刀杀人');
    expect(banner.text).toContain('电脑1');
    expect(banner.text).toContain('【杀】');
    expect(banner.text).toContain('交出武器');
  });

  it('青龙偃月刀：写清是对谁追刀', () => {
    const banner = askText(
      { kind: 'use-card', player: me, req: { candidates: [], purpose: 'blade', subject: player(1, '电脑1') } },
      me,
    );
    expect(banner.text).toContain('青龙偃月刀');
    expect(banner.text).toContain('电脑1');
    expect(banner.text).toContain('【杀】');
  });

  it('技能要弃牌时横幅写出技能名', () => {
    const banner = askText({ kind: 'discard', player: me, req: { count: 2, candidates: [], reason: 'Axe' } }, me);
    expect(banner.text).toContain('2');
    expect(banner.text).toContain('贯石斧');
  });
});
