import type {
  CombatDoctrineId,
  GameState,
  HeroicLeaderOption,
  TeamId,
} from "./types";

/**
 * Angels of Death 数据卡专属能力（[AOD] p.1–3；Stage 67 §73）。
 *
 * 能力标识与原文由数据层登记（`src/data/angelsOfDeath.ts` 的 `AOD_DATASHEETS[].abilities`
 * 与 `AOD_ABILITY_RULES`）；引擎不 import 数据层、也不新增 `Operative.abilities` 状态键，
 * 而是按数据卡印刷关键词推导能力归属（与 BREACH 的 GRENADIER 词、Fight assist 的 BUTCHER 同口径）：
 * - Heroic Leader / Iron Halo：ANGEL OF DEATH + SPACE MARINE CAPTAIN；
 * - Doctrine Warfare / Chapter Veteran：ANGEL OF DEATH + LEADER + SERGEANT；
 * - Grenadier：ANGEL OF DEATH + GRENADIER；
 * - Camo Cloak / OPTICS：ANGEL OF DEATH + ELIMINATOR + SNIPER。
 * 因此旧状态/旧快照/旧回放不写任何新键，状态哈希不变。
 */

export const AOD_ABILITY_IDS = [
  "heroic_leader",
  "iron_halo",
  "doctrine_warfare",
  "chapter_veteran",
  "grenadier",
  "camo_cloak",
  "optics",
] as const;
export type AodAbilityId = (typeof AOD_ABILITY_IDS)[number];

export interface AodAbilitySubject {
  keywords?: readonly string[];
  chapterTactics?: readonly string[];
}

function hasKeyword(subject: AodAbilitySubject, word: string): boolean {
  return subject.keywords?.includes(word) === true;
}

/** 该干员是否拥有某项 Angels of Death 数据卡专属能力（按数据卡关键词推导）。 */
export function hasAodAbility(subject: AodAbilitySubject, id: AodAbilityId): boolean {
  switch (id) {
    case "heroic_leader":
    case "iron_halo":
      return hasKeyword(subject, "ANGEL OF DEATH") && hasKeyword(subject, "SPACE MARINE CAPTAIN");
    case "doctrine_warfare":
    case "chapter_veteran":
      return (
        hasKeyword(subject, "ANGEL OF DEATH") &&
        hasKeyword(subject, "LEADER") &&
        hasKeyword(subject, "SERGEANT")
      );
    case "grenadier":
      return hasKeyword(subject, "ANGEL OF DEATH") && hasKeyword(subject, "GRENADIER");
    case "camo_cloak":
    case "optics":
      return (
        hasKeyword(subject, "ANGEL OF DEATH") &&
        hasKeyword(subject, "ELIMINATOR") &&
        hasKeyword(subject, "SNIPER")
      );
  }
}

/**
 * DOCTRINE WARFARE（[AOD] p.1–2, p.10）：该军士可 0CP 选用的 Doctrine。
 * - ASSAULT INTERCESSOR SERGEANT：Assault / Tactical；
 * - INTERCESSOR SERGEANT：Devastator / Tactical。
 */
export function doctrineWarfareDoctrines(subject: AodAbilitySubject): CombatDoctrineId[] {
  if (!hasAodAbility(subject, "doctrine_warfare")) return [];
  if (hasKeyword(subject, "ASSAULT INTERCESSOR")) return ["assault", "tactical"];
  if (hasKeyword(subject, "INTERCESSOR")) return ["devastator", "tactical"];
  return [];
}

// ---------------------------------------------------------------------------
// CAMO CLOAK（[AOD] p.3）
// ---------------------------------------------------------------------------

/**
 * CAMO CLOAK：「Whenever an operative is shooting this operative, ignore the Saturate weapon rule.
 * This operative has the Stealthy CHAPTER TACTIC. If you selected that CHAPTER TACTIC, you can do
 * both of its options (i.e. retain two cover saves – one normal and one critical success).」
 */
export function camoCloakIgnoresSaturate(subject: AodAbilitySubject): boolean {
  return hasAodAbility(subject, "camo_cloak");
}

/** CAMO CLOAK 赋予的 STEALTHY Chapter Tactic（与是否手动选择无关）。 */
export function camoCloakGrantsStealthy(subject: AodAbilitySubject): boolean {
  return hasAodAbility(subject, "camo_cloak");
}

/** CAMO CLOAK + 实际选择了 STEALTHY Chapter Tactic：可同时保留 1 normal + 1 critical cover save。 */
export function camoCloakDoublesStealthyCoverSave(subject: AodAbilitySubject): boolean {
  return hasAodAbility(subject, "camo_cloak") && subject.chapterTactics?.includes("stealthy") === true;
}

// ---------------------------------------------------------------------------
// OPTICS（[AOD] p.3）
// ---------------------------------------------------------------------------

/** OPTICS 动作费用：1AP（[AOD] p.3 数据卡「OPTICS 1AP」）。 */
export const OPTICS_AP_COST = 1;

/** 该干员当前是否有生效中的 OPTICS 持续效果。 */
export function opticsActiveFor(state: GameState, operativeId: string): boolean {
  return (state.opticsEffects ?? []).some((effect) => effect.operativeId === operativeId);
}

/** 写入 OPTICS 持续效果（同一干员去重；仅使用时写键）。 */
export function addOpticsEffect(state: GameState, team: TeamId, operativeId: string): void {
  const rest = (state.opticsEffects ?? []).filter((effect) => effect.operativeId !== operativeId);
  state.opticsEffects = [...rest, { team, operativeId }];
}

/**
 * 清除某干员的 OPTICS 持续效果（在「其下次激活开始」时调用；键为空时删除，保持旧状态形状）。
 * 返回是否确实清除了效果。
 */
export function clearOpticsEffectForOperative(state: GameState, operativeId: string): boolean {
  const current = state.opticsEffects;
  if (current === undefined) return false;
  if (!current.some((effect) => effect.operativeId === operativeId)) return false;
  const rest = current.filter((effect) => effect.operativeId !== operativeId);
  if (rest.length === 0) delete state.opticsEffects;
  else state.opticsEffects = rest;
  return true;
}

/** 移除已失能干员的 OPTICS 效果（失能后该干员不再射击；避免旧效果残留到快照）。 */
export function pruneOpticsEffects(state: GameState, aliveOperativeIds: ReadonlySet<string>): void {
  const current = state.opticsEffects;
  if (current === undefined) return;
  const rest = current.filter((effect) => aliveOperativeIds.has(effect.operativeId));
  if (rest.length === current.length) return;
  if (rest.length === 0) delete state.opticsEffects;
  else state.opticsEffects = rest;
}

// ---------------------------------------------------------------------------
// HEROIC LEADER（[AOD] p.1, p.10）
// ---------------------------------------------------------------------------

/** 本 TP 该阵营 Heroic Leader 已经使用的选项（未用返回 undefined）。 */
export function heroicLeaderUsedThisTp(
  state: GameState,
  team: TeamId,
): HeroicLeaderOption | undefined {
  return state.heroicLeaderUsedThisTp?.[team];
}

/** 记录本 TP 该阵营已使用 Heroic Leader 的某个选项（仅使用时写键）。 */
export function markHeroicLeaderUsedThisTp(
  state: GameState,
  team: TeamId,
  option: HeroicLeaderOption,
): void {
  state.heroicLeaderUsedThisTp = {
    ...(state.heroicLeaderUsedThisTp ?? {}),
    [team]: option,
  };
}

// ---------------------------------------------------------------------------
// DOCTRINE WARFARE（[AOD] p.1–2, p.10）
// ---------------------------------------------------------------------------

/** 该阵营本场战斗是否已经为某 Doctrine 用过 Doctrine Warfare 的 0CP 效果。 */
export function doctrineWarfareUsed(
  state: GameState,
  team: TeamId,
  doctrine: CombatDoctrineId,
): boolean {
  return (state.doctrineWarfareUsed?.[team] ?? []).includes(doctrine);
}

/** 记录该阵营本场战斗已使用某 Doctrine 的 Doctrine Warfare 0CP 效果。 */
export function markDoctrineWarfareUsed(
  state: GameState,
  team: TeamId,
  doctrine: CombatDoctrineId,
): void {
  const previous = state.doctrineWarfareUsed ?? {};
  const current = previous[team] ?? [];
  if (current.includes(doctrine)) return;
  state.doctrineWarfareUsed = { ...previous, [team]: [...current, doctrine] };
}

// ---------------------------------------------------------------------------
// IRON HALO（[AOD] p.1）
// ---------------------------------------------------------------------------

/** 该阵营本场战斗是否已经用过 Iron Halo（每场一次）。 */
export function ironHaloUsed(state: GameState, team: TeamId): boolean {
  return state.ironHaloUsed?.[team] === true;
}

/** 记录该阵营本场战斗已使用 Iron Halo（仅使用时写键）。 */
export function markIronHaloUsed(state: GameState, team: TeamId): void {
  state.ironHaloUsed = { ...(state.ironHaloUsed ?? {}), [team]: true };
}

/**
 * 该干员此刻是否还能用 IRON HALO（[AOD] p.1）：
 * 「Once per battle, when an attack dice inflicts Normal Dmg on this operative, you can ignore
 *  that inflicted damage.」——拥有该能力且该阵营本场战斗未用过。
 * 引擎按既有「can」自动口径：命中该干员的第一枚 Normal Dmg 攻击骰伤害自动被无视（记录已用）。
 */
export function ironHaloAvailable(state: GameState, subject: AodAbilitySubject & { team: TeamId }): boolean {
  return hasAodAbility(subject, "iron_halo") && !ironHaloUsed(state, subject.team);
}

// ---------------------------------------------------------------------------
// LEGIONARIES 数据卡专属能力（[LG] 数据卡，Stage 68 §75）
// ---------------------------------------------------------------------------
//
// 与 AOD 能力同口径：按数据卡印刷关键词推导归属（不新增 Operative.abilities 状态键，
// 冻结旧回放的军表不受影响）。关键词映射（9 张数据卡唯一确定角色）：
// - ASPIRING CHAMPION → IN THE EYES OF THE GODS
// - CHOSEN → DAEMONIC AURA / SOUL GORGE
// - ANOINTED → UNLEASH DAEMON
// - BALEFIRE ACOLYTE → SIPHON LIFE（武器规则挂在 Life Siphon / Fell Dagger 上）
// - BUTCHER → DEVASTATING ONSLAUGHT（第一条已在 assist.ts 接入；第二条 Stage 69 §77 响应窗口）
// - ICON BEARER → ICON BEARER / FAVOURED OF THE DARK GODS（已接入 Approved Ops marker 控制与 Ready 步骤）
// - SHRIVETALON → VICIOUS REFLEXES / HORRIFYING DISMEMBERMENT（已接入）/ GRISLY MARK
//   （2AP 任务动作及 marker 相关规则，尚未接入）
// - WARRIOR → INFERNAL PACT（Stage 57 §62 已单独接入）

/** LEGIONARIES 数据卡能力 id → 数据卡关键词（全部出现即拥有该能力）。 */
const LEGIONARY_ABILITY_KEYWORDS: Record<string, readonly string[]> = {
  in_the_eyes_of_the_gods: ["ASPIRING CHAMPION"],
  daemonic_aura: ["CHOSEN"],
  soul_gorge: ["CHOSEN"],
  unleash_daemon: ["ANOINTED"],
  siphon_life: ["BALEFIRE ACOLYTE"],
  devastating_onslaught: ["BUTCHER"],
  icon_bearer: ["ICON BEARER"],
  favoured_of_the_dark_gods: ["ICON BEARER"],
  vicious_reflexes: ["SHRIVETALON"],
  horrifying_dismemberment: ["SHRIVETALON"],
  grisly_mark: ["SHRIVETALON"],
  infernal_pact: ["WARRIOR"],
};

/** 该干员是否拥有某项 LEGIONARIES 数据卡能力（按印刷关键词推导）。 */
export function hasLegionaryAbility(
  subject: { keywords?: readonly string[] },
  abilityId: string,
): boolean {
  const required = LEGIONARY_ABILITY_KEYWORDS[abilityId];
  if (!required) return false;
  return required.every((k) => subject.keywords?.some((kw) => kw.toUpperCase() === k) === true);
}
