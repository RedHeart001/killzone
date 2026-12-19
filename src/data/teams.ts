import { buildTeamRegistry, type TeamDatasheet, type TeamDefinition, type TeamRegistry } from "./team";
import {
  LEGIONARY_ARCHETYPES,
  LEGIONARY_DATASHEETS,
  LEGIONARY_FACTION_RULES,
  LEGIONARY_MARKS,
  LEGIONARY_WEAPON_OPTIONS,
  LEGIONARY_WEAPONS,
} from "./legionaries";

/**
 * 已注册队伍定义（M9）。当前只有一支官方队伍 Legionaries（本地官方 PDF 仅含该队，§12）；
 * 新增队伍时只需追加一份 TeamDefinition 并通过 validateTeamDefinition，不改引擎。
 */

export const LEGIONARIES_TEAM_ID = "legionaries";
export const LEGIONARY_KILL_TEAM_SIZE = 6;

const LEGIONARY_TEAM_DATASHEETS: Record<string, TeamDatasheet> = Object.fromEntries(
  Object.values(LEGIONARY_DATASHEETS).map((ds) => {
    const sheet: TeamDatasheet = {
      role: ds.role,
      name: ds.name,
      aliases: [ds.name.replace(/^Legionary\s+/i, "")],
      apl: ds.apl,
      moveIn: ds.moveIn,
      save: ds.save,
      wounds: ds.wounds,
      keywords: [...ds.keywords],
      abilities: [...ds.abilities],
      allowedLoadouts: ds.allowedLoadouts.map((loadout) => [...loadout]),
      leader: ds.leader,
      unique: ds.unique,
      forbiddenChoices: [...ds.forbiddenMarks],
      source: ds.source,
    };
    return [ds.role, sheet];
  }),
);

export const LEGIONARIES_TEAM: TeamDefinition = {
  id: LEGIONARIES_TEAM_ID,
  name: "Legionaries",
  aliases: ["Legionary", "Heretic Astartes"],
  killTeamSize: LEGIONARY_KILL_TEAM_SIZE,
  leaderCount: 1,
  operativeChoice: { name: "Mark of Chaos", choices: LEGIONARY_MARKS },
  datasheets: LEGIONARY_TEAM_DATASHEETS,
  weapons: LEGIONARY_WEAPONS,
  weaponOptions: LEGIONARY_WEAPON_OPTIONS,
  archetypes: LEGIONARY_ARCHETYPES,
  factionRules: LEGIONARY_FACTION_RULES,
  source: "[LG] p.1–4, p.14",
};

/** 默认队伍注册表；测试或未来扩展可通过 buildTeamRegistry 组装新注册表。 */
export const TEAM_REGISTRY: TeamRegistry = buildTeamRegistry([LEGIONARIES_TEAM]);
