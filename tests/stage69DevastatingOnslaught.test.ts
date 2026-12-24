import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { chooseAiAction } from "../src/ai/driver";
import { observe } from "../src/ai/observation";
import { scoreAction } from "../src/ai/utility";
import { LEGIONARY_ABILITY_RULES, LEGIONARY_IMPLEMENTED_ABILITY_IDS } from "../src/data/legionaries";
import {
  counteract,
  endActivation,
  onGuardInterrupt,
  onslaughtCharge,
  reposition,
  setOrder,
  skipCounteract,
  skipDevastatingOnslaught,
  skipWrathOfVengeance,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { hashJson, stateHash } from "../src/engine/canonical";
import {
  DEVASTATING_ONSLAUGHT_RANGE_IN,
  activationGate,
  commit as commitRaw,
  findOperative,
  inControlRange,
  isDevastatingOnslaughtTarget,
  isVisible,
  legalActions,
  refreshObjectiveControl,
} from "../src/engine/engine";
import { d6At } from "../src/engine/rng";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import { planTeleport } from "../src/engine/teleport";
import type { ActionKind, GameState, Operative, Point } from "../src/engine/types";
import { baseGap } from "../src/geometry";
import { pendingTeam, previewMove } from "../src/ui/engineBridge";
import { PARAMS, TEST_BOLTGUN, TEST_CHAINSWORD, ctx, makeDeployedState, terrain } from "./fixtures";
import { commitSettled as commit } from "./rollWindowHelpers";

/**
 * Stage 69（§76）：Legionaries BUTCHER — DEVASTATING ONSLAUGHT 第二段。
 * 「At the end of each enemy operative's activation or counteraction, you can select an enemy
 *   operative within 2" of this operative. This operative can perform a free Charge action
 *   (you can change its order to Engage to do so), but it cannot move more than 2" and must end
 *   that move within control range of that selected operative.」
 */

const BUTCHER_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "BUTCHER"];
const AOD_KEYWORDS = ["ANGEL OF DEATH", "IMPERIUM", "ADEPTUS ASTARTES", "WARRIOR"];

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((o) => (patches[o.id] ? { ...o, ...patches[o.id]! } : o)),
  };
}

/**
 * 2″ 边界精确相等：a1(10.5,11) 与 BUTCHER b1(14.5,11) 圆心距 4，基座半径各 1 → 基座间距恰为 2。
 * alpha 的 a1 是当前激活中的干员（activationStarted true）。b1 带 BUTCHER 关键词。
 */
function scene(over: Partial<GameState> = {}, patches: Record<string, Partial<Operative>> = {}): GameState {
  const base = patchOps(makeDeployedState({ legionaryAbilities: true, ...over }), {
    a1: { position: { x: 10.5, y: 11 } },
    b1: { position: { x: 14.5, y: 11 }, keywords: BUTCHER_KEYWORDS },
  });
  return patchOps(base, patches);
}

function mustOk(state: GameState, action: Parameters<typeof commitRaw>[1]) {
  const r = commit(state, action, ctx);
  if (!r.ok) throw new Error("动作应合法：" + r.reason + " / " + r.detail);
  return r;
}

function windowed(over: Partial<GameState> = {}, patches: Record<string, Partial<Operative>> = {}): GameState {
  const r = mustOk(scene(over, patches), endActivation("a1"));
  if (r.state.pendingDevastatingOnslaught === undefined) throw new Error("期望打开 Devastating Onslaught 窗口");
  return r.state;
}

function kindsOf(actions: { kind: ActionKind }[]): string[] {
  return [...new Set(actions.map((a) => a.kind))].sort();
}

describe("Stage 69 DEVASTATING ONSLAUGHT 数据与开关", () => {
  it("数据：implemented true，两条 effects 与规则文本完整", () => {
    const rule = LEGIONARY_ABILITY_RULES.find((r) => r.id === "devastating_onslaught");
    expect(rule).toBeDefined();
    expect(rule!.name).toBe("Devastating Onslaught");
    expect(rule!.implemented).toBe(true);
    expect(rule!.effects).toEqual([
      "enemy_cannot_assist_while_fighting_or_retaliating",
      "free_onslaught_charge_after_enemy_activation_or_counteraction",
    ]);
    expect(LEGIONARY_IMPLEMENTED_ABILITY_IDS).toContain("devastating_onslaught");
    expect(rule!.text).toContain("within 2");
    expect(rule!.text).toContain("control range");
  });

  it("legionaryAbilities 缺省/false：结算不打开窗口直接交接；onslaught_charge 被拒且不写状态", () => {
    const { legionaryAbilities: _omitted, ...rest } = scene();
    const legacy = rest as GameState;
    const off = { ...scene(), legionaryAbilities: false } as unknown as GameState;
    for (const state of [makeDeployedState(), legacy, off]) {
      const hashBefore = stateHash(state);
      const r = mustOk(state, endActivation("a1"));
      expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
      expect(r.state.activeTeam).toBe("beta");
      expect(findOperative(r.state, "a1")!.activationState).toBe("expended");
      expect(stateHash(state)).toBe(hashBefore);
      const afterHash = stateHash(r.state);
      const charge = commit(r.state, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS), ctx);
      expect(charge.ok).toBe(false);
      if (!charge.ok) {
        expect(charge.reason).toBe("illegal");
        expect(charge.detail).toContain("当前没有 Devastating Onslaught 响应窗口");
        expect(charge.hash).toBe(afterHash);
      }
      // 规则错误本身仍区分「未启用」：apply 的直接拒绝理由
      const applied = onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS).apply(r.state, ctx);
      expect("aborted" in applied ? applied.reason : "").toBe("DEVASTATING ONSLAUGHT 未启用");
      const skip = commit(r.state, skipDevastatingOnslaught("beta"), ctx);
      expect(skip.ok).toBe(false);
    }
  });

  it("legionaryAbilities 开启但回应方没有 BUTCHER 干员：不打开窗口", () => {
    const noButcher = scene({}, { b1: { keywords: ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"] } });
    const r = mustOk(noButcher, endActivation("a1"));
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("beta");
  });

  it("目标资格：敌方、已部署、存活、非自身；2″ 边界与超界", () => {
    const s = scene();
    const b1 = findOperative(s, "b1")!;
    const a1 = findOperative(s, "a1")!;
    expect(baseGap(b1, a1)).toBeCloseTo(2, 9);
    expect(DEVASTATING_ONSLAUGHT_RANGE_IN).toBe(2);
    expect(isDevastatingOnslaughtTarget(b1, a1)).toBe(true);
    expect(isDevastatingOnslaughtTarget(b1, b1)).toBe(false);
    expect(isDevastatingOnslaughtTarget(b1, findOperative(s, "b2")!)).toBe(false);
    expect(isDevastatingOnslaughtTarget(b1, undefined)).toBe(false);

    const close = patchOps(s, { a2: { position: { x: 12.5, y: 11 } } });
    const cb1 = findOperative(close, "b1")!;
    const cb2 = findOperative(close, "a2")!;
    expect(isDevastatingOnslaughtTarget(cb1, cb2)).toBe(true);
    expect(isDevastatingOnslaughtTarget(cb1, { ...cb2, deployed: false })).toBe(false);
    expect(isDevastatingOnslaughtTarget(cb1, { ...cb2, woundsCurrent: 0 })).toBe(false);

    // 恰好 2″ 的边界状态可以打开窗口
    expect(windowed().pendingDevastatingOnslaught!.team).toBe("beta");
    // 超过 2″：2.01 不合法
    const beyond = scene({}, { b1: { position: { x: 14.51, y: 11 } } });
    const b1b = findOperative(beyond, "b1")!;
    expect(baseGap(b1b, findOperative(beyond, "a1")!)).toBeCloseTo(2.01, 9);
    expect(isDevastatingOnslaughtTarget(b1b, findOperative(beyond, "a1")!)).toBe(false);
    const r = mustOk(beyond, endActivation("a1"));
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("beta");
  });

  it("不要求可见：Blocking 地形完全挡住 a1↔b1 仍可选目标并打开窗口", () => {
    const s = scene();
    expect(isVisible(s, findOperative(s, "a1")!, findOperative(s, "b1")!)).toBe(true);
    const wall = terrain("wall", "blocking", [
      { x: 12, y: 5 },
      { x: 13, y: 5 },
      { x: 13, y: 17 },
      { x: 12, y: 17 },
    ]);
    const hidden = scene({ terrain: [wall] });
    expect(isVisible(hidden, findOperative(hidden, "a1")!, findOperative(hidden, "b1")!)).toBe(false);
    expect(isDevastatingOnslaughtTarget(findOperative(hidden, "b1")!, findOperative(hidden, "a1")!)).toBe(true);
    const r = mustOk(hidden, endActivation("a1"));
    expect(r.state.pendingDevastatingOnslaught).toEqual({ team: "beta", operativeId: "b1", lastActorTeam: "alpha" });
  });
});

describe("Stage 69 回放、快照与独立 Charge 集成回归", () => {
  it("ActionSpec：合法 spec 往返并提交得同一状态；非法字段/数值在重建前被拒", () => {
    const w = windowed();
    const charge = onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS, "spec-onslaught");
    const checked = checkActionSpec(charge.spec);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.spec).toEqual(charge.spec);
    const rebuilt = actionFromSpec(charge.spec, PARAMS);
    expect(rebuilt.kind).toBe("onslaught_charge");
    expect(rebuilt.cost).toEqual({ ap: 0 });
    expect(stateHash(mustOk(w, rebuilt).state)).toBe(stateHash(mustOk(w, charge).state));

    const skip = skipDevastatingOnslaught("beta", "spec-skip");
    expect(checkActionSpec(skip.spec)).toEqual({ ok: true, spec: skip.spec });
    expect(actionFromSpec(skip.spec, PARAMS).kind).toBe("skip_devastating_onslaught");

    const badTeleport = checkActionSpec({ ...(charge.spec as object), teleport: false });
    expect(badTeleport.ok).toBe(false);
    if (!badTeleport.ok) expect(badTeleport.error).toContain("action.teleport 只能缺省或为 true");
    const extra = checkActionSpec({ ...(charge.spec as object), extra: true });
    expect(extra.ok).toBe(false);
    if (!extra.ok) expect(extra.error).toContain("未知字段 extra");
    const badTarget = checkActionSpec({ ...(charge.spec as object), targetId: "" });
    expect(badTarget.ok).toBe(false);
    if (!badTarget.ok) expect(badTarget.error).toContain("action.targetId");
    const badSkip = checkActionSpec({ ...(skip.spec as object), targetId: "a1" });
    expect(badSkip.ok).toBe(false);
    if (!badSkip.ok) expect(badSkip.error).toContain("只允许带 { id, kind, actorId }");
    expect(() => actionFromSpec({ ...(charge.spec as object), teleport: false }, PARAMS)).toThrow("动作参数非法");
  });

  it("回放：end_activation→免费 Charge 逐步重跑；窗口中间态和结算态快照往返一致", () => {
    const initial = scene();
    const opened = mustOk(initial, endActivation("a1"));
    expect(opened.state.pendingDevastatingOnslaught?.operativeId).toBe("b1");
    const landed = mustOk(opened.state, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS));
    expect(landed.state.pendingDevastatingOnslaught).toBeUndefined();

    const pendingLog = appendStep(createReplay(initial.rng.seed, initial.edition), opened.step);
    const log = appendStep(appendStep(createReplay(initial.rng.seed, initial.edition), opened.step), landed.step);
    const replayed = replayGame(initial, log, PARAMS);
    expect(replayed.steps).toHaveLength(2);
    expect(replayed.hashes).toEqual([stateHash(opened.state), stateHash(landed.state)]);
    expect(stateHash(replayed.state)).toBe(stateHash(landed.state));

    const pendingRaw = exportSnapshot(opened.state, pendingLog, PARAMS);
    const pendingRestored = importSnapshot(pendingRaw, initial.edition, PARAMS);
    expect(pendingRestored.stateHash).toBe(stateHash(opened.state));
    expect(stateHash(pendingRestored.state)).toBe(stateHash(opened.state));
    expect(pendingRestored.state.pendingDevastatingOnslaught).toEqual(opened.state.pendingDevastatingOnslaught);
    expect(pendingRestored.replay.steps.map((s) => s.seq)).toEqual([0]);

    const raw = exportSnapshot(landed.state, log, PARAMS);
    const restored = importSnapshot(raw, initial.edition, PARAMS);
    expect(restored.stateHash).toBe(stateHash(landed.state));
    expect(stateHash(restored.state)).toBe(stateHash(landed.state));
    expect(restored.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(restored.replay.steps.map((s) => s.seq)).toEqual([0, 1]);
    expect(stateHash(replayGame(initial, restored.replay, PARAMS).state)).toBe(stateHash(landed.state));
  });

  it("快照：损坏 pendingDevastatingOnslaught 的阵营、干员、BUTCHER 或开关均被拒绝", () => {
    const initial = scene();
    const opened = mustOk(initial, endActivation("a1"));
    const raw = exportSnapshot(opened.state, appendStep(createReplay(initial.rng.seed, initial.edition), opened.step), PARAMS);
    const corrupt = (mutate: (doc: any) => void, message: string) => {
      const doc = JSON.parse(raw);
      mutate(doc);
      // 先重新计算声明的状态指纹，确保测试到达结构校验分支而非哈希防篡改分支。
      doc.stateHash = hashJson(doc.state);
      expect(() => importSnapshot(JSON.stringify(doc), initial.edition, PARAMS)).toThrow(message);
    };
    const path = "快照字段 state.pendingDevastatingOnslaught";
    corrupt((doc) => { doc.state.pendingDevastatingOnslaught.team = doc.state.pendingDevastatingOnslaught.lastActorTeam; }, `${path}.team 不能与 lastActorTeam 相同`);
    corrupt((doc) => { doc.state.pendingDevastatingOnslaught.operativeId = "missing"; }, `${path}.operativeId 引用了不存在的干员 missing`);
    corrupt((doc) => { doc.state.operatives.find((o: any) => o.id === "b1").keywords = []; }, `${path} 的干员必须是 BUTCHER`);
    corrupt((doc) => { doc.state.legionaryAbilities = false; }, `${path} 存在时必须启用 state.legionaryAbilities`);
  });

  it("同队多个 BUTCHER：跳过 2″ 内无目标的首位，由首个有目标的干员响应并结算", () => {
    // b1 距所有敌人 >2″；b2 距 a1 基座间距 1.1″：可响应（≤2″）但不在 a1 的 1″ control range 内。
    const base = scene({}, { b1: { position: { x: 20, y: 20 } }, b2: { position: { x: 13.6, y: 11 }, keywords: BUTCHER_KEYWORDS } });
    const opened = mustOk(base, endActivation("a1"));
    expect(opened.state.pendingDevastatingOnslaught).toEqual({ team: "beta", operativeId: "b2", lastActorTeam: "alpha" });
    const landed = mustOk(opened.state, onslaughtCharge("b2", "a1", { x: 12.5, y: 11 }, PARAMS));
    expect(findOperative(landed.state, "b2")!.position).toEqual({ x: 12.5, y: 11 });
    expect(findOperative(landed.state, "b1")!.position).toEqual({ x: 20, y: 20 });
    expect(landed.state.pendingDevastatingOnslaught).toBeUndefined();

    // 都有目标时仍由 ORIGINAL 顺序中的第一个响应。
    const both = windowed();
    expect(both.pendingDevastatingOnslaught).toEqual({ team: "beta", operativeId: "b1", lastActorTeam: "alpha" });
  });

  it("免费 Charge 不继承 Heavy、减费 Breach 或本次激活的移动/旧动作限制，也不清除这些历史字段", () => {
    const heavyWeapon = { ...TEST_BOLTGUN, id: "heavy-test", name: "Heavy Test", rules: [{ type: "heavy" as const }] };
    const priorActions = new Set<ActionKind>(["reposition", "dash", "fall_back", "charge"]);
    const w = windowed({}, {
      b1: { order: "conceal", onGuard: true, breachAtReducedCost: true, weapons: [heavyWeapon], weaponsUsed: ["heavy-test"], actionsUsed: priorActions },
    });
    const r = mustOk(w, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS));
    const b1 = findOperative(r.state, "b1")!;
    expect(b1.position).toEqual({ x: 12.5, y: 11 });
    expect(b1.order).toBe("engage");
    expect(b1.onGuard).toBe(false);
    expect(b1.breachAtReducedCost).toBe(true);
    expect(b1.weaponsUsed).toEqual(["heavy-test"]);
    expect([...b1.actionsUsed].sort()).toEqual([...priorActions].sort());
    expect(b1.aplSpent).toBe(0);
    expect(b1.activationState).toBe("ready");
  });

  it("Charge 成功后刷新 objective controller；skip 保留旧 controller", () => {
    const base = makeDeployedState();
    const zone = [{ x: 14, y: 10 }, { x: 17, y: 10 }, { x: 17, y: 12 }, { x: 14, y: 12 }];
    const over = { missionRules: {} as never, objectives: [{ ...base.objectives[0]!, zone }] };
    const w = windowed(over);
    // 窗口打开期间动作收尾暂缓；先用同一真实判定函数建立“开局由 beta 控制”的旧值。
    expect(w.objectives[0]!.controller).toBeNull();
    const before = structuredClone(w);
    expect(refreshObjectiveControl(before, PARAMS)).toBe(true);
    expect(before.objectives[0]!.controller).toBe("beta");
    const skipped = mustOk(before, skipDevastatingOnslaught("beta"));
    expect(skipped.state.objectives[0]!.controller).toBe("beta");
    const landed = mustOk(before, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS));
    expect(findOperative(landed.state, "b1")!.position).toEqual({ x: 12.5, y: 11 });
    expect(landed.state.objectives[0]!.controller).toBeNull();
  });

  it("AI：窗口内 charge 与 skip 均参与效用评分，选出的动作合法且确定；无合法落点仍选 skip 解围", () => {
    const w = windowed();
    const candidates = enumerateCandidates(w, PARAMS);
    const charges = candidates.filter((a) => a.kind === "onslaught_charge");
    const skips = candidates.filter((a) => a.kind === "skip_devastating_onslaught");
    expect(charges.length).toBeGreaterThan(0);
    expect(skips).toHaveLength(1);
    const obs = observe(w, "beta", candidates, PARAMS);
    for (const a of [...charges, ...skips]) {
      const score = scoreAction(obs, a);
      expect(Number.isFinite(score.total)).toBe(true);
      expect(score.apl).toBe(0);
    }
    const first = chooseAiAction(w, PARAMS);
    const second = chooseAiAction(w, PARAMS);
    expect(first.source).not.toBe("fallback");
    expect(["onslaught_charge", "skip_devastating_onslaught"]).toContain(first.action.kind);
    expect(first.totalScore).toBeGreaterThan(0);
    expect(second.action.id).toBe(first.action.id);
    expect(second.totalScore).toBe(first.totalScore);
    const played = mustOk(w, first.action);
    expect(played.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(stateHash(w)).toBe(stateHash(windowed()));

    // 起点在敌方 control range 内（无 MOBILE）：没有任何合法 Charge 落点，AI 仍交回合法 skip。
    const trapped = windowed({}, { b1: { position: { x: 13, y: 11 } } });
    expect(kindsOf(enumerateCandidates(trapped, PARAMS))).toEqual(["skip_devastating_onslaught"]);
    const pick = chooseAiAction(trapped, PARAMS);
    expect(pick.action.kind).toBe("skip_devastating_onslaught");
    const escaped = mustOk(trapped, pick.action);
    expect(escaped.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(escaped.state.activeTeam).toBe("beta");
  });
});

describe("Stage 69 DEVASTATING ONSLAUGHT 响应窗口", () => {
  it("激活中不触发，end_activation 真正结束后才打开窗口；回应方为对方且 lastActorTeam 正确", () => {
    const s = scene();
    expect(s.pendingDevastatingOnslaught).toBeUndefined();
    const moved = mustOk(s, reposition("a1", { x: 11, y: 11 }, PARAMS));
    expect(moved.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(moved.state.activeOperativeId).toBe("a1");
    expect(moved.state.activeTeam).toBe("alpha");
    expect(moved.state.counteracting).toBe(false);

    const r = mustOk(moved.state, endActivation("a1"));
    expect(r.state.pendingDevastatingOnslaught).toEqual({ team: "beta", operativeId: "b1", lastActorTeam: "alpha" });
    expect(r.state.activeTeam).toBe("beta");
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.counteracting).toBe(false);
    expect(findOperative(r.state, "a1")!.activationState).toBe("expended");
    expect(findOperative(r.state, "a1")!.activationStarted).toBe(false);
    expect(pendingTeam(r.state)).toBe("beta");
    const w = r.state.pendingDevastatingOnslaught!;
    expect(w.team).toBe("beta");
    expect(w.team).not.toBe("alpha");
    expect(w.lastActorTeam).toBe("alpha");
  });

  it("只有敌方激活结束才触发：beta 的 BUTCHER 结束自身激活、回应方 alpha 无 BUTCHER 时不触发", () => {
    const w = windowed();
    const skipped = mustOk(w, skipDevastatingOnslaught("beta"));
    expect(skipped.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(skipped.state.activeTeam).toBe("beta");
    const started = mustOk(skipped.state, setOrder("b1", "engage"));
    expect(started.state.activeOperativeId).toBe("b1");
    const ended = mustOk(started.state, endActivation("b1"));
    expect(ended.state.pendingDevastatingOnslaught).toBeUndefined();
    // alpha 还有 ready a2 → 轮到 alpha；不是 beta 自己响应
    expect(ended.state.activeTeam).toBe("alpha");
    expect(ended.state.activeOperativeId).toBeNull();
  });

  it("窗口内候选只含合法动作：skip 与落点合法的 onslaught_charge；其它动作被激活闸门拦下", () => {
    const w = windowed();
    const candidates = enumerateCandidates(w, PARAMS);
    const legal = legalActions(candidates, w, ctx);
    expect(legal.length).toBeGreaterThan(0);
    expect(kindsOf(legal)).toEqual(["onslaught_charge", "skip_devastating_onslaught"]);
    expect(kindsOf(candidates)).toEqual(["onslaught_charge", "skip_devastating_onslaught"]);
    for (const a of legal) {
      expect(activationGate(w, a, PARAMS)).toBeNull();
      expect(a.canExecute(w, ctx)).toBe(true);
    }
    const butcher = findOperative(w, "b1")!;
    const target = findOperative(w, "a1")!;
    const charges = legal.filter((a) => a.kind === "onslaught_charge");
    expect(charges.length).toBeGreaterThan(0);
    for (const a of charges) {
      if (a.kind !== "onslaught_charge") continue;
      expect(a.actorId).toBe("b1");
      const spec = a.spec as { targetId?: string; to?: Point };
      expect(spec.targetId).toBe("a1");
      const to = spec.to!;
      expect(Math.hypot(to.x - butcher.position.x, to.y - butcher.position.y)).toBeLessThanOrEqual(2 + 1e-9);
      expect(inControlRange(w, { ...butcher, position: to }, target, PARAMS.controlRangeIn)).toBe(true);
    }
    const skip = legal.find((a) => a.kind === "skip_devastating_onslaught")!;
    expect(skip.actorId).toBe("beta");
    expect(skip.cost).toEqual({ ap: 0 });
    for (const c of charges) expect(c.cost).toEqual({ ap: 0 });

    // 窗口占用期间其它动作一律不合法，且状态不变
    const forbidden = [endActivation("b1"), setOrder("b1", "engage"), reposition("b1", { x: 15, y: 11 }, PARAMS)];
    for (const a of forbidden) {
      const gate = activationGate(w, a, PARAMS);
      expect(gate).not.toBeNull();
      expect(gate).toContain("等待 beta 处理 Devastating Onslaught 响应窗口");
      const r = commit(w, a, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hash).toBe(stateHash(w));
    }

    // 响应方/行动者限定
    const wrongActor = commit(w, onslaughtCharge("a1", "b2", { x: 15, y: 11 }, PARAMS), ctx);
    expect(wrongActor.ok).toBe(false);
    if (!wrongActor.ok) expect(wrongActor.detail).toContain("只能由 b1（beta）");
    const wrongTeamSkip = commit(w, skipDevastatingOnslaught("alpha"), ctx);
    expect(wrongTeamSkip.ok).toBe(false);
    if (!wrongTeamSkip.ok) expect(wrongTeamSkip.detail).toContain("属于 beta");
    // 目标是窗口选定的合法目标才可执行：a2 不在 2″ 内
    const badTarget = onslaughtCharge("b1", "a2", { x: 12.5, y: 11 }, PARAMS);
    expect(activationGate(w, badTarget, PARAMS)).toBeNull();
    expect(badTarget.canExecute(w, ctx)).toBe(false);
  });
});

describe("Stage 69 DEVASTATING ONSLAUGHT 免费 Charge 结算", () => {
  it("成功：恰 2″ 以内落点；0AP 不写 AP 台账/actionsUsed/activationState；onGuard 清零；Conceal→Engage 持久", () => {
    const w = windowed({}, { b1: { order: "conceal", onGuard: true } });
    expect(findOperative(w, "b1")!.order).toBe("conceal");
    expect(findOperative(w, "b1")!.onGuard).toBe(true);
    const r = mustOk(w, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS));
    const b1 = findOperative(r.state, "b1")!;
    expect(b1.position).toEqual({ x: 12.5, y: 11 });
    expect(b1.order).toBe("engage");
    expect(b1.onGuard).toBe(false);
    expect(b1.aplSpent).toBe(0);
    expect(b1.actionsUsed.size).toBe(0);
    expect(b1.activationState).toBe("ready");
    expect(b1.activationStarted).toBe(false);
    expect(b1.counteractedThisTp).toBe(false);
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("beta");
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.cp).toEqual(w.cp);
    expect(r.state.cpLedger).toEqual(w.cpLedger);
    expect(r.state.vpLedger).toEqual(w.vpLedger);
    expect(r.step.cost).toEqual({ ap: 0 });
    expect(r.step.actionKind).toBe("onslaught_charge");

    // 落点仍在 a1 的 control range 中（0 间距）；用过 0AP 后 activationState 仍是 ready
    const moved = findOperative(r.state, "b1")!;
    const target = findOperative(r.state, "a1")!;
    expect(baseGap(moved, target)).toBeLessThanOrEqual(PARAMS.controlRangeIn);

    // Cover→Engage 写入状态并保持：后续重新选 order 之前仍为 engage
    const started = mustOk(r.state, setOrder("b1", "engage"));
    expect(findOperative(started.state, "b1")!.order).toBe("engage");
    expect(findOperative(started.state, "b1")!.activationStarted).toBe(true);
  });

  it("skip：仅交接，不动 order/position/moved；0AP；窗口关闭后 activeTeam 保持 beta", () => {
    const w = windowed({}, { b1: { order: "conceal", onGuard: true }, b2: { onGuard: true } });
    const before = findOperative(w, "b1")!;
    const r = mustOk(w, skipDevastatingOnslaught("beta"));
    const b1 = findOperative(r.state, "b1")!;
    expect(b1.position).toEqual(before.position);
    expect(b1.order).toBe("conceal");
    expect(b1.onGuard).toBe(true);
    expect(b1.aplSpent).toBe(0);
    expect(b1.actionsUsed.size).toBe(0);
    expect(b1.activationState).toBe("ready");
    expect(b1.activationStarted).toBe(false);
    expect(r.state.movedThisTp).toBeUndefined();
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("beta");
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.step.cost).toEqual({ ap: 0 });
    expect(r.step.actionKind).toBe("skip_devastating_onslaught");
    expect(findOperative(r.state, "b2")!.onGuard).toBe(true);
    // 放弃不刷新 objective control
    expect(r.state.objectives[0]!.controller).toBe(w.objectives[0]!.controller);
  });

  it("敌方 control range 内开始 Charge 被拒；有 MOBILE 战规的 BUTCHER 例外", () => {
    const inCr = scene({}, { b1: { position: { x: 12.5, y: 11 } } });
    const w = mustOk(inCr, endActivation("a1")).state;
    expect(w.pendingDevastatingOnslaught).toBeDefined();
    const blocked = onslaughtCharge("b1", "a1", { x: 12.5, y: 12.2 }, PARAMS);
    expect(activationGate(w, blocked, PARAMS)).toBeNull();
    expect(blocked.canExecute(w, ctx)).toBe(false);
    const blockedR = commit(w, blocked, ctx);
    expect(blockedR.ok).toBe(false);
    const blockedApply = blocked.apply(w, ctx);
    expect("aborted" in blockedApply ? blockedApply.reason : "").toContain("不能在敌方 control range 内开始 Charge");

    const mobileW = mustOk(
      scene({}, { b1: { position: { x: 12.5, y: 11 }, chapterTactics: ["mobile"] } }),
      endActivation("a1"),
    ).state;
    const allowed = onslaughtCharge("b1", "a1", { x: 12.5, y: 12.2 }, PARAMS);
    expect(allowed.canExecute(mobileW, ctx)).toBe(true);
    const r = mustOk(mobileW, allowed);
    expect(findOperative(r.state, "b1")!.position).toEqual({ x: 12.5, y: 12.2 });
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
  });

  it("QUICKSILVER SPEED：成功 Charge 记入 movedThisTp；未用 ploy / skip 不写", () => {
    const q = windowed({ gambitsUsed: { alpha: [], beta: ["quicksilver_speed"] } });
    const r = mustOk(q, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS));
    expect(r.state.movedThisTp?.beta).toContain("b1");
    expect(r.state.movedThisTp?.alpha ?? []).not.toContain("b1");
    expect(r.state.movedThisTp?.beta ?? []).not.toContain("b2");

    const plain = windowed();
    const r2 = mustOk(plain, onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS));
    expect(r2.state.movedThisTp).toBeUndefined();

    const qs = windowed({ gambitsUsed: { alpha: [], beta: ["quicksilver_speed"] } });
    const r3 = mustOk(qs, skipDevastatingOnslaught("beta"));
    expect(r3.state.movedThisTp).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 反制结束 / Wrath 交接 / on guard 打断后的响应窗口
// ---------------------------------------------------------------------------

function counterWindowForBeta(patches: Record<string, Partial<Operative>> = {}): GameState {
  return patchOps(
    scene(
      { activeTeam: "beta", activeOperativeId: null },
      {
        a1: { position: { x: 12, y: 2 }, order: "engage", activationState: "ready", activationStarted: false },
        a2: {
          position: { x: 12.5, y: 11 },
          keywords: BUTCHER_KEYWORDS,
          order: "engage",
          activationState: "ready",
          activationStarted: false,
        },
        b1: {
          position: { x: 17, y: 11 },
          order: "engage",
          activationState: "expended",
          activationStarted: false,
          counteractedThisTp: false,
          cannotCounteractThisTp: false,
        },
        b2: {
          position: { x: 26, y: 20 },
          order: "engage",
          activationState: "expended",
          activationStarted: false,
          counteractedThisTp: false,
        },
      },
    ),
    patches,
  );
}

function findSeed(pred: (seed: string) => boolean, base: string): string {
  for (let i = 0; i < 100_000; i++) {
    const seed = base + "-" + i;
    if (pred(seed)) return seed;
  }
  throw new Error("找不到满足条件的种子");
}

describe("Stage 69 DEVASTATING ONSLAUGHT 反制结束 / Wrath / on guard 交接", () => {
  it("普通 counteraction 做完一个动作后结束：alpha 的 BUTCHER 打开窗口，lastActorTeam=beta", () => {
    const base = counterWindowForBeta();
    expect(base.activeTeam).toBe("beta");
    expect(findOperative(base, "a2")!.activationState).toBe("ready");

    const started = mustOk(base, counteract("b1"));
    expect(started.state.counteracting).toBe(true);
    expect(started.state.activeOperativeId).toBe("b1");

    const acted = mustOk(started.state, reposition("b1", { x: 16.5, y: 11 }, PARAMS));
    const s = acted.state;
    expect(findOperative(s, "b1")!.position).toEqual({ x: 16.5, y: 11 });
    expect(findOperative(s, "b1")!.counteractedThisTp).toBe(true);
    expect(s.counteracting).toBe(false);
    expect(s.activeOperativeId).toBeNull();
    expect(s.pendingDevastatingOnslaught).toEqual({ team: "alpha", operativeId: "a2", lastActorTeam: "beta" });
    expect(s.activeTeam).toBe("alpha");
    expect(pendingTeam(s)).toBe("alpha");
    expect(findOperative(s, "a1")!.activationState).toBe("ready");
    expect(s.cp).toEqual(base.cp);

    // 窗口属于 a2：可以 skip；skip 后 alpha 还有 ready a1 → 保持 alpha
    const skipped = mustOk(s, skipDevastatingOnslaught("alpha"));
    expect(skipped.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(skipped.state.activeTeam).toBe("alpha");
    expect(skipped.state.activeOperativeId).toBeNull();
  });

  it("Wrath of Vengeance：普通反制结束先开 Wrath，skipWrath 真正结束后才轮到 alpha BUTCHER 窗口", () => {
    const base = counterWindowForBeta({ b1: { keywords: AOD_KEYWORDS } });
    expect(findOperative(base, "b1")!.keywords).toContain("ANGEL OF DEATH");
    expect(findOperative(base, "b1")!.keywords).not.toContain("BUTCHER");
    let s = mustOk(base, counteract("b1")).state;
    s = mustOk(s, reposition("b1", { x: 16.5, y: 11 }, PARAMS)).state;
    expect(s.pendingWrathOfVengeance).toEqual({ team: "beta", operativeId: "b1", firstActionKind: "reposition" });
    expect(s.pendingDevastatingOnslaught).toBeUndefined();
    // Wrath 窗口是反制进行中的追加动作：反制尚未结束
    expect(s.counteracting).toBe(true);
    expect(s.activeTeam).toBe("beta");

    s = mustOk(s, skipWrathOfVengeance("beta")).state;
    expect(findOperative(s, "b1")!.counteractedThisTp).toBe(true);
    expect(s.pendingWrathOfVengeance).toBeUndefined();
    expect(s.pendingDevastatingOnslaught).toEqual({ team: "alpha", operativeId: "a2", lastActorTeam: "beta" });
    expect(s.activeTeam).toBe("alpha");
    expect(s.activeOperativeId).toBeNull();
    expect(s.counteracting).toBe(false);
  });

  it("skipCounteract：不触发 Devastating Onslaught，直接按正常规则交接", () => {
    const base = counterWindowForBeta();
    const r = mustOk(base, skipCounteract("beta"));
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("alpha");
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.counteracting).toBe(false);
    expect(findOperative(r.state, "b1")!.counteractedThisTp).toBe(false);
    expect(findOperative(r.state, "b1")!.activationState).toBe("expended");
    expect(stateHash(base)).not.toBe(r.hash);
  });

  it("on guard interrupt 击杀当前激活干员 → 敌方激活结束 → beta BUTCHER 窗口；窗口内 0AP 免费 Charge 仍可用", () => {
    const guardBase = patchOps(makeDeployedState({ legionaryAbilities: true }), {
      a1: { position: { x: 4, y: 2 }, woundsCurrent: 1 },
      a2: { position: { x: 23.5, y: 20 }, activationState: "ready", order: "engage" },
      b1: { onGuard: true, activationState: "expended", order: "engage", keywords: BUTCHER_KEYWORDS },
      b2: { activationState: "expended", counteractedThisTp: true },
    });
    const opened = mustOk(guardBase, reposition("a1", { x: 5, y: 2 }, PARAMS));
    expect(opened.state.guardWindow).toBe("beta");
    expect(opened.state.pendingDevastatingOnslaught).toBeUndefined();

    const seed = findSeed(
      (seed) =>
        [0, 1, 2, 3].every((i) => d6At(seed, i) >= 3) &&
        [4, 5, 6].every((i) => d6At(seed, i) === 1),
      "stage69-kill-active",
    );
    const s = { ...opened.state, rng: { seed, drawn: 0 } };
    const killed = mustOk(s, onGuardInterrupt("b1", { kind: "shoot", targetId: "a1" }, PARAMS));
    expect(killed.state.casualties).toEqual(["a1"]);
    expect(findOperative(killed.state, "a1")).toBeUndefined();
    expect(killed.state.guardWindow).toBeNull();
    expect(killed.state.guardInterruptUsed).toBe(false);
    expect(killed.state.activeOperativeId).toBeNull();
    expect(killed.state.activeTeam).toBe("beta");
    expect(killed.state.counteracting).toBe(false);
    expect(killed.state.pendingDevastatingOnslaught).toEqual({ team: "beta", operativeId: "b1", lastActorTeam: "alpha" });

    const w = killed.state;
    const cands = legalActions(enumerateCandidates(w, PARAMS), w, ctx);
    expect(kindsOf(cands)).toEqual(["onslaught_charge", "skip_devastating_onslaught"]);
    const r = mustOk(w, onslaughtCharge("b1", "a2", { x: 21.5, y: 20 }, PARAMS));
    expect(findOperative(r.state, "b1")!.position).toEqual({ x: 21.5, y: 20 });
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("alpha"); // a2 仍 ready
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.step.cost).toEqual({ ap: 0 });
    expect(findOperative(r.state, "b1")!.activationState).toBe("expended");
    expect(findOperative(r.state, "b1")!.aplSpent).toBe(0);
  });
});

describe("Stage 69 DEVASTATING ONSLAUGHT 落点、control range 与 teleport pad 限制", () => {
  it("落点：出界或与干员基座重叠被拒且不写状态；贴棋盘边相切的落点合法", () => {
    // b1(1,1) 与 a1(4.4,1.5)：圆心距 3.436″ → 基座间距 1.436 ≤ 2 可选中，且 b1 不在 a1 的 control range（间距 > 1）。
    const edge = scene({}, { a1: { position: { x: 4.4, y: 1.5 } }, b1: { position: { x: 1, y: 1 } } });
    const w = mustOk(edge, endActivation("a1")).state;
    expect(w.pendingDevastatingOnslaught).toBeDefined();
    // 出界 (1,0.5)：距 b1 0.5″ 但基座超出棋盘；重叠 (2.8,1.2)：与 a1 圆心距 1.63 < 2 且距 b1 1.81 ≤ 2。
    for (const to of [{ x: 1, y: 0.5 }, { x: 2.8, y: 1.2 }]) {
      const a = onslaughtCharge("b1", "a1", to, PARAMS);
      expect(activationGate(w, a, PARAMS)).toBeNull();
      expect(a.canExecute(w, ctx)).toBe(false);
      const applied = a.apply(w, ctx);
      expect("aborted" in applied ? applied.reason : "").toBe("落点不可放置");
      const r = commit(w, a, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hash).toBe(stateHash(w));
    }
    // (1.5,1)：基座底边与棋盘边线相切（y=1 允许）；距 b1 0.5″、距 a1 2.943″ → 基座间距 0.943 ≤ 1。
    const good = onslaughtCharge("b1", "a1", { x: 1.5, y: 1 }, PARAMS);
    expect(activationGate(w, good, PARAMS)).toBeNull();
    expect(good.canExecute(w, ctx)).toBe(true);
    const r = mustOk(w, good);
    expect(findOperative(r.state, "b1")!.position).toEqual({ x: 1.5, y: 1 });
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
  });

  it("地形遮挡：2″ 内目标不可见时落点不构成 control range，Charge 被拒", () => {
    const wall = terrain("wall-cr", "blocking", [
      { x: 12, y: 5 },
      { x: 13, y: 5 },
      { x: 13, y: 17 },
      { x: 12, y: 17 },
    ]);
    const w = mustOk(scene({ terrain: [wall] }), endActivation("a1")).state;
    expect(w.pendingDevastatingOnslaught).toBeDefined();
    // 落点设在墙的右侧 (13.5,11)：距 b1 1″；其基座圆周整体在墙后，双向可见性都为 0。
    const landing = { x: 13.5, y: 11 };
    const b1 = findOperative(w, "b1")!;
    expect(isVisible(w, { ...b1, position: landing }, findOperative(w, "a1")!)).toBe(false);
    const a = onslaughtCharge("b1", "a1", landing, PARAMS);
    expect(a.canExecute(w, ctx)).toBe(false);
    const applied = a.apply(w, ctx);
    expect("aborted" in applied ? applied.reason : "").toContain("必须停在所选目标 a1 的 control range 内");
    expect(commit(w, a, ctx).ok).toBe(false);
  });

  it("落点位于被占用的 teleport pad：拒绝；占用者离开该 pad 后同一落点合法", () => {
    // pad 圆心 (12.5,12.2) 半径 1.3：落点 (12.5,11) 在 pad 内（距圆心 1.2），
    // b1 与 a1 距圆心 2.332″ > r+1=2.3 → 均不 base-touch pad，不形成 pad control range link。
    const pad = { id: "padA", position: { x: 12.5, y: 12.2 }, radiusIn: 1.3 };
    // a2(11.59,13.11) 在 pad 上（距圆心 1.287 ≤ 1.3），不与落点重叠（2.298 > 2），也不在 b1 control range 内（3.594 > 3）。
    const blocked = mustOk(
      scene({ teleportPads: [pad] }, { a2: { position: { x: 11.59, y: 13.11 } } }),
      endActivation("a1"),
    ).state;
    expect(blocked.pendingDevastatingOnslaught).toBeDefined();
    const a = onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS);
    expect(a.canExecute(blocked, ctx)).toBe(false);
    const applied = a.apply(blocked, ctx);
    expect("aborted" in applied ? applied.reason : "").toBe("落点所在的 teleport pad 已被占用");
    const rejected = commit(blocked, a, ctx);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.hash).toBe(stateHash(blocked));

    const freed = mustOk(
      scene({ teleportPads: [pad] }, { a2: { position: { x: 11.5, y: 17 } } }),
      endActivation("a1"),
    ).state;
    expect(onslaughtCharge("b1", "a1", { x: 12.5, y: 11 }, PARAMS).canExecute(freed, ctx)).toBe(true);
  });
});

describe("Stage 69 DEVASTATING ONSLAUGHT 传送（两个 teleport pad）", () => {
  const PAD_A = { id: "padA", position: { x: 10, y: 11 }, radiusIn: 1.5 };
  const PAD_B = { id: "padB", position: { x: 16, y: 11 }, radiusIn: 1.5 };

  function teleportScene(
    pads: { id: string; position: Point; radiusIn: number }[],
    patches: Record<string, Partial<Operative>> = {},
  ): GameState {
    return patchOps(
      scene({ tp: 2, teleportPads: pads }, { a1: { position: { x: 14, y: 11 } }, b1: { position: { x: 10, y: 11 } } }),
      patches,
    );
  }

  it("两个 pad：按传送后站位判 CR；成功落另一 pad、写 teleportedThisActivation、0AP 并关闭窗口", () => {
    const w = mustOk(teleportScene([PAD_A, PAD_B]), endActivation("a1")).state;
    expect(w.pendingDevastatingOnslaught).toEqual({ team: "beta", operativeId: "b1", lastActorTeam: "alpha" });
    const tpCands = enumerateCandidates(w, PARAMS).filter(
      (a) => a.kind === "onslaught_charge" && (a.spec as { teleport?: boolean } | undefined)?.teleport === true,
    );
    expect(tpCands.length).toBeGreaterThanOrEqual(1);
    const at = onslaughtCharge("b1", "a1", PAD_A.position, PARAMS, "onslaught:teleport", { teleport: true });
    expect(activationGate(w, at, PARAMS)).toBeNull();
    expect(at.canExecute(w, ctx)).toBe(true);
    const r = mustOk(w, at);
    const b1After = findOperative(r.state, "b1")!;
    expect(b1After.position).toEqual(PAD_B.position);
    expect(b1After.teleportedThisActivation).toBe(true);
    expect(findOperative(r.state, "a1")!.position).toEqual({ x: 14, y: 11 });
    // 实际位移 6″ > 2″：teleport 分支不套用普通 2″ 移动上限。
    expect(Math.hypot(b1After.position.x - PAD_A.position.x, b1After.position.y - PAD_A.position.y)).toBe(6);
    expect(r.state.pendingDevastatingOnslaught).toBeUndefined();
    expect(r.state.activeTeam).toBe("beta");
    expect(r.state.activeOperativeId).toBeNull();
    expect(r.state.counteracting).toBe(false);
    expect(r.step.cost).toEqual({ ap: 0 });
    expect(b1After.activationState).toBe("ready");
  });

  it("teleport 拒绝：没有两个 pad / 不在 pad / 本次已传送 均不可执行", () => {
    const cases: { state: GameState; pattern: RegExp }[] = [
      { state: mustOk(scene({ tp: 2 }), endActivation("a1")).state, pattern: /无法执行传送/ },
      // b1 在 (17.6,11)：距 a1 3.6″（在其 control range 外、仍 ≤ 2″ 基座间距且不贴 pad），不在任何 pad 上。
      { state: mustOk(teleportScene([PAD_A, PAD_B], { b1: { position: { x: 17.6, y: 11 } } }), endActivation("a1")).state, pattern: /无法执行传送/ },
      { state: mustOk(teleportScene([PAD_A, PAD_B], { b1: { teleportedThisActivation: true } }), endActivation("a1")).state, pattern: /无法执行传送/ },
    ];
    for (const { state, pattern } of cases) {
      expect(state.pendingDevastatingOnslaught).toBeDefined();
      const a = onslaughtCharge("b1", "a1", PAD_A.position, PARAMS, "onslaught:teleport-fail", { teleport: true });
      expect(activationGate(state, a, PARAMS)).toBeNull();
      expect(a.canExecute(state, ctx)).toBe(false);
      const applied = a.apply(state, ctx);
      expect("aborted" in applied ? applied.reason : "").toMatch(pattern);
      const rejected = commit(state, a, ctx);
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.hash).toBe(stateHash(state));
    }
    // 已传送时策划层给出更具体原因（经 planTeleport）。
    expect(planTeleport(cases[0]!.state, "b1", PARAMS)).toEqual({ ok: false, reason: "传送需要恰好两个 teleport pad" });
    expect(planTeleport(cases[1]!.state, "b1", PARAMS)).toEqual({ ok: false, reason: "干员不在 teleport pad 上" });
    expect(planTeleport(cases[2]!.state, "b1", PARAMS)).toEqual({ ok: false, reason: "本次激活/反制已经传送过" });
  });

  it("传送成功但最终落点不在所选目标 control range → 拒绝且状态不变", () => {
    const far = mustOk(teleportScene([PAD_A, { id: "padB", position: { x: 24, y: 11 }, radiusIn: 1.5 }]), endActivation("a1")).state;
    expect(far.pendingDevastatingOnslaught).toBeDefined();
    const a = onslaughtCharge("b1", "a1", PAD_A.position, PARAMS, "onslaught:teleport-far", { teleport: true });
    expect(activationGate(far, a, PARAMS)).toBeNull();
    expect(a.canExecute(far, ctx)).toBe(false);
    const applied = a.apply(far, ctx);
    expect("aborted" in applied ? applied.reason : "").toBe("传送后必须停在所选目标 a1 的 control range 内");
    const r = commit(far, a, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.hash).toBe(stateHash(far));
  });
});

describe("Stage 69 DEVASTATING ONSLAUGHT previewMove 落点预览", () => {
  it("窗口内合法落点返回 legal+action；无窗口/缺目标/非法目标给出明确原因", () => {
    const w = windowed();
    const ok = previewMove(w, "b1", "onslaught_charge", { x: 12.5, y: 11 }, PARAMS, "a1");
    expect(ok.legal).toBe(true);
    expect(ok.reason).toBeNull();
    expect(ok.point).toEqual({ x: 12.5, y: 11 });
    expect(ok.action?.kind).toBe("onslaught_charge");
    expect(ok.action?.canExecute(w, ctx)).toBe(true);

    expect(previewMove(w, "b1", "onslaught_charge", { x: 12.5, y: 11 }, PARAMS, null).reason).toBe(
      "请先选择一个 2″ 内的敌方目标",
    );
    expect(previewMove(w, "b1", "onslaught_charge", { x: 12.5, y: 11 }, PARAMS, "a2").reason).toBe(
      "所选目标必须是 Devastating Onslaught 的 2″ 内已部署且存活的敌方干员",
    );
    expect(previewMove(scene(), "b1", "onslaught_charge", { x: 12.5, y: 11 }, PARAMS, "a1").reason).toBe(
      "当前没有 Devastating Onslaught 响应窗口",
    );
  });

  it("预览拒绝原因：出界/重叠/超 2″/终点不在目标 CR；起点在敌方 CR 非 MOBILE 拒绝、MOBILE 例外", () => {
    const w = windowed();
    const hash = stateHash(w);
    const reason = (state: GameState, to: Point, targetId = "a1") =>
      previewMove(state, "b1", "onslaught_charge", to, PARAMS, targetId);

    expect(reason(w, { x: 14.5, y: 0.5 }).reason).toBe("基座超出棋盘边界");
    expect(reason(w, { x: 11.5, y: 11 }).reason).toBe("与其他干员基座重叠");
    expect(reason(w, { x: 14.5, y: 13.5 }).reason).toBe("超过 Devastating Onslaught 的 2″ 上限");
    expect(reason(w, { x: 16, y: 11 }).reason).toBe("必须停在所选目标的 control range 内");
    expect(stateHash(w)).toBe(hash);

    const inCr = windowed({}, { b1: { position: { x: 13, y: 11 } } });
    const blocked = reason(inCr, { x: 13, y: 12.2 });
    expect(blocked.legal).toBe(false);
    expect(blocked.reason).toBe("不能从敌方 control range 内开始");
    const mobile = windowed({}, { b1: { position: { x: 13, y: 11 }, chapterTactics: ["mobile"] } });
    expect(reason(mobile, { x: 13, y: 12.2 }).legal).toBe(true);
  });
});
