import { describe, expect, it } from "vitest";
import { createOpenPlayGame } from "../src/data/openPlay";
import { startDeployment } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit, enterTurningPoint } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { createReplay, replayGame } from "../src/engine/replay";
import type { Action, GameState, TeamId } from "../src/engine/types";
import {
  aiAutoPlay,
  aiStep,
  createInitialUiState,
  dispatchAction,
  exportSnapshotText,
  importSnapshotText,
  resetGame,
  setAiControl,
  type UiState,
} from "../src/ui/gameController";
import {
  legalActionsFor,
  pendingTeam,
  type AiControl,
  type UiGameSession,
} from "../src/ui/engineBridge";
import { ctx, makeDeployedState, makeState } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 34（§39）：棋盘 AI 仅接管单一阵营。
 * - `off`：既有 §31 行为完全不变（回归见 tests/m9AiTakeover.test.ts）；
 * - `alpha` / `beta`：AI 只允许/自动推进被接管阵营的回合与系统流程动作，
 *   另一方由玩家操作（经 `dispatchAction` 单入口），不新增写入口。
 */

function committed(state: GameState, action: Action): GameState {
  const result = commit(state, action, ctx);
  if (!result.ok) throw new Error(`commit 失败：${result.detail}`);
  return result.state;
}

function sessionUi(state: GameState): UiState {
  const seed = state.rng.seed;
  const session: UiGameSession = {
    state,
    replay: createReplay(seed, KT3_PARAMS.edition),
    params: KT3_PARAMS,
    seed,
    initial: state,
  };
  return { ...createInitialUiState(seed), session };
}

/** 测试用「人类玩家」策略：只从引擎合法动作里挑动作，经 dispatchAction 单入口提交。 */
function humanActionFor(team: TeamId, state: GameState): Action | null {
  const legal = legalActionsFor(state, KT3_PARAMS);
  const prefix = team === "alpha" ? "a-" : "b-";
  if (state.guardWindow === team) {
    return legal.find((a) => a.kind === "skip_guard") ?? null;
  }
  if (state.pendingMove !== null) {
    const op = state.operatives.find((o) => o.id === state.pendingMove!.actorId);
    if (op?.team === team) return legal.find((a) => a.kind === "finish_move") ?? null;
  }
  if (state.phase === "deploy") {
    if (Object.keys(state.dropZones).length === 0) {
      return legal.find((a) => a.kind === "choose_drop_zone") ?? null;
    }
    return legal.find((a) => a.kind === "deploy") ?? null;
  }
  if (state.phase === "turning_point" && state.subPhase === "strategy") {
    if (state.strategyStep === "decide") {
      return legal.find((a) => a.kind === "choose_initiative") ?? null;
    }
    if (state.strategyStep === "gambits") {
      return legal.find((a) => a.kind === "pass_gambit") ?? null;
    }
    return legal.find((a) => a.kind === "roll_initiative") ?? null;
  }
  if (state.phase === "turning_point" && state.subPhase === "firefight") {
    if (state.activeOperativeId !== null) {
      const op = state.operatives.find((o) => o.id === state.activeOperativeId);
      if (op?.team === team) return legal.find((a) => a.kind === "end_activation") ?? null;
    }
    const activate = legal.find((a) => a.kind === "activate" && a.actorId.startsWith(prefix));
    if (activate) return activate;
    return legal.find((a) => a.kind === "skip_counteract") ?? legal[0] ?? null;
  }
  return null;
}

describe("Stage 34 AI 单阵营接管（控制器层，§39）", () => {
  it("pendingTeam：系统流程返回 null；部署/策略/激活/guard 窗口按引擎闸门归属", () => {
    const open = createOpenPlayGame({
      seed: "m9-ai-control-pending",
      alpha: alphaRoster(),
      beta: betaRoster(),
    });
    expect(pendingTeam(open)).toBeNull();

    const deploy = committed(open, startDeployment(KT3_PARAMS));
    expect(pendingTeam(deploy)).toBe(deploy.initiative);
    // 开放对战尚未选部署区：归 initiative 方（即使 activeTeam 被故意改成另一方）
    expect(pendingTeam(makeState({ dropZones: {}, initiative: "beta", activeTeam: "alpha" }))).toBe(
      "beta",
    );
    // 任务模式部署区已预置：归 activeTeam
    expect(pendingTeam(makeState({ initiative: "alpha", activeTeam: "beta" }))).toBe("beta");

    const strategyRoll = structuredClone(deploy);
    enterTurningPoint(strategyRoll, 1);
    expect(pendingTeam(strategyRoll)).toBeNull();
    expect(
      pendingTeam({ ...strategyRoll, strategyStep: "decide", initiativeDecider: "beta" }),
    ).toBe("beta");
    expect(pendingTeam({ ...strategyRoll, strategyStep: "gambits", activeTeam: "beta" })).toBe(
      "beta",
    );

    // guard 窗口优先于激活中的干员
    const guard = makeDeployedState({ guardWindow: "beta" });
    expect(guard.activeOperativeId).toBe("a1");
    expect(pendingTeam(guard)).toBe("beta");
    // 激活干员所属阵营优先于 activeTeam（防御性口径）
    expect(pendingTeam(makeDeployedState({ activeOperativeId: "b1" }))).toBe("beta");
    // pendingMove 干员所属阵营优先
    expect(
      pendingTeam(
        makeDeployedState({
          pendingMove: { actorId: "b1", kind: "dash", allowanceIn: 3, movedIn: 1 },
        }),
      ),
    ).toBe("beta");
    expect(pendingTeam(makeDeployedState())).toBe("alpha");
    expect(pendingTeam(makeDeployedState({ phase: "game_end" }))).toBeNull();
  });

  it("setAiControl：默认 off；校验本局阵营、写中文日志；重置归零；导入快照保留合法接管", () => {
    let ui = createInitialUiState("m9-ai-control-set");
    expect(ui.aiControl).toBe("off");
    expect(setAiControl(ui, "off")).toBe(ui);

    ui = setAiControl(ui, "alpha");
    expect(ui.aiControl).toBe("alpha");
    expect(ui.error).toBeNull();
    expect(ui.notice ?? "").toContain("AI 接管 Alpha");
    const entry = ui.log.at(-1)!;
    expect(entry.kind).toBe("info");
    expect(entry.text).toBe("切换 AI 接管");
    expect(entry.detail ?? "").toContain("Alpha");
    expect(setAiControl(ui, "alpha")).toBe(ui);

    const beforeLogLen = ui.log.length;
    const bad = setAiControl(ui, "gamma" as AiControl);
    expect(bad.aiControl).toBe("alpha");
    expect(bad.session).toBe(ui.session);
    expect(bad.error ?? "").toContain("未知阵营");
    expect(bad.notice).toBeNull();
    expect(bad.log.length).toBe(beforeLogLen + 1);
    expect(bad.log.at(-1)?.kind).toBe("error");
    expect(bad.log.at(-1)?.text).toBe("切换 AI 接管被拒绝");

    // 导出/导入快照保留本局存在的接管阵营
    const exported = exportSnapshotText(ui);
    expect(exported.report.snapshotText).toBeTruthy();
    const imported = importSnapshotText(ui, exported.report.snapshotText!);
    expect(imported.error).toBeNull();
    expect(imported.aiControl).toBe("alpha");
    expect(imported.session.replay.steps).toHaveLength(0);

    // 新开一局归零
    const reset = resetGame(ui, "m9-ai-control-reset");
    expect(reset.aiControl).toBe("off");
    expect(reset.session.state.phase).toBe("setup");
  });

  it("接管 Beta：系统流程可推进；停在 Alpha 回合时 aiStep 拒绝并记录中文错误（不改状态）", () => {
    let ui = setAiControl(createInitialUiState("m9-ai-control-beta"), "beta");
    // setup 的 start_deployment 是系统流程（pendingTeam = null），允许 AI 推进
    expect(pendingTeam(ui.session.state)).toBeNull();
    ui = aiAutoPlay(ui);
    expect(ui.error).toBeNull();
    expect(ui.session.state.phase).toBe("deploy");
    expect(ui.session.replay.steps.length).toBeGreaterThanOrEqual(1);
    expect(ui.session.replay.steps[0]!.actionKind).toBe("start_deployment");
    // 系统流程之后若 Beta 仍占先手可继续推进 Beta 自己的部署；停下时必定轮到人类 Alpha
    expect(pendingTeam(ui.session.state)).toBe("alpha");
    expect(
      ui.session.replay.steps.every(
        (s) => s.actorId === "system" || s.actorId === "beta" || s.actorId.startsWith("b-"),
      ),
    ).toBe(true);
    expect(ui.log.some((e) => e.kind === "info" && e.text === "AI 自动推演暂停")).toBe(true);
    expect(ui.notice ?? "").toContain("AI 接管 Beta");
    expect(ui.notice ?? "").toContain("Alpha");

    const before = ui;
    const rejected = aiStep(ui);
    expect(rejected.session).toBe(before.session);
    expect(rejected.session.state).toBe(before.session.state);
    expect(rejected.aiControl).toBe("beta");
    expect(rejected.error ?? "").toContain("当前轮到 Alpha");
    expect(rejected.error ?? "").toContain("AI 只接管 Beta");
    expect(rejected.notice).toBeNull();
    expect(rejected.log.at(-1)?.kind).toBe("error");
    expect(rejected.log.at(-1)?.text).toBe("AI 推演被拒绝");
    expect(rejected.log.at(-1)?.detail ?? "").toContain("AI 只接管 Beta");

    // 玩家操作 Alpha（只走 dispatchAction 单入口），轮到 Beta 后 AI 可继续
    let humanSteps = 0;
    while (pendingTeam(ui.session.state) === "alpha" && humanSteps < 20) {
      const action = humanActionFor("alpha", ui.session.state);
      expect(action).toBeTruthy();
      const beforeSteps = ui.session.replay.steps.length;
      ui = dispatchAction(ui, action!);
      expect(ui.error).toBeNull();
      expect(ui.session.replay.steps.length).toBe(beforeSteps + 1);
      humanSteps += 1;
    }
    expect(humanSteps).toBeGreaterThan(0);
    expect(pendingTeam(ui.session.state)).toBe("beta");

    const beforeSteps = ui.session.replay.steps.length;
    const stepped = aiStep(ui);
    expect(stepped.error).toBeNull();
    expect(stepped.session.replay.steps.length).toBe(beforeSteps + 1);
    const lastStep = stepped.session.replay.steps.at(-1)!;
    expect(lastStep.actorId.startsWith("b-")).toBe(true);
    expect(stepped.notice ?? "").toContain("接管 Beta");
    expect(
      stepped.log.some((e) => e.kind === "info" && e.text === "AI 推演" && (e.detail ?? "").includes("接管 Beta")),
    ).toBe(true);
  });

  it("接管模式下的步数上限：明确报错而不是静默截断", () => {
    let ui = createInitialUiState("m9-ai-control-limit");
    ui = dispatchAction(ui, startDeployment(KT3_PARAMS));
    const initiative = ui.session.state.initiative!;
    ui = setAiControl(ui, initiative);
    expect(pendingTeam(ui.session.state)).toBe(initiative);
    const beforeSteps = ui.session.replay.steps.length;
    ui = aiAutoPlay(ui, 1);
    expect(ui.error ?? "").toContain("超过步数上限 1");
    expect(ui.notice).toBeNull();
    expect(ui.session.state.phase).toBe("deploy");
    expect(ui.session.replay.steps.length).toBe(beforeSteps + 1);
    expect(ui.log.at(-1)?.kind).toBe("error");
    expect(ui.log.at(-1)?.text).toBe("AI 自动推演超步数上限");
  });

  it("任务模式（部署区预置）同样可用：Beta 接管部署一步后轮到 Alpha 即拒绝", () => {
    const state = makeState({ initiative: "beta", activeTeam: "beta" });
    expect(state.mode).toBe("mission");
    let ui = setAiControl(sessionUi(state), "beta");
    expect(pendingTeam(ui.session.state)).toBe("beta");

    ui = aiStep(ui);
    expect(ui.error).toBeNull();
    expect(ui.session.replay.steps).toHaveLength(1);
    const step = ui.session.replay.steps[0]!;
    expect(step.actionKind).toBe("deploy");
    expect(step.actorId).toBe("b1");
    // 夹具双方各 2 枚、每批 ceil(2/3)=1 枚：Beta 部署 1 枚后轮到 Alpha
    expect(pendingTeam(ui.session.state)).toBe("alpha");

    const before = ui;
    const rejected = aiStep(ui);
    expect(rejected.session).toBe(before.session);
    expect(rejected.error ?? "").toContain("当前轮到 Alpha");
    expect(rejected.error ?? "").toContain("AI 只接管 Beta");
    expect(rejected.log.at(-1)?.kind).toBe("error");
  });

  for (const [control, humanTeam] of [
    ["alpha", "beta"],
    ["beta", "alpha"],
  ] as const) {
    it(`接管 ${control === "alpha" ? "Alpha" : "Beta"}：自动推演只推进受控阵营，玩家操作另一方打完整局（N2）`, () => {
      const seed = `m9-ai-control-hybrid-${control}`;
      let ui = setAiControl(createInitialUiState(seed), control);
      const humanIndices = new Set<number>();
      let humanSteps = 0;
      let aiRuns = 0;
      let loop = 0;
      while (ui.session.state.phase !== "game_end" && loop < 2000) {
        loop += 1;
        const side = pendingTeam(ui.session.state);
        if (side === humanTeam) {
          const action = humanActionFor(humanTeam, ui.session.state);
          expect(action, `人类回合缺少合法动作（${ui.session.state.phase}/${ui.session.state.subPhase}）`).toBeTruthy();
          const beforeState = ui.session.state;
          const beforeSteps = ui.session.replay.steps.length;
          ui = dispatchAction(ui, action!);
          expect(ui.error).toBeNull();
          expect(ui.session.state).not.toBe(beforeState);
          expect(ui.session.replay.steps.length).toBe(beforeSteps + 1);
          humanIndices.add(ui.session.replay.steps.length - 1);
          humanSteps += 1;
        } else {
          // 非人类回合只可能是受控阵营或系统流程（null）
          expect(side === null || side === control).toBe(true);
          const beforeState = ui.session.state;
          const beforeSteps = ui.session.replay.steps.length;
          const next = aiAutoPlay(ui);
          expect(next.error).toBeNull();
          expect(next.session.replay.steps.length).toBeGreaterThan(beforeSteps);
          if (next.session.state.phase !== "game_end") {
            // 停在人类回合：不会替人类阵营行动
            expect(pendingTeam(next.session.state)).toBe(humanTeam);
          }
          expect(next.session.state).not.toBe(beforeState);
          ui = next;
          aiRuns += 1;
        }
      }
      expect(loop).toBeLessThan(2000);
      expect(ui.session.state.phase).toBe("game_end");
      expect(ui.session.state.result).not.toBeNull();
      expect(ui.error).toBeNull();
      expect(aiRuns).toBeGreaterThan(0);
      expect(humanSteps).toBeGreaterThan(5);
      expect(ui.log.some((e) => e.kind === "info" && e.text === "AI 自动推演暂停")).toBe(true);

      // AI 步骤从未替人类阵营操作（人类步骤用 humanIndices 排除）
      const humanPrefix = humanTeam === "alpha" ? "a-" : "b-";
      ui.session.replay.steps.forEach((step, index) => {
        if (humanIndices.has(index)) {
          expect(
            step.actorId === humanTeam ||
              step.actorId.startsWith(humanPrefix) ||
              step.actorId === "system",
          ).toBe(true);
        } else {
          expect(
            step.actorId === humanTeam || step.actorId.startsWith(humanPrefix),
            `第 ${index + 1} 步 ${step.actionKind} 由 AI 替人类阵营 ${humanTeam} 执行了（actor=${step.actorId}）`,
          ).toBe(false);
        }
      });
      const aiLogs = ui.log.filter((e) => e.text === "AI 推演");
      expect(aiLogs.length).toBeGreaterThan(0);
      const controlLabel = control === "alpha" ? "Alpha" : "Beta";
      expect(aiLogs.every((e) => (e.detail ?? "").includes(`接管 ${controlLabel}`))).toBe(true);

      const replayed = replayGame(ui.session.initial!, ui.session.replay, KT3_PARAMS);
      expect(stateHash(replayed.state)).toBe(stateHash(ui.session.state));
    }, 60_000);
  }
});
