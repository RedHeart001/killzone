import type { Operative, Point, Weapon } from "../engine/types";
import {
  LEGIONARY_DATASHEETS,
  LEGIONARY_MARKS,
  LEGIONARY_WEAPON_OPTIONS,
  LEGIONARY_WEAPONS,
  type LegionaryDatasheet,
  type LegionaryRole,
  type MarkOfChaos,
} from "./legionaries";

/**
 * 军表模型与合法性校验（[LG] p.4、p.14）。
 *
 * 编成必须恰好 6 名干员：1 名 Leader（ASPIRING CHAMPION 或 CHOSEN）+ 5 名；
 * 除 WARRIOR 外每种干员只能进一次；装备必须是编成列表给出的组合；
 * 每名干员各选一个 Mark of Chaos（BALEFIRE ACOLYTE 不能选 KHORNE）。
 *
 * 点数：本批 [LG] 未印点数，模型只保留 `.ros` 声明的 `points`（可为 null），
 * 不臆造点数，也不校验点数上限（§13）。
 */

export type RosterTeam = "legionaries";

export interface RosterOperative {
  /** 军表内唯一 id；转成引擎干员时直接作为 Operative.id（跨队必须唯一）。 */
  id: string;
  role: LegionaryRole;
  /** 该角色 `allowedLoadouts` 中的选项 id 组合（顺序不限，标准化时按数据卡顺序）。 */
  loadout: string[];
  mark: MarkOfChaos;
}

export interface Roster {
  team: RosterTeam;
  name: string;
  operatives: RosterOperative[];
  /** `.ros` 声明的点数；null = 未声明。官方点数不在 [LG] 免费件中。 */
  points: number | null;
}

export class RosterValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RosterValidationError";
  }
}

export const LEGIONARY_KILL_TEAM_SIZE = 6;

function sameOptionSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

/**
 * 若 loadout 恰好是某套允许组合，返回按数据卡顺序排列的规范副本；
 * 否则返回 null。重复选项 / 缺项 / 多选都不匹配。
 */
export function canonicalLoadout(role: LegionaryRole, loadout: readonly string[]): string[] | null {
  const ds = LEGIONARY_DATASHEETS[role];
  if (!ds) return null;
  for (const allowed of ds.allowedLoadouts) {
    if (sameOptionSet(loadout, allowed)) return [...allowed];
  }
  return null;
}

function describeAllowedLoadouts(ds: LegionaryDatasheet): string {
  return ds.allowedLoadouts
    .map((ids) => ids.map((id) => LEGIONARY_WEAPON_OPTIONS[id]?.name ?? id).join(" + "))
    .join(" 或 ");
}

function isMarkOfChaos(value: string): value is MarkOfChaos {
  return (LEGIONARY_MARKS as readonly string[]).includes(value);
}

/**
 * 校验军表编制（[LG] p.4、p.14）。返回错误清单；空数组 = 合法。
 * 不检查点数上限（官方点数与上限不在免费 PDF 中）。
 */
export function validateRoster(roster: Roster): string[] {
  const errors: string[] = [];
  if (roster.team !== "legionaries") {
    errors.push(`不支持的队伍 ${String(roster.team)}（当前只有 legionaries）`);
  }
  if (roster.points !== null && (!Number.isFinite(roster.points) || roster.points < 0)) {
    errors.push(`点数必须是非负数或 null，收到 ${String(roster.points)}`);
  }
  if (!Array.isArray(roster.operatives)) {
    errors.push("军表缺 operatives 列表");
    return errors;
  }
  if (roster.operatives.length !== LEGIONARY_KILL_TEAM_SIZE) {
    errors.push(
      `Legionaries kill team 必须恰好 ${LEGIONARY_KILL_TEAM_SIZE} 名干员（1 名 Leader + 5 名），当前 ${roster.operatives.length} 名（[LG] p.4, p.14）`,
    );
  }

  const seenIds = new Set<string>();
  const roleCounts = new Map<LegionaryRole, number>();
  let leaderCount = 0;

  for (const op of roster.operatives) {
    const id = (op.id ?? "").trim();
    if (!id) errors.push("干员 id 不能为空");
    else if (seenIds.has(id)) errors.push(`干员 id 重复：${id}`);
    else seenIds.add(id);

    const ds = (LEGIONARY_DATASHEETS as Record<string, LegionaryDatasheet | undefined>)[op.role];
    if (!ds) {
      errors.push(`干员 ${id || "(无 id)"} 的数据卡未知：${String(op.role)}`);
      continue;
    }
    const count = (roleCounts.get(op.role) ?? 0) + 1;
    roleCounts.set(op.role, count);
    if (ds.leader) leaderCount++;

    if (!isMarkOfChaos(op.mark)) {
      errors.push(`干员 ${id}（${ds.name}）的 Mark of Chaos 非法：${String(op.mark)}（[LG] p.4）`);
    } else if (ds.forbiddenMarks.includes(op.mark)) {
      errors.push(`干员 ${id}（${ds.name}）不能选 ${op.mark}（[LG] p.4）`);
    }

    if (canonicalLoadout(op.role, op.loadout) === null) {
      errors.push(
        `干员 ${id}（${ds.name}）的装备组合 [${op.loadout.join(", ")}] 不合法；允许：${describeAllowedLoadouts(ds)}（[LG] p.4, p.14）`,
      );
    }
  }

  if (leaderCount !== 1) {
    errors.push(`必须恰好有 1 名 Leader（ASPIRING CHAMPION 或 CHOSEN），当前 ${leaderCount} 名（[LG] p.4, p.14）`);
  }
  for (const [role, count] of roleCounts) {
    const ds = LEGIONARY_DATASHEETS[role];
    if (ds.unique && count > 1) {
      errors.push(`${ds.name} 只能编入 1 名，当前 ${count} 名（除 WARRIOR 外每种限一次，[LG] p.14）`);
    }
  }
  return errors;
}

export function assertValidRoster(roster: Roster): void {
  const errors = validateRoster(roster);
  if (errors.length > 0) {
    throw new RosterValidationError(`军表不合法：\n- ${errors.join("\n- ")}`);
  }
}

function cloneWeapon(w: Weapon): Weapon {
  return { ...w, rules: w.rules.map((r) => ({ ...r })) };
}

export interface RosterOperativeOptions {
  /** 基座半径（英寸）。官方套件基座尺寸未读，默认 1" 占位（§13）。 */
  baseRadiusIn?: number;
}

/** 未部署干员的棋盘外占位坐标（不参与任何几何判定）。 */
export const UNDEPLOYED_POSITION: Point = { x: -100, y: -100 };

/** 规范化的角色装备 -> 引擎 Weapon 列表（按数据卡顺序，所有档案都带入）。 */
export function loadoutWeapons(role: LegionaryRole, loadout: readonly string[]): Weapon[] {
  const canonical = canonicalLoadout(role, loadout);
  if (canonical === null) {
    throw new RosterValidationError(
      `装备组合 [${loadout.join(", ")}] 不属于 ${LEGIONARY_DATASHEETS[role]?.name ?? role} 的允许组合`,
    );
  }
  return canonical.flatMap((optionId) => {
    const option = LEGIONARY_WEAPON_OPTIONS[optionId];
    if (!option) throw new Error(`未知装备选项 ${optionId}`);
    return option.weaponIds.map((wid) => {
      const weapon = LEGIONARY_WEAPONS[wid];
      if (!weapon) throw new Error(`未知武器档案 ${wid}`);
      return cloneWeapon(weapon);
    });
  });
}

/** 把一枚军表干员转成引擎 Operative（属性、武器、关键词全部取自 [LG] 数据卡 + Mark）。 */
export function rosterOperativeToEngine(
  op: RosterOperative,
  teamId: string,
  options: RosterOperativeOptions = {},
): Operative {
  const ds = LEGIONARY_DATASHEETS[op.role];
  if (!ds) throw new RosterValidationError(`未知角色 ${String(op.role)}`);
  const baseRadius = options.baseRadiusIn ?? 1;
  if (!Number.isFinite(baseRadius) || baseRadius <= 0) {
    throw new RangeError(`基座半径必须为正数，收到 ${String(options.baseRadiusIn)}`);
  }
  return {
    id: op.id,
    team: teamId,
    deployed: false,
    position: { ...UNDEPLOYED_POSITION },
    baseRadius,
    weapons: loadoutWeapons(op.role, op.loadout),
    weaponsUsed: [],
    weaponUses: {},
    moveIn: ds.moveIn,
    aplBase: ds.apl,
    save: ds.save,
    woundsMax: ds.wounds,
    woundsCurrent: ds.wounds,
    aplSpent: 0,
    actionsUsed: new Set(),
    // 阵营规则（Astartes 的重复 Shoot/Fight、无视 order 反制）尚未接入引擎（§13）
    repeatExceptions: new Set(),
    activationState: "ready",
    activationStarted: false,
    order: null,
    statuses: new Set(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: false,
    keywords: [...ds.keywords, op.mark],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
  };
}

/**
 * 把整张军表转成引擎干员数组（保持军表顺序；干员 id 原样保留，跨队唯一性由开局函数检查）。
 */
export function rosterToOperatives(
  roster: Roster,
  teamId: string,
  options: RosterOperativeOptions = {},
): Operative[] {
  assertValidRoster(roster);
  return roster.operatives.map((op) => rosterOperativeToEngine(op, teamId, options));
}
