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
  | "cancelled"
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

const SUMMARY_KEYS = [
  "phase",
  "tp",
  "turnsRemaining",
  "perspective",
  "teams",
  "vp",
  "cp",
  "myOperatives",
  "enemyOperatives",
  "objectives",
] as const;

const SUMMARY_OPERATIVE_KEYS = ["id", "position", "woundsCurrent", "woundsMax"] as const;
const SUMMARY_OBJECTIVE_KEYS = [
  "id",
  "kind",
  "center",
  "controller",
  "controlledTps",
] as const;

export type TacticalSummaryParseResult =
  | { ok: true; value: TacticalSummary }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(record);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(record, key));
}

function isSafeText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxLength &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isSummaryPoint(value: unknown): value is Point {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["x", "y"]) &&
    isFiniteInRange(value.x, -10000, 10000) &&
    isFiniteInRange(value.y, -10000, 10000)
  );
}

function parseSummaryOperatives(
  raw: unknown,
  path: string,
): { ok: true; value: SummaryOperativeView[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length > 64) {
    return { ok: false, error: `${path} 必须是不超过 64 项的数组` };
  }
  const out: SummaryOperativeView[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = raw[index];
    const at = `${path}[${index}]`;
    if (!isRecord(item) || !hasExactKeys(item, SUMMARY_OPERATIVE_KEYS)) {
      return { ok: false, error: `${at} 字段集合不合法` };
    }
    const id = item.id;
    const position = item.position;
    const woundsCurrent = item.woundsCurrent;
    const woundsMax = item.woundsMax;
    if (!isSafeText(id, 64)) return { ok: false, error: `${at}.id 不合法` };
    if (!isSummaryPoint(position)) return { ok: false, error: `${at}.position 不合法` };
    if (
      typeof woundsCurrent !== "number" ||
      !Number.isInteger(woundsCurrent) ||
      woundsCurrent < 0 ||
      woundsCurrent > 1000
    ) {
      return { ok: false, error: `${at}.woundsCurrent 必须是 0..1000 的整数` };
    }
    if (
      typeof woundsMax !== "number" ||
      !Number.isInteger(woundsMax) ||
      woundsMax < 1 ||
      woundsMax > 1000
    ) {
      return { ok: false, error: `${at}.woundsMax 必须是 1..1000 的整数` };
    }
    if (woundsCurrent > woundsMax) {
      return { ok: false, error: `${at}.woundsCurrent 不能大于 woundsMax` };
    }
    out.push({
      id,
      position: { x: position.x, y: position.y },
      woundsCurrent,
      woundsMax,
    });
  }
  return { ok: true, value: out };
}

function parseSummaryTeamNumbers(
  raw: unknown,
  teams: string[],
  path: string,
  options: { requireAll: boolean; integer: boolean; max: number },
): { ok: true; value: Record<string, number> } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: `${path} 必须是对象` };
  const keys = Object.keys(raw);
  if (keys.some((key) => !teams.includes(key))) {
    return { ok: false, error: `${path} 含未知阵营键` };
  }
  if (options.requireAll && keys.length !== teams.length) {
    return { ok: false, error: `${path} 必须恰好包含阵营键 ${teams.join(", ")}` };
  }
  const out: Record<string, number> = {};
  for (const key of keys) {
    const value = raw[key];
    if (!isFiniteInRange(value, 0, options.max)) {
      return { ok: false, error: `${path}.${key} 必须是 0..${options.max} 的有限数字` };
    }
    if (options.integer && !Number.isInteger(value)) {
      return { ok: false, error: `${path}.${key} 必须是整数` };
    }
    out[key] = value;
  }
  return { ok: true, value: out };
}

function parseSummaryObjectives(
  raw: unknown,
  teams: string[],
): { ok: true; value: SummaryObjectiveView[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length > 64) {
    return { ok: false, error: "objectives 必须是不超过 64 项的数组" };
  }
  const out: SummaryObjectiveView[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = raw[index];
    const at = `objectives[${index}]`;
    if (!isRecord(item) || !hasExactKeys(item, SUMMARY_OBJECTIVE_KEYS)) {
      return { ok: false, error: `${at} 字段集合不合法` };
    }
    const id = item.id;
    const kind = item.kind;
    const center = item.center;
    const controller = item.controller;
    if (!isSafeText(id, 64)) return { ok: false, error: `${at}.id 不合法` };
    if (kind !== "primary" && kind !== "secondary") {
      return { ok: false, error: `${at}.kind 必须是 primary / secondary` };
    }
    if (!isSummaryPoint(center)) return { ok: false, error: `${at}.center 不合法` };
    if (controller !== null && (!isSafeText(controller, 64) || !teams.includes(controller))) {
      return { ok: false, error: `${at}.controller 必须是 null 或本局阵营` };
    }
    const controlledTps = parseSummaryTeamNumbers(item.controlledTps, teams, `${at}.controlledTps`, {
      requireAll: false,
      integer: true,
      max: 10000,
    });
    if (!controlledTps.ok) return controlledTps;
    out.push({
      id,
      kind,
      center: { x: center.x, y: center.y },
      controller,
      controlledTps: controlledTps.value,
    });
  }
  return { ok: true, value: out };
}

/**
 * 服务端校验客户端上送的脱敏摘要（Stage 35）：只接受固定字段集合与公开数据，
 * 任意层级出现 seed/order/骰点等隐藏字段、未知字段或越界值都拒绝。
 * 通过后返回**重建的纯对象**，不保留调用方对象上的原型/额外属性。
 */
export function parseTacticalSummary(raw: unknown): TacticalSummaryParseResult {
  if (!isRecord(raw)) return { ok: false, error: "摘要必须是 JSON 对象" };
  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return { ok: false, error: "摘要不可序列化" };
  }
  if (serialized.length > 20000) return { ok: false, error: "摘要过大（上限 20000 字符）" };
  try {
    assertTacticalSummarySafe(raw as unknown as TacticalSummary);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (!hasExactKeys(raw, SUMMARY_KEYS)) {
    return { ok: false, error: "摘要字段集合不合法（只能包含约定的公开字段）" };
  }
  if (raw.phase !== "turning_point") {
    return { ok: false, error: "摘要 phase 必须是 turning_point" };
  }
  const tp = raw.tp;
  if (typeof tp !== "number" || !Number.isInteger(tp) || tp < 0 || tp > 99) {
    return { ok: false, error: "摘要 tp 必须是 0..99 的整数" };
  }
  const turnsRemaining = raw.turnsRemaining;
  if (
    typeof turnsRemaining !== "number" ||
    !Number.isInteger(turnsRemaining) ||
    turnsRemaining < 0 ||
    turnsRemaining > 99
  ) {
    return { ok: false, error: "摘要 turnsRemaining 必须是 0..99 的整数" };
  }
  const teamsRaw = raw.teams;
  if (!Array.isArray(teamsRaw) || teamsRaw.length < 1 || teamsRaw.length > 8) {
    return { ok: false, error: "摘要 teams 必须是 1..8 项的数组" };
  }
  const teams: string[] = [];
  for (const team of teamsRaw) {
    if (!isSafeText(team, 64)) return { ok: false, error: "摘要 teams 含非法阵营 id" };
    if (teams.includes(team)) return { ok: false, error: `摘要 teams 含重复阵营 ${team}` };
    teams.push(team);
  }
  const perspective = raw.perspective;
  if (!isSafeText(perspective, 64) || !teams.includes(perspective)) {
    return { ok: false, error: "摘要 perspective 必须是本局阵营" };
  }
  const vp = parseSummaryTeamNumbers(raw.vp, teams, "vp", {
    requireAll: true,
    integer: true,
    max: 1_000_000,
  });
  if (!vp.ok) return vp;
  const cp = parseSummaryTeamNumbers(raw.cp, teams, "cp", {
    requireAll: true,
    integer: true,
    max: 1_000_000,
  });
  if (!cp.ok) return cp;
  const myOperatives = parseSummaryOperatives(raw.myOperatives, "myOperatives");
  if (!myOperatives.ok) return myOperatives;
  const enemyOperatives = parseSummaryOperatives(raw.enemyOperatives, "enemyOperatives");
  if (!enemyOperatives.ok) return enemyOperatives;
  const objectives = parseSummaryObjectives(raw.objectives, teams);
  if (!objectives.ok) return objectives;

  const summary: TacticalSummary = {
    phase: "turning_point",
    tp,
    turnsRemaining,
    perspective,
    teams,
    vp: vp.value,
    cp: cp.value,
    myOperatives: myOperatives.value,
    enemyOperatives: enemyOperatives.value,
    objectives: objectives.value,
  };
  assertTacticalSummarySafe(summary);
  return { ok: true, value: summary };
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
  /**
   * 调用方取消信号（Stage 38，§43）：被中止时立刻中止进行中的提供商调用并返回
   * `reason: "cancelled"`（不重试、不归类为超时/提供商错误）。
   */
  signal?: AbortSignal;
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

/** 调用方通过 `signal` 取消（Stage 38）：与超时区分，不重试。 */
class IntentCancelledError extends Error {
  constructor() {
    super("LLM 意图请求已被调用方取消（AbortSignal）");
    this.name = "IntentCancelledError";
  }
}

function isRetryableOutputFailure(reason: IntentOutputFailureReason): boolean {
  return reason === "empty" || reason === "invalid_json" || reason === "invalid_schema";
}

/**
 * 服务端对棋盘会话的意图响应（Stage 35）：客户端与服务端共用同一套结构校验。
 * `ok=false` 表示按 N1 退回默认权重；`llmUsed=false` 表示没有可用提供商（未发网络请求）。
 */
export interface BoardIntentResult {
  ok: boolean;
  intent: string | null;
  /** 成功时为原始（已校验）权重覆盖；失败时为空对象。 */
  weights: Weights;
  fallback: boolean;
  reason?: IntentCallFailureReason;
  error?: string;
  attempts: number;
  llmUsed: boolean;
  provider: string | null;
  chain: string[];
  skipped: string[];
  tp: number;
  perspective: TeamId;
  elapsedMs: number;
}

export type BoardIntentParseResult =
  | { ok: true; value: BoardIntentResult }
  | { ok: false; error: string };

const BOARD_INTENT_REASONS: readonly IntentCallFailureReason[] = [
  "unavailable",
  "provider_error",
  "timeout",
  "cancelled",
  "empty",
  "invalid_json",
  "invalid_schema",
];

const BOARD_INTENT_KEYS = new Set([
  "ok",
  "intent",
  "weights",
  "fallback",
  "reason",
  "error",
  "attempts",
  "llmUsed",
  "provider",
  "chain",
  "skipped",
  "tp",
  "perspective",
  "elapsedMs",
]);

function parseBoardIntentNames(
  raw: unknown,
  path: string,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length > 16) {
    return { ok: false, error: `${path} 必须是不超过 16 项的数组` };
  }
  const out: string[] = [];
  for (const item of raw) {
    if (!isSafeText(item, 100)) return { ok: false, error: `${path} 含非法条目` };
    out.push(item);
  }
  return { ok: true, value: out };
}

/**
 * 校验 `POST /api/llm/board-intent` 的响应体（Stage 35）：
 * 只接受固定字段与合法取值范围，拒绝未知字段（含 seed/order/骰点等隐藏字段名）、
 * 自相矛盾的 ok/fallback/weights 组合；通过后返回重构的纯对象。
 */
export function parseBoardIntentResult(raw: unknown): BoardIntentParseResult {
  if (!isRecord(raw)) return { ok: false, error: "意图响应必须是 JSON 对象" };
  for (const key of Object.keys(raw)) {
    if (!BOARD_INTENT_KEYS.has(key)) {
      return { ok: false, error: `意图响应含未知字段 ${key}` };
    }
  }
  const ok = raw.ok;
  if (typeof ok !== "boolean") return { ok: false, error: "意图响应 ok 必须是布尔值" };
  const fallback = raw.fallback;
  if (typeof fallback !== "boolean") return { ok: false, error: "意图响应 fallback 必须是布尔值" };
  const intentRaw = raw.intent;
  let intent: string | null;
  if (intentRaw === null) {
    intent = null;
  } else if (typeof intentRaw === "string") {
    const trimmed = intentRaw.trim();
    if (trimmed.length === 0) return { ok: false, error: "意图响应 intent 不能为空串" };
    if (trimmed.length > LLM_INTENT_MAX_LENGTH) {
      return { ok: false, error: `意图响应 intent 超过 ${LLM_INTENT_MAX_LENGTH} 字符` };
    }
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
      return { ok: false, error: "意图响应 intent 包含控制字符" };
    }
    intent = trimmed;
  } else {
    return { ok: false, error: "意图响应 intent 必须是字符串或 null" };
  }
  const rawWeights = raw.weights;
  if (!isRecord(rawWeights)) return { ok: false, error: "意图响应 weights 必须是对象" };
  const weights: Weights = {};
  for (const [key, value] of Object.entries(rawWeights)) {
    if (!Object.hasOwn(DEFAULT_WEIGHTS, key)) {
      return { ok: false, error: `意图响应 weights 含未知键 ${key}` };
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { ok: false, error: `意图响应权重 ${key} 必须是有限数字` };
    }
    if (value < LLM_WEIGHT_MIN || value > LLM_WEIGHT_MAX) {
      return {
        ok: false,
        error: `意图响应权重 ${key}=${value} 超出允许范围 ${LLM_WEIGHT_MIN}..${LLM_WEIGHT_MAX}`,
      };
    }
    weights[key] = value;
  }
  if (ok) {
    if (intent === null) return { ok: false, error: "意图响应 ok=true 时必须带非空 intent" };
    if (fallback) return { ok: false, error: "意图响应 ok=true 时 fallback 必须为 false" };
    if (raw.reason !== undefined || raw.error !== undefined) {
      return { ok: false, error: "意图响应 ok=true 时不得携带 reason/error" };
    }
  } else {
    if (intent !== null) return { ok: false, error: "意图响应 ok=false 时 intent 必须为 null" };
    if (!fallback) return { ok: false, error: "意图响应 ok=false 时 fallback 必须为 true" };
    if (Object.keys(weights).length > 0) {
      return { ok: false, error: "意图响应 ok=false 时 weights 必须为空对象" };
    }
  }
  let reason: IntentCallFailureReason | undefined;
  if (raw.reason !== undefined) {
    if (
      typeof raw.reason !== "string" ||
      !BOARD_INTENT_REASONS.includes(raw.reason as IntentCallFailureReason)
    ) {
      return { ok: false, error: "意图响应 reason 不在允许类别内" };
    }
    reason = raw.reason as IntentCallFailureReason;
  }
  let errorText: string | undefined;
  if (raw.error !== undefined) {
    if (typeof raw.error !== "string" || raw.error.length > 2000) {
      return { ok: false, error: "意图响应 error 必须是不超过 2000 字符的字符串" };
    }
    errorText = raw.error;
  }
  const attempts = raw.attempts;
  if (typeof attempts !== "number" || !Number.isInteger(attempts) || attempts < 0 || attempts > 10) {
    return { ok: false, error: "意图响应 attempts 必须是 0..10 的整数" };
  }
  const llmUsed = raw.llmUsed;
  if (typeof llmUsed !== "boolean") return { ok: false, error: "意图响应 llmUsed 必须是布尔值" };
  const providerRaw = raw.provider;
  let provider: string | null;
  if (providerRaw === null) provider = null;
  else if (typeof providerRaw === "string" && providerRaw.trim().length > 0 && providerRaw.length <= 200 && !/[\u0000-\u001f\u007f]/.test(providerRaw)) {
    provider = providerRaw;
  } else {
    return { ok: false, error: "意图响应 provider 必须是 null 或非空字符串" };
  }
  if (llmUsed !== (provider !== null)) {
    return { ok: false, error: "意图响应 llmUsed 与 provider 不一致" };
  }
  if (!llmUsed && (ok || !fallback || attempts !== 0)) {
    return { ok: false, error: "意图响应 llmUsed=false 时必须是无提供商回退（ok=false/fallback/attempts=0）" };
  }
  const chainParsed = parseBoardIntentNames(raw.chain, "chain");
  if (!chainParsed.ok) return chainParsed;
  const skippedParsed = parseBoardIntentNames(raw.skipped, "skipped");
  if (!skippedParsed.ok) return skippedParsed;
  const tp = raw.tp;
  if (typeof tp !== "number" || !Number.isInteger(tp) || tp < 0 || tp > 99) {
    return { ok: false, error: "意图响应 tp 必须是 0..99 的整数" };
  }
  const perspective = raw.perspective;
  if (!isSafeText(perspective, 64)) {
    return { ok: false, error: "意图响应 perspective 必须是非空阵营 id" };
  }
  const elapsedMs = raw.elapsedMs;
  if (typeof elapsedMs !== "number" || !Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return { ok: false, error: "意图响应 elapsedMs 必须是非负有限数字" };
  }
  const value: BoardIntentResult = {
    ok,
    intent,
    weights,
    fallback,
    ...(reason !== undefined ? { reason } : {}),
    ...(errorText !== undefined ? { error: errorText } : {}),
    attempts,
    llmUsed,
    provider,
    chain: chainParsed.value,
    skipped: skippedParsed.value,
    tp,
    perspective,
    elapsedMs,
  };
  return { ok: true, value };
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
  return requestTacticalIntentFromSummary(provider, buildTacticalSummary(obs), options);
}

/**
 * 与 `requestTacticalIntent` 同口径，但输入为**已构造并校验的脱敏摘要**
 * （Stage 35：服务端收到客户端上送的摘要、经 `parseTacticalSummary` 重建后再调用）。
 */
export async function requestTacticalIntentFromSummary(
  provider: LlmProvider,
  summary: TacticalSummary,
  options: IntentRequestOptions = {},
): Promise<IntentRequestResult> {
  assertTacticalSummarySafe(summary);
  const { system, user } = buildIntentPrompt(summary);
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
  const callerSignal = options.signal;

  const requestBudget =
    typeof provider.requestBudget === "number" &&
    Number.isInteger(provider.requestBudget) &&
    provider.requestBudget >= 1
      ? provider.requestBudget
      : 1;
  // 备选链会在内部按 timeoutMs 给每个提供商单独计时；外层超时放宽到总预算，
  // 避免主模型卡死时直接把整个备选链一起中止。
  const outerTimeoutMs = timeoutMs * requestBudget;

  const cancelledResult = (attempts: number): IntentRequestResult => ({
    ok: false,
    intent: null,
    weights: {},
    fallback: true,
    reason: "cancelled",
    error: "LLM 意图请求已被调用方取消（AbortSignal）",
    attempts,
  });
  if (callerSignal?.aborted) return cancelledResult(0);

  let attempts = 0;
  let lastReason: IntentCallFailureReason = "provider_error";
  let lastError = "LLM 调用失败";

  while (attempts < maxAttempts) {
    attempts += 1;
    if (callerSignal?.aborted) return cancelledResult(attempts - 1);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelListener: (() => void) | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new IntentTimeoutError(outerTimeoutMs));
      }, outerTimeoutMs);
      if (callerSignal) {
        cancelListener = (): void => {
          controller.abort();
          reject(new IntentCancelledError());
        };
        callerSignal.addEventListener("abort", cancelListener, { once: true });
      }
    });
    const cleanup = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      if (cancelListener) callerSignal?.removeEventListener("abort", cancelListener);
    };

    let raw: string;
    try {
      const providerPromise = Promise.resolve().then(() =>
        provider.complete({ system, user, signal: controller.signal, timeoutMs }),
      );
      const result = await Promise.race([providerPromise, timeoutPromise]);
      cleanup();
      raw = result;
    } catch (error) {
      cleanup();
      if (error instanceof IntentCancelledError) {
        // 调用方取消：不重试、不归类为超时/提供商错误（Stage 38）。
        return cancelledResult(attempts);
      }
      if (callerSignal?.aborted) return cancelledResult(attempts);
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
