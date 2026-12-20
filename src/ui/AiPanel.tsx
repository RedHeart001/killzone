"use client";

import { useGameStore } from "./gameStore";
import { buildAiLlmVM, buildAiTakeoverVM } from "./viewModel";

/**
 * AI 推演面板（M9 打磨，§31 / Stage 34 §39 / Stage 35 §40）。
 *
 * - 「AI 推演一步」：AI 只**挑**一个动作，提交仍经 `gameStore.aiStep → gameController.aiStep
 *   → dispatchAction → engineBridge.applyAction → commit`（Action 单入口不变）；
 * - 「AI 自动推演」：接管关闭时循环推演到 `game_end`；接管某一阵营时只推进该阵营的回合，
 *   停在人类阵营回合或终局（有步数上限，超限会明确报错）；
 * - 「AI 接管阵营」：关闭 / 单一阵营；开启后 AI 只替被接管阵营行动，另一方由玩家操作；
 * - 「LLM 战术意图接管」：开启后在每个 TP 开场经 `POST /api/llm/board-intent`（用服务端已保存的
 *   配置）请求一次意图/权重；只上送脱敏摘要，生效权重写入 `ReplayLog.llmWeights`，
 *   无配置或失败时按 N1 退回默认权重；关闭时不发任何网络请求（行为与 Stage 34 一致）。
 */
export function AiPanel() {
  const aiStep = useGameStore((s) => s.aiStep);
  const aiAutoPlay = useGameStore((s) => s.aiAutoPlay);
  const setAiControl = useGameStore((s) => s.setAiControl);
  const setAiLlmEnabled = useGameStore((s) => s.setAiLlmEnabled);
  const requestLlmIntent = useGameStore((s) => s.requestLlmIntent);
  const aiLlmStep = useGameStore((s) => s.aiLlmStep);
  const aiLlmAutoPlay = useGameStore((s) => s.aiLlmAutoPlay);
  const state = useGameStore((s) => s.session.state);
  const aiControl = useGameStore((s) => s.aiControl);
  const aiLlmEnabled = useGameStore((s) => s.aiLlmEnabled);
  const aiLlmPendingTp = useGameStore((s) => s.aiLlmPendingTp);
  const aiLlmLast = useGameStore((s) => s.aiLlmLast);
  const replayWeights = useGameStore((s) => s.session.replay.llmWeights);
  const takeover = buildAiTakeoverVM(state, aiControl);
  const llm = buildAiLlmVM(state, {
    enabled: aiLlmEnabled,
    pendingTp: aiLlmPendingTp,
    last: aiLlmLast,
    recordedTps: Object.keys(replayWeights).map(Number),
  });
  const finished = state.phase === "game_end";
  const takeoverOff = takeover.control === "off";

  return (
    <section className="panel ai-panel" aria-label="AI 推演" data-testid="ai-panel">
      <div className="panel-head">
        <h3>AI 推演</h3>
        <span className="panel-hint">
          {llm.enabled ? "行为树 + 效用评分 + LLM 战术意图" : "行为树 + 效用评分（无 LLM）"}
        </span>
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
      <div className="ai-control-row">
        <label htmlFor="ai-llm-toggle">LLM 战术意图接管</label>
        <input
          id="ai-llm-toggle"
          data-testid="ai-llm-toggle"
          type="checkbox"
          checked={llm.enabled}
          onChange={(event) => setAiLlmEnabled(event.target.checked)}
        />
        <button
          type="button"
          className="btn btn-small"
          data-testid="ai-llm-intent-btn"
          disabled={!llm.canRequest}
          onClick={() => void requestLlmIntent()}
        >
          {llm.pending ? "请求中…" : "请求 LLM 意图"}
        </button>
      </div>
      <p className="panel-hint" data-testid="ai-llm-status">
        {llm.statusText}
      </p>
      {llm.lastText ? (
        <p className="panel-hint" data-testid="ai-llm-last">
          {llm.lastText}
        </p>
      ) : null}
      <p className="panel-hint" data-testid="ai-llm-weights">
        {llm.weightsText}
      </p>
      <div className="ai-actions">
        <button
          type="button"
          className="btn btn-small"
          data-testid="ai-step-btn"
          disabled={finished || llm.pending}
          onClick={() => {
            if (aiLlmEnabled) void aiLlmStep();
            else aiStep();
          }}
        >
          AI 推演一步
        </button>
        <button
          type="button"
          className="btn btn-small"
          data-testid="ai-auto-btn"
          disabled={finished || llm.pending}
          onClick={() => {
            if (aiLlmEnabled) void aiLlmAutoPlay();
            else aiAutoPlay();
          }}
        >
          {takeoverOff ? "AI 自动推演到终局" : "AI 自动推演到人类回合/终局"}
        </button>
      </div>
      <p className="panel-hint" data-testid="ai-hint">
        {finished
          ? "对局已结束；可点「新开一局」或导入快照再来。"
          : takeoverOff
            ? llm.enabled
              ? "同一种子 + 同一局面 + 同一 LLM 权重 ⇒ AI 选的动作一致（N2）；每一步仍经 Action 单入口提交。"
              : "同一种子 + 同一局面 ⇒ AI 选的动作一致（N2）；每一步仍经 Action 单入口提交。"
            : `AI 接管 ${takeover.controlLabel}：只推进 ${takeover.controlLabel} 的回合，停在人类回合或终局；${llm.enabled ? "LLM 意图仅替换效用权重，" : ""}每一步仍经 Action 单入口提交。`}
      </p>
    </section>
  );
}
