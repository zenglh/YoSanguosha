import { fitScale } from './stage';

/**
 * 两个自检入口——它们代替肉眼检查排版与交互链路（决策文档要求保留）：
 *
 * - `?debug=overlap` —— 牌桌各区块的包围盒两两求交，**判定标准：重叠 0 处**。
 * - `?debug=interaction` —— 程序化走一遍「选牌 → 选目标 → 确定」，
 *   **判定标准：选完之后「确定」可用，且画布不出视口**。
 *
 * 它们只在带了对应查询串时跑，正常玩不受影响。
 */

const params = () => new URLSearchParams(window.location.search);

export const debugMode = (): string | null => params().get('debug');

/**
 * 牌桌里要互相不重叠的那些区块。
 *
 * **不含选择面板（`.chooser` / `.opt` / `.title`）**：它是**全屏覆盖层**，
 * 与底下所有东西都相交——加进来必然报一片「重叠」，那是噪声不是缺陷。
 * 它自己的排版由「选项横排、自动换行」保证。别顺手补上。
 *
 * **也不含** `.arrow-layer`（全视口覆盖层，必然与所有元素相交）、`.float`（挂在座位内部，
 * 祖先求交已跳过）、`.banner .bar`（进度条是装饰层，贴在提示条边框上）。
 * 判定展示（`.judgebox`）已经改成与出牌展示互斥地占用「当前动作区」，所以它**在**检查表里：
 * 隐藏的 `.playzone`（visibility:hidden）按不可见过滤，不再出现「浮层压牌」的假阳性。
 * 「有没有被顶出画布」由 `reportOverlap` 的越界检查负责，不靠这条两两求交。
 */
const OVERLAP_SELECTORS = [
  '.tile .art',
  '.tile .nm',
  '.tile .handnum',
  '.tile .judge',
  '.tile .equips',
  '.tile .hp',
  '.tile .k',
  '.tile .role',
  '.tile .frame',
  '.selfbar .gcard',
  '.selfbar .hp img',
  '.selfbar .slot',
  '.selfbar .slot img',
  '.selfbar .tag',
  '.selfbar .phase',
  '.pile',
  '.playzone',
  '.playzone .pc',
  '.playzone .pc .face',
  '.subtitle',
  '.judgebox',
  '.judgebox .face',
  '.judgebox .result',
  '.banner',
  '.tile .ord',
  '.hand .c',
  '.handhdr .t',
  '.pb',
  'aside.log',
];

function tagOf(element: Element): string {
  const id = element.id ? `#${element.id}` : '';
  const className =
    typeof element.className === 'string' && element.className.trim()
      ? `.${element.className.trim().split(/\s+/).join('.')}`
      : '';
  const text = (element.textContent ?? '').trim().slice(0, 8);
  return `${element.tagName.toLowerCase()}${id}${className}${text ? `“${text}”` : ''}`;
}

/** 重叠自检。判定：0 处 */
export function reportOverlap(): void {
  const elements = [...document.querySelectorAll(OVERLAP_SELECTORS.join(','))].filter((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  });

  const overlaps: string[] = [];
  for (let i = 0; i < elements.length; i += 1) {
    for (let j = i + 1; j < elements.length; j += 1) {
      const a = elements[i]!;
      const b = elements[j]!;
      // 祖先与后代本来就会重叠；同一个座位里的「状态框」是刻意压在头像上的
      if (a.contains(b) || b.contains(a)) continue;
      const sameTile = a.closest('.tile') !== null && a.closest('.tile') === b.closest('.tile');
      if (sameTile && (a.classList.contains('frame') || b.classList.contains('frame'))) continue;

      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      // 2px 容差：边框与亚像素取整
      if (w > 2 && h > 2) overlaps.push(`${tagOf(a)} ∩ ${tagOf(b)} = ${w.toFixed(0)}×${h.toFixed(0)}px`);
    }
  }

  const logicalHeight = (selector: string): string => {
    const element = document.querySelector(selector);
    if (!element) return '—';
    return `${Math.round(element.getBoundingClientRect().height / (fitScale() || 1))}px`;
  };

  // 纵向预算：两两求交查不出「整块被顶出画布」，这里专门查一次
  const stageBox = document.querySelector('#stage')?.getBoundingClientRect();
  const overflow: string[] = [];
  if (stageBox) {
    for (const selector of ['.selfbar', '.hand', '.row-top', '.banner']) {
      const element = document.querySelector(selector);
      if (!element) continue;
      const box = element.getBoundingClientRect();
      if (box.height === 0) continue;
      // 2px 容差，与重叠判定一致
      if (box.bottom > stageBox.bottom + 2) {
        overflow.push(`${selector} 底 ${(box.bottom - stageBox.bottom).toFixed(0)}px 超出画布`);
      }
    }
  }

  show('overlapReport', [
    `视口 ${window.innerWidth}×${window.innerHeight} ｜ 元素数 ${elements.length} ｜ **重叠 ${overlaps.length} 处** ｜ **越界 ${overflow.length} 处**`,
    `各段高度(逻辑px): ${['.row-top', '.band', '.subtitle', '.banner', '.infobar', '.selfbar'].map((s) => `${s}=${logicalHeight(s)}`).join('  ')}`,
    ...(overflow.length ? overflow : []),
    ...(overlaps.length ? overlaps.slice(0, 40) : ['（无）']),
  ]);
}

/**
 * 交互自检：程序化走一遍，然后把结论写出来。
 *
 * 由渲染层在**真的出现一次出牌询问**时调用——没有询问时点什么都不算数。
 * 它不模拟人类：真的点 DOM，最后真的点「确定」（那会走完整的应答回程）。
 */
export async function reportInteraction(): Promise<void> {
  const out: string[] = [];
  const confirm = document.querySelector<HTMLButtonElement>('#btnConfirm');
  const cancel = document.querySelector<HTMLButtonElement>('#btnCancel');
  if (!confirm) return;

  const selectableCards = () => document.querySelectorAll('.hand .c.selectable').length;
  const selectableTiles = () => document.querySelectorAll('.tile.selectable').length;
  out.push(`① 初始      可选牌 ${selectableCards()} 张 ｜ 确定 disabled=${confirm.disabled}`);

  // 挑一张**点下去之后有目标可选**的牌：挑到目标固定的牌（装备之类），
  // 第③步就是空转，「选目标能不能用」这件事根本没被验到
  let withTargets = false;
  for (const node of [...document.querySelectorAll<HTMLElement>('.hand .c.selectable')]) {
    node.click();
    // phase46 远程客户端：合法目标由服务端 queryTargets 异步返回（不再是本地贪心候选），等它回填
    withTargets = await waitFor(() => selectableTiles() > 0, 600);
    if (withTargets) break;
  }
  out.push(`② 选一张牌  可点目标 ${selectableTiles()} 个 ｜ 确定 disabled=${confirm.disabled}`);

  if (!withTargets) {
    out.push('③ 选目标    ★ 没有一张候选是「需要选目标」的，这一步没被验到');
  } else {
    document.querySelector<HTMLElement>('.tile.selectable')?.click();
    // 选目标后客户端按其前缀再次 queryTargets；等确认可用或超时再报告
    await waitFor(() => !confirm.disabled, 900);
    out.push(
      `③ 选目标    确定 disabled=${confirm.disabled} ｜ 取消 disabled=${cancel?.disabled ?? '—'}`,
    );
  }

  const stage = document.getElementById('stage')?.getBoundingClientRect();
  const action = confirm.getBoundingClientRect();
  const fits =
    !!stage &&
    stage.height <= window.innerHeight + 1 &&
    stage.width <= window.innerWidth + 1 &&
    action.bottom <= window.innerHeight + 1;
  out.push(
    `④ 画布适配  缩放=${fitScale().toFixed(3)} 画布=${stage?.width.toFixed(0)}×${stage?.height.toFixed(0)} ` +
      `视口=${window.innerWidth}×${window.innerHeight} 确定钮底=${action.bottom.toFixed(0)} → ` +
      (fits ? '完整可见' : '★被裁'),
  );

  confirm.click();
  // 提交后等服务端 promptClosed → 下一帧/事件渲染清掉已选高亮；仍受限 1200ms 内报告
  const cleared = await waitFor(() => document.querySelectorAll('.hand .c.selected').length === 0, 1200);
  out.push(`⑤ 点确定    已选清空=${cleared}`);

  show('interactionReport', out);
}

function waitFor(check: () => boolean, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const started = performance.now();
    const tick = (): void => {
      if (check()) {
        resolve(true);
        return;
      }
      if (performance.now() - started >= timeoutMs) {
        resolve(false);
        return;
      }
      window.setTimeout(tick, 30);
    };
    tick();
  });
}

function show(id: string, lines: readonly string[]): void {
  document.getElementById(id)?.remove();
  const box = document.createElement('pre');
  box.id = id;
  box.textContent = lines.join('\n');
  // phase41 返修：调试自检报告归牌桌舞台（absolute 受 #stage 裁剪），不再挂 body fixed 压日志栏
  (document.getElementById('stage') ?? document.body).prepend(box);
}
