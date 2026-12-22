import { describe, expect, it } from "vitest";
import { ANGEL_OF_DEATH_PLOYS } from "../src/data/ploys";
import { commandReRoll, firefightPloy, passCommandReroll, shoot, strategicGambit } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { defenceResultFromPool, resolveShoot } from "../src/engine/combat";
import { commit, findOperative } from "../src/engine/engine";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { GameState, Operative, ReplayLog, RollWindowDefencePool } from "../src/engine/types";
import { legalActionsFor, ployDisplayName } from "../src/ui/engineBridge";
import { PARAMS, ctx, makeDeployedState, TEST_BOLTGUN } from "./fixtures";

/**
 * Stage 63（§69）：Angels of Death `INDOMITUS`（Strategy，[AOD] p.6）与
 * `TRANSHUMAN PHYSIOLOGY`（Firefight，[AOD] p.7）。
 * - INDOMITUS：本 TP 射击友方 AOD 干员的防御骰掷出 2+ fail 时，弃 1 fail 并把另 1 fail 保留为 normal；
 * - TRANSHUMAN PHYSIOLOGY：射击友方 AOD 的防御骰响应窗口（Stage 61）内，把 1 枚 normal 保留为 critical；
 * - 窗口候选、CP/每 TP 一次、快照/回放、旧状态兼容。
 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => ({ ...op, ...(patches[op.id] ?? {}) })),
  };
}

function baseState(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const state = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    rng: { seed: "stage63-aod-def", drawn: 0 },
    ...over,
  });
  return patchOps(state, {
    a1: { keywords: [...LEG_KEYWORDS], ...(patches.a1 ?? {}) },
    b1: { keywords: [...AOD_KEYWORDS], woundsCurrent: 30, woundsMax: 30, ...(patches.b1 ?? {}) },
    ...Object.fromEntries(Object.entries(patches).filter(([id]) => !["a1", "b1"].includes(id))),
  });
}

/**
 * 搜索一个确定性种子：alpha（CP=0，无攻击骰窗口）向 beta 的 AOD 干员射击，
 * 停在 beta 的 `shoot_defence` 窗口；`want` 指定防御骰池特征。
 */
function findDefenceWindow(
  want: (pool: RollWindowDefencePool) => boolean,
  patches: Record<string, Partial<Operative>> = {},
): { initial: GameState; state: GameState; steps: ReplayLog["steps"] } {
  const action = shoot("a1", "b1", PARAMS, "shoot:stage63");
  for (let i = 0; i < 400; i++) {
    const initial = baseState({ rng: { seed: `stage63-seed-${i}`, drawn: 0 } }, patches);
    const first = commit(initial, action, ctx);
    if (!first.ok) continue;
    const steps = [first.step];
    let state = first.state;
    // alpha 有 CP 时会先停在攻击骰窗口：pass 关闭后继续到防御骰窗口
    if (state.pendingRollWindow?.kind === "shoot_attack") {
      const pass = commit(state, passCommandReroll("alpha", "stage63-pass-alpha"), ctx);
      if (!pass.ok) continue;
      steps.push(pass.step);
      state = pass.state;
    }
    const window = state.pendingRollWindow;
    if (!window || window.kind !== "shoot_defence") continue;
    if (!want(window.defencePool)) continue;
    return { initial, state, steps };
  }
  throw new Error("找不到满足条件的确定性种子");
}

describe("Stage 63 数据与 INDOMITUS（§69，[AOD] p.6）", () => {
  it("两条 ploy 均标记 implemented，显示名无「未接入」", () => {
    for (const id of ["indomitus", "transhuman_physiology"]) {
      const ploy = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === id)!;
      expect(ploy.implemented).toBe(true);
      expect(ploy.effects.length).toBeGreaterThan(0);
      expect(ployDisplayName("angels_of_death", id)).not.toContain("效果未接入");
    }
    expect(ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "indomitus")!.kind).toBe("strategy");
    expect(ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "transhuman_physiology")!.kind).toBe("firefight");
  });

  it("INDOMITUS 作为 Strategy ploy 使用；防御骰 2+ fail 时弃 1 留 1 normal；条件不足/非 AOD 不生效", () => {
    const aod = baseState({
      subPhase: "strategy",
      strategyStep: "gambits",
      activeOperativeId: null,
      activeTeam: "beta",
      initiative: "beta",
      initiativeDecider: null,
      cp: { alpha: 0, beta: 2 },
    });
    const legal = legalActionsFor(aod, PARAMS).filter((a) => a.kind === "strategic_gambit");
    const ids = legal.map((a) => (a.spec?.kind === "strategic_gambit" ? a.spec.ployId : ""));
    expect(ids).toContain("indomitus");
    const res = commit(aod, strategicGambit("beta", "indomitus", PARAMS), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.gambitsUsed).toEqual({ alpha: [], beta: ["indomitus"] });
    expect(res.state.cp).toEqual({ alpha: 0, beta: 1 });

    const pool: RollWindowDefencePool = {
      dice: [
        { value: 1, state: "fail", rerolled: false },
        { value: 2, state: "fail", rerolled: false },
        { value: 5, state: "normal", rerolled: false },
      ],
      coverNormals: 1,
      coverCriticals: 0,
    };
    const target = findOperative(baseState(), "b1")!;
    // 无 ploy：normals 2（5+cover）、fails 2
    const plain = defenceResultFromPool(target, pool, baseState({ gambitsUsed: { alpha: [], beta: [] } }));
    expect(plain).toMatchObject({ normals: 2, criticals: 0, fails: 2 });
    // 使用 INDOMITUS：fails 2 → 弃 1 留 1 normal → normals 3、fails 1
    const withPloy = defenceResultFromPool(
      target,
      pool,
      baseState({ gambitsUsed: { alpha: [], beta: ["indomitus"] } }),
    );
    expect(withPloy).toMatchObject({ normals: 3, criticals: 0, fails: 1 });
    // 只有 1 枚 fail：条件不足，不变
    const oneFail: RollWindowDefencePool = {
      dice: [
        { value: 1, state: "fail", rerolled: false },
        { value: 3, state: "normal", rerolled: false },
      ],
      coverNormals: 0,
      coverCriticals: 0,
    };
    expect(
      defenceResultFromPool(
        target,
        oneFail,
        baseState({ gambitsUsed: { alpha: [], beta: ["indomitus"] } }),
      ),
    ).toMatchObject({ normals: 1, fails: 1 });
    // 非 AOD 目标：不生效
    const legTarget = findOperative(patchOps(baseState(), { b1: { keywords: [...LEG_KEYWORDS] } }), "b1")!;
    expect(
      defenceResultFromPool(
        legTarget,
        pool,
        baseState({ gambitsUsed: { alpha: [], beta: ["indomitus"] } }),
      ),
    ).toMatchObject({ normals: 2, fails: 2 });
    // 敌方使用（alpha 的 gambit）不影响 beta：按 target.team 取
    expect(
      defenceResultFromPool(
        target,
        pool,
        baseState({ gambitsUsed: { alpha: ["indomitus"], beta: [] } }),
      ),
    ).toMatchObject({ normals: 2, fails: 2 });
  });

  it("INDOMITUS 完整射击流程：3 fail → 1 normal 挡伤，未使用对照多受 1 命中伤害", () => {
    function scripted(...batches: number[][]) {
      let call = 0;
      return (count: number): number[] => {
        const batch = batches[call];
        call += 1;
        if (!batch || batch.length !== count) throw new Error(`预设骰面不符：第 ${call} 次`);
        return batch;
      };
    }
    const plainState = baseState({
      gambitsUsed: { alpha: [], beta: [] },
      rng: { seed: "stage63-indomitus", drawn: 0 },
    });
    const buffState = baseState({
      gambitsUsed: { alpha: [], beta: ["indomitus"] },
      rng: { seed: "stage63-indomitus", drawn: 0 },
    });
    // 攻击 4 骰：2 normal（3,3）、2 fail；防御 3 骰：全 fail（1,2,1）
    const plain = resolveShoot(
      plainState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 1, 1], [1, 2, 1]),
    );
    expect(plain.primary.defence).toMatchObject({ normals: 0, fails: 3 });
    expect(plain.primary.totalDamageToTarget).toBe(6);

    const buff = resolveShoot(
      buffState,
      "a1",
      "b1",
      TEST_BOLTGUN,
      PARAMS,
      scripted([3, 3, 1, 1], [1, 2, 1]),
    );
    expect(buff.primary.defence).toMatchObject({ normals: 1, fails: 2 });
    expect(buff.primary.totalDamageToTarget).toBe(3);
  });
});

describe("Stage 63 TRANSHUMAN PHYSIOLOGY（§69，[AOD] p.7）", () => {
  it("防御骰窗口：候选/提交/扣 1CP 写 firefight_ploy 台账与 firefightPloysUsed；重复使用被拒；pass 关闭窗口", () => {
    const { state } = findDefenceWindow(
      (pool) =>
        pool.coverNormals === 0 && pool.dice.some((d) => d.state === "normal" && !d.converted),
    );
    const legal = legalActionsFor(state, PARAMS);
    const trans = legal.filter(
      (a) =>
        a.kind === "firefight_ploy" &&
        a.spec?.kind === "firefight_ploy" &&
        a.spec.ployId === "transhuman_physiology",
    );
    expect(trans).toHaveLength(1);
    const win = state.pendingRollWindow!;
    expect(win.kind).toBe("shoot_defence");
    if (win.kind !== "shoot_defence") return;
    const normalIdx = win.defencePool.dice.findIndex((d) => d.state === "normal" && !d.converted);
    expect(normalIdx).toBeGreaterThanOrEqual(0);

    const res = commit(state, trans[0]!, ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.cp).toEqual({ alpha: 2, beta: 1 });
    expect(res.state.cpLedger).toEqual([
      { tp: 1, team: "beta", delta: -1, reason: "firefight_ploy" },
    ]);
    expect(res.state.firefightPloysUsed).toEqual({
      alpha: [],
      beta: ["transhuman_physiology"],
    });
    const afterWin = res.state.pendingRollWindow;
    expect(afterWin?.kind).toBe("shoot_defence");
    if (afterWin && afterWin.kind === "shoot_defence") {
      expect(afterWin.defencePool.dice[normalIdx]).toMatchObject({ state: "critical", converted: true });
      const result = defenceResultFromPool(
        findOperative(res.state, "b1")!,
        afterWin.defencePool,
        res.state,
      );
      expect(result.criticals).toBe(
        win.defencePool.coverCriticals +
          win.defencePool.dice.filter((d) => d.state === "critical").length +
          1,
      );
    }
    // 同一窗口内再次使用被拒且哈希不变
    const again = commit(res.state, firefightPloy("beta", "transhuman_physiology", PARAMS), ctx);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.hash).toBe(stateHash(res.state));

    // 被转换的骰子不能再被 Command Re-roll 重掷（候选不出现 + 提交拒绝）
    const hasCrCandidate = legalActionsFor(res.state, PARAMS).some(
      (a) =>
        a.kind === "command_re_roll" &&
        a.spec?.kind === "command_re_roll" &&
        a.spec.dieIndex === normalIdx,
    );
    expect(hasCrCandidate).toBe(false);
    const cr = commit(res.state, commandReRoll("beta", PARAMS, "defence", normalIdx), ctx);
    expect(cr.ok).toBe(false);
    if (!cr.ok) expect(cr.hash).toBe(stateHash(res.state));

    // pass 关闭窗口并完成结算
    const done = commit(res.state, passCommandReroll("beta"), ctx);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.state.pendingRollWindow).toBeUndefined();
    expect(findOperative(done.state, "b1")!.woundsCurrent).toBeLessThanOrEqual(30);
  });

  it("掩体自动保留的 normal 也可转为 critical（coverNormals −1 / coverCriticals +1）", () => {
    const { state } = findDefenceWindow(
      (pool) =>
        pool.coverNormals === 0 && pool.dice.some((d) => d.state === "normal" && !d.converted),
    );
    const crafted = structuredClone(state);
    const win = crafted.pendingRollWindow!;
    if (win.kind !== "shoot_defence") throw new Error("应为防御骰窗口");
    // 模拟掩体直接保留 1 枚 normal 且骰池全为 fail（使 ploy 只能吃 cover normal）
    win.defencePool.coverNormals = 1;
    win.defencePool.coverCriticals = 0;
    win.defencePool.dice.forEach((d) => {
      d.value = 1;
      d.state = "fail";
      d.rerolled = false;
      delete d.converted;
    });
    const res = commit(crafted, firefightPloy("beta", "transhuman_physiology", PARAMS), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const after = res.state.pendingRollWindow;
    expect(after?.kind).toBe("shoot_defence");
    if (after && after.kind === "shoot_defence") {
      expect(after.defencePool.coverNormals).toBe(0);
      expect(after.defencePool.coverCriticals).toBe(1);
    }
  });

  it("拒绝矩阵：非 AOD / 无 normal / 已用 / 无 CP / 非窗口 / 非窗口方均拒绝且哈希不变", () => {
    const { state: winState } = findDefenceWindow(
      (pool) => pool.dice.some((d) => d.state === "normal" && !d.converted),
    );
    const reject = (label: string, state: GameState, action = firefightPloy("beta", "transhuman_physiology", PARAMS), pattern?: RegExp) => {
      const hash = stateHash(state);
      const res = commit(state, action, ctx);
      expect(res.ok, label).toBe(false);
      if (!res.ok) {
        if (pattern) expect(res.detail, label).toMatch(pattern);
        expect(res.hash, label).toBe(hash);
      }
      expect(stateHash(state), label).toBe(hash);
    };

    // 非 AOD 目标（窗口由 CR 骰池打开）
    const nonAod = baseState({}, { b1: { keywords: [...LEG_KEYWORDS] } });
    const nonAodFirst = commit(nonAod, shoot("a1", "b1", PARAMS, "s"), ctx);
    expect(nonAodFirst.ok).toBe(true);
    if (nonAodFirst.ok) {
      let nonAodState = nonAodFirst.state;
      if (nonAodState.pendingRollWindow?.kind === "shoot_attack") {
        const p = commit(nonAodState, passCommandReroll("alpha", "s-pass"), ctx);
        expect(p.ok).toBe(true);
        if (p.ok) nonAodState = p.state;
      }
      expect(nonAodState.pendingRollWindow?.kind).toBe("shoot_defence");
      reject("非 AOD", nonAodState, undefined, /ANGEL OF DEATH/);
      const candidates = legalActionsFor(nonAodState, PARAMS).filter(
        (a) =>
          a.kind === "firefight_ploy" &&
          a.spec?.kind === "firefight_ploy" &&
          a.spec.ployId === "transhuman_physiology",
      );
      expect(candidates).toHaveLength(0);
    }

    // 无 normal success（骰池全 fail、无 cover）
    const noNormal = structuredClone(winState);
    if (noNormal.pendingRollWindow?.kind === "shoot_defence") {
      noNormal.pendingRollWindow.defencePool.dice.forEach((d) => {
        d.value = 1;
        d.state = "fail";
        d.rerolled = false;
        delete d.converted;
      });
      noNormal.pendingRollWindow.defencePool.coverNormals = 0;
      noNormal.pendingRollWindow.defencePool.coverCriticals = 0;
    }
    reject("无 normal", noNormal, undefined, /normal success/);

    // 本 TP 已用
    const already = structuredClone(winState);
    already.firefightPloysUsed = { alpha: [], beta: ["transhuman_physiology"] };
    reject("已用", already, undefined, /已经使用过/);

    // CP 不足
    const noCp = structuredClone(winState);
    noCp.cp = { alpha: 0, beta: 0 };
    reject("无 CP", noCp);

    // 非窗口（独立 firefight_ploy）
    const noWindow = baseState({ pendingRollWindow: undefined, gambitsUsed: { alpha: [], beta: [] } });
    reject("非窗口", noWindow, undefined, /防御骰响应窗口/);

    // 非当前窗口方
    reject("错误阵营", winState, firefightPloy("alpha", "transhuman_physiology", PARAMS), /等待 beta/);
  });

  it("快照/重放：窗口中途导出导入与逐步 replayGame 哈希一致；畸形 converted 字段被拒", () => {
    const { initial, state, steps } = findDefenceWindow(
      (pool) =>
        pool.coverNormals === 0 && pool.dice.some((d) => d.state === "normal" && !d.converted),
    );
    const res = commit(state, firefightPloy("beta", "transhuman_physiology", PARAMS), ctx);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const replay = createReplay(initial.rng.seed, initial.edition);
    for (const step of [...steps, res.step]) appendStep(replay, step);
    const raw = exportSnapshot(res.state, replay, PARAMS);
    const restored = importSnapshot(raw, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(res.state));

    const replayed = replayGame(initial, replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(res.state));

    const parsed = JSON.parse(raw) as {
      state: { pendingRollWindow?: { defencePool?: { dice?: { converted?: unknown }[] } } };
    };
    const diceList = parsed.state.pendingRollWindow?.defencePool?.dice;
    const withConverted = diceList?.find((d) => d.converted === true);
    if (withConverted) {
      withConverted.converted = "yes";
      expect(() => importSnapshot(JSON.stringify(parsed), PARAMS.edition, PARAMS)).toThrow();
    }
  });
});
