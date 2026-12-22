import type { Roster, RosterOperative } from "./roster";
import { LEGIONARY_DATASHEETS } from "./legionaries";
import { AOD_DATASHEETS } from "./angelsOfDeath";

/**
 * 界面默认开局的双方军表（无任务开放对战用，M6；Stage 41 起可按队伍选择）。
 *
 * 只使用 [LG] p.4/p.14 与 [AOD] p.4/p.12 已核实允许的编成组合；点数留空（本批 [LG]/[AOD] 未印点数，§13）。
 * 干员 id 固定且跨队唯一（`a-*` / `b-*`），界面按 id 展示角色名。
 * 这里不是规则数据，纯界面默认值；正式导入仍走 `.ros`（M2 数据层）。
 */

function op(id: string, over: Pick<RosterOperative, "role" | "loadout" | "mark">): RosterOperative {
  return { id, ...over };
}

function aodOp(
  id: string,
  over: { role: RosterOperative<string>["role"]; loadout: string[] },
): RosterOperative<string> {
  return { id, ...over };
}

export const DEFAULT_GAME_SEED = "killzone-local-demo";

export function defaultAlphaRoster(): Roster {
  return {
    team: "legionaries",
    name: "Alpha Legionaries",
    points: null,
    operatives: [
      op("a-lead", { role: "aspiring_champion", loadout: ["plasma_pistol", "power_fist"], mark: "KHORNE" }),
      op("a-anointed", { role: "anointed", loadout: ["bolt_pistol", "daemonic_claw"], mark: "NURGLE" }),
      op("a-balefire", {
        role: "balefire_acolyte",
        loadout: ["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"],
        mark: "TZEENTCH",
      }),
      op("a-butcher", { role: "butcher", loadout: ["bolt_pistol", "double_handed_chainaxe"], mark: "SLAANESH" }),
      op("a-gunner", { role: "gunner", loadout: ["bolt_pistol", "meltagun", "fists"], mark: "UNDIVIDED" }),
      op("a-warrior", { role: "warrior", loadout: ["boltgun", "fists"], mark: "KHORNE" }),
    ],
  };
}

export function defaultBetaRoster(): Roster {
  return {
    team: "legionaries",
    name: "Beta Legionaries",
    points: null,
    operatives: [
      op("b-lead", { role: "chosen", loadout: ["tainted_bolt_pistol", "daemon_blade"], mark: "SLAANESH" }),
      op("b-shrivetalon", { role: "shrivetalon", loadout: ["bolt_pistol", "flensing_blades"], mark: "KHORNE" }),
      op("b-icon", { role: "icon_bearer", loadout: ["boltgun", "fists"], mark: "NURGLE" }),
      op("b-heavy", {
        role: "heavy_gunner",
        loadout: ["bolt_pistol", "heavy_bolter", "fists"],
        mark: "UNDIVIDED",
      }),
      op("b-gunner", { role: "gunner", loadout: ["bolt_pistol", "flamer", "fists"], mark: "TZEENTCH" }),
      op("b-warrior", { role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "NURGLE" }),
    ],
  };
}

/**
 * Angels of Death 默认 Alpha 军表（[AOD] p.12 编成）：
 * 1 名 Leader = SPACE MARINE CAPTAIN（Plasma pistol + Power fist，唯一合法组合）；
 * 5 名 = ASSAULT INTERCESSOR GRENADIER / ELIMINATOR SNIPER / HEAVY INTERCESSOR GUNNER /
 *        INTERCESSOR GUNNER / ASSAULT INTERCESSOR WARRIOR。
 */
export function defaultAodAlphaRoster(
  chapterTactics: readonly string[] = [],
  veteranChapterTactic = "",
): Roster<string> {
  const roster: Roster<string> = {
    team: "angels_of_death",
    name: "Alpha Angels of Death",
    points: null,
    operatives: [
      aodOp("a-aod-captain", {
        role: "space_marine_captain",
        loadout: ["plasma_pistol", "power_fist"],
      }),
      aodOp("a-aod-grenadier", {
        role: "assault_intercessor_grenadier",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      }),
      aodOp("a-aod-sniper", {
        role: "eliminator_sniper",
        loadout: ["bolt_pistol", "bolt_sniper_rifle", "fists"],
      }),
      aodOp("a-aod-heavy", {
        role: "heavy_intercessor_gunner",
        loadout: ["bolt_pistol", "heavy_bolter", "fists"],
      }),
      aodOp("a-aod-gunner", {
        role: "intercessor_gunner",
        loadout: ["bolt_pistol", "auxiliary_grenade_launcher", "auto_bolt_rifle", "fists"],
      }),
      aodOp("a-aod-warrior", {
        role: "assault_intercessor_warrior",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      }),
    ],
  };
  // Chapter Tactics（Stage 43）：只在选了至少一项时写键（缺省 ⇒ 与 Stage 42 的军表逐位一致）。
  const withTactics = chapterTactics.length > 0 ? { ...roster, chapterTactics: [...chapterTactics] } : roster;
  // Chapter Veteran（[AOD] p.1–2，Stage 67 §73）：军士的额外战规；未选不写键。
  return veteranChapterTactic !== ""
    ? { ...withTactics, veteranChapterTactic }
    : withTactics;
}

/**
 * Angels of Death 默认 Beta 军表（[AOD] p.12 编成）：
 * 1 名 Leader = ASSAULT INTERCESSOR SERGEANT（Heavy bolt pistol + Chainsword）；
 * 5 名 = ASSAULT INTERCESSOR WARRIOR ×2 / INTERCESSOR WARRIOR ×2 / INTERCESSOR GUNNER
 *（除 WARRIOR 外每种限 1，[AOD] p.12）。
 */
export function defaultAodBetaRoster(
  chapterTactics: readonly string[] = [],
  veteranChapterTactic = "",
): Roster<string> {
  const roster: Roster<string> = {
    team: "angels_of_death",
    name: "Beta Angels of Death",
    points: null,
    operatives: [
      aodOp("b-aod-sergeant", {
        role: "assault_intercessor_sergeant",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      }),
      aodOp("b-aod-warrior-1", {
        role: "assault_intercessor_warrior",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      }),
      aodOp("b-aod-warrior-2", {
        role: "assault_intercessor_warrior",
        loadout: ["heavy_bolt_pistol", "chainsword"],
      }),
      aodOp("b-aod-int-1", {
        role: "intercessor_warrior",
        loadout: ["bolt_rifle", "fists"],
      }),
      aodOp("b-aod-int-2", {
        role: "intercessor_warrior",
        loadout: ["stalker_bolt_rifle", "fists"],
      }),
      aodOp("b-aod-gunner", {
        role: "intercessor_gunner",
        loadout: ["bolt_pistol", "auxiliary_grenade_launcher", "auto_bolt_rifle", "fists"],
      }),
    ],
  };
  const withTactics = chapterTactics.length > 0 ? { ...roster, chapterTactics: [...chapterTactics] } : roster;
  // Chapter Veteran（[AOD] p.1–2，Stage 67 §73）：Beta 默认军表含 ASSAULT INTERCESSOR SERGEANT（有该能力）。
  return veteranChapterTactic !== ""
    ? { ...withTactics, veteranChapterTactic }
    : withTactics;
}

/**
 * 按队伍 id 取某侧的默认军表（未知队伍抛错）。
 * 目前只有 Legionaries 与 Angels of Death 两支已注册队伍；新增队伍时在这里补默认表即可。
 * `chapterTactics` 只对 Angels of Death 生效（[AOD] p.4–5）；没有 Chapter Tactic 的队伍忽略它。
 */
export function defaultRosterForTeam(
  teamId: string,
  side: "alpha" | "beta",
  chapterTactics: readonly string[] = [],
  veteranChapterTactic = "",
): Roster<string> {
  if (teamId === "legionaries") {
    return side === "alpha" ? defaultAlphaRoster() : defaultBetaRoster();
  }
  if (teamId === "angels_of_death") {
    return side === "alpha"
      ? defaultAodAlphaRoster(chapterTactics, veteranChapterTactic)
      : defaultAodBetaRoster(chapterTactics, veteranChapterTactic);
  }
  throw new Error(`未知队伍：${teamId}（无法生成默认军表）`);
}

/** 干员 id → 数据卡角色名（仅用于界面显示）。 */
export const DEFAULT_OPERATIVE_LABELS: Record<string, string> = {
  ...Object.fromEntries(
    [...defaultAlphaRoster().operatives, ...defaultBetaRoster().operatives].map((o) => [
      o.id,
      LEGIONARY_DATASHEETS[o.role].name,
    ]),
  ),
  ...Object.fromEntries(
    [...defaultAodAlphaRoster().operatives, ...defaultAodBetaRoster().operatives].map((o) => [
      o.id,
      AOD_DATASHEETS[o.role as keyof typeof AOD_DATASHEETS].name,
    ]),
  ),
};

export function defaultOperativeLabel(id: string): string {
  return DEFAULT_OPERATIVE_LABELS[id] ?? id;
}
