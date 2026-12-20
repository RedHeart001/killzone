import { describe, expect, it } from "vitest";
import {
  AOD_ABILITY_NAMES,
  AOD_ARCHETYPES,
  AOD_DATASHEETS,
  AOD_FACTION_RULES,
  AOD_WEAPON_OPTIONS,
  AOD_WEAPONS,
  type AngelOfDeathRole,
} from "../src/data/angelsOfDeath";
import { createOpenPlayGame } from "../src/data/openPlay";
import {
  RosterValidationError,
  canonicalTeamLoadout,
  rosterToOperatives,
  validateRoster,
  type Roster,
  type RosterOperative,
} from "../src/data/roster";
import {
  ANGELS_OF_DEATH_TEAM,
  ANGEL_OF_DEATH_KILL_TEAM_SIZE,
  TEAM_REGISTRY,
} from "../src/data/teams";
import { validateTeamDefinition } from "../src/data/team";
import { stateHash } from "../src/engine/canonical";
import { commit } from "../src/engine/engine";
import { legalActions } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { chooseDropZone, deploy, startDeployment } from "../src/engine/actions";
import { enumerateCandidates } from "../src/ai/candidates";
import type { Action, Context } from "../src/engine/types";

/**
 * Stage 40（§45）：第二支官方队伍 Angels of Death（[AOD] p.1–14，2026-12 官方在线规则 PDF）。
 *
 * 验收口径（表 6-1 M9）：
 * - 每加一支队伍，引擎单测全绿、旧回放不破；
 * - 数据全部来自官方 PDF 并标页码；不编造未印出的取值；
 * - 新队伍不改引擎：只加一份 TeamDefinition 进注册表，旧队伍与旧回放哈希不变。
 */

const ALL_ROLES: AngelOfDeathRole[] = [
  "assault_intercessor_sergeant",
  "intercessor_sergeant",
  "space_marine_captain",
  "assault_intercessor_grenadier",
  "assault_intercessor_warrior",
  "eliminator_sniper",
  "heavy_intercessor_gunner",
  "intercessor_gunner",
  "intercessor_warrior",
];

/** 合法 Angels of Death 军表：1 名 Leader + 5 名非 Leader（[AOD] p.12）。 */
function aodRoster(overrides: Partial<Record<AngelOfDeathRole, string[]>> = {}): Roster<string> {
  const loadoutOf = (role: AngelOfDeathRole): string[] =>
    overrides[role] ?? [...AOD_DATASHEETS[role].allowedLoadouts[0]!];
  return {
    team: "angels_of_death",
    name: "Test Angels",
    points: null,
    operatives: [
      { id: "c1", role: "space_marine_captain", loadout: loadoutOf("space_marine_captain") },
      { id: "c2", role: "assault_intercessor_grenadier", loadout: loadoutOf("assault_intercessor_grenadier") },
      { id: "c3", role: "eliminator_sniper", loadout: loadoutOf("eliminator_sniper") },
      { id: "c4", role: "heavy_intercessor_gunner", loadout: loadoutOf("heavy_intercessor_gunner") },
      { id: "c5", role: "intercessor_gunner", loadout: loadoutOf("intercessor_gunner") },
      { id: "c6", role: "assault_intercessor_warrior", loadout: loadoutOf("assault_intercessor_warrior") },
    ],
  };
}

const ctx: Context = { params: KT3_PARAMS };

describe("Stage 40 Angels of Death 数据（§45）", () => {
  it("数据卡逐项核对：9 张、APL/MOVE/SAVE/WOUNDS 与官方 PDF 一致", () => {
    expect(Object.keys(AOD_DATASHEETS).sort()).toEqual([...ALL_ROLES].sort());
    const expected: Record<AngelOfDeathRole, { apl: number; move: number; save: number; wounds: number; leader: boolean }> = {
      // [AOD] p.1
      space_marine_captain: { apl: 3, move: 6, save: 3, wounds: 15, leader: true },
      assault_intercessor_sergeant: { apl: 3, move: 6, save: 3, wounds: 15, leader: true },
      intercessor_sergeant: { apl: 3, move: 6, save: 3, wounds: 15, leader: true },
      // [AOD] p.2 / p.10 勘误 Move 5"
      assault_intercessor_grenadier: { apl: 3, move: 6, save: 3, wounds: 14, leader: false },
      assault_intercessor_warrior: { apl: 3, move: 6, save: 3, wounds: 14, leader: false },
      heavy_intercessor_gunner: { apl: 3, move: 5, save: 3, wounds: 18, leader: false },
      // [AOD] p.3
      intercessor_gunner: { apl: 3, move: 6, save: 3, wounds: 14, leader: false },
      intercessor_warrior: { apl: 3, move: 6, save: 3, wounds: 14, leader: false },
      eliminator_sniper: { apl: 3, move: 7, save: 3, wounds: 12, leader: false },
    };
    for (const role of ALL_ROLES) {
      const ds = AOD_DATASHEETS[role];
      expect(ds.apl, role).toBe(expected[role].apl);
      expect(ds.moveIn, role).toBe(expected[role].move);
      expect(ds.save, role).toBe(expected[role].save);
      expect(ds.wounds, role).toBe(expected[role].wounds);
      expect(ds.leader, role).toBe(expected[role].leader);
      expect(ds.source).toContain("[AOD]");
    }
    // 除 WARRIOR 外每种只能编入一次（[AOD] p.12）
    expect(AOD_DATASHEETS.assault_intercessor_warrior.unique).toBe(false);
    expect(AOD_DATASHEETS.intercessor_warrior.unique).toBe(false);
    for (const role of ALL_ROLES) {
      if (role === "assault_intercessor_warrior" || role === "intercessor_warrior") continue;
      expect(AOD_DATASHEETS[role].unique, role).toBe(true);
    }
    expect(AOD_ARCHETYPES).toEqual(["SECURITY", "SEEK & DESTROY"]);
    expect(AOD_FACTION_RULES).toEqual(["astartes", "chapter_tactics"]);
    for (const ds of Object.values(AOD_DATASHEETS)) {
      for (const ability of ds.abilities) {
        expect(AOD_ABILITY_NAMES[ability], `${ds.role} 能力 ${ability}`).toBeTruthy();
      }
    }
  });

  it("武器档案逐项核对：数值与 WR 出自 [AOD] p.1–3（含 p.10 补的 Bolt pistol）", () => {
    const atkHitDmg = (id: string) => {
      const w = AOD_WEAPONS[id]!;
      return { atk: w.atk, hit: w.hit, dmgNormal: w.dmgNormal, dmgCrit: w.dmgCrit, rangeIn: w.rangeIn };
    };
    expect(atkHitDmg("plasma_pistol_standard")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 5, rangeIn: 8 });
    expect(atkHitDmg("plasma_pistol_supercharge")).toEqual({ atk: 4, hit: 3, dmgNormal: 4, dmgCrit: 5, rangeIn: 8 });
    expect(atkHitDmg("power_fist")).toEqual({ atk: 5, hit: 3, dmgNormal: 5, dmgCrit: 7, rangeIn: null });
    expect(atkHitDmg("hand_flamer")).toEqual({ atk: 4, hit: 2, dmgNormal: 3, dmgCrit: 3, rangeIn: 6 });
    expect(atkHitDmg("heavy_bolt_pistol")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: 8 });
    expect(atkHitDmg("chainsword")).toEqual({ atk: 5, hit: 3, dmgNormal: 4, dmgCrit: 5, rangeIn: null });
    expect(atkHitDmg("power_weapon")).toEqual({ atk: 5, hit: 3, dmgNormal: 4, dmgCrit: 6, rangeIn: null });
    expect(atkHitDmg("thunder_hammer")).toEqual({ atk: 5, hit: 4, dmgNormal: 5, dmgCrit: 6, rangeIn: null });
    expect(atkHitDmg("auto_bolt_rifle")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("bolt_rifle")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("stalker_bolt_rifle_heavy")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 5, rangeIn: null });
    expect(atkHitDmg("stalker_bolt_rifle_mobile")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("fists")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("bolt_pistol")).toEqual({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: 8 });
    expect(atkHitDmg("heavy_bolter_focused")).toEqual({ atk: 5, hit: 3, dmgNormal: 4, dmgCrit: 5, rangeIn: null });
    expect(atkHitDmg("heavy_bolter_sweeping")).toEqual({ atk: 4, hit: 3, dmgNormal: 4, dmgCrit: 5, rangeIn: null });
    expect(atkHitDmg("auxiliary_grenade_launcher_frag")).toEqual({ atk: 4, hit: 3, dmgNormal: 2, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("auxiliary_grenade_launcher_krak")).toEqual({ atk: 4, hit: 3, dmgNormal: 4, dmgCrit: 5, rangeIn: null });
    expect(atkHitDmg("bolt_sniper_rifle_executioner")).toEqual({ atk: 4, hit: 2, dmgNormal: 3, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("bolt_sniper_rifle_hyperfrag")).toEqual({ atk: 4, hit: 2, dmgNormal: 2, dmgCrit: 4, rangeIn: null });
    expect(atkHitDmg("bolt_sniper_rifle_mortis")).toEqual({ atk: 4, hit: 2, dmgNormal: 3, dmgCrit: 3, rangeIn: null });

    // 代表性 weapon rules（[AOD] p.1–3）
    expect(AOD_WEAPONS.power_weapon!.rules).toEqual([{ type: "lethal", x: 5 }]);
    expect(AOD_WEAPONS.thunder_hammer!.rules).toEqual([{ type: "shock" }, { type: "stun" }]);
    expect(AOD_WEAPONS.hand_flamer!.rules).toEqual([{ type: "saturate" }, { type: "torrent", x: 1 }]);
    expect(AOD_WEAPONS.auto_bolt_rifle!.rules).toEqual([{ type: "torrent", x: 1 }]);
    expect(AOD_WEAPONS.bolt_rifle!.rules).toEqual([{ type: "piercing_crits", x: 1 }]);
    expect(AOD_WEAPONS.stalker_bolt_rifle_heavy!.rules).toEqual([
      { type: "heavy", only: ["dash"] },
      { type: "lethal", x: 5 },
      { type: "piercing_crits", x: 1 },
    ]);
    expect(AOD_WEAPONS.heavy_bolter_sweeping!.rules).toEqual([
      { type: "piercing_crits", x: 1 },
      { type: "torrent", x: 1 },
    ]);
    expect(AOD_WEAPONS.auxiliary_grenade_launcher_frag!.rules).toEqual([{ type: "blast", x: 2 }]);
    expect(AOD_WEAPONS.auxiliary_grenade_launcher_krak!.rules).toEqual([{ type: "piercing", x: 1 }]);
    expect(AOD_WEAPONS.bolt_sniper_rifle_executioner!.rules).toEqual([
      { type: "heavy", only: ["dash"] },
      { type: "saturate" },
      { type: "seek_light" },
      { type: "silent" },
    ]);
    expect(AOD_WEAPONS.bolt_sniper_rifle_hyperfrag!.rules).toEqual([
      { type: "blast", x: 1 },
      { type: "heavy", only: ["dash"] },
      { type: "silent" },
    ]);
    expect(AOD_WEAPONS.bolt_sniper_rifle_mortis!.rules).toEqual([
      { type: "devastating", x: 3 },
      { type: "heavy", only: ["dash"] },
      { type: "piercing", x: 1 },
      { type: "silent" },
    ]);
    // 每个 weaponOption 引用的档案都存在，且每个档案都被某个选项引用
    const referenced = new Set<string>();
    for (const option of Object.values(AOD_WEAPON_OPTIONS)) {
      for (const id of option.weaponIds) {
        expect(AOD_WEAPONS[id], `${option.id} → ${id}`).toBeTruthy();
        referenced.add(id);
      }
    }
    expect([...referenced].sort()).toEqual(Object.keys(AOD_WEAPONS).sort());
  });

  it("编成约束：1 名 Leader + 5 名非 Leader；除 WARRIOR 外每种限 1；装备须匹配 [AOD] p.12 列表", () => {
    expect(validateTeamDefinition(ANGELS_OF_DEATH_TEAM)).toEqual([]);
    expect(TEAM_REGISTRY.angels_of_death).toBe(ANGELS_OF_DEATH_TEAM);
    expect(ANGEL_OF_DEATH_KILL_TEAM_SIZE).toBe(6);
    expect(ANGELS_OF_DEATH_TEAM.operativeChoice).toBeNull();

    const valid = aodRoster();
    expect(validateRoster(valid, TEAM_REGISTRY)).toEqual([]);
    // 无阵营选项系统：填 mark 会被拒
    const withMark: Roster<string> = {
      ...valid,
      operatives: valid.operatives.map((o, i) => (i === 0 ? { ...o, mark: "KHORNE" } : o)),
    };
    expect(validateRoster(withMark, TEAM_REGISTRY).join("\n")).toMatch(/没有阵营选项/);

    // 重复 unique 角色被拒；WARRIOR 可重复
    const dupUnique: Roster<string> = {
      ...valid,
      operatives: valid.operatives.map((o, i) =>
        i === 5 ? { ...o, role: "assault_intercessor_grenadier", loadout: ["heavy_bolt_pistol", "chainsword"] } : o,
      ),
    };
    expect(validateRoster(dupUnique, TEAM_REGISTRY).join("\n")).toMatch(/只能编入 1 名/);
    const twoWarriors: Roster<string> = {
      ...valid,
      operatives: valid.operatives.map((o, i) =>
        i === 5 ? { ...o, role: "assault_intercessor_warrior", loadout: ["heavy_bolt_pistol", "chainsword"] } : o,
      ),
    };
    expect(validateRoster(twoWarriors, TEAM_REGISTRY)).toEqual([]);
    // 两个 Leader 被拒
    const twoLeaders: Roster<string> = {
      ...valid,
      operatives: valid.operatives.map((o, i) =>
        i === 5 ? { ...o, role: "intercessor_sergeant", loadout: ["bolt_rifle", "fists"] } : o,
      ),
    };
    expect(validateRoster(twoLeaders, TEAM_REGISTRY).join("\n")).toMatch(/Leader/);
    // 装备组合不在 [AOD] p.12 列表被拒（Captain 只有 Plasma pistol + Power fist）
    const badLoadout: Roster<string> = {
      ...valid,
      operatives: valid.operatives.map((o, i) =>
        i === 0 ? { ...o, loadout: ["chainsword", "power_fist"] } : o,
      ),
    };
    expect(validateRoster(badLoadout, TEAM_REGISTRY).join("\n")).toMatch(/不合法/);
    // 允许组合识别（顺序无关，标准化按契约顺序）
    expect(canonicalTeamLoadout(ANGELS_OF_DEATH_TEAM, "assault_intercessor_sergeant", [
      "hand_flamer",
      "thunder_hammer",
    ])).toEqual(["hand_flamer", "thunder_hammer"]);
    expect(canonicalTeamLoadout(ANGELS_OF_DEATH_TEAM, "assault_intercessor_sergeant", [
      "plasma_pistol",
      "chainsword",
    ])).toEqual(["plasma_pistol", "chainsword"]);
    expect(canonicalTeamLoadout(ANGELS_OF_DEATH_TEAM, "assault_intercessor_sergeant", [
      "plasma_pistol",
      "thunder_hammer",
    ])).toBeNull();
    expect(canonicalTeamLoadout(ANGELS_OF_DEATH_TEAM, "intercessor_gunner", [
      "bolt_pistol",
      "auxiliary_grenade_launcher",
      "stalker_bolt_rifle",
      "fists",
    ])).toEqual(["bolt_pistol", "auxiliary_grenade_launcher", "stalker_bolt_rifle", "fists"]);
    expect(canonicalTeamLoadout(ANGELS_OF_DEATH_TEAM, "intercessor_gunner", [
      "bolt_pistol",
      "auxiliary_grenade_launcher",
      "bolt_rifle",
    ])).toBeNull();
    // 未注册队伍名仍拒绝
    expect(validateRoster({ ...valid, team: "unknown_team" }, TEAM_REGISTRY).join("\n")).toMatch(/不支持的队伍/);
  });

  it("跨队开放对战：Legionaries vs Angels of Death 可开局、转成引擎干员并按引擎规则打完一局（M9）", () => {
    const legionary: Roster<string> = {
      team: "legionaries",
      name: "Legion",
      points: null,
      operatives: [
        { id: "l1", role: "aspiring_champion", loadout: ["plasma_pistol", "power_fist"], mark: "KHORNE" },
        { id: "l2", role: "anointed", loadout: ["bolt_pistol", "daemonic_claw"], mark: "NURGLE" },
        { id: "l3", role: "warrior", loadout: ["boltgun", "fists"], mark: "TZEENTCH" },
        { id: "l4", role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "SLAANESH" },
        { id: "l5", role: "warrior", loadout: ["boltgun", "fists"], mark: "UNDIVIDED" },
        { id: "l6", role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "KHORNE" },
      ],
    };
    const aod = aodRoster();
    const state = createOpenPlayGame({ seed: "aod-vs-legion", alpha: legionary, beta: aod });
    expect(state.mode).toBe("open_play");
    expect(state.operatives).toHaveLength(12);
    const aodOps = state.operatives.filter((o) => o.team === "beta");
    expect(aodOps).toHaveLength(6);
    // 属性映射：Heavy Intercessor Gunner 的 Wounds 18 / Move 5；Eliminator Sniper Move 7 / Wounds 12
    const heavy = aodOps.find((o) => o.id === "c4")!;
    expect(heavy.woundsMax).toBe(18);
    expect(heavy.moveIn).toBe(5);
    expect(heavy.aplBase).toBe(3);
    expect(heavy.save).toBe(3);
    const sniper = aodOps.find((o) => o.id === "c3")!;
    expect(sniper.woundsMax).toBe(12);
    expect(sniper.moveIn).toBe(7);
    // 多档案武器全部带入：Bolt sniper rifle 3 档案、Heavy bolter 2 档案、Aux grenade launcher 2 档案
    expect(sniper.weapons.filter((w) => w.name.startsWith("Bolt sniper rifle")).map((w) => w.name)).toEqual([
      "Bolt sniper rifle (executioner)",
      "Bolt sniper rifle (hyperfrag)",
      "Bolt sniper rifle (mortis)",
    ]);
    expect(heavy.weapons.filter((w) => w.name.startsWith("Heavy bolter")).map((w) => w.name)).toEqual([
      "Heavy bolter (focused)",
      "Heavy bolter (sweeping)",
    ]);
    const gunner = aodOps.find((o) => o.id === "c5")!;
    expect(gunner.weapons.filter((w) => w.name.startsWith("Auxiliary")).map((w) => w.name)).toEqual([
      "Auxiliary grenade launcher (frag)",
      "Auxiliary grenade launcher (krak)",
    ]);
    // Captain 的 Plasma pistol 带两个档案
    const captain = aodOps.find((o) => o.id === "c1")!;
    expect(captain.weapons.filter((w) => w.name.startsWith("Plasma pistol")).map((w) => w.name)).toEqual([
      "Plasma pistol (standard)",
      "Plasma pistol (supercharge)",
    ]);

    // 走完开放对战部署流程（不引入新规则），并验证回放可完整重放（引擎纯函数 ⇒ 跨队也可复现）
    let s = state;
    let replay = createReplay("aod-vs-legion", KT3_PARAMS.edition);
    const run = (action: Action): void => {
      const r = commit(s, action, ctx);
      expect(r.ok, r.ok ? "" : `${r.reason}: ${r.detail}`).toBe(true);
      if (!r.ok) return;
      s = r.state;
      appendStep(replay, r.step);
    };
    run(startDeployment());
    const topTeam = s.initiative!;
    run(chooseDropZone(topTeam, "top", KT3_PARAMS));
    const rosters: Record<string, Roster<string>> = { alpha: legionary, beta: aod };
    const topPoints = [
      { x: 5, y: 2 },
      { x: 10, y: 2 },
      { x: 15, y: 2 },
      { x: 20, y: 2 },
      { x: 25, y: 2 },
      { x: 12, y: 2 },
    ];
    const bottomPoints = [
      { x: 5, y: 20 },
      { x: 10, y: 20 },
      { x: 15, y: 20 },
      { x: 20, y: 20 },
      { x: 25, y: 20 },
      { x: 12, y: 20 },
    ];
    let guard = 0;
    while (s.phase === "deploy" && guard < 40) {
      const team = s.activeTeam!;
      const index = s.operatives.filter((o) => o.team === team && o.deployed).length;
      const opId = rosters[team]!.operatives[index]!.id;
      const points = team === topTeam ? topPoints : bottomPoints;
      run(deploy(opId, points[index]!));
      guard += 1;
    }
    expect(s.phase).toBe("turning_point");
    expect(s.tp).toBe(1);
    const replayed = replayGame(state, replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(s));
    // 部署完成后双方干员都已落位且为 conceal（第 3 版部署即 conceal）
    for (const op of s.operatives) {
      expect(op.deployed).toBe(true);
      expect(op.order).toBe("conceal");
    }
    // 进入 TP1 后走几个基础流程动作（roll/decide/pass），确认 AOD 干员不触发任何引擎非法
    while (s.phase === "turning_point" && s.subPhase === "strategy" && guard < 60) {
      const legal = legalActions(enumerateCandidates(s, KT3_PARAMS), s, ctx);
      let action: Action | undefined;
      if (s.strategyStep === "roll") action = legal.find((a) => a.kind === "roll_initiative");
      else if (s.strategyStep === "decide") {
        action = legal.find((a) => a.kind === "choose_initiative");
      } else action = legal.find((a) => a.kind === "pass_gambit");
      expect(action, `TP1 策略流程第 ${guard} 步`).toBeTruthy();
      run(action!);
      guard += 1;
    }
    expect(s.subPhase).toBe("firefight");
  });

  it("仅测试用的 rosterToOperatives 转换：AOD 干员关键词含 ANGEL OF DEATH 与 ADEPTUS ASTARTES", () => {
    const ops = rosterToOperatives(aodRoster(), "alpha", { teams: TEAM_REGISTRY });
    expect(ops).toHaveLength(6);
    for (const op of ops) {
      expect(op.keywords).toContain("ANGEL OF DEATH");
      expect(op.keywords).toContain("ADEPTUS ASTARTES");
      expect(op.deployed).toBe(false);
      expect(op.order).toBeNull();
      expect(op.activationState).toBe("ready");
    }
    // 非法军表抛 RosterValidationError
    expect(() => rosterToOperatives({ ...aodRoster(), operatives: [] }, "alpha", { teams: TEAM_REGISTRY })).toThrow(
      RosterValidationError,
    );
  });
});
