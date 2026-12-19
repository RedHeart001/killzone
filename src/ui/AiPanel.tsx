"use client";

import { useGameStore } from "./gameStore";

/**
 * AI 推演面板（M9 打磨，§31）。
 *
 * - 「AI 推演一步」：AI 只**挑**一个动作，提交仍经 `gameStore.aiStep → gameController.aiStep
 *   → dispatchAction → engineBridge.applyAction → commit`（Action 单入口不变）；
 * - 「AI 自动推演到终局」：循环推演到 `game_end`（有步数上限，超限会明确报错）；
 * - 用的是 M4/M5 的行为树 + 效用评分 + §27 的公开历史信念；不带 LLM（带 LLM 的自演在
 *   `/llm` 设置页的 `/api/llm/ai-game`）。
 */
export function AiPanel() {
  const aiStep = useGameStore((s) => s.aiStep);
  const aiAutoPlay = useGameStore((s) => s.aiAutoPlay);
  const phase = useGameStore((s) => s.session.state.phase);

  const finished = phase === "game_end";

  return (
    <section className="panel ai-panel" aria-label="AI 推演" data-testid="ai-panel">
      <div className="panel-head">
        <h3>AI 推演</h3>
        <span className="panel-hint">行为树 + 效用评分（无 LLM）</span>
      </div>
      <div className="ai-actions">
        <button
          type="button"
          className="btn btn-small"
          data-testid="ai-step-btn"
          disabled={finished}
          onClick={() => aiStep()}
        >
          AI 推演一步
        </button>
        <button
          type="button"
          className="btn btn-small"
          data-testid="ai-auto-btn"
          disabled={finished}
          onClick={() => aiAutoPlay()}
        >
          AI 自动推演到终局
        </button>
      </div>
      <p className="panel-hint" data-testid="ai-hint">
        {finished
          ? "对局已结束；可点「新开一局」或导入快照再来。"
          : "同一种子 + 同一局面 ⇒ AI 选的动作一致（N2）；每一步仍经 Action 单入口提交。"}
      </p>
    </section>
  );
}
