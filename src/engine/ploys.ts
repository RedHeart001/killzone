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
