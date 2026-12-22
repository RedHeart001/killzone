import { describe, expect, it } from "vitest";
import { ANGEL_OF_DEATH_PLOYS } from "../src/data/ploys";
import { firefightPloy, passGambit, strategicGambit } from "../src/engine/actions";
import { checkActionSpec, actionFromSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import { resolveFight, resolveShoot } from "../src/engine/combat";
import { commit, enterTurningPoint, findOperative } from "../src/engine/engine";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { legalActionsFor } from "../src/ui/engineBridge";
import { actionCostText, describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 64（§70）：Angels of Death `COMBAT DOCTRINE` / `ADJUST DOCTRINE` / `ADAPTIVE TACTICS`
 * 依据 [AOD] p.6：
 * - Combat Doctrine（Strategy 1CP）：选 Devastator（射 >6″）/ Tactical（射 ≤6″）/ Assault（fight/retaliate），
 *   满足条件的友方 AOD 干员武器获 Balanced；
 * - Adjust Doctrine（Firefight 1CP）：本 TP 已用 Combat Doctrine 且 AOD 干员激活中，可改选 Doctrine；
 * - Adaptive Tactics（Strategy 1CP）：改选副 Chapter Tactic，仅持续到本 TP 结束，之后恢复原副战规。
 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

const SMALL_MELEE: Weapon = {
  id: "small_blade",
  name: "Small blade",
  kind: "melee",
  atk: 2,
  hit: 3,
  dmgNormal: 3,
  dmgCrit: 4,
  rangeIn: null,
  rules: [],
};

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function aodState(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    rng: { seed: "stage64-doctrine", drawn: 0 },
    ...over,
  });
  return patchOps(base, {
    a1: {
      keywords: [...AOD_KEYWORDS],
      chapterTactics: ["aggressive", "hardy"],
      ...(patches.a1 ?? {}),
    },
    a2: {
      keywords: [...AOD_KEYWORDS],
      chapterTactics: ["aggressive", "hardy"],
      ...(patches.a2 ?? {}),
    },
    b1: {
      keywords: [...LEG_KEYWORDS],
      woundsCurrent: 30,
      woundsMax: 30,
      ...(patches.b1 ?? {}),
    },
    ...Object.fromEntries(
      Object.entries(patches).filter(([id]) => !["a1", "a2", "b1"].includes(id)),
    ),
  });
}

function scripted(...batches: number[][]) {
  let call = 0;
  return (count: number): number[] => {
    const batch = batches[call];
    call += 1;
    if (!batch || batch.length !== count) {
      throw new Error(`预设骰面不符：第 ${call} 次期望 ${count} 颗，得到 ${batch ? batch.length : "无"}`);
    }
    return batch;
  };
}

function commitOk(state: GameState, action: Action) {
  const res = commit(state, action, ctx);
  if (!res.ok) throw new Error(`动作应合法：${res.reason} / ${res.detail}`);
  return res;
}

describe("Stage 64 数据与 COMBAT DOCTRINE 使用（§70，[AOD] p.6）", () => {
  it("三条 ploy 均 implemented；Strategy 候选提供三种 Doctrine 变体与成本/描述", () => {
    for (const id of ["combat_doctrine", "adjust_doctrine", "adaptive_tactics"]) {
      const ploy = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === id)!;
      expect(ploy.implemented).toBe(true);
      expect(ploy.effects.length).toBeGreaterThan(0);
    }
    expect(ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "wrath_of_vengeance")!.implemented).toBe(false);

    const state = aodState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
    });
    const legal = legalActionsFor(state, PARAMS);
    const gambits = legal.filter((a) => a.kind === "strategic_gambit");
    const doctrines = gambits.filter(
      (a) => a.spec?.kind === "strategic_gambit" && a.spec.ployId === "combat_doctrine",
    );
    expect(doctrines.map((a) => (a.spec?.kind === "strategic_gambit" ? a.spec.doctrine : ""))).toEqual([
      "devastator",
      "tactical",
      "assault",
    ]);
    for (const action of doctrines) {
      expect(actionCostText(action, state, PARAMS)).toBe("1CP");
      expect(describeAction(action, state, PARAMS)).toContain("COMBAT DOCTRINE");
    }
    expect(describeAction(doctrines[0]!, state, PARAMS)).toContain("Devastator Doctrine");

    const adaptive = gambits.filter(
      (a) => a.spec?.kind === "strategic_gambit" && a.spec.ployId === "adaptive_tactics",
    );
    // 当前战规 ["aggressive","hardy"]：可从任一替换，另一项不能作新选择 → 2 × 6 = 12
    expect(adaptive).toHaveLength(12);
    expect(describeAction(adaptive[0]!, state, PARAMS)).toContain("副 Chapter Tactic");
  });

  it("Combat Doctrine 提交：扣 1CP、写 gambitsUsed 与 combatDoctrine、交换行动方；缺 Doctrine 拒绝", () => {
    const initial = aodState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
    });
    const action = strategicGambit("alpha", "combat_doctrine", PARAMS, { doctrine: "devastator" });
    expect(checkActionSpec(action.spec)).toEqual({ ok: true, spec: action.spec });
    const rebuilt = actionFromSpec(action.spec, PARAMS);
    expect(rebuilt.spec).toEqual(action.spec);
    expect(
      checkActionSpec({ ...action.spec, doctrine: "bogus" }).ok,
    ).toBe(false);
    expect(
      checkActionSpec({
        id: "x",
        kind: "strategic_gambit",
        actorId: "alpha",
        ployId: "and_they_shall_know_no_fear",
        doctrine: "devastator",
      }).ok,
    ).toBe(false);

    const res = commitOk(initial, action);
    expect(res.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(res.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "strategic_gambit" },
    ]);
    expect(res.state.gambitsUsed).toEqual({ alpha: ["combat_doctrine"], beta: [] });
    expect(res.state.combatDoctrine).toEqual({ alpha: "devastator" });
    expect(res.state.activeTeam).toBe("beta");

    // 同 TP 再次使用被拒
    const again = commit(
      { ...res.state, activeTeam: "alpha" },
      strategicGambit("alpha", "combat_doctrine", PARAMS, { doctrine: "tactical" }),
      ctx,
    );
    expect(again.ok).toBe(false);

    // 缺 Doctrine：工厂/闸门拒绝且哈希不变
    const missing = strategicGambit("alpha", "combat_doctrine", PARAMS);
    const hash = stateHash(initial);
    const rejected = commit(initial, missing, ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.detail).toMatch(/COMBAT DOCTRINE/);
      expect(rejected.hash).toBe(hash);
    }
  });
});

describe("Stage 64 COMBAT DOCTRINE 效果：射击与近战 Balanced（§70）", () => {
  const far = { x: 13, y: 2 }; // a1(4,2) 与目标 base gap 7″ > 6″
  const near = { x: 8, y: 2 }; // base gap 2″ ≤ 6″

  it("Devastator：AOD 射击 >6″ 获 Balanced（多掷 1 次失败重掷）；≤6″ 或非 AOD 不生效", () => {
    const farState = aodState(
      { combatDoctrine: { alpha: "devastator" } },
      { b1: { position: far } },
    );
    // 4 骰初始 [1,3,3,3] → Balanced 重掷第一颗 fail（1 骰）得 3；防守 3 骰
    const withBalanced = resolveShoot(
      farState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [3], [1, 1, 1]),
    );
    expect(withBalanced.primary.attack.rolledValues).toEqual([1, 3, 3, 3, 3]);
    expect(withBalanced.primary.attack.normals).toBe(4);

    // 无 Doctrine：不重掷
    const noDoctrineState = aodState({}, { b1: { position: far } });
    const plain = resolveShoot(
      noDoctrineState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(plain.primary.attack.rolledValues).toEqual([1, 3, 3, 3]);
    expect(plain.primary.attack.normals).toBe(3);

    // 近于 6″：Devastator 不生效
    const nearState = aodState(
      { combatDoctrine: { alpha: "devastator" } },
      { b1: { position: near } },
    );
    const nearRes = resolveShoot(
      nearState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(nearRes.primary.attack.rolledValues).toEqual([1, 3, 3, 3]);

    // 非 AOD 攻击方即使阵营有 Doctrine 也不生效
    const legionaryState = aodState(
      { combatDoctrine: { alpha: "devastator" } },
      { a1: { keywords: [...LEG_KEYWORDS], position: { x: 4, y: 2 } }, b1: { position: far } },
    );
    const legRes = resolveShoot(
      legionaryState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(legRes.primary.attack.rolledValues).toEqual([1, 3, 3, 3]);
  });

  it("Tactical：AOD 射击 ≤6″ 获 Balanced；>6″ 不生效", () => {
    const nearState = aodState({ combatDoctrine: { alpha: "tactical" } }, { b1: { position: near } });
    const nearRes = resolveShoot(
      nearState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [3], [1, 1, 1]),
    );
    expect(nearRes.primary.attack.rolledValues).toHaveLength(5);
    expect(nearRes.primary.attack.normals).toBe(4);

    const farState = aodState({ combatDoctrine: { alpha: "tactical" } }, { b1: { position: far } });
    const farRes = resolveShoot(
      farState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 3, 3, 3], [1, 1, 1]),
    );
    expect(farRes.primary.attack.rolledValues).toHaveLength(4);
  });

  it("Assault：AOD 作为攻击方 fighting 与作为防守方 retaliating 时近战武器均获 Balanced", () => {
    // 攻击方 AOD（a1）：atk 2，首掷 [1,2] 皆 fail → Balanced 重掷 1 颗得 3 → 1 normal → 造成 3 伤
    const attackState = aodState(
      { combatDoctrine: { alpha: "assault" } },
      {
        a1: { weapons: [SMALL_MELEE] },
        b1: { weapons: [SMALL_MELEE], position: { x: 6, y: 2 } },
      },
    );
    const buffed = resolveFight(
      attackState,
      "a1",
      "b1",
      SMALL_MELEE,
      SMALL_MELEE,
      PARAMS,
      scripted([1, 2], [3], [1, 1]),
    );
    expect(buffed.damageToDefender).toBe(3);
    expect(buffed.damageToAttacker).toBe(0);

    const noDoctrine = resolveFight(
      aodState(
        {},
        {
          a1: { weapons: [SMALL_MELEE] },
          b1: { weapons: [SMALL_MELEE], position: { x: 6, y: 2 } },
        },
      ),
      "a1",
      "b1",
      SMALL_MELEE,
      SMALL_MELEE,
      PARAMS,
      scripted([1, 2], [1, 1]),
    );
    expect(noDoctrine.damageToDefender).toBe(0);

    // 防守方 AOD（b1）反制：a1 为 LEGIONARY 先攻（无命中），b1 反击掷 [1,2] 获 Balanced → 3 伤
    const defendState = aodState(
      { combatDoctrine: { beta: "assault" } },
      {
        a1: { keywords: [...LEG_KEYWORDS], weapons: [SMALL_MELEE] },
        b1: { keywords: [...AOD_KEYWORDS], weapons: [SMALL_MELEE], position: { x: 6, y: 2 } },
      },
    );
    const defended = resolveFight(
      defendState,
      "a1",
      "b1",
      SMALL_MELEE,
      SMALL_MELEE,
      PARAMS,
      scripted([1, 1], [1, 2], [3]),
    );
    expect(defended.damageToAttacker).toBe(3);
    expect(defended.damageToDefender).toBe(0);
  });
});

describe("Stage 64 ADJUST DOCTRINE（§70，[AOD] p.6）", () => {
  it("合法改选：扣 1CP、写 firefight_ploy 台账与已用记录、更新 combatDoctrine；窗口外/条件不足拒绝", () => {
    const initial = aodState({
      gambitsUsed: { alpha: ["combat_doctrine"], beta: [] },
      combatDoctrine: { alpha: "devastator" },
      cp: { alpha: 2, beta: 0 },
    });
    const legal = legalActionsFor(initial, PARAMS).filter(
      (a) =>
        a.kind === "firefight_ploy" &&
        a.spec?.kind === "firefight_ploy" &&
        a.spec.ployId === "adjust_doctrine",
    );
    expect(legal.map((a) => (a.spec?.kind === "firefight_ploy" ? a.spec.doctrine : ""))).toEqual([
      "tactical",
      "assault",
    ]);
    expect(describeAction(legal[0]!, initial, PARAMS)).toContain("改选为 Tactical Doctrine");
    expect(actionCostText(legal[0]!, initial, PARAMS)).toBe("1CP");

    const action = firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "tactical" });
    expect(checkActionSpec(action.spec)).toEqual({ ok: true, spec: action.spec });
    expect(actionFromSpec(action.spec, PARAMS).spec).toEqual(action.spec);
    expect(
      checkActionSpec({ ...action.spec, ployId: "unending_bloodshed", success: undefined }).ok,
    ).toBe(false);

    const res = commitOk(initial, action);
    expect(res.state.cp).toEqual({ alpha: 1, beta: 0 });
    expect(res.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "firefight_ploy" },
    ]);
    expect(res.state.combatDoctrine).toEqual({ alpha: "tactical" });
    expect(res.state.firefightPloysUsed).toEqual({ alpha: ["adjust_doctrine"], beta: [] });

    const cases: Array<[string, GameState, Action, RegExp?]> = [
      [
        "本 TP 未用 Combat Doctrine",
        { ...initial, gambitsUsed: { alpha: [], beta: [] }, combatDoctrine: undefined },
        firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "tactical" }),
        /Combat Doctrine/,
      ],
      [
        "反制中",
        { ...initial, counteracting: true },
        firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "tactical" }),
        /反制/,
      ],
      [
        "非 AOD 干员激活",
        patchOps(initial, { a1: { keywords: [...LEG_KEYWORDS] } }),
        firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "tactical" }),
        /ANGEL OF DEATH/,
      ],
      [
        "本 TP 已用",
        { ...initial, firefightPloysUsed: { alpha: ["adjust_doctrine"], beta: [] } },
        firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "tactical" }),
        /已经使用过/,
      ],
      [
        "同 Doctrine",
        initial,
        firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "devastator" }),
        /不同的 COMBAT DOCTRINE/,
      ],
      [
        "缺 Doctrine",
        initial,
        firefightPloy("alpha", "adjust_doctrine", PARAMS),
        /COMBAT DOCTRINE/,
      ],
      [
        "CP 不足",
        { ...initial, cp: { alpha: 0, beta: 0 } },
        firefightPloy("alpha", "adjust_doctrine", PARAMS, { doctrine: "tactical" }),
      ],
      [
        "错误阵营",
        aodState({
          gambitsUsed: { alpha: [], beta: ["combat_doctrine"] },
          combatDoctrine: { beta: "devastator" },
        }),
        firefightPloy("beta", "adjust_doctrine", PARAMS, { doctrine: "tactical" }),
        /当前激活的是 alpha/,
      ],
    ];
    for (const [label, state, act, pattern] of cases) {
      const hash = stateHash(state);
      const r = commit(state, act, ctx);
      expect(r.ok, label).toBe(false);
      if (!r.ok) {
        if (pattern) expect(r.detail, label).toMatch(pattern);
        expect(r.hash, label).toBe(hash);
      }
      expect(stateHash(state), label).toBe(hash);
    }
  });
});

describe("Stage 64 ADAPTIVE TACTICS（§70，[AOD] p.6）", () => {
  it("改选副 Chapter Tactic 并记录原值；进入下一 TP 自动还原；非法参数拒绝", () => {
    const initial = aodState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
    });
    const action = strategicGambit("alpha", "adaptive_tactics", PARAMS, {
      tacticFrom: "hardy",
      tacticTo: "mobile",
    });
    expect(checkActionSpec(action.spec)).toEqual({ ok: true, spec: action.spec });
    expect(actionFromSpec(action.spec, PARAMS).spec).toEqual(action.spec);
    expect(
      checkActionSpec({
        id: "x",
        kind: "strategic_gambit",
        actorId: "alpha",
        ployId: "adaptive_tactics",
        tacticFrom: "hardy",
      }).ok,
    ).toBe(false);
    expect(
      checkActionSpec({
        id: "x",
        kind: "strategic_gambit",
        actorId: "alpha",
        ployId: "adaptive_tactics",
        tacticFrom: "hardy",
        tacticTo: "hardy",
      }).ok,
    ).toBe(false);
    expect(describeAction(action, initial, PARAMS)).toContain("HARDY → MOBILE");

    const res = commitOk(initial, action);
    expect(res.state.gambitsUsed).toEqual({ alpha: ["adaptive_tactics"], beta: [] });
    expect(res.state.adaptiveTactics).toEqual({ alpha: { from: "hardy", to: "mobile" } });
    for (const id of ["a1", "a2"]) {
      expect(findOperative(res.state, id)!.chapterTactics).toEqual(["aggressive", "mobile"]);
    }
    expect(findOperative(res.state, "b1")!.chapterTactics).toBeUndefined();

    // 进入下一 TP：还原并清空两个可选状态
    const nextTp = structuredClone({
      ...res.state,
      combatDoctrine: { alpha: "devastator" as const },
    });
    enterTurningPoint(nextTp, 2);
    expect("adaptiveTactics" in nextTp).toBe(false);
    expect("combatDoctrine" in nextTp).toBe(false);
    for (const id of ["a1", "a2"]) {
      expect(findOperative(nextTp, id)!.chapterTactics).toEqual(["aggressive", "hardy"]);
    }

    // 拒绝矩阵
    const cases: Array<[string, GameState, Action, RegExp?]> = [
      [
        "from 不存在",
        initial,
        strategicGambit("alpha", "adaptive_tactics", PARAMS, { tacticFrom: "mobile", tacticTo: "stealthy" }),
        /没有 Chapter Tactic/,
      ],
      [
        "to 已拥有",
        initial,
        strategicGambit("alpha", "adaptive_tactics", PARAMS, { tacticFrom: "hardy", tacticTo: "aggressive" }),
        /已经拥有/,
      ],
      [
        "from 与 to 相同",
        initial,
        strategicGambit("alpha", "adaptive_tactics", PARAMS, { tacticFrom: "hardy", tacticTo: "hardy" }),
        /不能相同/,
      ],
      [
        "缺少副战规",
        patchOps(initial, { a1: { chapterTactics: ["hardy"] }, a2: { chapterTactics: ["hardy"] } }),
        strategicGambit("alpha", "adaptive_tactics", PARAMS, { tacticFrom: "hardy", tacticTo: "mobile" }),
        /主、副两项/,
      ],
      [
        "非 AOD 阵营",
        patchOps(initial, {
          a1: { keywords: [...LEG_KEYWORDS], chapterTactics: undefined },
          a2: { keywords: [...LEG_KEYWORDS], chapterTactics: undefined },
        }),
        strategicGambit("alpha", "adaptive_tactics", PARAMS, { tacticFrom: "hardy", tacticTo: "mobile" }),
        /ANGEL OF DEATH/,
      ],
    ];
    for (const [label, state, act, pattern] of cases) {
      const hash = stateHash(state);
      const r = commit(state, act, ctx);
      expect(r.ok, label).toBe(false);
      if (!r.ok) {
        if (pattern) expect(r.detail, label).toMatch(pattern);
        expect(r.hash, label).toBe(hash);
      }
      expect(stateHash(state), label).toBe(hash);
    }
  });
});

describe("Stage 64 快照与重放（§70）", () => {
  it("combatDoctrine + adaptiveTactics 快照往返与逐步重放一致；畸形状态被拒；旧状态不含新键", () => {
    const initial = aodState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "alpha",
      initiative: "beta",
      initiativeDecider: null,
      rng: { seed: "stage64-replay", drawn: 0 },
    });
    const replay = createReplay(initial.rng.seed, initial.edition);
    let state = initial;
    const steps = [
      strategicGambit("alpha", "combat_doctrine", PARAMS, { doctrine: "assault" }),
      passGambit("beta"),
      strategicGambit("alpha", "adaptive_tactics", PARAMS, {
        tacticFrom: "hardy",
        tacticTo: "mobile",
      }),
    ];
    for (const action of steps) {
      const r = commit(state, action, ctx);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      appendStep(replay, r.step);
      state = r.state;
    }
    expect(state.combatDoctrine).toEqual({ alpha: "assault" });
    expect(state.adaptiveTactics).toEqual({ alpha: { from: "hardy", to: "mobile" } });

    const raw = exportSnapshot(state, replay as ReplayLog, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(state));
    const replayed = replayGame(initial, replay as ReplayLog, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(state));

    const parsed = JSON.parse(raw) as {
      state: { combatDoctrine?: Record<string, unknown>; adaptiveTactics?: Record<string, unknown> };
    };
    const badDoctrine = JSON.parse(raw) as { state: { combatDoctrine?: Record<string, unknown> } };
    badDoctrine.state.combatDoctrine = { ...(badDoctrine.state.combatDoctrine ?? {}), alpha: "bogus" };
    expect(() => importSnapshot(JSON.stringify(badDoctrine), PARAMS.edition, PARAMS)).toThrow();
    parsed.state.adaptiveTactics = { alpha: { from: "not_a_tactic", to: "mobile" } };
    expect(() => importSnapshot(JSON.stringify(parsed), PARAMS.edition, PARAMS)).toThrow();

    const fresh = makeDeployedState();
    expect("combatDoctrine" in fresh).toBe(false);
    expect("adaptiveTactics" in fresh).toBe(false);
    expect("combatDoctrine" in initial).toBe(false);
  });
});
