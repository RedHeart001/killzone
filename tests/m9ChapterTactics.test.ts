import { describe, expect, it } from "vitest";
import { observe } from "../src/ai/observation";
import {
  AOD_CHAPTER_TACTICS,
  AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS,
  AOD_WEAPONS,
} from "../src/data/angelsOfDeath";
import {
  defaultAodAlphaRoster,
  defaultRosterForTeam,
} from "../src/data/defaultRosters";
import {
  RosterValidationError,
  normalizeChapterTactics,
  rosterToOperatives,
  validateRoster,
} from "../src/data/roster";
import { TEAM_REGISTRY } from "../src/data/teams";
import {
  CHAPTER_TACTIC_IDS,
  isChapterTacticId,
  tacticGrantsRending,
  tacticGrantsSaturate,
  tacticGrantsSharpshooter,
  tacticHardyCritOnFive,
} from "../src/engine/chapterTactics";
import { stateHash } from "../src/engine/canonical";
import {
  effectiveAccurateRetain,
  rollAttackDice,
  rollDefenceDice,
  resolveShootSequence,
} from "../src/engine/combat";
import { KT3_PARAMS } from "../src/engine/params";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { ActionKind, GameState, Operative, Weapon } from "../src/engine/types";
import {
  chapterTacticsForTeam,
  createUiGame,
  implementedChapterTacticIds,
  inferChapterTacticsFromState,
  restoreSessionSnapshot,
} from "../src/ui/engineBridge";
import { makeDeployedState } from "./fixtures";

/**
 * Stage 43（§48）：Angels of Death 的 Chapter Tactics 承载 + 第一批四项
 * （AGGRESSIVE / SHARPSHOOTER / SIEGE SPECIALIST 前半 Saturate / HARDY）。
 *
 * 纪律：
 * - `Operative.chapterTactics?` 只在 AOD 干员且选了至少一项时写入（缺省不写 ⇒ 旧状态/旧哈希不变）；
 * - 未选任何战规的 AOD 干员与 Stage 42 行为逐位一致；
 * - 未接入的 DUELLER / RESOLUTE / STEALTHY / MOBILE 与 assist 半边仅登记、不产生效果（缺口）。
 */

const flat = (value: number) => (count: number) => Array.from({ length: count }, () => value);

function op(over: Partial<Operative> = {}): Operative {
  return {
    id: "a1",
    team: "alpha",
    deployed: true,
    position: { x: 4, y: 2 },
    baseRadius: 1,
    weapons: [AOD_WEAPONS.bolt_rifle!, AOD_WEAPONS.chainsword!, AOD_WEAPONS.plasma_pistol_standard!],
    weaponsUsed: [],
    weaponUses: {},
    moveIn: 6,
    aplBase: 3,
    save: 3,
    woundsMax: 14,
    woundsCurrent: 14,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    repeatExceptions: new Set<ActionKind>(),
    activationState: "ready",
    activationStarted: false,
    order: "engage",
    statuses: new Set<string>(),
    stunTurns: 0,
    counteractedThisTp: false,
    counteractAnyOrder: true,
    keywords: ["ANGEL OF DEATH", "ADEPTUS ASTARTES"],
    breachAtReducedCost: false,
    teleportedThisActivation: false,
    aplPenalties: [],
    onGuard: false,
    cannotCounteractThisTp: false,
    cannotRetaliate: false,
    ...over,
  };
}

describe("Stage 43 Chapter Tactics：数据与承载（§48）", () => {
  it("数据表登记 8 项官方 Chapter Tactics，id 与引擎白名单一致（Stage 44 后已接入 7 项，剩 STEALTHY）", () => {
    expect(AOD_CHAPTER_TACTICS).toHaveLength(8);
    expect(AOD_CHAPTER_TACTICS.map((t) => t.id)).toEqual([...CHAPTER_TACTIC_IDS]);
    expect(AOD_CHAPTER_TACTICS.map((t) => t.name)).toEqual([
      "AGGRESSIVE",
      "DUELLER",
      "RESOLUTE",
      "STEALTHY",
      "MOBILE",
      "HARDY",
      "SHARPSHOOTER",
      "SIEGE SPECIALIST",
    ]);
    expect(AOD_CHAPTER_TACTICS.every((t) => t.source.startsWith("[AOD] p."))).toBe(true);
    expect([...AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS].sort()).toEqual([
      "aggressive",
      "dueller",
      "hardy",
      "mobile",
      "resolute",
      "sharpshooter",
      "siege_specialist",
    ]);
    expect(AOD_CHAPTER_TACTICS.filter((t) => !t.implemented).map((t) => t.id)).toEqual(["stealthy"]);
    expect(implementedChapterTacticIds().sort()).toEqual([...AOD_IMPLEMENTED_CHAPTER_TACTIC_IDS].sort());
    // 引擎侧白名单判定
    for (const id of CHAPTER_TACTIC_IDS) expect(isChapterTacticId(id)).toBe(true);
    expect(isChapterTacticId("bogus")).toBe(false);
    expect(isChapterTacticId("toString")).toBe(false);
    // 只有 Angels of Death 有 Chapter Tactics
    expect(chapterTacticsForTeam("angels_of_death")).toHaveLength(8);
    expect(chapterTacticsForTeam("legionaries")).toEqual([]);
    expect(chapterTacticsForTeam("unknown")).toEqual([]);
  });

  it("默认 AOD 军表不写 chapterTactics 键（与 Stage 42 逐位一致）；选了才写且规范化（去重+排序）", () => {
    const plain = rosterToOperatives(defaultAodAlphaRoster(), "alpha", { teams: TEAM_REGISTRY });
    for (const o of plain) {
      expect("chapterTactics" in o).toBe(false);
    }
    const withTactics = rosterToOperatives(
      { ...defaultAodAlphaRoster(), chapterTactics: ["hardy", "aggressive"] },
      "alpha",
      { teams: TEAM_REGISTRY },
    );
    for (const o of withTactics) {
      expect(o.chapterTactics).toEqual(["aggressive", "hardy"]);
    }
    // 规范化：去空串、去重、排序
    expect(normalizeChapterTactics(["", "hardy", "aggressive", "hardy"])).toEqual(["aggressive", "hardy"]);
    expect(normalizeChapterTactics([])).toEqual([]);
    expect(() => normalizeChapterTactics(["bogus"])).toThrow(RosterValidationError);
  });

  it("createUiGame：默认无战规哈希与显式空数组一致；AOD 侧带战规写入干员；Legionaries 侧忽略", () => {
    const baseAod = createUiGame({ seed: "stage43-aod", alphaTeam: "angels_of_death", betaTeam: "legionaries" });
    const emptyAod = createUiGame({
      seed: "stage43-aod",
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
      alphaChapterTactics: [],
    });
    // 空数组与不传完全等价（状态哈希逐位一致）
    expect(stateHash(emptyAod.state)).toBe(stateHash(baseAod.state));
    expect(emptyAod.state.operatives.every((o) => !("chapterTactics" in o))).toBe(true);
    expect(baseAod.state.operatives.every((o) => !("chapterTactics" in o))).toBe(true);

    const withTactics = createUiGame({
      seed: "stage43-aod",
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
      alphaChapterTactics: ["sharpshooter", "hardy"],
    });
    const alphaOps = withTactics.state.operatives.filter((o) => o.team === "alpha");
    const betaOps = withTactics.state.operatives.filter((o) => o.team === "beta");
    expect(alphaOps.every((o) => JSON.stringify(o.chapterTactics) === JSON.stringify(["hardy", "sharpshooter"]))).toBe(true);
    expect(betaOps.every((o) => !("chapterTactics" in o))).toBe(true);

    // Legionaries 侧没有 Chapter Tactic：传了也忽略（军表不带该键）
    const leg = createUiGame({
      seed: "stage43-leg",
      alphaTeam: "legionaries",
      alphaChapterTactics: ["hardy"],
    });
    expect(leg.state.operatives.every((o) => !("chapterTactics" in o))).toBe(true);

    // 未知战规抛错
    expect(() =>
      createUiGame({ seed: "stage43-bad", alphaTeam: "angels_of_death", alphaChapterTactics: ["bogus"] }),
    ).toThrow(/未知 CHAPTER TACTIC：bogus/);
  });

  it("军表校验：非 AOD 队伍不得填 chapterTactics；未知/重复/超过两项被拒；defaultRosterForTeam 透传", () => {
    const aod = defaultAodAlphaRoster();
    expect(validateRoster(aod, TEAM_REGISTRY)).toEqual([]);
    expect(
      validateRoster({ ...aod, chapterTactics: ["unknown_tactic"] }, TEAM_REGISTRY).join("；"),
    ).toContain("未知 CHAPTER TACTIC");
    expect(validateRoster({ ...aod, chapterTactics: ["hardy", "hardy"] }, TEAM_REGISTRY).join("；")).toContain(
      "重复",
    );
    expect(
      validateRoster({ ...aod, chapterTactics: ["hardy", "aggressive", "sharpshooter"] }, TEAM_REGISTRY).join("；"),
    ).toContain("至多选主/副各一项");
    // Legionaries 没有 Chapter Tactic
    const legRoster = defaultRosterForTeam("legionaries", "alpha");
    expect(validateRoster({ ...legRoster, chapterTactics: ["hardy"] }, TEAM_REGISTRY).join("；")).toContain(
      "没有 CHAPTER TACTIC",
    );
    // defaultRosterForTeam 第三参数只对 AOD 生效
    const aodWith = defaultRosterForTeam("angels_of_death", "alpha", ["hardy"]);
    expect(aodWith.chapterTactics).toEqual(["hardy"]);
    expect(rosterToOperatives(aodWith, "alpha", { teams: TEAM_REGISTRY }).every((o) => o.chapterTactics?.[0] === "hardy")).toBe(true);
    const legWith = defaultRosterForTeam("legionaries", "alpha", ["hardy"]);
    expect("chapterTactics" in legWith).toBe(false);
  });
});

describe("Stage 43 Chapter Tactics：四项规则效果（§48）", () => {
  it("AGGRESSIVE：近战武器获得 Rending（掷出 normal 转 critical）；远程武器不受影响", () => {
    const sword = AOD_WEAPONS.chainsword!; // 5 骰 3+，无自带 Rending
    // 骰面 [6,4,2,2,1]：1 critical + 1 normal（4）+ 3 fail
    const dice = () => [6, 4, 2, 2, 1];
    const plain = op();
    const withTactic = op({ chapterTactics: ["aggressive"] });
    const plainRes = rollAttackDice(plain, sword, KT3_PARAMS, dice);
    expect(plainRes.criticals).toBe(1);
    expect(plainRes.normals).toBe(1);
    expect(plainRes.rendingCrits).toBe(0);
    const aggRes = rollAttackDice(withTactic, sword, KT3_PARAMS, dice);
    expect(aggRes.criticals).toBe(2);
    expect(aggRes.normals).toBe(0);
    expect(aggRes.rendingCrits).toBe(1);
    expect(tacticGrantsRending(withTactic, sword)).toBe(true);

    // 远程武器：不给 Rending
    const rifle = AOD_WEAPONS.bolt_rifle!;
    const ranged = rollAttackDice(withTactic, rifle, KT3_PARAMS, () => [6, 3, 2, 1]);
    expect(ranged.criticals).toBe(1);
    expect(ranged.normals).toBe(1);
    expect(ranged.rendingCrits).toBe(0);
    expect(tacticGrantsRending(withTactic, rifle)).toBe(false);
  });

  it("SHARPSHOOTER：未移动时 bolt 远程武器获得 Accurate 1 与 Severe；非 bolt/近战/移动后无效", () => {
    const rifle = AOD_WEAPONS.bolt_rifle!; // 4 骰 3+
    const calls: number[] = [];
    const roller = (n: number) => {
      calls.push(n);
      return Array.from({ length: n }, () => 4); // 全部 4：命中但非 critical
    };
    const withTactic = op({ chapterTactics: ["sharpshooter"] });
    // Accurate 1：只掷 3 颗；共 4 个 normal（1 保留 + 3 掷出），Severe 在无 critical 时把 1 个转成 critical
    const res = rollAttackDice(withTactic, rifle, KT3_PARAMS, roller);
    expect(calls).toEqual([3]);
    expect(res.accurateNormals).toBe(1);
    expect(res.severeCrits).toBe(1);
    expect(res.criticals).toBe(1);
    expect(res.normals).toBe(3);

    // 对照：无战规时掷 4 颗、无 Severe
    calls.length = 0;
    const plain = rollAttackDice(op(), rifle, KT3_PARAMS, roller);
    expect(calls).toEqual([4]);
    expect(plain.accurateNormals).toBe(0);
    expect(plain.severeCrits).toBe(0);
    expect(plain.normals).toBe(4);

    // 本次激活已做 Charge / Fall Back / Reposition → 失效
    for (const move of ["charge", "fall_back", "reposition"] as const) {
      calls.length = 0;
      const moved = op({
        chapterTactics: ["sharpshooter"],
        actionsUsed: new Set<ActionKind>([move]),
      });
      expect(tacticGrantsSharpshooter(moved, rifle)).toBe(false);
      const r = rollAttackDice(moved, rifle, KT3_PARAMS, roller);
      expect(calls).toEqual([4]);
      expect(r.accurateNormals).toBe(0);
      expect(r.severeCrits).toBe(0);
    }

    // 非 bolt 远程武器、近战武器都不触发
    const plasma = AOD_WEAPONS.plasma_pistol_standard!;
    calls.length = 0;
    const plasmaRes = rollAttackDice(withTactic, plasma, KT3_PARAMS, roller);
    expect(calls).toEqual([4]);
    expect(plasmaRes.accurateNormals).toBe(0);
    expect(plasmaRes.severeCrits).toBe(0);
    expect(tacticGrantsSharpshooter(withTactic, AOD_WEAPONS.chainsword!)).toBe(false);

    // 与武器自带 Accurate 合并：1 + 1 → 按 [LR] p.3 视为 Accurate 2；自带 Accurate 3 不变差
    const accurate1: Weapon = { ...rifle, rules: [{ type: "accurate", x: 1 }] };
    const accurate3: Weapon = { ...rifle, rules: [{ type: "accurate", x: 3 }] };
    expect(effectiveAccurateRetain(withTactic, accurate1)).toBe(2);
    expect(effectiveAccurateRetain(withTactic, accurate3)).toBe(3);
    expect(effectiveAccurateRetain(op(), accurate1)).toBe(1);
  });

  it("SIEGE SPECIALIST 前半：远程武器获得 Saturate（掩体不能直接保留 cover save）", () => {
    const makeState = (chapterTactics?: string[]): GameState =>
      makeDeployedState({
        operatives: [
          op({
            id: "a1",
            team: "alpha",
            position: { x: 4, y: 2 },
            activationStarted: true,
            ...(chapterTactics ? { chapterTactics } : {}),
          }),
          op({ id: "a2", team: "alpha", position: { x: 12, y: 2 }, activationStarted: false }),
          op({ id: "b1", team: "beta", position: { x: 8, y: 2 }, woundsMax: 40, woundsCurrent: 40 }),
          op({ id: "b2", team: "beta", position: { x: 26, y: 20 } }),
        ],
      });
    const rifle = AOD_WEAPONS.bolt_rifle!;
    // 全 2：攻击骰全失败（< 3+），防御骰全失败（< SAVE 3+）
    const roller = flat(2);

    const plain = resolveShootSequence(makeState(), "a1", "b1", rifle, KT3_PARAMS, roller, {
      coverOverride: true,
    });
    expect(plain.defence?.coverNormals).toBe(1);
    expect(plain.defence?.rolls).toHaveLength(2);

    const siege = resolveShootSequence(makeState(["siege_specialist"]), "a1", "b1", rifle, KT3_PARAMS, roller, {
      coverOverride: true,
    });
    expect(siege.defence?.coverNormals).toBe(0);
    expect(siege.defence?.rolls).toHaveLength(3);
    expect(tacticGrantsSaturate(op({ chapterTactics: ["siege_specialist"] }), rifle)).toBe(true);
    expect(tacticGrantsSaturate(op({ chapterTactics: ["siege_specialist"] }), AOD_WEAPONS.chainsword!)).toBe(false);
    // 未选 SIEGE SPECIALIST 的 AOD 干员不会因“是 AOD”就拿到 Saturate
    expect(tacticGrantsSaturate(op(), rifle)).toBe(false);
  });

  it("HARDY：被射击时防御骰 5+ 即为 critical；1 仍是失败、其余按 SAVE 判定", () => {
    const mods = {
      inCover: false,
      saturate: false,
      piercing: 0,
      piercingCrits: 0,
      attackerCriticals: 0,
    };
    const hardy = op({ chapterTactics: ["hardy"] });
    expect(tacticHardyCritOnFive(hardy)).toBe(true);
    // 骰面 [5,2,1]：5 → critical（Hardy），2 失败（< 3+），1 失败
    const r = rollDefenceDice(hardy, KT3_PARAMS, mods, () => [5, 2, 1]);
    expect(r.criticals).toBe(1);
    expect(r.normals).toBe(0);
    // 对照：无 Hardy 时 5 只是 normal success
    const plain = rollDefenceDice(op(), KT3_PARAMS, mods, () => [5, 2, 1]);
    expect(plain.criticals).toBe(0);
    expect(plain.normals).toBe(1);
    // [6,5,4] → 6 与 5 都 critical、4 为 normal；Hardy 不改 cover 保留
    const multi = rollDefenceDice(hardy, KT3_PARAMS, mods, () => [6, 5, 4]);
    expect(multi.criticals).toBe(2);
    expect(multi.normals).toBe(1);
  });
});

describe("Stage 43 Chapter Tactics：快照 / 观测 / 控制器回填（§48）", () => {
  it("快照往返保留 chapterTactics；非法/重复值被拒；恢复时能推断并在 initial 重建中带上战规", () => {
    const session = createUiGame({
      seed: "stage43-snapshot",
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
      alphaChapterTactics: ["hardy", "aggressive"],
    });
    expect(inferChapterTacticsFromState(session.state)).toEqual({
      alphaChapterTactics: ["aggressive", "hardy"],
      betaChapterTactics: [],
    });
    const raw = exportSnapshot(session.state, session.replay, KT3_PARAMS);
    const restored = importSnapshot(raw, KT3_PARAMS.edition, KT3_PARAMS);
    expect(inferChapterTacticsFromState(restored.state)).toEqual({
      alphaChapterTactics: ["aggressive", "hardy"],
      betaChapterTactics: [],
    });
    // 从快照恢复的会话能重建 initial（带战规的参数与推断一致才能重放通过）
    const restoredSession = restoreSessionSnapshot(raw, KT3_PARAMS);
    expect(restoredSession.initial).toBeDefined();
    expect(restoredSession.initial!.operatives.find((o) => o.id === "a-aod-sniper")!.chapterTactics).toEqual([
      "aggressive",
      "hardy",
    ]);

    // 非法值 / 重复值：导出校验拒绝
    const bad = {
      ...session.state,
      operatives: session.state.operatives.map((o) =>
        o.id === "a-aod-sniper" ? { ...o, chapterTactics: ["bogus"] } : o,
      ),
    };
    expect(() => exportSnapshot(bad, session.replay, KT3_PARAMS)).toThrow(/chapterTactics/);
    const dup = {
      ...session.state,
      operatives: session.state.operatives.map((o) =>
        o.id === "a-aod-sniper" ? { ...o, chapterTactics: ["hardy", "hardy"] } : o,
      ),
    };
    expect(() => exportSnapshot(dup, session.replay, KT3_PARAMS)).toThrow(/重复/);
  });

  it("Observation：己方与敌方视图都带公开的 chapterTactics（非隐藏台账，不进禁止键）", () => {
    const session = createUiGame({
      seed: "stage43-obs",
      alphaTeam: "angels_of_death",
      betaTeam: "angels_of_death",
      alphaChapterTactics: ["hardy"],
      betaChapterTactics: ["aggressive", "sharpshooter"],
    });
    const obs = observe(session.state, "alpha", [], KT3_PARAMS);
    expect(obs.myOperatives.every((o) => JSON.stringify(o.chapterTactics) === JSON.stringify(["hardy"]))).toBe(true);
    expect(
      obs.enemyOperatives.every(
        (o) => JSON.stringify(o.chapterTactics) === JSON.stringify(["aggressive", "sharpshooter"]),
      ),
    ).toBe(true);
    // 未选战规时为空数组（字段始终存在，便于 AI 读取）
    const plain = createUiGame({ seed: "stage43-obs-plain" });
    const plainObs = observe(plain.state, "alpha", [], KT3_PARAMS);
    expect(plainObs.myOperatives.every((o) => o.chapterTactics.length === 0)).toBe(true);
  });
});
