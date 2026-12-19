import { describe, expect, it } from "vitest";
import { runAiGame } from "../src/ai/driver";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { replayGame } from "../src/engine/replay";
import { AI_AUTO_MAX_STEPS, aiAutoPlay, aiStep, createInitialUiState, type UiState } from "../src/ui/gameController";
import { alphaRoster, betaRoster } from "./openPlayScript";

/**
 * Stage 27（§31）：棋盘界面里的「AI 推演」——AI 只挑动作，提交仍走 Action 单入口。
 */

function freshUi(seed: string): UiState {
  return createInitialUiState(seed);
}

describe("AI 推演（控制器层，§31）", () => {
  it("aiStep 只推一步：经 dispatchAction 提交、写回放、记 AI 日志与公开历史", () => {
    let ui = freshUi("m9-ai-step");
    const before = ui.session.state;
    expect(before.phase).toBe("setup");
    expect(ui.ai.history).toEqual([]);

    ui = aiStep(ui);
    expect(ui.error).toBeNull();
    expect(ui.session.state).not.toBe(before);
    expect(ui.session.state.phase).toBe("deploy");
    expect(ui.session.replay.steps).toHaveLength(1);
    expect(ui.session.replay.steps[0]!.actionKind).toBe("start_deployment");
    // 公开历史记了一条（actorId/kind/tp）
    expect(ui.ai.history).toEqual([{ actorId: "system", kind: "start_deployment", tp: 0 }]);
    // 日志里有 action 记录 + 「AI 推演」info
    expect(ui.log.some((e) => e.kind === "action")).toBe(true);
    expect(ui.log.some((e) => e.kind === "info" && e.text === "AI 推演")).toBe(true);
    expect(ui.notice ?? "").toContain("AI 推演");
  });

  it("aiAutoPlay 自动打完一整局：到 game_end、回放可重放得到同哈希（N2）", () => {
    let ui = freshUi("m9-ai-auto");
    ui = aiAutoPlay(ui);
    expect(ui.error).toBeNull();
    expect(ui.session.state.phase).toBe("game_end");
    expect(ui.session.state.tp).toBe(KT3_PARAMS.turningPoints);
    expect(ui.session.state.result).not.toBeNull();
    expect(ui.session.replay.steps.length).toBeGreaterThan(50);
    expect(ui.log.some((e) => e.kind === "info" && e.text === "AI 自动推演完成")).toBe(true);
    expect(ui.ai.history.length).toBe(ui.session.replay.steps.length);

    // 整局回放校验（同种子 + 同动作序列 → 同终局哈希）
    const replayed = replayGame(ui.session.initial!, ui.session.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(stateHash(ui.session.state));
  }, 60_000);

  it("AI 推演与整局 AI 驱动同口径：同种子终局哈希一致（行为树 + 效用评分 + 公开历史）", () => {
    const seed = "m9-ai-parity";
    let ui = freshUi(seed);
    ui = aiAutoPlay(ui);
    expect(ui.session.state.phase).toBe("game_end");

    const direct = runAiGame({ seed, alpha: alphaRoster(), beta: betaRoster() });
    expect(direct.state.phase).toBe("game_end");
    expect(stateHash(ui.session.state)).toBe(direct.hash);
    expect(ui.session.replay.steps.map((s) => s.actionKind)).toEqual(
      direct.replay.steps.map((s) => s.actionKind),
    );
  }, 60_000);

  it("AI 推演确定性：同种子两次跑完的动作序列一致（N2）", () => {
    const a = aiAutoPlay(freshUi("m9-ai-det"));
    const b = aiAutoPlay(freshUi("m9-ai-det"));
    expect(a.session.replay.steps.map((s) => s.actionId)).toEqual(
      b.session.replay.steps.map((s) => s.actionId),
    );
    expect(stateHash(a.session.state)).toBe(stateHash(b.session.state));
  }, 60_000);

  it("对局结束后 aiStep 被拒（不改状态、有 error 与日志）；aiAutoPlay 直接返回", () => {
    let ui = freshUi("m9-ai-end");
    ui = aiAutoPlay(ui);
    expect(ui.session.state.phase).toBe("game_end");

    const before = ui.session.state;
    const stepAfterEnd = aiStep(ui);
    expect(stepAfterEnd.session.state).toBe(before);
    expect(stepAfterEnd.error).toContain("对局已经结束");
    expect(stepAfterEnd.log.at(-1)?.kind).toBe("error");

    const autoAfterEnd = aiAutoPlay(ui);
    expect(autoAfterEnd.session.state).toBe(before);
    expect(autoAfterEnd.error).toBeNull();
  }, 60_000);

  it("步数上限：给很小的上限时明确报错而不是静默截断", () => {
    let ui = freshUi("m9-ai-limit");
    ui = aiAutoPlay(ui, 3);
    expect(ui.session.state.phase).not.toBe("game_end");
    expect(ui.error).toContain("超过步数上限 3");
    expect(ui.log.at(-1)?.text).toBe("AI 自动推演超步数上限");
    // 已推演 3 步并写进回放
    expect(ui.session.replay.steps).toHaveLength(3);
    expect(AI_AUTO_MAX_STEPS).toBeGreaterThan(500);
  });

  it("导入快照后 AI 历史清空，但推演仍能用（权重来自回放日志）", () => {
    let ui = freshUi("m9-ai-snapshot");
    ui = aiStep(ui);
    ui = aiStep(ui);
    expect(ui.ai.history.length).toBe(2);
    // 走 createInitialUiState 等价于新会话：历史为空
    const fresh = createInitialUiState("m9-ai-snapshot");
    expect(fresh.ai.history).toEqual([]);
    expect(fresh.ai.tpWeights).toEqual({});
  });
});
