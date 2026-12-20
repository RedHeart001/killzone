"use client";

import { useGameStore } from "./gameStore";
import { buildAiTakeoverVM } from "./viewModel";

/**
 * AI 推演面板（M9 打磨，§31 / Stage 34 §39）。
 *
 * - 「AI 推演一步」：AI 只**挑**一个动作，提交仍经 `gameStore.aiStep → gameController.aiStep
 *   → dispatchAction → engineBridge.applyAction → commit`（Action 单入口不变）；
 * - 「AI 自动推演」：接管关闭时循环推演到 `game_end`；接管某一阵营时只推进该阵营的回合，
 *   停在人类阵营回合或终局（有步数上限，超限会明确报错）；
 * - 「AI 接管阵营」：关闭 / 单一阵营；开启后 AI 只替被接管阵营行动，另一方由玩家操作；
 * - 用的是 M4/M5 的行为树 + 效用评分 + §27 的公开历史信念；不带 LLM（带 LLM 的自演在
 *   `/llm` 设置页的 `/api/llm/ai-game`）。
 */
export function AiPanel() {
  const aiStep = useGameStore((s) => s.aiStep);
  const aiAutoPlay = useGameStore((s) => s.aiAutoPlay);
  const setAiControl = useGameStore((s) => s.setAiControl);
  const state = useGameStore((s) => s.session.state);
  const aiControl = useGameStore((s) => s.aiControl);
  const takeover = buildAiTakeoverVM(state, aiControl);
  const finished = state.phase === "game_end";
  const takeoverOff = takeover.control === "off";

  return (
    <section className="panel ai-panel" aria-label="AI 推演" data-testid="ai-panel">
      <div className="panel-head">
        <h3>AI 推演</h3>
        <span className="panel-hint">行为树 + 效用评分（无 LLM）</span>
      </div>
      <div className="ai-control-row">
        <label htmlFor="ai-control-select">AI 接管阵营</label>
        <select
          id="ai-control-select"
          data-testid="ai-control-select"
          value={takeover.control}
          onChange={(event) => setAiControl(event.target.value)}
        >
          {takeover.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <p className="panel-hint" data-testid="ai-control-status">
        {takeover.statusText}
      </p>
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
          {takeoverOff ? "AI 自动推演到终局" : "AI 自动推演到人类回合/终局"}
        </button>
      </div>
      <p className="panel-hint" data-testid="ai-hint">
        {finished
          ? "对局已结束；可点「新开一局」或导入快照再来。"
          : takeoverOff
            ? "同一种子 + 同一局面 ⇒ AI 选的动作一致（N2）；每一步仍经 Action 单入口提交。"
            : `AI 接管 ${takeover.controlLabel}：只推进 ${takeover.controlLabel} 的回合，停在人类回合或终局；每一步仍经 Action 单入口提交。`}
      </p>
    </section>
  );
}
