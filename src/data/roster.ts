import type { Operative, Point, Weapon } from "../engine/types";
import type { LegionaryRole } from "./legionaries";
import {
  getTeamDefinition,
  type TeamDatasheet,
  type TeamDefinition,
  type TeamRegistry,
} from "./team";
import { LEGIONARIES_TEAM, LEGIONARY_KILL_TEAM_SIZE, TEAM_REGISTRY } from "./teams";

export { LEGIONARY_KILL_TEAM_SIZE };

/**
 * 军表模型与合法性校验（M9 起数据驱动；Legionaries 取值依据 [LG] p.4、p.14）。
 *
 * 编成约束来自 Roster.team 对应的 TeamDefinition（默认 TEAM_REGISTRY）：
 * - 恰好 killTeamSize 名干员与 leaderCount 名 Leader；
 * - unique 数据卡每种至多 1 名；
 * - 装备组合必须是该角色 allowedLoadouts 之一；
 * - 队伍有阵营选项系统时（Legionaries = Mark of Chaos），每名干员从 choices 选 1 个，
 *   且不能选数据卡 forbiddenChoices。
 *
 * 点数：默认只保留 `.ros` 声明的非负 points（可为 null），不推算点数、不校验点数上限（§13）。
 */

export type RosterTeam = string;

export interface RosterOperative<R extends string = LegionaryRole> {
  /** 军表内唯一 id；转成引擎干员时直接作为 Operative.id（跨队必须唯一）。 */
  id: string;
  role: R;
  /** 该角色 `allowedLoadouts` 中的选项 id 组合（顺序不限，标准化时按数据卡顺序）。 */
  loadout: string[];
  /**
   * 队伍阵营选项 id（Legionaries 为 Mark of Chaos）。无阵营选项系统的队伍应省略；
   * 有该系统的队伍必须填写合法取值。
   */
  mark?: string;
}

export interface Roster<R extends string = LegionaryRole> {
  team: RosterTeam;
  name: string;
  operatives: RosterOperative<R>[];
  /** `.ros` 声明的点数；null = 未声明。官方点数不在 [LG] 免费件中。 */
  points: number | null;
}

export class RosterValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RosterValidationError";
  }
}

function getDatasheet(team: TeamDefinition, role: string): TeamDatasheet | null {
  if (!Object.prototype.hasOwnProperty.call(team.datasheets, role)) return null;
  return team.datasheets[role] ?? null;
}

function sameOptionSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

/**
 * 若 loadout 恰好是某支队伍某角色的某套允许组合，返回按数据卡顺序排列的规范副本；
 * 否则返回 null。重复选项 / 缺项 / 多选都不匹配。
 */
export function canonicalTeamLoadout(
  team: TeamDefinition,
  role: string,
  loadout: readonly string[],
): string[] | null {
  const ds = getDatasheet(team, role);
  if (!ds) return null;
  for (const allowed of ds.allowedLoadouts) {
    if (sameOptionSet(loadout, allowed)) return [...allowed];
  }
  return null;
}

/** Legionaries 兼容入口（等价于 canonicalTeamLoadout(LEGIONARIES_TEAM, ...)）。 */
export function canonicalLoadout(role: LegionaryRole, loadout: readonly string[]): string[] | null {
  return canonicalTeamLoadout(LEGIONARIES_TEAM, role, loadout);
}

function describeAllowedLoadouts(team: TeamDefinition, ds: TeamDatasheet): string {
  return ds.allowedLoadouts
    .map((ids) => ids.map((id) => team.weaponOptions[id]?.name ?? id).join(" + "))
    .join(" 或 ");
}

/**
 * 校验军表编制。返回错误清单；空数组 = 合法。
 * `registry` 缺省为内置 TEAM_REGISTRY；新增队伍可传入扩展注册表。
 * 不检查点数上限（官方点数与上限不在免费 PDF 中）。
 */
export function validateRoster<R extends string = LegionaryRole>(
  roster: Roster<R>,
  registry: TeamRegistry = TEAM_REGISTRY,
): string[] {
  const errors: string[] = [];
  const teamId = typeof roster.team === "string" ? roster.team : String(roster.team);
  const team = typeof roster.team === "string" ? getTeamDefinition(teamId, registry) : null;
  if (!team) {
    const known = Object.keys(registry);
    errors.push(`不支持的队伍 ${teamId}（已注册：${known.length > 0 ? known.join(", ") : "无"}）`);
    return errors;
  }
  if (roster.points !== null && (!Number.isFinite(roster.points) || roster.points < 0)) {
    errors.push(`点数必须是非负数或 null，收到 ${String(roster.points)}`);
  }
  if (!Array.isArray(roster.operatives)) {
    errors.push("军表缺 operatives 列表");
    return errors;
  }
  const sourceSuffix = team.source ? `（${team.source}）` : "";
  if (roster.operatives.length !== team.killTeamSize) {
    errors.push(
      `${team.name} kill team 必须恰好 ${team.killTeamSize} 名干员` +
        `（${team.leaderCount} 名 Leader + ${team.killTeamSize - team.leaderCount} 名），` +
        `当前 ${roster.operatives.length} 名${sourceSuffix}`,
    );
  }

  const seenIds = new Set<string>();
  const roleCounts = new Map<string, number>();
  let leaderCount = 0;
  const choiceSystem = team.operativeChoice;

  for (const op of roster.operatives) {
    const id = (op.id ?? "").trim();
    if (!id) errors.push("干员 id 不能为空");
    else if (seenIds.has(id)) errors.push(`干员 id 重复：${id}`);
    else seenIds.add(id);

    const ds = getDatasheet(team, op.role);
    if (!ds) {
      errors.push(`干员 ${id || "(无 id)"} 的数据卡未知：${String(op.role)}`);
      continue;
    }
    const count = (roleCounts.get(op.role) ?? 0) + 1;
    roleCounts.set(op.role, count);
    if (ds.leader) leaderCount++;

    if (choiceSystem) {
      const value = op.mark;
      if (typeof value !== "string" || !(choiceSystem.choices as readonly string[]).includes(value)) {
        errors.push(`干员 ${id}（${ds.name}）的 ${choiceSystem.name} 非法：${String(value)}${sourceSuffix}`);
      } else if ((ds.forbiddenChoices ?? []).includes(value)) {
        errors.push(`干员 ${id}（${ds.name}）不能选 ${value}（${choiceSystem.name}${sourceSuffix}）`);
      }
    } else if (op.mark !== undefined && op.mark !== null && String(op.mark).trim() !== "") {
      errors.push(`干员 ${id}（${ds.name}）的队伍 ${team.name} 没有阵营选项，不应填写 mark：${String(op.mark)}`);
    }

    if (!Array.isArray(op.loadout) || canonicalTeamLoadout(team, op.role, op.loadout) === null) {
      const shown = Array.isArray(op.loadout) ? op.loadout.join(", ") : String(op.loadout);
      errors.push(
        `干员 ${id}（${ds.name}）的装备组合 [${shown}] 不合法；` +
          `允许：${describeAllowedLoadouts(team, ds)}${sourceSuffix}`,
      );
    }
  }

  if (team.leaderCount > 0 && leaderCount !== team.leaderCount) {
    const leaderNames = Object.values(team.datasheets)
      .filter((ds) => ds.leader)
      .map((ds) => ds.name)
      .join(" 或 ");
    errors.push(
      `必须恰好有 ${team.leaderCount} 名 Leader${leaderNames ? `（${leaderNames}）` : ""}，` +
        `当前 ${leaderCount} 名${sourceSuffix}`,
    );
  }
  for (const [role, count] of roleCounts) {
    const ds = getDatasheet(team, role);
    if (ds && ds.unique && count > 1) {
      errors.push(`${ds.name} 只能编入 1 名，当前 ${count} 名（unique 数据卡每队限 1 名${sourceSuffix}）`);
    }
  }
  return errors;
}

export function assertValidRoster<R extends string = LegionaryRole>(
  roster: Roster<R>,
  registry: TeamRegistry = TEAM_REGISTRY,
): void {
  const errors = validateRoster(roster, registry);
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
  /** 指定队伍定义（单枚转换时使用；缺省 Legionaries 以兼容旧调用）。 */
  team?: TeamDefinition;
  /** 队伍注册表（按 roster.team 解析；缺省 TEAM_REGISTRY）。 */
  teams?: TeamRegistry;
}

/** 未部署干员的棋盘外占位坐标（不参与任何几何判定）。 */
export const UNDEPLOYED_POSITION: Point = { x: -100, y: -100 };

/** 通用：规范化的角色装备 -> 引擎 Weapon 列表（按数据卡顺序，所有档案都带入）。 */
export function teamLoadoutWeapons(
  team: TeamDefinition,
  role: string,
  loadout: readonly string[],
): Weapon[] {
  const canonical = canonicalTeamLoadout(team, role, loadout);
  if (canonical === null) {
    throw new RosterValidationError(
      `装备组合 [${loadout.join(", ")}] 不属于 ${getDatasheet(team, role)?.name ?? role} 的允许组合`,
    );
  }
  return canonical.flatMap((optionId) => {
    const option = team.weaponOptions[optionId];
    if (!option) throw new Error(`未知装备选项 ${optionId}`);
    return option.weaponIds.map((wid) => {
      const weapon = team.weapons[wid];
      if (!weapon) throw new Error(`未知武器档案 ${wid}`);
      return cloneWeapon(weapon);
    });
  });
}

/** Legionaries 兼容入口。 */
export function loadoutWeapons(role: LegionaryRole, loadout: readonly string[]): Weapon[] {
  return teamLoadoutWeapons(LEGIONARIES_TEAM, role, loadout);
}

/** 通用：把一枚军表干员转成引擎 Operative（属性、武器、关键词取自数据卡与阵营选项）。 */
export function teamOperativeToEngine<R extends string>(
  team: TeamDefinition,
  op: RosterOperative<R>,
  teamId: string,
  options: RosterOperativeOptions = {},
): Operative {
  const ds = getDatasheet(team, op.role);
  if (!ds) throw new RosterValidationError(`未知角色 ${String(op.role)}（队伍 ${team.name}）`);
  const baseRadius = options.baseRadiusIn ?? 1;
  if (!Number.isFinite(baseRadius) || baseRadius <= 0) {
    throw new RangeError(`基座半径必须为正数，收到 ${String(options.baseRadiusIn)}`);
  }
  const mark = typeof op.mark === "string" ? op.mark.trim() : "";
  return {
    id: op.id,
    team: teamId,
    deployed: false,
    position: { ...UNDEPLOYED_POSITION },
    baseRadius,
    weapons: teamLoadoutWeapons(team, op.role, op.loadout),
    weaponsUsed: [],
    weaponUses: {},
    moveIn: ds.moveIn,
    aplBase: ds.apl,
    save: ds.save,
    woundsMax: ds.wounds,
    woundsCurrent: ds.wounds,
    aplSpent: 0,
    actionsUsed: new Set(),
    repeatExceptions: new Set(),
    // Angels of Death 的 Astartes（[AOD] p.5）：每次激活可做两次 Shoot 或两次 Fight、
    // 两次 Shoot 至少一次用 bolt 武器、两次都用 bolt sniper rifle / heavy bolter 时第二次 +1AP；
    // 且无论 order 都能 counteract。其它队伍不写该键（旧数据/旧哈希不变）。
    ...(team.id === "angels_of_death"
      ? {
          astartes: {
            repeat: "shoot_fight_max2" as const,
            shootBoltRequired: true,
            bothShootExtraApWeapons: [
              "bolt_sniper_rifle_executioner",
              "bolt_sniper_rifle_hyperfrag",
              "bolt_sniper_rifle_mortis",
              "heavy_bolter_focused",
              "heavy_bolter_sweeping",
            ],
          },
        }
      : {}),
    activationState: "ready",
    activationStarted: false,
    order: null,
    statuses: new Set(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: team.id === "angels_of_death",
    keywords: mark ? [...ds.keywords, mark] : [...ds.keywords],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
  };
}

/**
 * 单枚转换兼容入口：默认按 Legionaries 解析。
 * 其他队伍请通过 `rosterToOperatives(..., { teams })` 或 `teamOperativeToEngine`。
 */
export function rosterOperativeToEngine<R extends string = LegionaryRole>(
  op: RosterOperative<R>,
  teamId: string,
  options: RosterOperativeOptions = {},
): Operative {
  return teamOperativeToEngine(options.team ?? LEGIONARIES_TEAM, op, teamId, options);
}

/**
 * 把整张军表转成引擎干员数组（保持军表顺序；干员 id 原样保留，跨队唯一性由开局函数检查）。
 */
export function rosterToOperatives<R extends string = LegionaryRole>(
  roster: Roster<R>,
  teamId: string,
  options: RosterOperativeOptions = {},
): Operative[] {
  const registry = options.teams ?? TEAM_REGISTRY;
  assertValidRoster(roster, registry);
  const team = getTeamDefinition(roster.team, registry);
  if (!team) throw new RosterValidationError(`不支持的队伍 ${String(roster.team)}`);
  return roster.operatives.map((op) => teamOperativeToEngine(team, op, teamId, options));
}
