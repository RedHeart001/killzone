import {
  AOD_CHAPTER_TACTICS,
  AOD_DATASHEETS,
  AOD_FACTION_RULES,
  AOD_ARCHETYPES,
  AOD_WEAPON_OPTIONS,
  AOD_WEAPONS,
  type AodChapterTacticDef,
} from "./angelsOfDeath";
import { ANGEL_OF_DEATH_PLOYS, LEGIONARY_PLOYS } from "./ploys";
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
 * 已注册队伍定义（M9）。当前有两支官方队伍：
 * - Legionaries（[LG] p.1–4, p.14，本地免费 PDF）；
 * - Angels of Death（[AOD] p.1–14，2026-12 官方在线规则 PDF，Stage 40 加入）。
 * 新增队伍时只需追加一份 TeamDefinition 并通过 validateTeamDefinition，不改引擎。
 */

export const LEGIONARIES_TEAM_ID = "legionaries";
export const LEGIONARY_KILL_TEAM_SIZE = 6;

export const ANGELS_OF_DEATH_TEAM_ID = "angels_of_death";
export const ANGEL_OF_DEATH_KILL_TEAM_SIZE = 6;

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
      baseMm: ds.baseMm,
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
  ploys: LEGIONARY_PLOYS,
  source: "[LG] p.1–4, p.14",
};

const AOD_TEAM_DATASHEETS: Record<string, TeamDatasheet> = Object.fromEntries(
  Object.values(AOD_DATASHEETS).map((ds) => {
    const sheet: TeamDatasheet = {
      role: ds.role,
      name: ds.name,
      aliases: [`Angel of Death ${ds.name}`, ds.name.replace(/^Angel of Death\s+/i, "")],
      apl: ds.apl,
      moveIn: ds.moveIn,
      save: ds.save,
      wounds: ds.wounds,
      baseMm: ds.baseMm,
      keywords: [...ds.keywords],
      abilities: [...ds.abilities],
      allowedLoadouts: ds.allowedLoadouts.map((loadout) => [...loadout]),
      leader: ds.leader,
      unique: ds.unique,
      source: ds.source,
    };
    return [ds.role, sheet];
  }),
);

export const ANGELS_OF_DEATH_TEAM: TeamDefinition = {
  id: ANGELS_OF_DEATH_TEAM_ID,
  name: "Angels of Death",
  aliases: ["Angel of Death", "Astartes"],
  killTeamSize: ANGEL_OF_DEATH_KILL_TEAM_SIZE,
  leaderCount: 1,
  // 无阵营选项系统：每名干员无需选择 Mark（[AOD] p.12 编成列表）
  operativeChoice: null,
  datasheets: AOD_TEAM_DATASHEETS,
  weapons: AOD_WEAPONS,
  weaponOptions: AOD_WEAPON_OPTIONS,
  archetypes: AOD_ARCHETYPES,
  factionRules: AOD_FACTION_RULES,
  ploys: ANGEL_OF_DEATH_PLOYS,
  source: "[AOD] p.1–14",
};

/**
 * 各队伍的 Chapter Tactics 选项表（Stage 43，§48）：目前只有 Angels of Death（[AOD] p.4–5）。
 * 未登记队伍 = 没有 Chapter Tactic 可选。
 */
export const TEAM_CHAPTER_TACTICS: Record<string, readonly AodChapterTacticDef[]> = {
  [ANGELS_OF_DEATH_TEAM_ID]: AOD_CHAPTER_TACTICS,
};

/** 默认队伍注册表；测试或未来扩展可通过 buildTeamRegistry 组装新注册表。 */
export const TEAM_REGISTRY: TeamRegistry = buildTeamRegistry([LEGIONARIES_TEAM, ANGELS_OF_DEATH_TEAM]);
