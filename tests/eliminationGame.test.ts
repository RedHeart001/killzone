import { afterEach, describe, expect, it, vi } from "vitest";
import { runAiGame } from "../src/ai/driver";
import { auditState } from "../src/engine/audit";
import { replayGame } from "../src/engine/replay";
import { ctx } from "./fixtures";
import { alphaRoster, betaRoster } from "./openPlayScript";

/** 固定种子的真实整局：实心决斗场 + 完整 KT3 动作，本地 AI 双方走合法 Action 到全灭终局。 */
afterEach(() => { vi.restoreAllMocks(); });
describe("3D 全灭决斗固定种子整局", () => {
  it("本地规则 AI 可打完 TP4 之后的对局，终局按 elimination 封存并可重放", () => {
    const fetchSpy = vi.fn();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      const seed = "arena-probe-1";
      const result = runAiGame({ seed, alpha: alphaRoster(), beta: betaRoster(), eliminationRules: { version: 1 } });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.state.phase).toBe("game_end");
      expect(result.state.result?.basis).toBe("elimination");
      expect(result.state.result?.eliminationRuleVersion).toBe(1);
      expect(result.state.result?.winner).toBe("beta");
      expect(result.state.result?.outcome).toBe("win");
      expect(result.state.tp).toBeGreaterThan(4);
      expect(result.state.result?.tp).toBe(result.state.tp);
      expect(result.state.result?.vp).toEqual({ alpha: 0, beta: 0 });
      expect(result.state.eliminationRules).toEqual({ version: 1 });
      expect(result.state.eliminationArena?.id).toBe("echo-foundry-neutral-v1");
      expect(result.start.eliminationArena).toEqual(result.state.eliminationArena);
      expect(result.llmLog).toEqual([]);
      expect(result.replay.llmWeights).toEqual({});
      expect(result.commits).toBe(result.steps.length);
      expect(result.commits).toBeGreaterThan(100);
      expect(result.fallbacks).toBe(0);
      expect(auditState(result.state, ctx.params).errors).toEqual([]);
      // 从原始开局仅重放真实提交日志，必须重现同终局哈希（不含镜头/渲染信息）。
      const replayed = replayGame(result.start, result.replay, ctx.params);
      expect(replayed.state.phase).toBe("game_end");
      expect(replayed.state.result).toEqual(result.state.result);
      expect(replayed.hashes[replayed.hashes.length - 1]).toBe(result.hash);
    } finally {
      globalThis.fetch = originalFetch;
    }
  }, 60000);
});
