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
