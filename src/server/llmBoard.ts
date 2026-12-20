import {
  parseTacticalSummary,
  requestTacticalIntentFromSummary,
  type BoardIntentResult,
  type IntentRequestResult,
  type TacticalSummary,
} from "../ai/intent";
import { LlmSettingsError, type LlmSettingsService } from "./llmService";

/**
 * 服务端棋盘 LLM 战术意图（Stage 35，§40）：用已保存的 LLM 配置
 * （`llm_assignment`）为**当前棋盘会话**请求一次 TP 开场的战术意图与权重覆盖。
 *
 * 纪律：
 * - 客户端只上送脱敏 `TacticalSummary`；服务端必须用 `parseTacticalSummary`
 *   重新校验/重建，任何隐藏字段（seed/order/骰点等）、未知字段或越界值都 400 拒绝；
 * - 没有任何可用提供商（未配置/无密钥/解密失败）时**不报错、不发网络请求**，
 *   直接返回 `llmUsed: false` + `fallback: true`（reason `unavailable`），客户端按 N1 用默认权重；
 * - 有提供商时才调用 `requestTacticalIntentFromSummary`；格式错误重试一次、超时/提供商错误
 *   直接回退（同为 `fallback: true`），绝不让 LLM 失败阻断对局；
 * - 不裁决规则、不改 `GameState`：返回的权重由客户端记录到 `ReplayLog.llmWeights`，
 *   AI 仍只从引擎合法动作里挑，提交仍走 Action 单入口。
 */

export interface BoardIntentOptions {
  service: LlmSettingsService;
  /** 客户端上送的原始摘要（未校验；服务端内部重新校验/重建）。 */
  summary: unknown;
  /** 任务指派用途（缺省 "firefight"）。 */
  purpose?: string;
  /** 单次提供商调用超时（毫秒，缺省 4000）。 */
  timeoutMs?: number;
  /** 输出格式错误最多尝试次数（缺省 2）。 */
  maxAttempts?: number;
  /** 调用方取消信号（Stage 38，§43；路由传 `request.signal`）。 */
  signal?: AbortSignal;
}

function validateSummary(raw: unknown): TacticalSummary {
  const parsed = parseTacticalSummary(raw);
  if (!parsed.ok) {
    throw new LlmSettingsError("BAD_INPUT", `摘要校验失败：${parsed.error}`);
  }
  return parsed.value;
}

export async function requestBoardIntent(options: BoardIntentOptions): Promise<BoardIntentResult> {
  const summary = validateSummary(options.summary);
  const purpose = options.purpose ?? "firefight";
  const { provider, chain, skipped } = options.service.resolveAssignmentProvider(purpose);

  if (provider === null) {
    return {
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "unavailable",
      error: "未配置可用的 LLM 提供商；按 N1 使用默认权重（未发网络请求）",
      attempts: 0,
      llmUsed: false,
      provider: null,
      chain,
      skipped,
      tp: summary.tp,
      perspective: summary.perspective,
      elapsedMs: 0,
    };
  }

  const t0 = performance.now();
  let result: IntentRequestResult;
  try {
    result = await requestTacticalIntentFromSummary(provider, summary, {
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    });
  } catch (error) {
    // 意图层任何意外异常都只降级为默认权重，绝不让 LLM 挂掉对局（N1）。
    result = {
      ok: false,
      intent: null,
      weights: {},
      fallback: true,
      reason: "provider_error",
      error: error instanceof Error ? error.message : String(error),
      attempts: 0,
    };
  }
  const elapsedMs = performance.now() - t0;

  return {
    ok: result.ok,
    intent: result.intent,
    weights: result.weights,
    fallback: result.fallback,
    ...(result.reason !== undefined ? { reason: result.reason } : {}),
    ...(result.error !== undefined ? { error: result.error } : {}),
    attempts: result.attempts,
    llmUsed: true,
    provider: provider.name,
    chain,
    skipped,
    tp: summary.tp,
    perspective: summary.perspective,
    elapsedMs,
  };
}
