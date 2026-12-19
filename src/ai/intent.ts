import type { Point, TeamId, Weights } from "../engine/types";
import { DEFAULT_WEIGHTS } from "./utility";
import { assertObservationSafe, type Observation } from "./observation";
import { LlmProviderError, type LlmProvider } from "./llm";

/**
 * LLM 战术意图层（M5，v4 §4.5）。
 *
 * 唯一接触点：每个 Turning Point 开场一次，输入脱敏战况摘要
 * （VP / CP / 剩余 TP / 双方可见位置 / objective 分布），输出一段意图 + 权重调整。
 * 这一层只做两件事：构造安全摘要与校验 LLM 返回的 JSON。它不裁决规则、不改状态，
 * 也不读取敌方 order、骰点或随机种子（摘要直接从 Observation 构造）。
 */

export const LLM_WEIGHT_MIN = 0;
export const LLM_WEIGHT_MAX = 5;
export const LLM_INTENT_MAX_LENGTH = 500;
export const DEFAULT_LLM_TIMEOUT_MS = 4000;
export const LLM_MAX_OUTPUT_ATTEMPTS = 2;

export type IntentOutputFailureReason = "empty" | "invalid_json" | "invalid_schema";
export type IntentCallFailureReason =
  | "unavailable"
  | "provider_error"
  | "timeout"
  | IntentOutputFailureReason;
export type LlmFallbackReason = IntentCallFailureReason;

export interface ParsedIntent {
  intent: string;
  weights: Weights;
}

export type IntentParseResult =
  | { ok: true; value: ParsedIntent }
  | { ok: false; reason: IntentOutputFailureReason; error: string };

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundPoint(p: Point): Point {
  return { x: round2(p.x), y: round2(p.y) };
}

export interface SummaryOperativeView {
  id: string;
  position: Point;
  woundsCurrent: number;
  woundsMax: number;
}

export interface SummaryObjectiveView {
  id: string;
  kind: "primary" | "secondary";
  center: Point;
  controller: TeamId | null;
  controlledTps: Record<TeamId, number>;
}

/**
 * 发给 LLM 的脱敏战况摘要。只含公开信息：
 * - 不含敌方 order、敌方隐藏台账、规则原文、骰点与随机种子；
 * - 位置限定在已部署且仍在场的干员；objective 只给中心/控制方/控制时长。
 */
export interface TacticalSummary {
  phase: "turning_point";
  tp: number;
  turnsRemaining: number;
  perspective: TeamId;
  teams: TeamId[];
  vp: Record<TeamId, number>;
  cp: Record<TeamId, number>;
  myOperatives: SummaryOperativeView[];
  enemyOperatives: SummaryOperativeView[];
  objectives: SummaryObjectiveView[];
}

export function buildTacticalSummary(obs: Observation): TacticalSummary {
  assertObservationSafe(obs);
  const myOperatives = obs.myOperatives
    .filter((o) => o.deployed && o.woundsCurrent > 0)
    .map((o) => ({
      id: o.id,
      position: roundPoint(o.position),
      woundsCurrent: o.woundsCurrent,
      woundsMax: o.woundsMax,
    }));
  const enemyOperatives = obs.enemyOperatives
    .filter((o) => o.deployed && o.woundsCurrent > 0)
    .map((o) => ({
      id: o.id,
      position: roundPoint(o.position),
      woundsCurrent: o.woundsCurrent,
      woundsMax: o.woundsMax,
    }));
  const objectives: SummaryObjectiveView[] = obs.objectives.map((obj) => {
    const n = Math.max(1, obj.zone.length);
    const center: Point = {
      x: round2(obj.zone.reduce((sum, p) => sum + p.x, 0) / n),
      y: round2(obj.zone.reduce((sum, p) => sum + p.y, 0) / n),
    };
    return {
      id: obj.id,
      kind: obj.kind,
      center,
      controller: obj.controller,
      controlledTps: { ...obj.controlledTps },
    };
  });
  return {
    phase: "turning_point",
    tp: obs.tp,
    turnsRemaining: Math.max(0, obs.params.turningPoints - obs.tp + 1),
    perspective: obs.perspective,
    teams: [...obs.teams],
    vp: { ...obs.vp },
    cp: { ...obs.cp },
    myOperatives,
    enemyOperatives,
    objectives,
  };
}

const SUMMARY_FORBIDDEN_KEYS = new Set([
  "order",
  "seed",
  "rng",
  "drawn",
  "rngDraws",
  "dice",
  "rolls",
  "rollResults",
  "activationStarted",
  "aplSpent",
  "actionsUsed",
  "weaponsUsed",
  "weaponUses",
]);

/** 运行时防泄漏断言：摘要任意层级不得出现隐藏字段/骰子/种子键。 */
export function assertTacticalSummarySafe(summary: TacticalSummary): void {
  const visit = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (SUMMARY_FORBIDDEN_KEYS.has(key)) {
          throw new Error(`LLM 战况摘要泄漏了隐藏字段 ${path}.${key}`);
        }
        visit(child, `${path}.${key}`);
      }
    }
  };
  visit(summary, "summary");
}

export function buildIntentPrompt(summary: TacticalSummary): { system: string; user: string } {
  assertTacticalSummarySafe(summary);
  const allowedKeys = Object.keys(DEFAULT_WEIGHTS).join(", ");
  const system =
    "你是 Kill Team 对局的战术意图顾问。只输出一个 JSON 对象，不要 Markdown 代码块、不要额外文字。" +
    "格式固定为 {\"intent\":\"一句中文战术意图\",\"weights\":{...}}。" +
    `weights 只能使用这些键：${allowedKeys}；每个值必须是 ${LLM_WEIGHT_MIN} 到 ${LLM_WEIGHT_MAX} 的有限数字（未给出的键使用默认权重）。` +
    "意图字符串不能为空且不超过 500 字符。输入只是脱敏战况摘要；不要索取隐藏信息，不输出规则原文。";
  return { system, user: JSON.stringify(summary) };
}

function fail(reason: IntentOutputFailureReason, error: string): IntentParseResult {
  return { ok: false, reason, error };
}

/** 严格解析并校验 LLM 输出；空串、非法 JSON、字段/权重不合法都返回失败原因。 */
export function parseIntentResponse(raw: unknown): IntentParseResult {
  if (typeof raw !== "string") return fail("invalid_json", "LLM 输出不是字符串");
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fail("empty", "LLM 返回空串");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return fail("invalid_json", `LLM 输出不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fail("invalid_schema", "LLM 输出顶层必须是 JSON 对象");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.intent !== "string") {
    return fail("invalid_schema", "LLM 输出缺少字符串 intent");
  }
  const intent = record.intent.trim();
  if (intent.length === 0) return fail("invalid_schema", "LLM 意图字符串为空");
  if (intent.length > LLM_INTENT_MAX_LENGTH) {
    return fail("invalid_schema", `LLM 意图字符串超过 ${LLM_INTENT_MAX_LENGTH} 字符`);
  }
  if (/[\u0000-\u001f\u007f]/.test(intent)) {
    return fail("invalid_schema", "LLM 意图字符串包含控制字符");
  }
  const rawWeights = record.weights;
  if (rawWeights === null || typeof rawWeights !== "object" || Array.isArray(rawWeights)) {
    return fail("invalid_schema", "LLM 输出缺少对象 weights");
  }
  const weights: Weights = {};
  for (const [key, value] of Object.entries(rawWeights as Record<string, unknown>)) {
    if (!Object.hasOwn(DEFAULT_WEIGHTS, key)) {
      return fail("invalid_schema", `LLM 返回了未知权重项 ${key}`);
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return fail("invalid_schema", `权重 ${key} 必须是有限数字`);
    }
    if (value < LLM_WEIGHT_MIN || value > LLM_WEIGHT_MAX) {
      return fail(
        "invalid_schema",
        `权重 ${key}=${value} 超出允许范围 ${LLM_WEIGHT_MIN}..${LLM_WEIGHT_MAX}`,
      );
    }
    weights[key] = value;
  }
  return { ok: true, value: { intent, weights } };
}

export interface IntentRequestOptions {
  /** 单次提供商调用超时（毫秒）。 */
  timeoutMs?: number;
  /** 最多尝试次数；默认 2（输出格式错误时丢弃重试一次）。 */
  maxAttempts?: number;
}

export interface IntentRequestResult {
  ok: boolean;
  intent: string | null;
  /** 成功时为原始（已校验）权重；失败时为空对象。 */
  weights: Weights;
  /** 失败退回默认权重时为 true。 */
  fallback: boolean;
  reason?: IntentCallFailureReason;
  error?: string;
  attempts: number;
}

class IntentTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`LLM 调用超时（${timeoutMs}ms）`);
    this.name = "IntentTimeoutError";
  }
}

function isRetryableOutputFailure(reason: IntentOutputFailureReason): boolean {
  return reason === "empty" || reason === "invalid_json" || reason === "invalid_schema";
}

/**
 * 调用提供商并做 schema 校验。v4 §4.5 / R6：
 * - 输出格式错误（空串 / 非法 JSON / schema 不合法）丢弃并重试一次，仍失败则退回默认权重；
 * - 超时与提供商错误不重试，直接退回默认权重（避免把延迟翻倍）；
 * - 任何失败都返回 `fallback: true`，由调用方写日志并继续对局（N1）。
 */
export async function requestTacticalIntent(
  provider: LlmProvider,
  obs: Observation,
  options: IntentRequestOptions = {},
): Promise<IntentRequestResult> {
  const timeoutMs =
    typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_LLM_TIMEOUT_MS;
  const maxAttempts =
    typeof options.maxAttempts === "number" &&
    Number.isInteger(options.maxAttempts) &&
    options.maxAttempts >= 1
      ? options.maxAttempts
      : LLM_MAX_OUTPUT_ATTEMPTS;

  const summary = buildTacticalSummary(obs);
  const { system, user } = buildIntentPrompt(summary);
  const requestBudget =
    typeof provider.requestBudget === "number" &&
    Number.isInteger(provider.requestBudget) &&
    provider.requestBudget >= 1
      ? provider.requestBudget
      : 1;
  // 备选链会在内部按 timeoutMs 给每个提供商单独计时；外层超时放宽到总预算，
  // 避免主模型卡死时直接把整个备选链一起中止。
  const outerTimeoutMs = timeoutMs * requestBudget;

  let attempts = 0;
  let lastReason: IntentCallFailureReason = "provider_error";
  let lastError = "LLM 调用失败";

  while (attempts < maxAttempts) {
    attempts += 1;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new IntentTimeoutError(outerTimeoutMs));
      }, outerTimeoutMs);
    });

    let raw: string;
    try {
      const providerPromise = Promise.resolve().then(() =>
        provider.complete({ system, user, signal: controller.signal, timeoutMs }),
      );
      const result = await Promise.race([providerPromise, timeoutPromise]);
      if (timer !== undefined) clearTimeout(timer);
      raw = result;
    } catch (error) {
      if (timer !== undefined) clearTimeout(timer);
      if (
        error instanceof IntentTimeoutError ||
        (error instanceof LlmProviderError && error.kind === "timeout") ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        return {
          ok: false,
          intent: null,
          weights: {},
          fallback: true,
          reason: "timeout",
          error: error instanceof Error ? error.message : "LLM 调用超时",
          attempts,
        };
      }
      lastReason = "provider_error";
      lastError = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        intent: null,
        weights: {},
        fallback: true,
        reason: lastReason,
        error: lastError,
        attempts,
      };
    }

    const parsed = parseIntentResponse(raw);
    if (parsed.ok) {
      return {
        ok: true,
        intent: parsed.value.intent,
        weights: parsed.value.weights,
        fallback: false,
        attempts,
      };
    }
    lastReason = parsed.reason;
    lastError = parsed.error;
    if (!isRetryableOutputFailure(parsed.reason)) break;
  }

  return {
    ok: false,
    intent: null,
    weights: {},
    fallback: true,
    reason: lastReason,
    error: lastError,
    attempts,
  };
}
