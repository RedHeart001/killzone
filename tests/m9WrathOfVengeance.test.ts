import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { ANGEL_OF_DEATH_PLOYS } from "../src/data/ploys";
import {
  counteract,
  dash,
  fight,
  firefightPloy,
  passCommandReroll,
  reposition,
  skipWrathOfVengeance,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import { commit, findOperative } from "../src/engine/engine";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { ActionKind, GameState, Operative, ReplayLog } from "../src/engine/types";
import { legalActionsFor, pendingTeam, ployDisplayName } from "../src/ui/engineBridge";
import { actionCostText, describeAction } from "../src/ui/viewModel";
import { PARAMS, ctx, makeDeployedState } from "./fixtures";

/**
 * Stage 65（§71）：Angels of Death WRATH OF VENGEANCE（Firefight 1CP，[AOD] p.7）
 * 「Use this firefight ploy when a friendly ANGEL OF DEATH operative is counteracting.
 *  It can perform an additional 1AP action for free during that counteraction,
 *  but both actions must be different.」
 */

const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];
const LEG_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];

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

/** alpha 全员 expended、beta 仍有 ready：alpha 处于 counteract 窗口可反制。 */
function counterWindowState(
  over: Partial<GameState> = {},
  patches: Record<string, Partial<Operative>> = {},
): GameState {
  const base = makeDeployedState({ activeTeam: "alpha", activeOperativeId: null });
  const ops = readyOps(base).map((o) => {
    const patched = { ...o, ...(patches[o.id] ?? {}) };
    return o.team === "alpha"
      ? { ...patched, activationState: "expended" as const, order: "engage" as const }
      : patched;
  });
  return { ...base, operatives: ops, ...over };
}

function withA1(over: Partial<GameState> = {}, extra: Record<string, Partial<Operative>> = {}): GameState {
  return counterWindowState(over, {
    a1: { keywords: [...AOD_KEYWORDS], ...(extra.a1 ?? {}) },
    ...Object.fromEntries(Object.entries(extra).filter(([id]) => id !== "a1")),
  });
}

function mustOk(state: GameState, action: Parameters<typeof commit>[1]) {
  const res = commit(state, action, ctx);
  if (!res.ok) throw new Error(`动作应合法：${res.reason} / ${res.detail}`);
  return res;
}

/** 进入反制并完成第一个动作（Reposition 1.5″），停在 pendingWrathOfVengeance 窗口。 */
function pendingWindowState(): { initial: GameState; state: GameState; steps: ReplayLog["steps"] } {
  const initial = withA1();
  const c = mustOk(initial, counteract("a1"));
  let state = c.state;
  const r = mustOk(state, reposition("a1", { x: 5.5, y: 2 }, PARAMS));
  state = r.state;
  const pending = state.pendingWrathOfVengeance;
  expect(pending).toEqual({ team: "alpha", operativeId: "a1", firstActionKind: "reposition" });
  expect(state.counteracting).toBe(true);
  expect(findOperative(state, "a1")!.counteractedThisTp).toBe(false);
  return { initial, state, steps: [c.step, r.step] };
}

describe("Stage 65 WRATH OF VENGEANCE 数据与窗口（§71，[AOD] p.7）", () => {
  it("数据 implemented；独立使用被拒；反制首个动作后打开窗口；候选/成本/描述正确", () => {
    const ploy = ANGEL_OF_DEATH_PLOYS.find((p) => p.id === "wrath_of_vengeance")!;
    expect(ploy.implemented).toBe(true);
    expect(ploy.kind).toBe("firefight");
    expect(ploy.effects).toEqual(["counteract_extra_free_1ap_action_different_kind"]);
    expect(ployDisplayName("angels_of_death", "wrath_of_vengeance")).toBe("WRATH OF VENGEANCE");
    expect(ANGEL_OF_DEATH_PLOYS.every((p) => p.implemented)).toBe(true);

    // 独立使用（无窗口）被拒且哈希不变
    const init = withA1();
    const hash = stateHash(init);
    const standalone = commit(init, firefightPloy("alpha", "wrath_of_vengeance", PARAMS), ctx);
    expect(standalone.ok).toBe(false);
    if (!standalone.ok) {
      expect(standalone.detail).toMatch(/反制/);
      expect(standalone.hash).toBe(hash);
    }

    const { state } = pendingWindowState();
    expect(pendingTeam(state)).toBe("alpha");
    const legal = legalActionsFor(state, PARAMS);
    const kinds = [...new Set(legal.map((a) => a.kind))].sort();
    expect(kinds).toEqual(["firefight_ploy", "skip_wrath_of_vengeance"]);
    const ployAction = legal.find((a) => a.kind === "firefight_ploy")!;
    expect(actionCostText(ployAction, state, PARAMS)).toBe("1CP");
    expect(describeAction(ployAction, state, PARAMS)).toContain("WRATH OF VENGEANCE");
    const skip = legal.find((a) => a.kind === "skip_wrath_of_vengeance")!;
    expect(actionCostText(skip, state, PARAMS)).toBe("免费");
    expect(describeAction(skip, state, PARAMS)).toContain("放弃 Wrath of Vengeance");
    expect(checkActionSpec(skip.spec)).toEqual({ ok: true, spec: skip.spec });
    expect(actionFromSpec(skip.spec, PARAMS).kind).toBe("skip_wrath_of_vengeance");
  });

  it("使用 ploy：扣 1CP、写 firefight_ploy 台账与已用、授予额外动作；放弃 0CP 不写已用并结束反制", () => {
    const { state } = pendingWindowState();
    const useAction = firefightPloy("alpha", "wrath_of_vengeance", PARAMS);
    const used = mustOk(state, useAction);
    expect(used.state.cp).toEqual({ alpha: 1, beta: 2 });
    expect(used.state.cpLedger).toEqual([
      { tp: 1, team: "alpha", delta: -1, reason: "firefight_ploy" },
    ]);
    expect(used.state.firefightPloysUsed).toEqual({ alpha: ["wrath_of_vengeance"], beta: [] });
    expect(used.state.pendingWrathOfVengeance).toBeUndefined();
    expect(used.state.wrathExtraAction).toEqual({
      team: "alpha",
      operativeId: "a1",
      firstActionKind: "reposition",
    });
    expect(used.state.counteracting).toBe(true);
    expect(findOperative(used.state, "a1")!.counteractedThisTp).toBe(false);
    // 窗口动作本身不记入激活动作台账
    expect(findOperative(used.state, "a1")!.actionsUsed.size).toBe(0);

    // 窗口内再次使用被拒（窗口已关闭）
    const again = commit(used.state, firefightPloy("alpha", "wrath_of_vengeance", PARAMS), ctx);
    expect(again.ok).toBe(false);

    // 放弃路径
    const skip = mustOk(state, skipWrathOfVengeance("alpha"));
    expect(skip.state.cp).toEqual({ alpha: 2, beta: 2 });
    expect(skip.state.firefightPloysUsed).toBeUndefined();
    expect(skip.state.pendingWrathOfVengeance).toBeUndefined();
    expect(skip.state.counteracting).toBe(false);
    expect(skip.state.activeOperativeId).toBeNull();
    expect(skip.state.activeTeam).toBe("beta");
    expect(findOperative(skip.state, "a1")!.counteractedThisTp).toBe(true);
  });

  it("额外免费 1AP 动作：须与首个动作 kind 不同；完成后结束反制；不扣 AP/不记激活台账", () => {
    const { state } = pendingWindowState();
    const used = mustOk(state, firefightPloy("alpha", "wrath_of_vengeance", PARAMS)).state;

    // 与首个动作相同（reposition）被拒且哈希不变
    const hash = stateHash(used);
    const same = commit(used, reposition("a1", { x: 6, y: 2 }, PARAMS), ctx);
    expect(same.ok).toBe(false);
    if (!same.ok) {
      expect(same.detail).toMatch(/不能与第一个动作相同/);
      expect(same.hash).toBe(hash);
    }
    // 2AP 动作（Fall Back 等）仍不允许；guard 也不允许（由原有反制限制）
    expect(commit(used, firefightPloy("alpha", "wrath_of_vengeance", PARAMS), ctx).ok).toBe(false);

    // 不同 kind 的 1AP 动作（Dash）可执行
    const acted = mustOk(used, dash("a1", { x: 6.5, y: 2 }, PARAMS));
    const a1 = findOperative(acted.state, "a1")!;
    expect(a1.position).toEqual({ x: 6.5, y: 2 });
    expect(a1.aplSpent).toBe(0);
    expect(a1.actionsUsed.size).toBe(0);
    expect(a1.counteractedThisTp).toBe(true);
    expect(acted.state.wrathExtraAction).toBeUndefined();
    expect(acted.state.counteracting).toBe(false);
    expect(acted.state.activeOperativeId).toBeNull();
    expect(acted.state.activeTeam).toBe("beta");
  });

  it("条件不足不打开窗口：CP 不足 / 非 AOD / 本 TP 已用；窗口存在期间其他动作被拒", () => {
    // CP 不足（alpha CP = 0）：反制首动作后直接结束
    const noCp = withA1({ cp: { alpha: 0, beta: 2 } });
    let s = mustOk(noCp, counteract("a1")).state;
    s = mustOk(s, reposition("a1", { x: 5.5, y: 2 }, PARAMS)).state;
    expect(s.pendingWrathOfVengeance).toBeUndefined();
    expect(s.counteracting).toBe(false);
    expect(findOperative(s, "a1")!.counteractedThisTp).toBe(true);

    // 非 AOD（Legionary）：不打开
    const legState = counterWindowState({}, { a1: { keywords: [...LEG_KEYWORDS] } });
    let leg = mustOk(legState, counteract("a1")).state;
    leg = mustOk(leg, reposition("a1", { x: 5.5, y: 2 }, PARAMS)).state;
    expect(leg.pendingWrathOfVengeance).toBeUndefined();
    expect(leg.counteracting).toBe(false);

    // 本 TP 已用：不打开
    const usedState = withA1({ firefightPloysUsed: { alpha: ["wrath_of_vengeance"], beta: [] } });
    let w = mustOk(usedState, counteract("a1")).state;
    w = mustOk(w, reposition("a1", { x: 5.5, y: 2 }, PARAMS)).state;
    expect(w.pendingWrathOfVengeance).toBeUndefined();
    expect(w.counteracting).toBe(false);

    // 窗口存在时其他动作（包括普通反制动作）被拒且哈希不变
    const { state } = pendingWindowState();
    const hash = stateHash(state);
    for (const action of [dash("a1", { x: 5.6, y: 2 }, PARAMS), skipWrathOfVengeance("beta")]) {
      const r = commit(state, action, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hash).toBe(hash);
    }
    // 错误阵营使用 ploy 被拒
    const wrong = commit(state, firefightPloy("beta", "wrath_of_vengeance", PARAMS), ctx);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.hash).toBe(hash);

    // 窗口状态已用过该 ploy 时，窗口动作被拒（构造态）
    const already = structuredClone(state);
    already.firefightPloysUsed = { alpha: ["wrath_of_vengeance"], beta: [] };
    expect(commit(already, firefightPloy("alpha", "wrath_of_vengeance", PARAMS), ctx).ok).toBe(false);
  });

  it("与掷骰窗口衔接：反制 Fight 经 CR 窗口 pass 后打开 Wrath 窗口；AI 只确定性放弃", () => {
    const base = withA1(
      { cp: { alpha: 2, beta: 2 }, initiative: "alpha" },
      {
        a1: { woundsCurrent: 50, woundsMax: 50 },
        b1: { position: { x: 6, y: 2 }, woundsCurrent: 50, woundsMax: 50 },
      },
    );
    let state = mustOk(base, counteract("a1")).state;
    const first = mustOk(state, fight("a1", "b1", PARAMS, "wrath-fight"));
    expect(first.state.pendingRollWindow?.kind).toBe("fight_attack");
    state = first.state;
    // 双方依次 pass 关闭掷骰窗口；Fight 结算完成后应打开 Wrath 窗口
    let guard = 0;
    while (state.pendingRollWindow !== undefined) {
      const turn = state.pendingRollWindow.turn;
      state = mustOk(state, passCommandReroll(turn, `wrath-pass-${guard}`)).state;
      guard += 1;
    }
    expect(guard).toBeGreaterThanOrEqual(1);
    expect(state.pendingWrathOfVengeance?.operativeId).toBe("a1");
    expect(state.pendingWrathOfVengeance?.firstActionKind).toBe("fight");

    // AI 在窗口期只生成确定性放弃
    const cands = enumerateCandidates(state, PARAMS);
    expect(cands.map((a) => a.kind)).toEqual(["skip_wrath_of_vengeance"]);
  });
});

describe("Stage 65 快照与重放（§71）", () => {
  it("窗口中途快照往返与逐步重放一致；畸形窗口被拒；旧状态不含新键", () => {
    const { initial, state, steps } = pendingWindowState();
    const used = mustOk(state, firefightPloy("alpha", "wrath_of_vengeance", PARAMS));
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    for (const step of [...steps, used.step]) appendStep(replay, step);

    // 窗口中途（pendingWrath）快照
    const pendingSnap = exportSnapshot(state, createReplayWith(initial, steps), PARAMS);
    const restoredPending = importSnapshot(pendingSnap, PARAMS.edition, PARAMS);
    expect(stateHash(restoredPending.state)).toBe(stateHash(state));
    expect(restoredPending.state.pendingWrathOfVengeance).toEqual(state.pendingWrathOfVengeance);

    // 使用 ploy 后（wrathExtraAction）快照 + 重放
    const snap = exportSnapshot(used.state, replay, PARAMS);
    const restored = importSnapshot(snap, PARAMS.edition, PARAMS);
    expect(stateHash(restored.state)).toBe(stateHash(used.state));
    expect(restored.state.wrathExtraAction).toEqual(used.state.wrathExtraAction);
    const replayed = replayGame(initial, replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(used.state));

    // 畸形窗口被拒
    const parsed = JSON.parse(pendingSnap) as {
      state: {
        counteracting: boolean;
        pendingWrathOfVengeance: { operativeId: string; team: string; firstActionKind: string };
      };
    };
    const badOperative = structuredClone(parsed);
    badOperative.state.pendingWrathOfVengeance.operativeId = "missing";
    expect(() => importSnapshot(JSON.stringify(badOperative), PARAMS.edition, PARAMS)).toThrow();
    const badCounter = structuredClone(parsed);
    badCounter.state.counteracting = false;
    expect(() => importSnapshot(JSON.stringify(badCounter), PARAMS.edition, PARAMS)).toThrow();
    const badTeam = structuredClone(parsed);
    badTeam.state.pendingWrathOfVengeance.team = "beta";
    expect(() => importSnapshot(JSON.stringify(badTeam), PARAMS.edition, PARAMS)).toThrow();

    const fresh = makeDeployedState();
    expect("pendingWrathOfVengeance" in fresh).toBe(false);
    expect("wrathExtraAction" in fresh).toBe(false);
  });
});

function createReplayWith(initial: GameState, steps: ReplayLog["steps"]): ReplayLog {
  const replay = createReplay(initial.rng.seed, initial.edition);
  for (const step of steps) appendStep(replay, step);
  return replay;
}
