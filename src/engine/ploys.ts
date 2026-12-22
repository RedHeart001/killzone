import { isChapterTacticId } from "./chapterTactics";
import type { GameState, Operative, TeamId, Weapon } from "./types";

/**
 * Ploy 效果共用判定（Stage 51/52；引擎不 import 数据层，按 ploy id 查状态）。
 * 所有函数都是纯读取；只有 markMovedThisTp 会写传入的「已克隆」新状态。
 */

/** 本 TP 该阵营是否已使用某个 Strategy ploy（gambitsUsed 在每 TP Ready step 重置）。 */
export function teamUsedStrategyPloy(
  state: GameState | undefined,
  team: TeamId,
  ployId: string,
): boolean {
  if (!state) return false;
  return (state.gambitsUsed[team] ?? []).includes(ployId);
}

/**
 * QUICKSILVER SPEED（[LG] p.7, p.11）：
 * 记下「本 TP 做过移动动作」的干员 id；只有该阵营本 TP 已使用 quicksilver_speed 时写入，
 * 使未使用该 ploy 的旧状态/旧回放不产生新键，状态哈希不变。
 */
export function markMovedThisTp(
  state: GameState,
  op: { id: string; team: TeamId },
): void {
  if (!teamUsedStrategyPloy(state, op.team, "quicksilver_speed")) return;
  const previous = state.movedThisTp;
  const updated: Record<string, string[]> = {};
  for (const team of state.teams) updated[team] = [...(previous?.[team] ?? [])];
  const list = updated[op.team] ?? [];
  if (!list.includes(op.id)) updated[op.team] = [...list, op.id];
  state.movedThisTp = updated;
}

/** 该干员本 TP 是否做过移动动作且其阵营已使用 quicksilver_speed。 */
export function quicksilverMoved(state: GameState, op: Operative): boolean {
  if (!teamUsedStrategyPloy(state, op.team, "quicksilver_speed")) return false;
  return (state.movedThisTp?.[op.team] ?? []).includes(op.id);
}

/** QUICKSILVER SPEED 第一段：友方 LEGIONARY 移动过时，敌方近战武器 Hit 变差 1。 */
export function quicksilverWorsensMeleeHit(
  state: GameState,
  movedSide: Operative,
  enemyWeapon: Weapon,
): boolean {
  if (enemyWeapon.kind !== "melee") return false;
  if (!movedSide.keywords.includes("LEGIONARY")) return false;
  return quicksilverMoved(state, movedSide);
}

/**
 * IMPLACABLE（[LG] p.6, p.11）第二段：友方 LEGIONARY NURGLE 无视 Injured 带来的属性变化
 * （含武器属性）。
 */
export function implacableIgnoresInjured(
  state: GameState | undefined,
  op: Operative,
): boolean {
  return (
    !!state &&
    op.keywords.includes("LEGIONARY") &&
    op.keywords.includes("NURGLE") &&
    teamUsedStrategyPloy(state, op.team, "implacable")
  );
}

/**
 * AND THEY SHALL KNOW NO FEAR（[AOD] p.6，Stage 62 §68）：友方 ANGEL OF DEATH 干员
 * 无视 Injured 带来的属性变化（含武器属性；[LR] p.2 的 Move −2″ 与 Hit +1）。
 */
export function aodIgnoresInjured(
  state: GameState | undefined,
  op: Operative,
): boolean {
  return (
    !!state &&
    op.keywords.includes("ANGEL OF DEATH") &&
    teamUsedStrategyPloy(state, op.team, "and_they_shall_know_no_fear")
  );
}

/**
 * INDOMITUS（[AOD] p.6，Stage 63 §69）：Strategy ploy。本 TP 已使用时，敌方射击友方
 * ANGEL OF DEATH 干员，防御骰掷出 2+ 枚 fail 时，可弃 1 枚 fail 并把另 1 枚保留为
 * normal success（按既有「can」自动结算口径）。
 */
export function aodIndomitusRetain(state: GameState | undefined, target: Operative): boolean {
  return (
    !!state &&
    target.keywords.includes("ANGEL OF DEATH") &&
    teamUsedStrategyPloy(state, target.team, "indomitus")
  );
}

/** 汇总所有「无视 Injured 属性变化」的阵营 ploy（IMPLACABLE / AND THEY SHALL KNOW NO FEAR）。 */
export function ignoresInjuredStats(state: GameState | undefined, op: Operative): boolean {
  return implacableIgnoresInjured(state, op) || aodIgnoresInjured(state, op);
}

/**
 * FICKLE FATES 第二段（[LG] p.7）：敌方射击 ready 的友方 LEGIONARY TZEENTCH 干员时，
 * Roll Defence Dice 步骤若保有 critical success，可将一枚 fail 保留为 normal success。
 */
export function fickleFatesDefenceRetain(state: GameState, target: Operative): boolean {
  return (
    target.activationState === "ready" &&
    target.keywords.includes("LEGIONARY") &&
    target.keywords.includes("TZEENTCH") &&
    teamUsedStrategyPloy(state, target.team, "fickle_fates")
  );
}

/**
 * BLOOD FOR THE BLOOD GOD 第一段（[LG] p.6, p.11）：友方非 KHORNE LEGIONARY 战斗（fighting，
 * 仅攻击方，不含 retaliating）时，本次序列首次 strike +1 伤害（上限 7）。
 */
export function bloodForBloodGodFirstStrike(state: GameState, operative: Operative): boolean {
  return (
    operative.keywords.includes("LEGIONARY") &&
    !operative.keywords.includes("KHORNE") &&
    teamUsedStrategyPloy(state, operative.team, "blood_for_the_blood_god")
  );
}

/**
 * IMPLACABLE 第一段：射击友方 LEGIONARY 时，攻击方武器上的 Piercing 1 改为 Piercing Crits 1。
 * 只替换 x === 1 的 piercing 规则；其他 Piercing x 与原本的 Piercing Crits x 保持不变。
 */
export function implacableDefenceMods(
  state: GameState,
  attacker: Operative,
  target: Operative,
  weapon: Weapon,
): { piercing: number; piercingCrits: number } {
  const swap =
    target.team !== attacker.team &&
    target.keywords.includes("LEGIONARY") &&
    teamUsedStrategyPloy(state, target.team, "implacable");
  let piercing = 0;
  let piercingCrits = 0;
  for (const rule of weapon.rules) {
    if (rule.type === "piercing") {
      if (swap && rule.x === 1) piercingCrits += rule.x;
      else piercing += rule.x;
    } else if (rule.type === "piercing_crits") {
      piercingCrits += rule.x;
    }
  }
  return { piercing, piercingCrits };
}


/**
 * ADAPTIVE TACTICS（[AOD] p.6，Stage 64 §70）：校验副 Chapter Tactic 改选参数。
 * 口径：只允许替换该阵营 AOD 干员当前拥有、且不是仅剩一项的 Chapter Tactic；
 * 新战规不能与现有任一战规重复（避免与主战规重复）；每方每 TP 仅一次（由 gambitsUsed 保证）。
 */
export function adaptiveTacticsError(
  state: GameState,
  teamId: TeamId,
  from: unknown,
  to: unknown,
): string | null {
  if (!state.teams.includes(teamId)) return `未知阵营 ${teamId}`;
  if (typeof from !== "string" || !isChapterTacticId(from)) {
    return "Adaptive Tactics 需要指定当前拥有的副 Chapter Tactic";
  }
  if (typeof to !== "string" || !isChapterTacticId(to)) {
    return "Adaptive Tactics 需要指定合法的新的 Chapter Tactic";
  }
  if (from === to) return "Adaptive Tactics 的新旧 Chapter Tactic 不能相同";
  const ops = state.operatives.filter(
    (o) => o.team === teamId && o.keywords.includes("ANGEL OF DEATH"),
  );
  if (ops.length === 0) return "Adaptive Tactics 只能用于有 ANGEL OF DEATH 干员的阵营";
  const withFrom = ops.filter((o) => (o.chapterTactics ?? []).includes(from));
  if (withFrom.length === 0) return `该阵营没有 Chapter Tactic：${from}`;
  if (withFrom.some((o) => (o.chapterTactics ?? []).length < 2)) {
    return "Adaptive Tactics 需要该干员已选择主、副两项 Chapter Tactic";
  }
  if (ops.some((o) => (o.chapterTactics ?? []).includes(to))) {
    return `该阵营已经拥有 Chapter Tactic：${to}`;
  }
  return null;
}

/** 应用 ADAPTIVE TACTICS 的临时改写（改写该阵营 AOD 干员的 chapterTactics，并记录原值以便 TP 结束时还原）。 */
export function applyAdaptiveTacticsSwap(
  state: GameState,
  teamId: TeamId,
  from: string,
  to: string,
): void {
  for (const op of state.operatives) {
    if (op.team !== teamId || !op.chapterTactics || !op.chapterTactics.includes(from)) continue;
    op.chapterTactics = op.chapterTactics.map((id) => (id === from ? to : id)).sort();
  }
  state.adaptiveTactics = {
    ...(state.adaptiveTactics ?? {}),
    [teamId]: { from, to },
  };
}

/** 进入下一 TP 时还原 ADAPTIVE TACTICS 的临时改写并清除记录（无记录时不改状态）。 */
export function revertAdaptiveTactics(state: GameState): void {
  const records = state.adaptiveTactics;
  if (records === undefined) return;
  for (const [teamId, swap] of Object.entries(records)) {
    for (const op of state.operatives) {
      if (op.team !== teamId || !op.chapterTactics || !op.chapterTactics.includes(swap.to)) continue;
      op.chapterTactics = op.chapterTactics
        .map((id) => (id === swap.to ? swap.from : id))
        .sort();
    }
  }
  delete state.adaptiveTactics;
}

/**
 * COMBAT DOCTRINE（[AOD] p.6，Stage 64 §70）：
 * Devastator：射击 6″ 以外目标 → Balanced；Tactical：射击 6″ 以内 → Balanced。
 * 仅对友方 ANGEL OF DEATH 干员的射击生效；距离按 baseGap（与其它射击判定同口径）。
 */
export function doctrineAppliesToShoot(state: GameState, op: Operative, gapIn: number): boolean {
  if (!op.keywords.includes("ANGEL OF DEATH")) return false;
  const doctrine = state.combatDoctrine?.[op.team];
  if (doctrine === "devastator") return gapIn > 6;
  if (doctrine === "tactical") return gapIn <= 6;
  return false;
}

/** Assault Doctrine：友方 ANGEL OF DEATH 干员 fighting 或 retaliating 时武器获 Balanced。 */
export function doctrineAppliesToFight(state: GameState, op: Operative): boolean {
  return (
    op.keywords.includes("ANGEL OF DEATH") && state.combatDoctrine?.[op.team] === "assault"
  );
}
