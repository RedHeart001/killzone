import type { Weapon, WeaponRule } from "../engine/types";

/**
 * Legionaries 队伍的结构化数据（[LG] p.1–3 数据卡；[LG] p.4、p.14 编成列表）。
 *
 * 只收录官方免费 PDF 印出的取值：
 * - 数据卡：APL / MOVE / SAVE / WOUNDS、关键词、武器档案、能力名；
 * - 编成：1 名 Leader（ASPIRING CHAMPION 或 CHOSEN）+ 5 名；除 WARRIOR 外每种限 1；
 *   装备必须匹配编成列表列出的组合；
 * - Marks of Chaos：每名 LEGIONARY 选 1 个，BALEFIRE ACOLYTE 不能选 KHORNE（[LG] p.4）。
 *
 * 本批 [LG] 未印点数，因此数据里没有点数取值；`.ros` 携带的点数只作外部数据原样保留。
 * 规则原文见 rules-notes §8，不在代码中复述。
 */

export type LegionaryRole =
  | "aspiring_champion"
  | "chosen"
  | "anointed"
  | "balefire_acolyte"
  | "butcher"
  | "gunner"
  | "heavy_gunner"
  | "icon_bearer"
  | "shrivetalon"
  | "warrior";

export type MarkOfChaos = "KHORNE" | "NURGLE" | "SLAANESH" | "TZEENTCH" | "UNDIVIDED";

/** Marks of Chaos 五选一（[LG] p.4）。 */
export const LEGIONARY_MARKS: readonly MarkOfChaos[] = ["KHORNE", "NURGLE", "SLAANESH", "TZEENTCH", "UNDIVIDED"];

function ranged(
  id: string,
  name: string,
  atk: number,
  hit: number,
  dmgNormal: number,
  dmgCrit: number,
  rangeIn: number | null,
  rules: WeaponRule[],
): Weapon {
  return { id, name, kind: "ranged", atk, hit, dmgNormal, dmgCrit, rangeIn, rules };
}

function melee(
  id: string,
  name: string,
  atk: number,
  hit: number,
  dmgNormal: number,
  dmgCrit: number,
  rules: WeaponRule[],
): Weapon {
  return { id, name, kind: "melee", atk, hit, dmgNormal, dmgCrit, rangeIn: null, rules };
}

/**
 * 数据卡上出现的全部武器档案（按 NAME / ATK / HIT / DMG / WR 五栏，[LG] p.1–3）。
 * 多档案武器（Plasma pistol / Plasma gun / Heavy bolter / Missile launcher / Reaper chaincannon）
 * 每个档案各占一个 Weapon，编成时由同一个选项一起带入。
 */
export const LEGIONARY_WEAPONS: Record<string, Weapon> = {
  // [LG] p.1 Aspiring Champion / Chosen
  plasma_pistol_standard: ranged("plasma_pistol_standard", "Plasma pistol (standard)", 4, 3, 3, 5, 8, [
    { type: "piercing", x: 1 },
  ]),
  plasma_pistol_supercharge: ranged("plasma_pistol_supercharge", "Plasma pistol (supercharge)", 4, 3, 4, 5, 8, [
    { type: "hot" },
    { type: "lethal", x: 5 },
    { type: "piercing", x: 1 },
  ]),
  tainted_bolt_pistol: ranged("tainted_bolt_pistol", "Tainted bolt pistol", 4, 3, 3, 5, 8, [
    { type: "rending" },
  ]),
  power_fist: melee("power_fist", "Power fist", 5, 4, 5, 7, [{ type: "brutal" }]),
  power_maul: melee("power_maul", "Power maul", 5, 3, 4, 6, [{ type: "shock" }]),
  power_weapon: melee("power_weapon", "Power weapon", 5, 3, 4, 6, [{ type: "lethal", x: 5 }]),
  tainted_chainsword: melee("tainted_chainsword", "Tainted chainsword", 5, 3, 4, 5, [{ type: "rending" }]),
  daemon_blade: melee("daemon_blade", "Daemon blade", 5, 3, 4, 7, [{ type: "lethal", x: 5 }]),

  // [LG] p.1 Anointed / Balefire Acolyte
  bolt_pistol: ranged("bolt_pistol", "Bolt pistol", 4, 3, 3, 4, 8, []),
  daemonic_claw: melee("daemonic_claw", "Daemonic claw", 5, 3, 4, 5, [{ type: "rending" }]),
  fireblast: ranged("fireblast", "Fireblast", 4, 3, 3, 4, null, [
    { type: "psychic" },
    { type: "blast", x: 2 },
    { type: "devastating", x: 1, distanceIn: 1 },
    { type: "saturate" },
  ]),
  life_siphon: ranged("life_siphon", "Life siphon", 5, 3, 3, 3, null, [
    { type: "psychic" },
    { type: "saturate" },
    // Siphon Life（[LG] 数据卡，Stage 68 §75）：武器规则不改数据武器档案（冻结旧回放的
    // 武器哈希不变），引擎按「BALEFIRE ACOLYTE 关键词 + 固定武器 id」推导（见 combat.ts）。
  ]),
  fell_dagger: melee("fell_dagger", "Fell dagger", 5, 3, 3, 4, [{ type: "psychic" }, { type: "rending" }]),

  // [LG] p.2 Butcher / Gunner / Heavy Gunner / Icon Bearer
  double_handed_chainaxe: melee("double_handed_chainaxe", "Double-handed chainaxe", 5, 4, 5, 7, [
    { type: "brutal" },
  ]),
  flamer: ranged("flamer", "Flamer", 4, 2, 3, 3, 8, [{ type: "saturate" }, { type: "torrent", x: 2 }]),
  meltagun: ranged("meltagun", "Meltagun", 4, 3, 6, 3, 6, [
    { type: "devastating", x: 4 },
    { type: "piercing", x: 2 },
  ]),
  plasma_gun_standard: ranged("plasma_gun_standard", "Plasma gun (standard)", 4, 3, 4, 6, null, [
    { type: "piercing", x: 1 },
  ]),
  plasma_gun_supercharge: ranged("plasma_gun_supercharge", "Plasma gun (supercharge)", 4, 3, 5, 6, null, [
    { type: "hot" },
    { type: "lethal", x: 5 },
    { type: "piercing", x: 1 },
  ]),
  fists: melee("fists", "Fists", 4, 3, 3, 4, []),
  heavy_bolter_focused: ranged("heavy_bolter_focused", "Heavy bolter (focused)", 5, 3, 4, 5, null, [
    { type: "heavy", only: ["reposition"] },
    { type: "piercing_crits", x: 1 },
  ]),
  heavy_bolter_sweeping: ranged("heavy_bolter_sweeping", "Heavy bolter (sweeping)", 4, 3, 4, 5, null, [
    { type: "heavy", only: ["reposition"] },
    { type: "piercing_crits", x: 1 },
    { type: "torrent", x: 1 },
  ]),
  missile_launcher_frag: ranged("missile_launcher_frag", "Missile launcher (frag)", 4, 3, 3, 5, null, [
    { type: "blast", x: 2 },
    { type: "heavy", only: ["reposition"] },
  ]),
  missile_launcher_krak: ranged("missile_launcher_krak", "Missile launcher (krak)", 4, 3, 5, 7, null, [
    { type: "heavy", only: ["reposition"] },
    { type: "piercing", x: 1 },
  ]),
  reaper_chaincannon_focused: ranged("reaper_chaincannon_focused", "Reaper chaincannon (focused)", 5, 3, 3, 4, null, [
    { type: "ceaseless" },
    { type: "heavy", only: ["reposition"] },
    { type: "punishing" },
  ]),
  reaper_chaincannon_sweeping: ranged("reaper_chaincannon_sweeping", "Reaper chaincannon (sweeping)", 4, 3, 3, 4, null, [
    { type: "ceaseless" },
    { type: "heavy", only: ["reposition"] },
    { type: "punishing" },
    { type: "torrent", x: 2 },
  ]),
  boltgun: ranged("boltgun", "Boltgun", 4, 3, 3, 4, null, []),

  // [LG] p.2–3 Icon Bearer / Shrivetalon / Warrior
  chainsword: melee("chainsword", "Chainsword", 5, 3, 4, 5, []),
  flensing_blades: melee("flensing_blades", "Flensing blades", 5, 3, 3, 5, [{ type: "lethal", x: 5 }]),
};

/**
 * 数据卡装备选项：选项名对应编成列表 / `.ros` 里的选择名（[LG] p.1–3、p.4、p.14）。
 * `weaponIds` 指向 `LEGIONARY_WEAPONS` 的全部档案（多档案武器一次带入多件）。
 */
export interface LegionaryWeaponOption {
  id: string;
  name: string;
  weaponIds: string[];
}

export const LEGIONARY_WEAPON_OPTIONS: Record<string, LegionaryWeaponOption> = {
  plasma_pistol: {
    id: "plasma_pistol",
    name: "Plasma pistol",
    weaponIds: ["plasma_pistol_standard", "plasma_pistol_supercharge"],
  },
  tainted_bolt_pistol: { id: "tainted_bolt_pistol", name: "Tainted bolt pistol", weaponIds: ["tainted_bolt_pistol"] },
  power_fist: { id: "power_fist", name: "Power fist", weaponIds: ["power_fist"] },
  power_maul: { id: "power_maul", name: "Power maul", weaponIds: ["power_maul"] },
  power_weapon: { id: "power_weapon", name: "Power weapon", weaponIds: ["power_weapon"] },
  tainted_chainsword: { id: "tainted_chainsword", name: "Tainted chainsword", weaponIds: ["tainted_chainsword"] },
  daemon_blade: { id: "daemon_blade", name: "Daemon blade", weaponIds: ["daemon_blade"] },
  bolt_pistol: { id: "bolt_pistol", name: "Bolt pistol", weaponIds: ["bolt_pistol"] },
  daemonic_claw: { id: "daemonic_claw", name: "Daemonic claw", weaponIds: ["daemonic_claw"] },
  fireblast: { id: "fireblast", name: "Fireblast", weaponIds: ["fireblast"] },
  life_siphon: { id: "life_siphon", name: "Life siphon", weaponIds: ["life_siphon"] },
  fell_dagger: { id: "fell_dagger", name: "Fell dagger", weaponIds: ["fell_dagger"] },
  double_handed_chainaxe: {
    id: "double_handed_chainaxe",
    name: "Double-handed chainaxe",
    weaponIds: ["double_handed_chainaxe"],
  },
  flamer: { id: "flamer", name: "Flamer", weaponIds: ["flamer"] },
  meltagun: { id: "meltagun", name: "Meltagun", weaponIds: ["meltagun"] },
  plasma_gun: {
    id: "plasma_gun",
    name: "Plasma gun",
    weaponIds: ["plasma_gun_standard", "plasma_gun_supercharge"],
  },
  fists: { id: "fists", name: "Fists", weaponIds: ["fists"] },
  heavy_bolter: {
    id: "heavy_bolter",
    name: "Heavy bolter",
    weaponIds: ["heavy_bolter_focused", "heavy_bolter_sweeping"],
  },
  missile_launcher: {
    id: "missile_launcher",
    name: "Missile launcher",
    weaponIds: ["missile_launcher_frag", "missile_launcher_krak"],
  },
  reaper_chaincannon: {
    id: "reaper_chaincannon",
    name: "Reaper chaincannon",
    weaponIds: ["reaper_chaincannon_focused", "reaper_chaincannon_sweeping"],
  },
  boltgun: { id: "boltgun", name: "Boltgun", weaponIds: ["boltgun"] },
  chainsword: { id: "chainsword", name: "Chainsword", weaponIds: ["chainsword"] },
  flensing_blades: { id: "flensing_blades", name: "Flensing blades", weaponIds: ["flensing_blades"] },
};

export interface LegionaryDatasheet {
  role: LegionaryRole;
  /** 数据卡名（[LG] p.1–3）。 */
  name: string;
  /** 数据卡 APL（全员 3，[LG] p.1–3）。 */
  apl: number;
  /** 数据卡 MOVE（全员 6"，[LG] p.1–3）。 */
  moveIn: number;
  /** 数据卡 SAVE 目标值（全员 3+）。 */
  save: number;
  wounds: number;
  /** 基座直径（mm，数据卡右下角印刷；[LG] p.1–3 全部 10 张卡均为 32mm）。 */
  baseMm: number;
  /** 数据卡底部关键词原文（大写）。 */
  keywords: string[];
  /** 数据卡专属规则 / 专属动作的标识（原文见 rules-notes §8.2，未接入引擎）。 */
  abilities: string[];
  /** 编成列表允许的装备选项组合（[LG] p.4、p.14）；每组是若干选项 id。 */
  allowedLoadouts: string[][];
  /** 是否属于「1 名从下列选」的 Leader 池。 */
  leader: boolean;
  /** 除 WARRIOR 外每种只能编入一次（[LG] p.14）。 */
  unique: boolean;
  /** 不能选择的 Marks of Chaos（BALEFIRE ACOLYTE 不能选 KHORNE，[LG] p.4）。 */
  forbiddenMarks: MarkOfChaos[];
  source: string;
}

const LEADER_RANGED = ["plasma_pistol", "tainted_bolt_pistol"];
const CHAMPION_MELEE = ["power_fist", "power_maul", "power_weapon", "tainted_chainsword"];

/** 10 张 Legionaries 数据卡与编成选项（[LG] p.1–3、p.4、p.14）。 */
export const LEGIONARY_DATASHEETS: Record<LegionaryRole, LegionaryDatasheet> = {
  aspiring_champion: {
    role: "aspiring_champion",
    baseMm: 32,
    name: "Legionary Aspiring Champion",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 15,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "LEADER", "ASPIRING CHAMPION"],
    abilities: ["in_the_eyes_of_the_gods"],
    allowedLoadouts: LEADER_RANGED.flatMap((rangedId) => CHAMPION_MELEE.map((meleeId) => [rangedId, meleeId])),
    leader: true,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.1, p.4, p.14",
  },
  chosen: {
    role: "chosen",
    baseMm: 32,
    name: "Legionary Chosen",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 15,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "LEADER", "CHOSEN"],
    abilities: ["daemonic_aura", "soul_gorge"],
    allowedLoadouts: [
      ["plasma_pistol", "daemon_blade"],
      ["tainted_bolt_pistol", "daemon_blade"],
    ],
    leader: true,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.1, p.4, p.14",
  },
  anointed: {
    role: "anointed",
    baseMm: 32,
    name: "Legionary Anointed",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "ANOINTED"],
    abilities: ["unleash_daemon"],
    allowedLoadouts: [["bolt_pistol", "daemonic_claw"]],
    leader: false,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.1, p.4, p.14",
  },
  balefire_acolyte: {
    role: "balefire_acolyte",
    baseMm: 32,
    name: "Legionary Balefire Acolyte",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "PSYKER", "BALEFIRE ACOLYTE"],
    abilities: ["siphon_life"],
    allowedLoadouts: [["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"]],
    leader: false,
    unique: true,
    forbiddenMarks: ["KHORNE"],
    source: "[LG] p.1, p.4, p.14",
  },
  butcher: {
    role: "butcher",
    baseMm: 32,
    name: "Legionary Butcher",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "BUTCHER"],
    abilities: ["devastating_onslaught"],
    allowedLoadouts: [["bolt_pistol", "double_handed_chainaxe"]],
    leader: false,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.2, p.4, p.14",
  },
  gunner: {
    role: "gunner",
    baseMm: 32,
    name: "Legionary Gunner",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "GUNNER"],
    abilities: [],
    allowedLoadouts: [
      ["bolt_pistol", "flamer", "fists"],
      ["bolt_pistol", "meltagun", "fists"],
      ["bolt_pistol", "plasma_gun", "fists"],
    ],
    leader: false,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.2, p.4, p.14",
  },
  heavy_gunner: {
    role: "heavy_gunner",
    baseMm: 32,
    name: "Legionary Heavy Gunner",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "HEAVY GUNNER"],
    abilities: [],
    allowedLoadouts: [
      ["bolt_pistol", "heavy_bolter", "fists"],
      ["bolt_pistol", "missile_launcher", "fists"],
      ["bolt_pistol", "reaper_chaincannon", "fists"],
    ],
    leader: false,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.2, p.4, p.14",
  },
  icon_bearer: {
    role: "icon_bearer",
    baseMm: 32,
    name: "Legionary Icon Bearer",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "ICON BEARER"],
    abilities: ["icon_bearer", "favoured_of_the_dark_gods"],
    allowedLoadouts: [
      ["boltgun", "fists"],
      ["bolt_pistol", "chainsword"],
    ],
    leader: false,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.2, p.4, p.14",
  },
  shrivetalon: {
    role: "shrivetalon",
    baseMm: 32,
    name: "Legionary Shrivetalon",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "SHRIVETALON"],
    abilities: ["vicious_reflexes", "horrifying_dismemberment", "grisly_mark"],
    allowedLoadouts: [["bolt_pistol", "flensing_blades"]],
    leader: false,
    unique: true,
    forbiddenMarks: [],
    source: "[LG] p.3, p.4, p.14",
  },
  warrior: {
    role: "warrior",
    baseMm: 32,
    name: "Legionary Warrior",
    apl: 3,
    moveIn: 6,
    save: 3,
    wounds: 14,
    keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "WARRIOR"],
    abilities: ["infernal_pact"],
    allowedLoadouts: [
      ["boltgun", "fists"],
      ["bolt_pistol", "chainsword"],
    ],
    leader: false,
    unique: false,
    forbiddenMarks: [],
    source: "[LG] p.3, p.4, p.14",
  },
};

/** 阵营 Archetypes（[LG] p.4, p.14）：仅记录，未参与编成校验。 */
export const LEGIONARY_ARCHETYPES = ["SECURITY", "SEEK & DESTROY"] as const;

/** 阵营规则标识（[LG] p.4–6）：原文见 rules-notes §8.3，未接入引擎。 */
export const LEGIONARY_FACTION_RULES = ["marks_of_chaos", "astartes"] as const;

// ---------------------------------------------------------------------------
// 数据卡专属能力登记（Stage 68 §75）
// ---------------------------------------------------------------------------

export interface LegionaryAbilityRule {
  id: string;
  name: string;
  /** [LG] 数据卡印刷原文（官方 PDF 该字段字形乱码，经 Warhammer Community / BattleScribe 转录校对，待官方卡包核对）。 */
  text: string;
  source: string;
  implemented: boolean;
  /** 未接入原因（implemented=false 时必填）。 */
  unimplementedReason?: string;
  effects: string[];
}

/**
 * LEGIONARIES 数据卡专属能力 11 项（[LG] 数据卡 p.1–3）。
 *
 * 来源说明：本地官方 PDF `data/sources/official/teams/legionaries.pdf`（gitignored）的数据卡
 * 能力文本框使用自定义字体，`data/parsed/legionaries*.txt` 抽出为乱码；能力原文经
 * Warhammer Community 官方团队规则页（eng_kt_teamrules_legionaries_jan25，含 Update 1.0）
 * 与 BattleScribe 数据（newrecruit / ktdash）交叉转录，标注为二手转录、待官方卡包核对。
 * 引擎按数据卡关键词推导能力归属（`src/engine/abilities.ts` hasLegionaryAbility），
 * 不新增 `Operative.abilities` 状态键。
 */
export const LEGIONARY_ABILITY_RULES: readonly LegionaryAbilityRule[] = [
  {
    id: "in_the_eyes_of_the_gods",
    name: "In the Eyes of the Gods",
    text: "Once per Turning Point, if this operative incapacitates an enemy operative, add 1 to its APL stat until the end of the Turning Point.",
    source: "[LG] 数据卡 p.1（二手转录，官方 Jan-25 团队规则页口径；待官方卡包核对）",
    implemented: true,
    effects: ["once_per_tp_apl_plus_1_until_tp_end_on_incapacitation"],
  },
  {
    id: "daemonic_aura",
    name: "Daemonic Aura",
    text: "Whenever an enemy operative performs the Fall Back action while within control range of this operative, you can use this rule. If you do, roll one D6: on a 3+, that enemy operative cannot perform that action during that activation/counteraction (the AP spent on it is refunded).",
    source: "[LG] 数据卡 p.2（官方团队规则页转录）",
    implemented: true,
    effects: ["fall_back_within_control_range_d6_3plus_action_cancelled_ap_refunded"],
  },
  {
    id: "soul_gorge",
    name: "Soul Gorge",
    text: "After this operative fights or retaliates, if it isn't incapacitated, but it incapacitated an enemy operative or inflicted Critical Dmg during that sequence, it regains up to D3+1 lost wounds.",
    source: "[LG] 数据卡 p.2 + Update 1.0（官方勘误文本）",
    implemented: true,
    effects: ["after_fight_if_incapped_enemy_or_inflicted_critical_dmg_regains_up_to_d3_plus_1"],
  },
  {
    id: "unleash_daemon",
    name: "Unleash Daemon",
    text: "Once per battle, when this operative is activated, you can use this rule. If you do, until the end of the battle: this operative cannot perform the Pick Up Marker or mission actions (excluding Operate Hatch); Normal and Critical Dmg of 4 or more inflicts 1 less damage on this operative (with NURGLE, an attack dice's damage cannot be reduced by more than 1 in total); its daemonic claw has the Ceaseless and Lethal 5+ weapon rules.",
    source: "[LG] 数据卡 p.2 + Update 1.0 附加文字（转录）",
    implemented: true,
    effects: [
      "once_per_battle_0ap_on_activation_until_battle_end",
      "dmg_4plus_inflicts_1_less_nurgle_total_reduction_capped_1",
      "daemonic_claw_gains_ceaseless_and_lethal_5plus",
      "mission_marker_actions_restriction_not_modeled",
    ],
  },
  {
    id: "siphon_life",
    name: "Siphon Life",
    text: "When you select this weapon, you can use this rule. If you do, at the start of the Resolve Attack Dice step, select one friendly LEGIONARY operative visible to and within 6\" of this operative. For each attack die you resolve during that step that inflicts damage, that friendly operative regains 1 lost wound, or D3 lost wounds if it was a critical success. You cannot use this weapon rule more than once per Turning Point.",
    source: "[LG] 数据卡 p.3（转录）",
    implemented: true,
    effects: ["life_siphon_and_fell_dagger_heal_friendly_legionary_per_damage_die_once_per_tp"],
  },
  {
    id: "devastating_onslaught",
    name: "Devastating Onslaught",
    text: "Whenever this operative is fighting or retaliating, enemy operatives cannot assist. At the end of each enemy operative's activation or counteraction, you can select an enemy operative within 2\" of this operative. This operative can perform a free Charge action (you can change its order to Engage to do so), but it cannot move more than 2\" and must end that move within control range of that selected operative.",
    source: "[LG] 数据卡 p.2（BattleScribe 数据转录；官方 PDF 字形乱码，待官方卡包核对）",
    implemented: false,
    unimplementedReason:
      "第一条（敌方不能 assist）已由 Stage 49 §54 经 BUTCHER 关键词接入；第二条需要「敌方激活/反制结束」响应窗口与 0AP 自由 Charge（≤2″、必须以所选敌方 control range 内结束）——属于新窗口机制，登记待后续接入",
    effects: ["enemy_cannot_assist_while_fighting_or_retaliating"],
  },
  {
    id: "icon_bearer",
    name: "Icon Bearer",
    text: "Whenever determining control of a marker, treat this operative's APL stat as 1 higher. Note this is not a change to its APL stat, so any changes are cumulative with this.",
    source: "[LG] 数据卡 p.3（转录）",
    implemented: false,
    unimplementedReason:
      "objective marker / 控制判定属于任务系统（S3 线），开放对战引擎未建模 marker，无法接入",
    effects: [],
  },
  {
    id: "favoured_of_the_dark_gods",
    name: "Favoured of the Dark Gods",
    text: "In the Ready step of each Strategy phase, if this operative controls an objective marker that isn't tainted, that objective marker is tainted for the battle and you gain 1CP. Note that if any operative (including enemy operatives) has tainted an objective marker, you cannot taint that objective marker.",
    source: "[LG] 数据卡 p.3（转录）",
    implemented: false,
    unimplementedReason:
      "objective marker / taint / Ready step 得 CP 属于任务系统（S3 线），开放对战引擎未建模 marker，无法接入",
    effects: [],
  },
  {
    id: "vicious_reflexes",
    name: "Vicious Reflexes",
    text: "Whenever this operative is retaliating, you resolve the first attack dice (i.e. defender instead of attacker).",
    source: "[LG] 数据卡 p.3（转录）",
    implemented: true,
    effects: ["when_retaliating_defender_resolves_first_attack_dice"],
  },
  {
    id: "horrifying_dismemberment",
    name: "Horrifying Dismemberment",
    text: "Whenever this operative incapacitates an enemy operative while fighting or retaliating, select one other enemy operative visible to and within 3\" of either this operative or the incapacitated enemy operative. Subtract 1 from that enemy operative's APL stat until the end of its next activation.",
    source: "[LG] 数据卡 p.3（转录）",
    implemented: true,
    effects: ["on_fight_kill_select_other_enemy_visible_within_3in_apl_minus_1_until_next_activation_end"],
  },
  {
    id: "grisly_mark",
    name: "Grisly Mark",
    text: "2AP: Place your Grisly marker within this operative's control range. Whenever an enemy operative is within 3\" of your Grisly marker, your opponent must spend 1 additional AP for that enemy operative to perform the Pick Up Marker and mission actions. Whenever determining control of a marker, treat the total APL stat of enemy operatives that contest it as 1 lower if at least one of those enemy operatives is within 3\" of your Grisly marker. This operative cannot perform this action while within control range of an enemy operative.",
    source: "[LG] 数据卡 p.3（转录）",
    implemented: false,
    unimplementedReason:
      "Grisly marker 与 objective marker / Pick Up Marker / 控制判定属于任务系统（S3 线），开放对战引擎未建模 marker，无法接入",
    effects: [],
  },
  {
    id: "infernal_pact",
    name: "Infernal Pact",
    text: "Once per battle, when a friendly LEGIONARY WARRIOR operative is activated, you can use this rule. If you do, change that operative's Marks of Chaos keyword.",
    source: "[LG] 数据卡 p.1 / p.11（原文）",
    implemented: true,
    effects: ["once_per_battle_change_warrior_mark_on_activation"],
  },
];

/** 是否已接入引擎的 LEGIONARIES 数据卡能力 id 列表（界面/测试用）。 */
export const LEGIONARY_IMPLEMENTED_ABILITY_IDS: readonly string[] = LEGIONARY_ABILITY_RULES.filter(
  (rule) => rule.implemented,
).map((rule) => rule.id);
