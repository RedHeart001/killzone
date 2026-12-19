import type { Roster, RosterOperative } from "./roster";
import { LEGIONARY_DATASHEETS } from "./legionaries";

/**
 * 界面默认开局的双方 Legionaries 军表（无任务开放对战用，M6）。
 *
 * 只使用 [LG] p.4/p.14 已核实允许的编成组合；点数留空（本批 [LG] 未印点数，§13）。
 * 干员 id 固定且跨队唯一（`a-*` / `b-*`），界面按 id 展示角色名。
 * 这里不是规则数据，纯界面默认值；正式导入仍走 `.ros`（M2 数据层）。
 */

function op(id: string, over: Pick<RosterOperative, "role" | "loadout" | "mark">): RosterOperative {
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

/** 干员 id → 数据卡角色名（仅用于界面显示）。 */
export const DEFAULT_OPERATIVE_LABELS: Record<string, string> = Object.fromEntries(
  [...defaultAlphaRoster().operatives, ...defaultBetaRoster().operatives].map((o) => [
    o.id,
    LEGIONARY_DATASHEETS[o.role].name,
  ]),
);

export function defaultOperativeLabel(id: string): string {
  return DEFAULT_OPERATIVE_LABELS[id] ?? id;
}
