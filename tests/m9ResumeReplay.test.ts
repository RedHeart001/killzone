import { describe, expect, it } from "vitest";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { replayGame } from "../src/engine/replay";
import type { Action } from "../src/engine/types";
import {
  aiHistoryFromReplay,
  forkSessionAt,
  legalActionsFor,
  llmIntentWindow,
  replayFrameAt,
  replayStateAt,
} from "../src/ui/engineBridge";
import {
  aiAutoPlay,
  aiStep,
  createInitialUiState,
  dispatchAction,
  exportSnapshotText,
  importSnapshotText,
  resumeFromReplay,
  seekReplay,
  setAiLlmEnabled,
  type UiState,
} from "../src/ui/gameController";

/**
 * Stage 39（§44）：从回放第 N 步分叉继续对局（暂停 / 单步回退继续）。
 *
 * 验收口径：
 * - 引擎纯函数 ⇒ 分叉点的状态与实战第 N 步后的状态哈希一致（N2）；
 * - 分叉后回放被截断到 N 步、`seq` 连续、`llmWeights` 只保留不晚于该处 TP 的记录；
 * - 分叉后仍可继续 dispatch（含 AI 推演）并可导出/导入快照、完整重放；
 * - AI 公开历史按前缀重建，与实战同一步的 history 一致；
 * - 缺 initial / 越界 / 重放失败被拒且不改当前对局。
 */

function playActions(seed: string, count: number): UiState {
  let ui = createInitialUiState(seed);
  let guard = 0;
  while (guard < count && ui.session.state.phase !== "game_end") {
    const legal = legalActionsFor(ui.session.state, ui.session.params);
    const action: Action | undefined = legal[0];
    if (!action) break;
    ui = dispatchAction(ui, action);
    expect(ui.error).toBeNull();
    guard += 1;
  }
  return ui;
}

describe("Stage 39 从回放继续对局（§44）", () => {
  it("forkSessionAt：截断到第 N 步、seq 连续、状态哈希与实战一致、可重放（N2）", () => {
    const full = playActions("m9-resume-fork", 40);
    expect(full.session.replay.steps.length).toBeGreaterThanOrEqual(30);
    const total = full.session.replay.steps.length;

    for (const index of [0, 1, 10, Math.floor(total / 2), total]) {
      const forked = forkSessionAt(full.session, index);
      expect(forked).not.toBeNull();
      const frame = replayFrameAt(full.session, index)!;
      expect(stateHash(forked!.state)).toBe(frame.stateHash);
      expect(forked!.replay.steps).toHaveLength(index);
      expect(forked!.replay.steps.map((s) => s.seq)).toEqual(
        Array.from({ length: index }, (_, i) => i),
      );
      expect(forked!.initial).toBe(full.session.initial);
      expect(forked!.seed).toBe(full.session.seed);
      // 前缀本身可被完整重放，并得到与分叉状态相同的哈希
      const replayed = replayGame(forked!.initial!, forked!.replay, KT3_PARAMS);
      expect(stateHash(replayed.state)).toBe(stateHash(forked!.state));
      // replayStateAt 与 fork 的状态一致
      expect(stateHash(replayStateAt(full.session, index)!)).toBe(stateHash(forked!.state));
    }

    // 越界与非整数返回 null
    expect(forkSessionAt(full.session, -1)).toBeNull();
    expect(forkSessionAt(full.session, total + 1)).toBeNull();
    expect(forkSessionAt(full.session, 1.5)).toBeNull();
    // 缺 initial 返回 null
    const noInitial = { ...full.session, initial: undefined };
    expect(forkSessionAt(noInitial, 1)).toBeNull();
  });

  it("forkSessionAt：llmWeights 只保留不晚于该处 TP 的记录（第 0 步清空）", () => {
    const base = playActions("m9-resume-weights", 60);
    const total = base.session.replay.steps.length;
    const withWeights = {
      ...base.session,
      replay: {
        ...base.session.replay,
        llmWeights: {
          1: { objective: 1 },
          2: { objective: 2 },
          3: { objective: 3 },
        },
      },
    };
    // 第 0 步：全部清空
    expect(forkSessionAt(withWeights, 0)!.replay.llmWeights).toEqual({});
    // 找一处处在 TP1 / TP2 的步数
    const tpAt = (index: number) => replayFrameAt(base.session, index)!.tp;
    const tp1Index = Array.from({ length: total + 1 }, (_, i) => i).find((i) => tpAt(i) === 1);
    const tp2Index = Array.from({ length: total + 1 }, (_, i) => i).find((i) => tpAt(i) === 2);
    expect(tp1Index).toBeDefined();
    if (tp1Index !== undefined) {
      expect(Object.keys(forkSessionAt(withWeights, tp1Index)!.replay.llmWeights)).toEqual(["1"]);
    }
    if (tp2Index !== undefined) {
      expect(Object.keys(forkSessionAt(withWeights, tp2Index)!.replay.llmWeights).sort()).toEqual([
        "1",
        "2",
      ]);
    }
    // 不改原会话（不可变）
    expect(Object.keys(withWeights.replay.llmWeights)).toEqual(["1", "2", "3"]);
    expect(base.session.replay.steps).toHaveLength(total);
  });

  it("aiHistoryFromReplay：按前缀重建公开动作历史，与实战逐步 extendAiTurn 的 history 一致", () => {
    const full = playActions("m9-resume-history", 30);
    expect(full.ai.history).toHaveLength(full.session.replay.steps.length);
    for (const index of [0, 1, 5, full.session.replay.steps.length]) {
      expect(aiHistoryFromReplay(full.session, index)).toEqual(full.ai.history.slice(0, index));
    }
    // 夹在越界值上只取可用前缀
    expect(aiHistoryFromReplay(full.session, 10_000)).toEqual(full.ai.history);
    expect(aiHistoryFromReplay(full.session, -3)).toEqual([]);
  });

  it("resumeFromReplay：截断会话、清空选择与预览/LLM pending/last、保留开关与接管设置，并记录中文日志", () => {
    let ui = playActions("m9-resume-controller", 20);
    const total = ui.session.replay.steps.length;
    const index = Math.floor(total / 2);
    const frame = replayFrameAt(ui.session, index)!;
    // 模拟：有选择、有 LLM pending/last、开了 LLM、接管 Alpha
    ui = {
      ...setAiLlmEnabled(ui, true),
      aiControl: "alpha",
      selectedOperativeId: "a1",
      selectedTargetId: "b1",
      measureResult: {
        from: { x: 1, y: 1 },
        to: { x: 2, y: 2 },
      } as unknown as UiState["measureResult"],
      moveMode: "finish_move",
      error: "旧错误",
      notice: "旧通知",
      aiLlmPendingTp: 2,
      aiLlmLast: {
        tp: 2,
        perspective: "alpha",
        ok: true,
        fallback: false,
        intent: "旧意图",
        reason: null,
        error: null,
        attempts: 1,
        provider: "gateway",
        llmUsed: true,
        weights: { objective: 1 },
      },
    };
    const beforeHash = stateHash(ui.session.state);
    const resumed = resumeFromReplay(ui, index);
    expect(resumed.error).toBeNull();
    expect(resumed.notice ?? "").toContain(`已回退到第 ${index} 步`);
    expect(resumed.notice ?? "").toContain(`丢弃 ${total - index} 步`);
    expect(resumed.log.at(-1)?.kind).toBe("info");
    expect(resumed.log.at(-1)?.text).toBe("从回放继续对局");
    expect(resumed.log.at(-1)?.detail ?? "").toContain(`回放到第 ${index} / ${total} 步`);
    expect(resumed.session.replay.steps).toHaveLength(index);
    expect(stateHash(resumed.session.state)).toBe(frame.stateHash);
    expect(stateHash(resumed.session.state)).not.toBe(beforeHash);
    expect(resumed.selectedOperativeId).toBeNull();
    expect(resumed.selectedTargetId).toBeNull();
    expect(resumed.moveMode).toBeNull();
    expect(resumed.measureResult).toBeNull();
    expect(resumed.deployPreview).toBeNull();
    expect(resumed.movePreview).toBeNull();
    expect(resumed.aiLlmPendingTp).toBeNull();
    expect(resumed.aiLlmLast).toBeNull();
    expect(resumed.aiLlmEnabled).toBe(true);
    expect(resumed.aiControl).toBe("alpha");
    expect(resumed.ai.history).toEqual(ui.ai.history.slice(0, index));
    expect(resumed.ai.tpWeights).toEqual(resumed.session.replay.llmWeights);
    expect(resumed.report.replayFrame).toBeNull();
    expect(resumed.report.report).toBeNull();

    // 分叉后可以继续推演：state 变了、回放步数增加、无错误
    const stepped = aiStep(resumed);
    expect(stepped.error).toBeNull();
    expect(stepped.session.replay.steps).toHaveLength(index + 1);
    expect(stateHash(stepped.session.state)).not.toBe(frame.stateHash);

    // 分叉后可导出/导入快照并完整重放（N2/N6）
    const exported = exportSnapshotText(resumed);
    expect(exported.report.snapshotText).toBeTruthy();
    const imported = importSnapshotText(createInitialUiState(ui.session.seed), exported.report.snapshotText!);
    expect(imported.error).toBeNull();
    expect(stateHash(imported.session.state)).toBe(frame.stateHash);
    expect(imported.session.replay.steps).toHaveLength(index);
    const replayed = replayGame(imported.session.initial!, imported.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(frame.stateHash);
  });

  it("resumeFromReplay：分叉后自动推演仍可打到终局（N2 同种子同动作可复现）", () => {
    const full = playActions("m9-resume-autoplay", 25);
    const index = 12;
    const resumed = resumeFromReplay(full, index);
    const done = aiAutoPlay(resumed);
    expect(done.error).toBeNull();
    expect(done.session.state.phase).toBe("game_end");
    const replayed = replayGame(done.session.initial!, done.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(done.session.state));
    expect(done.session.replay.steps.length).toBeGreaterThan(index);
  }, 60_000);

  it("resumeFromReplay：越界/缺 initial/重放失败被拒并记错误日志，不改当前对局", () => {
    const ui = playActions("m9-resume-reject", 5);
    const total = ui.session.replay.steps.length;
    const before = ui.session;

    const low = resumeFromReplay(ui, -1);
    expect(low.error ?? "").toContain("回放步数越界");
    expect(low.session).toBe(before);
    expect(low.log.at(-1)?.text).toBe("从回放继续对局被拒绝");
    expect(low.log.at(-1)?.kind).toBe("error");

    const high = resumeFromReplay(ui, total + 1);
    expect(high.error ?? "").toContain("回放步数越界");
    expect(high.session).toBe(before);

    const noInitial = resumeFromReplay({ ...ui, session: { ...before, initial: undefined } }, 1);
    expect(noInitial.error ?? "").toContain("缺少可重放的初始状态");
    expect(noInitial.log.at(-1)?.text).toBe("从回放继续对局被拒绝");

    // 篡改前缀步骤（actionId 与 spec 不一致）⇒ 重放失败被拒
    const tampered = {
      ...ui,
      session: {
        ...before,
        replay: {
          ...before.replay,
          steps: before.replay.steps.map((s, i) => (i === 1 ? { ...s, actionId: "tampered" } : s)),
        },
      },
    };
    const broken = resumeFromReplay(tampered, 2);
    expect(broken.error ?? "").toContain("重放失败");
    expect(broken.log.at(-1)?.text).toBe("从回放继续对局被拒绝");
    expect(broken.session.replay.steps).toHaveLength(total);
  });

  it("seekReplay 仍是只读：查看第 N 步不改会话/回放（与 resumeFromReplay 对照）", () => {
    const ui = playActions("m9-resume-seek-readonly", 15);
    const total = ui.session.replay.steps.length;
    const seeked = seekReplay(ui, 3);
    expect(seeked.session).toBe(ui.session);
    expect(seeked.session.replay.steps).toHaveLength(total);
    expect(seeked.report.replayFrame?.index).toBe(3);
    expect(llmIntentWindow(seeked.session.state)).toBe(llmIntentWindow(ui.session.state));
  });
});
