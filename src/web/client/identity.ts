import type { RoleKey } from '../../protocol';

/**
 * phase48：本地身份标记纯逻辑（只属于本局客户端 UI 状态，绝不进协议/答案/规则/日志）。
 *
 * 只有观察者不可见的对手座位可标记；循环 无 → 忠臣 → 反贼 → 内奸 → 无。
 * 官方公开（主公/本人）与已揭晓座位在 reducer 与 view-model 双重拒绝覆盖；真实揭晓即 prune。
 */

export type LocalRoleMark = 'loyalist' | 'rebel' | 'renegade';

export const LOCAL_ROLE_MARK_CYCLE: readonly LocalRoleMark[] = ['loyalist', 'rebel', 'renegade'];

/** 座位 → 本地猜测标记；无键表示无标记。 */
export type IdentityMarks = Readonly<Record<number, LocalRoleMark>>;

export const LOCAL_MARK_NOTE = '本地标记，仅自己可见，不代表真实身份，不影响规则';

const MARK_LABEL: Readonly<Record<LocalRoleMark, string>> = {
  loyalist: '忠臣',
  rebel: '反贼',
  renegade: '内奸',
};

export function localMarkLabel(mark: LocalRoleMark): string {
  return MARK_LABEL[mark];
}

export function isLocalRoleMark(value: unknown): value is LocalRoleMark {
  return value === 'loyalist' || value === 'rebel' || value === 'renegade';
}

/** 无标记 → 忠臣 → 反贼 → 内奸 → 无标记；返回值 null 表示清除。 */
export function nextLocalRoleMark(current: LocalRoleMark | undefined): LocalRoleMark | null {
  if (current === undefined) return 'loyalist';
  const index = LOCAL_ROLE_MARK_CYCLE.indexOf(current);
  if (index < 0) return 'loyalist';
  return index + 1 < LOCAL_ROLE_MARK_CYCLE.length ? LOCAL_ROLE_MARK_CYCLE[index + 1]! : null;
}

/** 仅 allowed=true 时推进该座位一档；结果为空对象时返回 undefined（不保留空壳）。 */
export function cycleIdentityMark(
  marks: IdentityMarks | undefined,
  seat: number,
  allowed: boolean,
): IdentityMarks | undefined {
  if (!allowed || !Number.isInteger(seat) || seat < 0) return marks;
  const next = nextLocalRoleMark(marks?.[seat]);
  const copy: Record<number, LocalRoleMark> = { ...(marks ?? {}) };
  if (next === null) delete copy[seat];
  else copy[seat] = next;
  return Object.keys(copy).length > 0 ? copy : undefined;
}

/** 移除已公开/已揭晓座位的本地标记，仍隐藏的座位保留原标记。 */
export function pruneIdentityMarks(
  marks: IdentityMarks | undefined,
  revealedSeats: ReadonlySet<number>,
): IdentityMarks | undefined {
  if (marks === undefined) return undefined;
  let changed = false;
  const copy: Record<number, LocalRoleMark> = { ...marks };
  for (const key of Object.keys(copy)) {
    const seat = Number(key);
    if (revealedSeats.has(seat)) {
      delete copy[seat];
      changed = true;
    }
  }
  if (!changed) return marks;
  return Object.keys(copy).length > 0 ? copy : undefined;
}

/** 服务端投影里该座位是否已公开真实身份（role 非空、主公或已阵亡）。 */
export function seatRoleRevealed(player: { readonly seat: number; readonly role: RoleKey | null; readonly isLord: boolean; readonly alive: boolean }): boolean {
  return player.role !== null || player.isLord || !player.alive;
}

/** S48-01：本人武将已由权威 ViewerState 选定（game-started 后 generalId 非空）才允许本地标记。 */
export function selfGeneralSelected(player: { readonly generalId?: string | null } | undefined): boolean {
  return typeof player?.generalId === 'string' && player.generalId.length > 0;
}
