import { describe, expect, it } from "vitest";
import { ANGEL_OF_DEATH_EQUIPMENT, equipmentForTeam, normalizeEquipmentForTeam } from "../src/data/equipment";
import { counteract, firefightPloy, reposition, shoot } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { resolveFight, resolveShoot } from "../src/engine/combat";
import { commit, enterTurningPoint, findOperative } from "../src/engine/engine";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { ActionKind, GameState, Operative, ReplayLog, Weapon } from "../src/engine/types";
import { createUiGame, legalActionsFor } from "../src/ui/engineBridge";
import { actionCostText } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 66（§72）：装备系统地基 + Angels of Death Faction Equipment
 * - 装备选择（`state.equipment`，每队至多 4 项）、每 TP 使用记录（`equipmentUsedThisTp`）、快照校验；
 * - PURITY SEALS：每 TP 一次，AOD 干员 Shoot/Fight/Retaliate 攻击骰 2+ fail 时弃 1 留 1 normal；
 * - CHAPTER RELIQUARIES：Engage order 的 AOD 反制者使用 Wrath of Vengeance 为 0CP；
 * - AUSPEX / TILTING SHIELDS 原登记数据（Stage 66 补齐时已接入，见 `m9EquipmentAuspexTilting.test.ts`）。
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

function equipState(
  equipment: { alpha: string[]; beta: string[] },
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    equipment,
    rng: { seed: "stage66-equipment", drawn: 0 },
    ...over,
  });
  return patchOps(base, {
    a1: { keywords: [...AOD_KEYWORDS], ...(patches.a1 ?? {}) },
    b1: { keywords: [...LEG_KEYWORDS], woundsCurrent: 30, woundsMax: 30, ...(patches.b1 ?? {}) },
    ...Object.fromEntries(Object.entries(patches).filter(([id]) => !["a1", "b1"].includes(id))),
  });
}

function readyOps(state: GameState): Operative[] {
  return state.operatives.map((o) => ({
    ...o,
    deployed: true,
    order: "engage" as const,
    activationState: "ready" as const,
    activationStarted: false,
    aplSpent: 0,
    actionsUsed: new Set<ActionKind>(),
    counteractedThisTp: false,
    counteractAnyOrder: false,
  }));
}

function counteractState(
  equipment: { alpha: string[]; beta: string[] },
  a1Patch: Partial<Operative> = {},
): GameState {
  const base = makeDeployedState({ activeTeam: "alpha", activeOperativeId: null, equipment });
  return {
    ...base,
    operatives: readyOps(base).map((o) => {
      if (o.id === "a1") {
        return {
          ...o,
          keywords: [...AOD_KEYWORDS],
          activationState: "expended" as const,
          order: "engage" as const,
          ...a1Patch,
        };
      }
      return o.team === "alpha"
        ? { ...o, activationState: "expended" as const, order: "engage" as const }
        : o;
    }),
  };
}

describe("Stage 66 装备数据与选择框架（§72）", () => {
  it("AOD 4 项装备登记：Purity Seals / Chapter Reliquaries / Auspex / Tilting Shields 均已接入", () => {
    expect(ANGEL_OF_DEATH_EQUIPMENT).toHaveLength(4);
    expect(ANGEL_OF_DEATH_EQUIPMENT.map((e) => e.id)).toEqual([
      "purity_seals",
      "chapter_reliquaries",
      "auspex",
      "tilting_shields",
    ]);
    expect(ANGEL_OF_DEATH_EQUIPMENT.filter((e) => e.implemented).map((e) => e.id)).toEqual([
      "purity_seals",
      "chapter_reliquaries",
      "auspex",
      "tilting_shields",
    ]);
    for (const e of ANGEL_OF_DEATH_EQUIPMENT) {
      expect(e.faction).toBe("angels_of_death");
      expect(e.text.length).toBeGreaterThan(20);
      expect(e.effects.length).toBeGreaterThan(0);
      expect(e.unimplementedReason).toBeUndefined();
    }
    expect(equipmentForTeam("angels_of_death")).toHaveLength(4);
    expect(equipmentForTeam("legionaries")).toEqual([]);
  });

  it("选择校验与开局写入：合法选择写入 state.equipment；未知/重复/非本队装备拒绝；未选不写键", () => {
    expect(normalizeEquipmentForTeam("angels_of_death", ["purity_seals", "chapter_reliquaries"])).toEqual([
      "purity_seals",
      "chapter_reliquaries",
    ]);
    expect(() => normalizeEquipmentForTeam("angels_of_death", ["bogus"])).toThrow(/没有装备选项/);
    expect(() =>
      normalizeEquipmentForTeam("angels_of_death", ["purity_seals", "purity_seals"]),
    ).toThrow(/重复/);
    expect(() => normalizeEquipmentForTeam("legionaries", ["purity_seals"])).toThrow(/没有装备选项/);

    const withEq = createUiGame({
      seed: "stage66-open",
      alphaTeam: "angels_of_death",
      betaTeam: "legionaries",
      alphaEquipment: ["purity_seals", "chapter_reliquaries"],
    });
    expect(withEq.state.equipment).toEqual({
      alpha: ["purity_seals", "chapter_reliquaries"],
      beta: [],
    });
    const without = createUiGame({ seed: "stage66-open2" });
    expect("equipment" in without.state).toBe(false);
    expect(() =>
      createUiGame({
        seed: "stage66-open3",
        alphaTeam: "legionaries",
        alphaEquipment: ["purity_seals"],
      }),
    ).toThrow(/没有装备选项/);
  });
});

describe("Stage 66 PURITY SEALS（§72，[AOD] p.7）", () => {
  it("Shoot：AOD 攻击骰 2+ fail 时弃 1 留 1 normal（每 TP 一次、写 equipmentUsedThisTp）；非 AOD/未装备不生效", () => {
    const state = equipState({ alpha: ["purity_seals"], beta: [] });
    const res = resolveShoot(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 2, 3, 3], [1, 1, 1]),
    );
    // 原 2 normal + 2 fail → 保留 1 枚 fail 为 normal → 3 normal、1 fail
    expect(res.primary.attack.normals).toBe(3);
    expect(res.primary.attack.fails).toBe(1);
    expect(state.equipmentUsedThisTp).toEqual({ alpha: ["purity_seals"], beta: [] });

    // 同 TP 第二次射击不再生效
    const second = resolveShoot(
      state,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([1, 2, 3, 3], [1, 1, 1]),
    );
    expect(second.primary.attack.normals).toBe(2);
    expect(second.primary.attack.fails).toBe(2);

    // 未装备：不生效且不写使用记录
    const noEq = equipState({ alpha: [], beta: [] });
    const plain = resolveShoot(noEq, "a1", "b1", TEST_BOLTGUN, PARAMS, scripted([1, 2, 3, 3], [1, 1, 1]));
    expect(plain.primary.attack.normals).toBe(2);
    expect("equipmentUsedThisTp" in noEq).toBe(false);

    // 非 AOD 干员：不生效
    const leg = equipState({ alpha: ["purity_seals"], beta: [] }, {}, { a1: { keywords: [...LEG_KEYWORDS] } });
    const legRes = resolveShoot(leg, "a1", "b1", TEST_BOLTGUN, PARAMS, scripted([1, 2, 3, 3], [1, 1, 1]));
    expect(legRes.primary.attack.normals).toBe(2);
    expect("equipmentUsedThisTp" in leg).toBe(false);

    // 只有 1 枚 fail：不生效不消耗
    const oneFail = equipState({ alpha: ["purity_seals"], beta: [] });
    const oneRes = resolveShoot(oneFail, "a1", "b1", TEST_BOLTGUN, PARAMS, scripted([1, 3, 3, 3], [1, 1, 1]));
    expect(oneRes.primary.attack.normals).toBe(3);
    expect("equipmentUsedThisTp" in oneFail).toBe(false);
  });

  it("Shoot 窗口路径：CR 窗口关闭后结算，Purity Seals 写入使用记录", () => {
    const action = shoot("a1", "b1", PARAMS, "eq-shoot");
    let found: GameState | undefined;
    for (let i = 0; i < 300; i++) {
      const initial = equipState(
        { alpha: ["purity_seals"], beta: [] },
        { rng: { seed: `stage66-window-${i}`, drawn: 0 } },
      );
      const r = commit(initial, action, ctx);
      if (!r.ok) continue;
      const w = r.state.pendingRollWindow;
      if (w?.kind !== "shoot_attack") continue;
      if (w.attackPool.dice.filter((d) => d.state === "fail").length < 2) continue;
      // 攻击窗口仍存在时尚未结算 Purity Seals
      expect("equipmentUsedThisTp" in r.state).toBe(false);
      const passed = commit(r.state, legalActionsFor(r.state, PARAMS).find((a) => a.kind === "pass_command_reroll")!, ctx);
      expect(passed.ok).toBe(true);
      if (passed.ok) found = passed.state;
      break;
    }
    expect(found).toBeDefined();
    expect(found!.equipmentUsedThisTp).toEqual({ alpha: ["purity_seals"], beta: [] });
  });

  it("Fight：fighting 与 retaliating 的攻击骰均可触发；与 Shoot 共用每 TP 一次", () => {
    // AOD 攻击方 fighting：2 骰 [1,2] → 保留 1 normal → 3 伤
    const attackState = equipState(
      { alpha: ["purity_seals"], beta: [] },
      {},
      {
        a1: { weapons: [SMALL_MELEE] },
        b1: { weapons: [SMALL_MELEE], position: { x: 6, y: 2 }, keywords: [...LEG_KEYWORDS] },
      },
    );
    const fight = resolveFight(
      attackState,
      "a1",
      "b1",
      SMALL_MELEE,
      SMALL_MELEE,
      PARAMS,
      scripted([1, 2], [1, 1]),
    );
    expect(fight.damageToDefender).toBe(3);
    expect(attackState.equipmentUsedThisTp).toEqual({ alpha: ["purity_seals"], beta: [] });

    // AOD 防守方 retaliating：b1 为 AOD 且 beta 装备；a1 先攻 2 骰全 fail，b1 反击 [1,2] → 保留 1 normal → 3 伤
    const defendState = equipState(
      { alpha: [], beta: ["purity_seals"] },
      {},
      {
        a1: { keywords: [...LEG_KEYWORDS], weapons: [SMALL_MELEE] },
        b1: {
          keywords: [...AOD_KEYWORDS],
          weapons: [SMALL_MELEE],
          position: { x: 6, y: 2 },
          woundsCurrent: 30,
          woundsMax: 30,
        },
      },
    );
    const defended = resolveFight(
      defendState,
      "a1",
      "b1",
      SMALL_MELEE,
      SMALL_MELEE,
      PARAMS,
      scripted([1, 1], [1, 2]),
    );
    expect(defended.damageToAttacker).toBe(3);
    expect(defendState.equipmentUsedThisTp).toEqual({ alpha: [], beta: ["purity_seals"] });

    // 与 Shoot 共用每 TP 一次：先用射击，再近战不触发
    const shared = equipState(
      { alpha: ["purity_seals"], beta: [] },
      {},
      {
        a1: { weapons: [TEST_BOLTGUN, SMALL_MELEE] },
        b1: { weapons: [SMALL_MELEE], position: { x: 6, y: 2 }, woundsCurrent: 30, woundsMax: 30 },
      },
    );
    resolveShoot(shared, "a1", "b1", TEST_BOLTGUN, PARAMS, scripted([1, 2, 1, 1], [1, 1, 1]));
    expect(shared.equipmentUsedThisTp).toEqual({ alpha: ["purity_seals"], beta: [] });
    const afterShoot = resolveFight(
      shared,
      "a1",
      "b1",
      SMALL_MELEE,
      SMALL_MELEE,
      PARAMS,
      scripted([1, 2], [1, 1]),
    );
    expect(afterShoot.damageToDefender).toBe(0);
  });

  it("进入下一 TP 清除使用记录，可再次生效", () => {
    const state = equipState({ alpha: ["purity_seals"], beta: [] });
    resolveShoot(state, "a1", "b1", TEST_BOLTGUN, PARAMS, scripted([1, 2, 3, 3], [1, 1, 1]));
    expect(state.equipmentUsedThisTp).toBeDefined();
    const next = structuredClone(state);
    enterTurningPoint(next, 2);
    expect("equipmentUsedThisTp" in next).toBe(false);
    expect(next.equipment).toEqual({ alpha: ["purity_seals"], beta: [] });
  });
});

describe("Stage 66 CHAPTER RELIQUARIES（§72，[AOD] p.8）", () => {
  function pendingWrath(equipment: { alpha: string[]; beta: string[] }, a1Patch: Partial<Operative> = {}) {
    const initial = counteractState(equipment, a1Patch);
    let state = initial;
    const c = commit(state, counteract("a1"), ctx);
    if (!c.ok) throw new Error(c.detail);
    state = c.state;
    const r = commit(state, reposition("a1", { x: 5.5, y: 2 }, PARAMS), ctx);
    if (!r.ok) throw new Error(r.detail);
    state = r.state;
    expect(state.pendingWrathOfVengeance).toBeDefined();
    return state;
  }

  it("装备且 Engage order：Wrath of Vengeance 为 0CP，不扣 CP/不写台账，仍写 firefightPloysUsed；Conceal order 不减免", () => {
    const state = pendingWrath({ alpha: ["chapter_reliquaries"], beta: [] });
    const action = firefightPloy("alpha", "wrath_of_vengeance", PARAMS);
    expect(actionCostText(action, state, PARAMS)).toBe("免费");
    const res = commit(state, action, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.cp).toEqual({ alpha: 2, beta: 2 });
    expect(res.state.cpLedger).toEqual([]);
    expect(res.state.firefightPloysUsed).toEqual({
      alpha: ["wrath_of_vengeance"],
      beta: [],
    });
    expect(res.state.wrathExtraAction).toEqual({
      team: "alpha",
      operativeId: "a1",
      firstActionKind: "reposition",
    });
    expect(res.step.cost.cp).toBe(0);

    // 未装备：仍为 1CP
    const plainState = pendingWrath({ alpha: [], beta: [] });
    const plainAction = firefightPloy("alpha", "wrath_of_vengeance", PARAMS);
    expect(actionCostText(plainAction, plainState, PARAMS)).toBe("1CP");
    const plain = commit(plainState, plainAction, ctx);
    expect(plain.ok).toBe(true);
    if (plain.ok) expect(plain.state.cp).toEqual({ alpha: 1, beta: 2 });

    // Conceal order（依靠 counteractAnyOrder 进入反制）：仍需 1CP
    const concealState = pendingWrath(
      { alpha: ["chapter_reliquaries"], beta: [] },
      { order: "conceal", counteractAnyOrder: true },
    );
    const concealAction = firefightPloy("alpha", "wrath_of_vengeance", PARAMS);
    expect(actionCostText(concealAction, concealState, PARAMS)).toBe("1CP");
    const conceal = commit(concealState, concealAction, ctx);
    expect(conceal.ok).toBe(true);
    if (conceal.ok) expect(conceal.state.cp).toEqual({ alpha: 1, beta: 2 });
  });
});

describe("Stage 66 快照与重放（§72）", () => {
  it("装备与使用记录快照往返/replayGame 一致；畸形装备字段被拒；旧状态不含新键", () => {
    const initial = equipState(
      { alpha: ["purity_seals"], beta: [] },
      { rng: { seed: "stage66-replay", drawn: 0 } },
      { b1: { position: { x: 20, y: 2 }, keywords: [...LEG_KEYWORDS] } },
    );
    // 用 shoot 动作落地装备与（可能的）掷骰窗口，导出/导入快照并逐步重放
    const action = shoot("a1", "b1", PARAMS, "stage66-shot");
    const r = commit(initial, action, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const replay: ReplayLog = appendStep(createReplay(initial.rng.seed, initial.edition), r.step);
    const raw = exportSnapshot(r.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(r.state));
    expect(restored.state.equipment).toEqual({ alpha: ["purity_seals"], beta: [] });
    expect(restored.state.equipmentUsedThisTp).toEqual(r.state.equipmentUsedThisTp);
    const replayed = replayGame(initial, replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(r.state));

    const parsed = JSON.parse(raw) as {
      state: { equipment?: { alpha?: string[]; beta?: string[] }; equipmentUsedThisTp?: unknown };
    };
    const dup = JSON.parse(raw) as { state: { equipment: { alpha: string[] } } };
    dup.state.equipment.alpha = ["purity_seals", "purity_seals"];
    expect(() => importSnapshot(JSON.stringify(dup), PARAMS.edition, PARAMS)).toThrow();
    const badTeam = JSON.parse(raw) as { state: { equipment: Record<string, string[]> } };
    badTeam.state.equipment.gamma = [];
    expect(() => importSnapshot(JSON.stringify(badTeam), PARAMS.edition, PARAMS)).toThrow();
    void parsed;

    const fresh = makeDeployedState();
    expect("equipment" in fresh).toBe(false);
    expect("equipmentUsedThisTp" in fresh).toBe(false);
  });
});

