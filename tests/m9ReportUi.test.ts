import { describe, expect, it } from "vitest";
import { SnapshotError } from "../src/engine/snapshot";
import { KT3_PARAMS } from "../src/engine/params";
import { createOpenPlayGame } from "../src/data/openPlay";
import { stateHash } from "../src/engine/canonical";
import {
  exportSessionSnapshot,
  legalActionsFor,
  replayFrameAt,
  replayLength,
  replayStepLabel,
  reportForSession,
  restoreSessionSnapshot,
  type UiGameSession,
} from "../src/ui/engineBridge";
import {
  createInitialUiState,
  dispatchAction,
  exportSnapshotText,
  importSnapshotText,
  refreshReport,
  replayStepBy,
  seekReplay,
  toggleReportPanel,
  type UiState,
} from "../src/ui/gameController";
import { alphaRoster, betaRoster, playGame, seedWhere } from "./openPlayScript";

// ---------------------------------------------------------------------------
// Stage 19：战报 / 回放查看 / 快照导入导出接入界面（桥接 + 控制器，无 DOM）
// ---------------------------------------------------------------------------

function playedSession(seed: string): { session: UiGameSession; finalHash: string } {
  const live = playGame(seed);
  const session: UiGameSession = {
    state: live.state,
    replay: live.replay,
    params: KT3_PARAMS,
    seed,
    initial: live.start,
  };
  return { session, finalHash: stateHash(live.state) };
}

describe("M9 打磨：界面侧战报 / 回放查看 / 快照导入导出（§23）", () => {
  it("reportForSession：有 initial 时按回放重放统计（存活与伤害），否则退化为终局快照口径", () => {
    const seed = seedWhere((s) => s.length > 0, "m9-ui-report");
    const { session } = playedSession(seed);

    const withInitial = reportForSession(session);
    expect(withInitial.replayed).toBe(true);
    expect(withInitial.error).toBeNull();
    expect(withInitial.report.survivalSource).toBe("replay");
    expect(withInitial.report.damageSource).toBe("replay");
    expect(withInitial.report.steps).toBe(session.replay.steps.length);
    expect(withInitial.report.operatives).toHaveLength(12);
    expect(withInitial.report.operatives.every((o) => o.alive && o.survivedTps === 4)).toBe(true);

    const noInitial: UiGameSession = { state: session.state, replay: session.replay, params: KT3_PARAMS, seed };
    const fallback = reportForSession(noInitial);
    expect(fallback.replayed).toBe(false);
    expect(fallback.error).toBeNull();
    expect(fallback.report.survivalSource).toBe("final_state");
    expect(fallback.report.damageSource).toBe("unavailable");
    expect(fallback.report.steps).toBeNull();
    expect(fallback.report.damageOutput).toEqual({ alpha: 0, beta: 0 });
  });

  it("reportForSession：回放与初始状态不一致时不抛错，退化为终局口径并带 error", () => {
    const seed = seedWhere((s) => s.length > 0, "m9-ui-report-bad");
    const live = playGame(seed);
    const otherInitial = createOpenPlayGame({
      seed: "m9-ui-other-seed",
      alpha: alphaRoster(),
      beta: betaRoster(),
    });
    const broken: UiGameSession = {
      state: live.state,
      replay: live.replay,
      params: KT3_PARAMS,
      seed,
      initial: otherInitial,
    };
    const result = reportForSession(broken);
    expect(result.replayed).toBe(false);
    expect(result.error).toMatch(/种子/);
    expect(result.report.damageSource).toBe("unavailable");
    expect(result.report.survivalSource).toBe("final_state");
  });

  it("replayFrameAt / replayStepLabel：只读查看任一步，越界或缺 initial 返回 null", () => {
    const seed = seedWhere((s) => s.length > 0, "m9-ui-frame");
    const { session, finalHash } = playedSession(seed);
    const total = replayLength(session);
    expect(total).toBe(session.replay.steps.length);
    expect(total).toBeGreaterThan(100);

    const first = replayFrameAt(session, 0)!;
    expect(first.index).toBe(0);
    expect(first.total).toBe(total);
    expect(first.phase).toBe("setup");
    expect(first.tp).toBe(0);
    expect(first.stateHash).toBe(stateHash(session.initial!));
    expect(first.activeOperativeId).toBeNull();

    const last = replayFrameAt(session, total)!;
    expect(last.stateHash).toBe(finalHash);
    expect(last.phase).toBe("game_end");
    expect(last.tp).toBe(4);
    expect(last.operatives).toHaveLength(12);
    expect(last.casualties).toEqual([]);

    const mid = replayFrameAt(session, 60)!;
    expect(mid.phase).toBe("turning_point");
    expect(mid.operatives.every((o) => typeof o.woundsCurrent === "number")).toBe(true);

    expect(replayFrameAt(session, -1)).toBeNull();
    expect(replayFrameAt(session, total + 1)).toBeNull();
    expect(replayFrameAt(session, 1.5)).toBeNull();
    const noInitial: UiGameSession = { ...session, initial: undefined };
    expect(replayFrameAt(noInitial, 0)).toBeNull();

    const label = replayStepLabel(session, 0)!;
    expect(label).toContain("#0");
    expect(label).toContain(session.replay.steps[0]!.actionKind);
    expect(replayStepLabel(session, total)).toBeNull();
  });

  it("快照导出 / 导入往返：恢复后仍能重放战报与回放查看；跨版本被拒（N6）", () => {
    const seed = seedWhere((s) => s.length > 0, "m9-ui-snapshot");
    const { session, finalHash } = playedSession(seed);
    const raw = exportSessionSnapshot(session);
    expect(raw).toContain("killzone-local/session");
    // 确定性：同状态同回放再导出逐字符一致
    expect(exportSessionSnapshot(session)).toBe(raw);

    const restored = restoreSessionSnapshot(raw, KT3_PARAMS);
    expect(stateHash(restored.state)).toBe(finalHash);
    expect(restored.seed).toBe(seed);
    expect(restored.replay.steps).toHaveLength(session.replay.steps.length);
    expect(restored.initial).toBeDefined();
    // 导入后仍能出战报 / 逐步回放（重新推导 initial 并核对终局哈希）
    const report = reportForSession(restored);
    expect(report.replayed).toBe(true);
    expect(report.error).toBeNull();
    expect(report.report.damageSource).toBe("replay");
    expect(replayFrameAt(restored, restored.replay.steps.length)!.stateHash).toBe(finalHash);

    // N6：跨版本拒绝
    expect(() => restoreSessionSnapshot(raw, { ...KT3_PARAMS, edition: "kt3-other" })).toThrow(
      SnapshotError,
    );
  });

  it("控制器：刷新战报 / 回放跳转 / 快照导出与导入，全部只读或显式报错", () => {
    // 用真实开场状态走几步（start_deployment → 选边 → 部署 1 枚），再验面板行为
    let ui: UiState = createInitialUiState("m9-ui-controller");
    const startState = ui.session.state;
    expect(ui.session.initial).toBe(startState);

    // 未展开 → 展开
    expect(ui.report.open).toBe(false);
    ui = toggleReportPanel(ui);
    expect(ui.report.open).toBe(true);
    expect(ui.report.report).toBeNull();

    // 刷新战报：按回放统计（当前 0 步，仍是 replay 口径）
    ui = refreshReport(ui);
    expect(ui.error).toBeNull();
    expect(ui.report.report?.replayed).toBe(true);
    expect(ui.report.report?.report.steps).toBe(0);
    expect(ui.log.at(-1)?.text).toContain("刷新战报");

    // 回放查看：0 步（初始状态）
    ui = seekReplay(ui, 0);
    expect(ui.error).toBeNull();
    expect(ui.report.replayFrame?.phase).toBe("setup");
    expect(ui.report.replayFrame?.stateHash).toBe(stateHash(startState));
    // 对局状态没被回放查看改动
    expect(ui.session.state).toBe(startState);

    // 越界 → error + 日志，不改状态
    const beforeBad = ui;
    ui = seekReplay(ui, 999);
    expect(ui.session.state).toBe(beforeBad.session.state);
    expect(ui.error).toContain("越界");
    expect(ui.log.at(-1)?.kind).toBe("error");

    // 导出快照（文本，不写文件）
    ui = exportSnapshotText(ui);
    expect(ui.error).toBeNull();
    expect(ui.report.snapshotText).toBeTruthy();
    expect(ui.report.snapshotText).toContain("killzone-local/session");
    const exported = ui.report.snapshotText!;

    // 推进对局：战报/回放帧/快照文本过期被清空
    const startAction = ui.session.state.phase === "setup" ? "start_deployment" : "unknown";
    expect(startAction).toBe("start_deployment");
    // 经 dispatch 走引擎唯一写入口：从合法动作里取 start_deployment。
    const startDeployAction = legalActionsFor(ui.session.state, ui.session.params).find(
      (a) => a.kind === "start_deployment",
    )!;
    const advanced = dispatchAction(ui, startDeployAction);
    expect(advanced.error).toBeNull();
    expect(advanced.session.state.phase).toBe("deploy");
    expect(advanced.report.report).toBeNull();
    expect(advanced.report.replayFrame).toBeNull();
    expect(advanced.report.snapshotText).toBeNull();
    expect(advanced.report.open).toBe(true);

    // 回放到第 1 步：与实战状态哈希一致
    const seek1 = seekReplay(advanced, 1);
    expect(seek1.error).toBeNull();
    expect(seek1.report.replayFrame?.index).toBe(1);
    expect(seek1.report.replayFrame?.stateHash).toBe(stateHash(advanced.session.state));
    expect(replayStepBy(seek1, -1).report.replayFrame?.index).toBe(0);
    // 末尾之外再前进 → 越界错误
    const past = replayStepBy(seek1, 1);
    expect(past.error).toContain("越界");

    // 导入快照：把导出文本导回，会话恢复且面板重置
    const imported = importSnapshotText(advanced, exported);
    expect(imported.error).toBeNull();
    expect(stateHash(imported.session.state)).toBe(stateHash(startState));
    expect(imported.session.replay.steps).toHaveLength(0);
    expect(imported.session.initial).toBeDefined();
    expect(imported.report.open).toBe(true);
    expect(imported.report.report).toBeNull();
    expect(imported.selectedOperativeId).toBeNull();
    expect(imported.log.at(-1)?.text).toContain("导入会话快照");

    // 空/非法文本：原样保留当前对局
    const empty = importSnapshotText(advanced, "   ");
    expect(empty.session).toBe(advanced.session);
    expect(empty.error).toContain("请先粘贴");
    const garbage = importSnapshotText(advanced, "{not-json");
    expect(garbage.session).toBe(advanced.session);
    expect(garbage.error).toBeTruthy();
    expect(garbage.log.at(-1)?.kind).toBe("error");

    // 跨版本读取当前会话参数：快照版本与当前引擎不符必须拒绝（N6）
    expect(() => restoreSessionSnapshot(exported, { ...KT3_PARAMS, edition: "kt3-later-batch" })).toThrow(
      /版本不符.*N6/,
    );
  });
});
