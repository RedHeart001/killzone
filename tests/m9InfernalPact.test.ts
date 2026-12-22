import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { assertObservationSafe, observe } from "../src/ai/observation";
import { scoreAction } from "../src/ai/utility";
import { LEGIONARY_DATASHEETS } from "../src/data/legionaries";
import { LEGIONARY_PLOYS } from "../src/data/ploys";
import {
  chooseInitiative,
  endActivation,
  firefightPloy,
  infernalPact,
  reposition,
  setOrder,
} from "../src/engine/actions";
import { actionFromSpec, checkActionSpec } from "../src/engine/actionSpec";
import { stateHash } from "../src/engine/canonical";
import {
  cloneState,
  commit,
  effectiveApl,
  endTurningPoint,
  enterTurningPoint,
  findOperative,
} from "../src/engine/engine";
import { markAttackWeapon, markMoveBonusIn, markOfChaos } from "../src/engine/marks";
import { KT3_PARAMS } from "../src/engine/params";
import { appendStep, createReplay, replayGame } from "../src/engine/replay";
import { exportSnapshot, importSnapshot, SnapshotError } from "../src/engine/snapshot";
import type {
  Action,
  ActionKind,
  GameState,
  Operative,
  ReplayLog,
} from "../src/engine/types";
import { actionSpecOf, legalActionsFor } from "../src/ui/engineBridge";
import { buildActionBar, describeAction } from "../src/ui/viewModel";
import {
  PARAMS,
  TEST_BOLTGUN,
  TEST_CHAINSWORD,
  ctx,
  makeDeployedState,
} from "./fixtures";

/**
 * Stage 57（§62）：Infernal Pact + Mutability and Change 的 WARRIOR Mark 锁
 * - Infernal Pact（[LG] p.3, p.11）：每队每场一次，友方 LEGIONARY WARRIOR 激活开始时
 *   （选定 order 后、第一个动作前）可把其 Marks of Chaos 关键词改为另一个 Mark；
 *   0AP/0CP，不是干员动作，不记 AP/动作台账。
 * - Mutability and Change（[LG] p.7, p.11）：用于 WARRIOR 时，该干员本 TP 内
 *   Marks of Chaos 关键词不能改变（Infernal Pact 附加规则）。
 * - 新可选字段只在有内容时写入；旧状态/旧回放/冻结回放哈希不变。
 */

const BASE_KEYWORDS = ["LEGIONARY", "CHAOS", "HERETIC ASTARTES"];
const WARRIOR_TZEENTCH = [...BASE_KEYWORDS, "WARRIOR", "TZEENTCH"];

const MARKS = ["KHORNE", "NURGLE", "SLAANESH", "TZEENTCH", "UNDIVIDED"];

function patchOps(state: GameState, patches: Record<string, Partial<Operative>>): GameState {
  return {
    ...state,
    operatives: state.operatives.map((op) => {
      const patch = patches[op.id];
      return patch ? { ...op, ...patch } : op;
    }),
  };
}

function commitOk(state: GameState, action: Action) {
  const result = commit(state, action, ctx);
  if (!result.ok) throw new Error(`动作应合法：${result.reason} / ${result.detail}`);
  return result;
}

function pactState(over: Partial<GameState> = {}, a1Patch: Partial<Operative> = {}): GameState {
  const base = makeDeployedState({ cp: { alpha: 2, beta: 2 }, ...over });
  return patchOps(base, {
    a1: { keywords: [...WARRIOR_TZEENTCH], ...a1Patch },
  });
}

function activeOpState(
  operatives: Record<string, Partial<Operative>>,
  activeOperativeId: string,
  activeTeam: string,
  over: Partial<GameState> = {},
): GameState {
  const base = makeDeployedState({
    cp: { alpha: 2, beta: 2 },
    activeOperativeId,
    activeTeam,
    ...over,
  });
  return patchOps(base, operatives);
}

function pactCandidates(actions: Action[]): Action[] {
  return actions.filter((a) => a.kind === "infernal_pact");
}

describe("Stage 57 Infernal Pact（§62，[LG] p.3, p.11）", () => {
  it("数据与规则入口：WARRIOR 数据卡登记 infernal_pact；Mutability 的 WARRIOR 锁已接入", () => {
    const warrior = LEGIONARY_DATASHEETS.warrior;
    expect(warrior.keywords).toContain("LEGIONARY");
    expect(warrior.keywords).toContain("WARRIOR");
    expect(warrior.abilities).toContain("infernal_pact");
    expect(warrior.abilities).not.toContain("infernal_pact_placeholder");

    const mutability = LEGIONARY_PLOYS.find((p) => p.id === "mutability_and_change")!;
    expect(mutability.implemented).toBe(true);
    expect(mutability.effects).toEqual([
      "tzeentch_apl_plus_1_no_repeat",
      "warrior_marks_of_chaos_lock_this_tp",
    ]);
    expect(mutability.effects).not.toContain("warrior_marks_of_chaos_lock_pending_s5");
  });

  it("激活开始窗口合法：替换全部旧 Mark、写每队每场记录，不扣 AP/CP、不记动作台账", () => {
    const state = pactState();
    const legal = legalActionsFor(state, PARAMS);
    const candidates = pactCandidates(legal);
    // 当前 TZEENTCH：其余 4 个 Mark 各一个候选（UI 候选；AI 枚举器保持不生成新动作）
    expect(candidates).toHaveLength(4);
    expect(
      candidates.map((a) => {
        const spec = actionSpecOf(a);
        return spec?.kind === "infernal_pact" ? spec.mark : null;
      }),
    ).toEqual(MARKS.filter((m) => m !== "TZEENTCH"));
    expect(candidates.every((a) => a.actorId === "a1")).toBe(true);
    expect(candidates.every((a) => a.cost.ap === 0 && (a.cost.cp ?? 0) === 0)).toBe(true);
    expect(enumerateCandidates(state, PARAMS).some((a) => a.kind === "infernal_pact")).toBe(false);

    const khorne = candidates.find((a) => {
      const spec = actionSpecOf(a);
      return spec?.kind === "infernal_pact" && spec.mark === "KHORNE";
    })!;
    expect(actionSpecOf(khorne)).toEqual({
      id: "rule:infernalPact:a1:KHORNE",
      kind: "infernal_pact",
      actorId: "a1",
      mark: "KHORNE",
    });
    expect(describeAction(khorne, state, PARAMS)).toContain("Infernal Pact");
    expect(describeAction(khorne, state, PARAMS)).toContain("KHORNE");

    const bar = buildActionBar(state, PARAMS, legal, null, null);
    const common = bar.sections.find((s) => s.id === "common")!;
    const option = common.options.find((o) => o.action.id === khorne.id)!;
    expect(option).toBeDefined();
    expect(option.label).toContain("KHORNE");
    expect(option.costText).toBe("免费");

    const played = commitOk(state, khorne);
    expect(played.state.cp).toEqual({ alpha: 2, beta: 2 });
    expect(played.state.cpLedger).toEqual([]);
    expect(played.state.infernalPactUsed).toEqual({ alpha: true, beta: false });
    const a1 = findOperative(played.state, "a1")!;
    expect(a1.keywords).toEqual([...BASE_KEYWORDS, "WARRIOR", "KHORNE"]);
    expect(a1.keywords).not.toContain("TZEENTCH");
    expect(a1.aplSpent).toBe(0);
    expect(a1.actionsUsed.size).toBe(0);
    expect(a1.weaponsUsed).toEqual([]);
    expect(a1.activationState).toBe("ready");
    expect(a1.activationStarted).toBe(true);
    expect(a1.order).toBe("engage");
    expect(markOfChaos(a1)).toBe("KHORNE");
    expect("marksLockedThisTp" in a1).toBe(false);

    expect(played.step.actionKind).toBe("infernal_pact");
    expect(played.step.cost).toEqual({ ap: 0 });
    expect(played.step.action).toEqual({
      id: "rule:infernalPact:a1:KHORNE",
      kind: "infernal_pact",
      actorId: "a1",
      mark: "KHORNE",
    });

    // 原状态不可变，且不凭空出现新可选键
    const oldA1 = findOperative(state, "a1")!;
    expect(oldA1.keywords).toEqual(WARRIOR_TZEENTCH);
    expect("infernalPactUsed" in state).toBe(false);
    expect("marksLockedThisTp" in oldA1).toBe(false);

    // 用后候选消失；再次提交被拒且哈希不变
    expect(pactCandidates(legalActionsFor(played.state, PARAMS))).toHaveLength(0);
    const again = commit(played.state, infernalPact("a1", "NURGLE"), ctx);
    expect(again).toMatchObject({ ok: false, reason: "illegal" });
    if (!again.ok) {
      expect(again.hash).toBe(stateHash(played.state));
      expect(again.detail).toContain("Infernal Pact");
    }
  });

  it("改 Mark 后对应被动立即生效（KHORNE 近战 Severe / SLAANESH Move +1）", () => {
    const state = pactState();
    const before = findOperative(state, "a1")!;
    const b1 = findOperative(state, "b1")!;
    expect(markAttackWeapon(before, TEST_BOLTGUN, b1).rules.some((r) => r.type === "severe")).toBe(
      true,
    );
    expect(
      markAttackWeapon(before, TEST_CHAINSWORD, b1).rules.some((r) => r.type === "severe"),
    ).toBe(false);

    const toKhorne = commitOk(state, infernalPact("a1", "KHORNE"));
    const khorne = findOperative(toKhorne.state, "a1")!;
    expect(markOfChaos(khorne)).toBe("KHORNE");
    expect(markAttackWeapon(khorne, TEST_CHAINSWORD, b1).rules.some((r) => r.type === "severe")).toBe(
      true,
    );
    expect(markAttackWeapon(khorne, TEST_BOLTGUN, b1).rules.some((r) => r.type === "severe")).toBe(
      false,
    );
    expect(markMoveBonusIn(khorne)).toBe(0);

    const toSlaanesh = commitOk(state, infernalPact("a1", "SLAANESH"));
    const slaanesh = findOperative(toSlaanesh.state, "a1")!;
    expect(markOfChaos(slaanesh)).toBe("SLAANESH");
    expect(markMoveBonusIn(slaanesh)).toBe(1);
  });

  it("替换全部旧 Mark 关键词：异常多 Mark 情况下只留新 Mark，且保留其他关键词顺序", () => {
    const state = pactState({}, { keywords: [...BASE_KEYWORDS, "WARRIOR", "TZEENTCH", "KHORNE"] });
    expect(markOfChaos(findOperative(state, "a1")!)).toBe("TZEENTCH");
    const played = commitOk(state, infernalPact("a1", "NURGLE"));
    expect(findOperative(played.state, "a1")!.keywords).toEqual([
      ...BASE_KEYWORDS,
      "WARRIOR",
      "NURGLE",
    ]);
    // 目标等于首个旧 Mark 时同样拒绝
    const sameFirst = commit(state, infernalPact("a1", "TZEENTCH"), ctx);
    expect(sameFirst).toMatchObject({ ok: false, reason: "illegal" });
  });

  it("每队每场一次：Alpha 用后 Alpha 其他 WARRIOR 也被拒，Beta 仍可用", () => {
    const alphaUsed = pactState({
      activeOperativeId: "a2",
      infernalPactUsed: { alpha: true, beta: false },
    });
    const withWarriorA2 = patchOps(alphaUsed, {
      a2: {
        keywords: [...WARRIOR_TZEENTCH],
        activationStarted: true,
        order: "engage",
      },
    });
    const alphaAgain = commit(withWarriorA2, infernalPact("a2", "KHORNE"), ctx);
    expect(alphaAgain).toMatchObject({ ok: false, reason: "illegal" });
    if (!alphaAgain.ok) {
      expect(alphaAgain.hash).toBe(stateHash(withWarriorA2));
      expect(alphaAgain.detail).toContain("已经使用过 Infernal Pact");
    }

    const betaActive = activeOpState(
      {
        b1: {
          keywords: [...WARRIOR_TZEENTCH],
          activationStarted: true,
          order: "engage",
        },
      },
      "b1",
      "beta",
      { infernalPactUsed: { alpha: true, beta: false } },
    );
    const betaPlayed = commitOk(betaActive, infernalPact("b1", "NURGLE"));
    expect(betaPlayed.state.infernalPactUsed).toEqual({ alpha: true, beta: true });
    expect(findOperative(betaPlayed.state, "b1")!.keywords).toEqual([
      ...BASE_KEYWORDS,
      "WARRIOR",
      "NURGLE",
    ]);
    expect(betaPlayed.state.cp).toEqual({ alpha: 2, beta: 2 });

    // 每场一次跨 TP 保留
    const nextTp = cloneState(betaPlayed.state);
    enterTurningPoint(nextTp, 2);
    expect(nextTp.infernalPactUsed).toEqual({ alpha: true, beta: true });
  });

  it("0CP 也能用（规则不是 ploy）；触发窗口外、非 WARRIOR/LEGIONARY、同 Mark、非法 Mark 均拒绝", () => {
    // 0CP 仍合法
    const noCp = pactState({ cp: { alpha: 0, beta: 0 } });
    expect(commitOk(noCp, infernalPact("a1", "KHORNE")).state.infernalPactUsed).toEqual({
      alpha: true,
      beta: false,
    });

    const action = infernalPact("a1", "KHORNE");
    const cases: GameState[] = [
      // 非 WARRIOR / 非 LEGIONARY
      pactState({}, { keywords: [...BASE_KEYWORDS, "TZEENTCH"] }),
      pactState({}, { keywords: ["CHAOS", "WARRIOR", "TZEENTCH"] }),
      // 不在激活 / 未选 order / 已 expended
      pactState({}, { activationStarted: false }),
      pactState({}, { order: null }),
      pactState({}, { activationState: "expended" }),
      // 第一个动作之前窗口
      pactState({}, { actionsUsed: new Set<ActionKind>(["reposition"]) }),
      pactState({}, { aplSpent: 1 }),
      pactState({}, { weaponsUsed: ["boltgun"] }),
      // 反制 / guard / 剩余移动 / 非 Firefight
      pactState({ counteracting: true }),
      pactState({ guardWindow: "beta" }),
      pactState({ pendingMove: { actorId: "a1", kind: "reposition", allowanceIn: 6, movedIn: 2 } }),
      pactState({ subPhase: "strategy", strategyStep: "gambits" }),
      // 当前激活的不是 action.actorId
      pactState({ activeOperativeId: "a2" }),
      // 每队一次
      pactState({ infernalPactUsed: { alpha: true, beta: false } }),
      // Mutability WARRIOR 锁
      pactState({}, { marksLockedThisTp: true }),
      // 未部署
      pactState({}, { deployed: false }),
    ];
    for (const state of cases) {
      const result = commit(state, action, ctx);
      expect(result).toMatchObject({ ok: false, reason: "illegal" });
      if (!result.ok) expect(result.hash).toBe(stateHash(state));
    }

    // 目标 Mark 与当前相同：拒绝且不写状态
    const same = pactState();
    const sameResult = commit(same, infernalPact("a1", "TZEENTCH"), ctx);
    expect(sameResult).toMatchObject({ ok: false, reason: "illegal" });
    if (!sameResult.ok) {
      expect(sameResult.hash).toBe(stateHash(same));
      expect(sameResult.detail).toContain("已经是 TZEENTCH");
    }

    // 非 Mark 关键词（引擎闸门拒绝；ActionSpec 同样拒绝）
    const bogus = infernalPact("a1", "CHAOS");
    expect(commit(same, bogus, ctx)).toMatchObject({ ok: false, reason: "illegal" });
    expect(checkActionSpec(bogus.spec).ok).toBe(false);
  });

  it("Infernal Pact 与 Mutability 的激活开始窗口互斥：先改走 TZEENTCH 则 Mutability 失效", () => {
    const state = pactState();
    const played = commitOk(state, infernalPact("a1", "KHORNE"));
    // 已不是 TZEENTCH：Mutability 不再合法
    const mut = commit(played.state, firefightPloy("alpha", "mutability_and_change", PARAMS), ctx);
    expect(mut).toMatchObject({ ok: false, reason: "illegal" });
    if (!mut.ok) {
      expect(mut.hash).toBe(stateHash(played.state));
      expect(mut.detail).toContain("TZEENTCH");
    }
  });
});

describe("Stage 57 Mutability and Change 的 WARRIOR Mark 锁（§62，[LG] p.7, p.11）", () => {
  it("用于 WARRIOR 时写 marksLockedThisTp 并拒绝 Infernal Pact；非 WARRIOR 不写锁", () => {
    const warriorState = pactState();
    const played = commitOk(
      warriorState,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const a1 = findOperative(played.state, "a1")!;
    expect(a1.aplBonusThisActivation).toBe(1);
    expect(a1.repeatLockedThisActivation).toBe(true);
    expect(a1.marksLockedThisTp).toBe(true);
    expect(effectiveApl(a1)).toBe(4);
    expect(findOperative(warriorState, "a1")!.marksLockedThisTp).toBeUndefined();
    expect("marksLockedThisTp" in findOperative(warriorState, "a1")!).toBe(false);

    expect(pactCandidates(legalActionsFor(played.state, PARAMS))).toHaveLength(0);
    const blocked = commit(played.state, infernalPact("a1", "KHORNE"), ctx);
    expect(blocked).toMatchObject({ ok: false, reason: "illegal" });
    if (!blocked.ok) {
      expect(blocked.hash).toBe(stateHash(played.state));
      expect(blocked.detail).toContain("Mutability and Change 锁定");
    }

    // 非 WARRIOR：Mutability 不写该可选键
    const plainState = pactState({}, { keywords: [...BASE_KEYWORDS, "TZEENTCH"] });
    const plainPlayed = commitOk(
      plainState,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const plainA1 = findOperative(plainPlayed.state, "a1")!;
    expect(plainA1.aplBonusThisActivation).toBe(1);
    expect("marksLockedThisTp" in plainA1).toBe(false);
  });

  it("锁只作用于被使用的 WARRIOR；跨激活保留，新 TP / Ready step / game_end 清理", () => {
    const state = pactState(
      {},
      { keywords: [...WARRIOR_TZEENTCH] },
    );
    const withSecond = patchOps(state, {
      a2: { keywords: [...BASE_KEYWORDS, "WARRIOR", "NURGLE"] },
    });
    const played = commitOk(
      withSecond,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    expect(findOperative(played.state, "a1")!.marksLockedThisTp).toBe(true);
    expect("marksLockedThisTp" in findOperative(played.state, "a2")!).toBe(false);

    // 激活结束不清除（锁是本 TP，不是本次激活）
    const ended = commitOk(played.state, endActivation("a1"));
    expect(findOperative(ended.state, "a1")!.marksLockedThisTp).toBe(true);

    // 新激活不清除（即使进入下一个激活窗口，仍需等 TP 结束）
    const nextActivation = cloneState(ended.state);
    nextActivation.phase = "turning_point";
    nextActivation.subPhase = "firefight";
    nextActivation.activeOperativeId = null;
    nextActivation.activeTeam = "alpha";
    const orderable = patchOps(nextActivation, {
      a2: { activationStarted: false, activationState: "ready", order: null, deployed: true },
    });
    const ordered = commitOk(orderable, setOrder("a2", "engage"));
    expect(findOperative(ordered.state, "a1")!.marksLockedThisTp).toBe(true);

    // 新 TP 清理（仅键存在时删除，不写 false）
    const nextTp = cloneState(ended.state);
    enterTurningPoint(nextTp, 2);
    expect("marksLockedThisTp" in findOperative(nextTp, "a1")!).toBe(false);

    // Ready step（chooseInitiative）清理
    const readyState = patchOps(
      makeDeployedState({
        subPhase: "strategy",
        strategyStep: "decide",
        initiativeDecider: "alpha",
        activeTeam: null,
        activeOperativeId: null,
      }),
      { a1: { marksLockedThisTp: true } },
    );
    const readyDone = commitOk(readyState, chooseInitiative("alpha", "alpha", PARAMS));
    expect("marksLockedThisTp" in findOperative(readyDone.state, "a1")!).toBe(false);

    // game_end 清理
    const ending = cloneState(played.state);
    ending.tp = KT3_PARAMS.turningPoints;
    endTurningPoint(ending, PARAMS);
    expect(ending.phase).toBe("game_end");
    expect("marksLockedThisTp" in findOperative(ending, "a1")!).toBe(false);
  });
});

describe("Stage 57 快照、回放与 AI 观测（§62）", () => {
  it("ActionSpec 校验/重建与快照/重放往返；旧状态哈希不变", () => {
    const initial = pactState({
      rng: { seed: "m9-stage57-infernal", drawn: 0 },
    });
    const action = infernalPact("a1", "NURGLE");
    const checked = checkActionSpec(action.spec);
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.spec).toEqual(action.spec);
    expect(checkActionSpec({ ...action.spec, mark: "CHAOS" }).ok).toBe(false);
    expect(checkActionSpec({ ...action.spec, mark: "" }).ok).toBe(false);
    expect(checkActionSpec({ ...action.spec, mark: 1 }).ok).toBe(false);
    expect(checkActionSpec({ id: action.id, kind: "infernal_pact", actorId: "a1" }).ok).toBe(false);
    expect(actionSpecOf(actionFromSpec(action.spec!, PARAMS))).toEqual(action.spec);

    const played = commitOk(initial, action);
    const replay: ReplayLog = createReplay(initial.rng.seed, initial.edition);
    appendStep(replay, played.step);
    const restored = importSnapshot(
      exportSnapshot(played.state, replay, PARAMS),
      PARAMS.edition,
      PARAMS,
    );
    expect(stateHash(restored.state)).toBe(stateHash(played.state));
    expect(restored.state.infernalPactUsed).toEqual({ alpha: true, beta: false });
    expect(findOperative(restored.state, "a1")!.keywords).toEqual([
      ...BASE_KEYWORDS,
      "WARRIOR",
      "NURGLE",
    ]);
    expect(restored.replay.steps[0]!.action).toEqual(action.spec);
    const replayed = replayGame(initial, restored.replay, PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(played.state));

    // 非法字段形状被快照校验拒绝
    const badLock = cloneState(played.state);
    (findOperative(badLock, "a1") as Operative).marksLockedThisTp = "yes" as unknown as boolean;
    expect(() => exportSnapshot(badLock, replay, PARAMS)).toThrow(SnapshotError);

    const missingTeam = cloneState(played.state);
    missingTeam.infernalPactUsed = { alpha: true } as unknown as GameState["infernalPactUsed"];
    expect(() => exportSnapshot(missingTeam, replay, PARAMS)).toThrow(/infernalPactUsed.*beta/);

    const badValue = cloneState(played.state);
    badValue.infernalPactUsed = {
      alpha: "yes",
      beta: false,
    } as unknown as GameState["infernalPactUsed"];
    expect(() => exportSnapshot(badValue, replay, PARAMS)).toThrow(SnapshotError);

    const extraTeam = cloneState(played.state);
    extraTeam.infernalPactUsed = {
      alpha: true,
      beta: false,
      gamma: false,
    } as unknown as GameState["infernalPactUsed"];
    expect(() => exportSnapshot(extraTeam, replay, PARAMS)).toThrow(/未知阵营 gamma/);

    // 旧状态不含可选键，导出导入哈希不变
    const legacy = makeDeployedState();
    const legacyRaw = exportSnapshot(
      legacy,
      createReplay(legacy.rng.seed, legacy.edition),
      PARAMS,
    );
    const legacyRestored = importSnapshot(legacyRaw, PARAMS.edition, PARAMS);
    expect(stateHash(legacyRestored.state)).toBe(stateHash(legacy));
    expect("infernalPactUsed" in legacyRestored.state).toBe(false);
    expect("marksLockedThisTp" in findOperative(legacyRestored.state, "a1")!).toBe(false);
  });

  it("AI 观测：己方带 marksLockedThisTp 且敌方不泄漏；旧状态不写键；效用不扣 CP", () => {
    const initial = pactState();
    const played = commitOk(
      initial,
      firefightPloy("alpha", "mutability_and_change", PARAMS),
    );
    const legal = legalActionsFor(played.state, PARAMS);
    const alphaObs = observe(played.state, "alpha", legal, PARAMS);
    const own = alphaObs.myOperatives.find((o) => o.id === "a1")!;
    expect(own.marksLockedThisTp).toBe(true);
    expect(() => assertObservationSafe(alphaObs, played.state)).not.toThrow();

    const betaObs = observe(played.state, "beta", legal, PARAMS);
    const enemy = betaObs.enemyOperatives.find((o) => o.id === "a1")!;
    expect("marksLockedThisTp" in enemy).toBe(false);
    expect(() => assertObservationSafe(betaObs, played.state)).not.toThrow();
    // 即使有人手动把隐藏字段塞进敌方视图，安全检查也会拦下
    (enemy as unknown as Record<string, unknown>).marksLockedThisTp = true;
    expect(() => assertObservationSafe(betaObs, played.state)).toThrow(/marksLockedThisTp/);

    const legacyObs = observe(initial, "alpha", [], PARAMS);
    const legacyOwn = legacyObs.myOperatives.find((o) => o.id === "a1")!;
    expect("marksLockedThisTp" in legacyOwn).toBe(false);

    // 效用：Infernal Pact 0CP，不产生 CP 惩罚
    const pactAction = infernalPact("a1", "KHORNE");
    const score = scoreAction(alphaObs, pactAction);
    expect(score.cp).toBe(0);
    expect(score.total).toBe(0);
  });
});
