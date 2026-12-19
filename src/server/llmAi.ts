import { runAiGameAsync, type AiGameResult } from "../ai/driver";
import { defaultAlphaRoster, defaultBetaRoster } from "../data/defaultRosters";
import { KT3_PARAMS } from "../engine/params";
import type { LlmSettingsService } from "./llmService";

/**
 * 服务端 AI 自演（M9 打磨，§30）：用已保存的 LLM 配置（`llm_assignment`）装配
 * 主模型 + 备选链，跑一局 AI 对 AI，返回可核对的摘要。
 *
 * 意义：验证「设置页存的配置 ⇒ 解密 ⇒ provider ⇒ `runAiGameAsync` ⇒
 * `ReplayLog.llmWeights`」整条链路真的通（而不只是各自单测通过）。
 *
 * 纪律：
 * - 没有任何可用提供商（未配置/无密钥/解密失败）时**不报错**，直接按 N1 的
 *   无 LLM 路径跑完（`llmUsed: false`，不发网络请求）；
 * - 有可用提供商时才在每个 TP 开场调用一次 LLM；失败自动退回默认权重（`llmFallbacks`）；
 * - 同种子 + 同 LLM 权重记录 ⇒ 终局哈希一致（N2）；返回摘要里带 `hash` 供核对。
 */

export interface ServerAiGameOptions {
  service: LlmSettingsService;
  seed: string;
  /** 任务指派用途（缺省 "firefight"）。 */
  purpose?: string;
  /** 单次 LLM 调用超时（毫秒，缺省 4000）。 */
  llmTimeoutMs?: number;
  /** 步数上限（缺省 5000）。 */
  maxSteps?: number;
  /** 关闭行为树（N1 验证用）。 */
  behaviorTree?: boolean;
}

export interface ServerAiGameSummary {
  seed: string;
  purpose: string;
  /** 实际纳入备选链的提供商 id（有密钥且可解密）；空数组 = 走无 LLM 路径。 */
  chain: string[];
  /** 被跳过的 id（缺密钥或未知）。 */
  skipped: string[];
  /** 是否真的带上了 LLM 提供商。 */
  llmUsed: boolean;
  hash: string;
  commits: number;
  decisions: number;
  fallbacks: number;
  llmFallbacks: number;
  phase: string;
  tp: number;
  /** 每个 TP 的 LLM 调用日志（无 LLM 时为空数组）。 */
  llmLog: AiGameResult["llmLog"];
  /** 回放日志里记录的权重键（无 LLM 时为空数组）。 */
  llmWeightTps: number[];
}

export async function runServerAiGame(options: ServerAiGameOptions): Promise<ServerAiGameSummary> {
  const purpose = options.purpose ?? "firefight";
  const { provider, chain, skipped } = options.service.resolveAssignmentProvider(purpose);

  const result = await runAiGameAsync(
    {
      seed: options.seed,
      alpha: defaultAlphaRoster(),
      beta: defaultBetaRoster(),
      params: KT3_PARAMS,
    },
    {
      ...(provider !== null ? { llm: provider } : {}),
      ...(options.llmTimeoutMs !== undefined ? { llmTimeoutMs: options.llmTimeoutMs } : {}),
      ...(options.maxSteps !== undefined ? { maxSteps: options.maxSteps } : {}),
      ...(options.behaviorTree !== undefined ? { behaviorTree: options.behaviorTree } : {}),
    },
  );

  return {
    seed: options.seed,
    purpose,
    chain,
    skipped,
    llmUsed: provider !== null,
    hash: result.hash,
    commits: result.commits,
    decisions: result.decisions,
    fallbacks: result.fallbacks,
    llmFallbacks: result.llmFallbacks,
    phase: result.state.phase,
    tp: result.state.tp,
    llmLog: result.llmLog,
    llmWeightTps: Object.keys(result.replay.llmWeights)
      .map(Number)
      .sort((a, b) => a - b),
  };
}
