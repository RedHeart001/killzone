import { hashJson } from "../engine/canonical";

/**
 * LLM 提供商配置与密钥台账（M9 打磨，§28）。
 *
 * 依据 v4 §5「模型配置入口」：设置页上半是提供商列表（名称、协议、地址、密钥尾号、
 * 最后一次连通性测试的结果与时间），**密钥单独存表：一个密文、一个尾号、一个指纹**
 * （指纹用于判断「这次提交的和库里的是不是同一把」）；连通性测试按类别回传
 * （连得上 / 密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时）。
 *
 * 本模块是**纯领域层**，不做 I/O、不联网：
 * - 配置校验、脱敏视图（永远不返回完整密钥，只给尾号与指纹）；
 * - 密钥台账：`SecretRecord { ciphertext, tail, fingerprint }`，指纹为
 *   `hashJson({ apiKey })` 的 SHA-256（判断同一把密钥）；密文由调用方注入的
 *   `SecretCipher`（`encrypt(plaintext) => ciphertext`）生成，本模块不写盘、不读环境变量、
 *   不内置加密算法（密钥材料与算法由调用方/服务端决定）；
 * - 连通性测试：给定一个可调用 `complete` 的提供商（由 llm.ts 的工厂按配置构造，可注入
 *   fetchImpl），跑一次最小探测并按 `LlmProviderErrorKind` 归类回传，**不吞类别**。
 *
 * 纪律：本层不 import UI/Next/React，不读写文件，不读环境变量密钥。
 */

export type LlmProtocol = "openai_compatible" | "anthropic";

export const LLM_PROTOCOLS: readonly LlmProtocol[] = ["openai_compatible", "anthropic"];

export interface LlmProviderConfig {
  /** 提供商 id（本地唯一，用于设置页与军表指派表引用）。 */
  id: string;
  /** 显示名。 */
  name: string;
  protocol: LlmProtocol;
  /** 接口基址（例如 https://api.openai.com/v1）；末尾斜杠会被去掉。 */
  baseUrl: string;
  /** 模型名。 */
  model: string;
  /** 请求超时（毫秒，正整数）。 */
  timeoutMs: number;
  /** 密钥尾号（最近 4 位）；绝不存完整密钥。 */
  keyTail: string | null;
}

/** 密钥台账记录：一个密文、一个尾号、一个指纹（v4 §5）。 */
export interface SecretRecord {
  /** 密文（由 SecretCipher 生成，格式见 encryptSecret）。 */
  ciphertext: string;
  /** 最近 4 位，用于设置页显示。 */
  tail: string;
  /** hashJson({ apiKey }) 的 SHA-256，用于判断「是不是同一把密钥」。 */
  fingerprint: string;
}

/** 连通性测试的按类别结果（v4 §5：连得上 / 密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时）。 */
export type ConnectivityCategory =
  | "ok"
  | "auth_failed"
  | "model_not_found"
  | "rate_limited"
  | "network_error"
  | "timed_out"
  | "bad_response"
  | "unknown_error";

export interface ConnectivityResult {
  category: ConnectivityCategory;
  ok: boolean;
  message: string;
  /** 测试耗时（毫秒）。 */
  elapsedMs: number;
}

export interface LlmProviderErrorLike {
  kind: string;
  message: string;
}

const ERROR_KIND_TO_CATEGORY: Record<string, ConnectivityCategory> = {
  auth: "auth_failed",
  model_not_found: "model_not_found",
  rate_limited: "rate_limited",
  timeout: "timed_out",
  network: "network_error",
  bad_response: "bad_response",
  unknown: "unknown_error",
};

export const CONNECTIVITY_LABELS: Record<ConnectivityCategory, string> = {
  ok: "连得上",
  auth_failed: "密钥不对",
  model_not_found: "模型名不存在",
  rate_limited: "被限流",
  network_error: "网络不通",
  timed_out: "超时",
  bad_response: "响应格式异常",
  unknown_error: "未知错误",
};

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** 校验一条提供商配置（不联网、不验密钥）。返回错误清单；空数组 = 合法。 */
export function validateLlmProviderConfig(config: LlmProviderConfig): string[] {
  const errors: string[] = [];
  if (!isNonEmptyString(config.id) || !/^[a-z0-9][a-z0-9_-]*$/i.test(config.id.trim())) {
    errors.push(`提供商 id 非法（应为字母数字_-）：${String(config.id)}`);
  }
  if (!isNonEmptyString(config.name)) errors.push(`提供商 ${config.id || "(无 id)"} 缺少 name`);
  if (!LLM_PROTOCOLS.includes(config.protocol)) {
    errors.push(`提供商 ${config.id} 的协议非法：${String(config.protocol)}（允许 ${LLM_PROTOCOLS.join(" / ")}）`);
  }
  if (!isNonEmptyString(config.baseUrl)) {
    errors.push(`提供商 ${config.id} 缺少 baseUrl`);
  } else {
    let url: URL | null = null;
    try {
      url = new URL(config.baseUrl);
    } catch {
      errors.push(`提供商 ${config.id} 的 baseUrl 不是合法 URL：${config.baseUrl}`);
    }
    if (url !== null && url.protocol !== "https:" && url.protocol !== "http:") {
      errors.push(`提供商 ${config.id} 的 baseUrl 协议必须是 http/https`);
    }
  }
  if (!isNonEmptyString(config.model)) errors.push(`提供商 ${config.id} 缺少 model`);
  if (!Number.isInteger(config.timeoutMs) || config.timeoutMs <= 0) {
    errors.push(`提供商 ${config.id} 的 timeoutMs 必须为正整数，收到 ${String(config.timeoutMs)}`);
  }
  if (config.keyTail !== null && (!/^[A-Za-z0-9]{1,4}$/.test(config.keyTail))) {
    errors.push(`提供商 ${config.id} 的 keyTail 应为 1..4 位字母数字或 null`);
  }
  return errors;
}

/** 密钥尾号：最近 4 位（不足 4 位取全部）；空串返回 null。 */
export function keyTailOf(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  if (trimmed === "") return null;
  return trimmed.slice(-4);
}

/** 密钥指纹：`hashJson({ apiKey })`（与快照/状态哈希同规范，可判断同一把密钥）。 */
export function keyFingerprint(apiKey: string): string {
  return hashJson({ apiKey });
}

/**
 * 密钥加密器接口：算法与密钥材料由调用方决定（本模块不内置加密实现、不读环境变量）。
 * 实现应满足 `decrypt(encrypt(x)) === x`；设置页只需要 `encrypt`。
 */
export interface SecretCipher {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/** 记录或判断某把密钥是否与库里的是同一把（指纹相同 ⇒ 跳过重写，v4 §5）。 */
export function secretMatches(record: SecretRecord | null | undefined, apiKey: string): boolean {
  if (!record) return false;
  return record.fingerprint === keyFingerprint(apiKey);
}

/** 构造密钥台账记录（不保存明文；密文由调用方给出的 cipher 生成）。 */
export function buildSecretRecord(
  apiKey: string,
  cipher: { encrypt(plaintext: string): string },
): SecretRecord {
  if (!isNonEmptyString(apiKey)) throw new LlmConfigError("密钥不能为空");
  return {
    ciphertext: cipher.encrypt(apiKey),
    tail: keyTailOf(apiKey) ?? "",
    fingerprint: keyFingerprint(apiKey),
  };
}

/** 设置页可展示的脱敏记录：永远不含完整密钥或密文。 */
export interface RedactedSecret {
  tail: string;
  fingerprint: string;
  /** 指纹前 8 位，供界面/日志里核对「是不是同一把」。 */
  fingerprintShort: string;
}

export function redactSecret(record: SecretRecord | null | undefined): RedactedSecret | null {
  if (!record) return null;
  return {
    tail: record.tail,
    fingerprint: record.fingerprint,
    fingerprintShort: record.fingerprint.slice(0, 8),
  };
}

export interface ProviderView {
  id: string;
  name: string;
  protocol: LlmProtocol;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** 已登记密钥的脱敏视图（含尾号与指纹短码）；未登记为 null。 */
  secret: RedactedSecret | null;
  lastTest: {
    category: ConnectivityCategory;
    label: string;
    ok: boolean;
    testedAt: number | null;
    elapsedMs: number | null;
    message: string | null;
  } | null;
}

/** 把配置 + 密钥台账记录 + 最后一次测试结果合成设置页视图（不含任何密文/明文密钥）。 */
export function buildProviderView(
  config: LlmProviderConfig,
  secret: SecretRecord | null,
  lastTest: Omit<NonNullable<ProviderView["lastTest"]>, "label"> | null,
): ProviderView {
  return {
    id: config.id,
    name: config.name,
    protocol: config.protocol,
    baseUrl: config.baseUrl,
    model: config.model,
    timeoutMs: config.timeoutMs,
    secret: redactSecret(secret),
    lastTest: lastTest
      ? { ...lastTest, label: CONNECTIVITY_LABELS[lastTest.category] }
      : null,
  };
}

/** 界面上可见的「提供商列表」：只含脱敏视图，不含密文与明文密钥。 */
export interface ProviderListView {
  providers: ProviderView[];
  /** 任务指派（按用途：主模型 / 备选链，id 顺序即优先级）；缺省空。 */
  assignments: { purpose: string; primaryId: string | null; fallbackIds: string[] }[];
}

/**
 * 把提供商错误归类为连通性类别（不吞原始类别，v4 §5）。
 * 不认识的对象归 `unknown_error`。
 */
export function classifyProviderError(error: unknown): ConnectivityCategory {
  if (error && typeof error === "object" && typeof (error as LlmProviderErrorLike).kind === "string") {
    const kind = (error as LlmProviderErrorLike).kind;
    return ERROR_KIND_TO_CATEGORY[kind] ?? "unknown_error";
  }
  if (error instanceof Error && error.name === "AbortError") return "timed_out";
  return "unknown_error";
}

export interface ConnectivityProbeInput {
  /** 构造好的提供商（可由 llm.ts 的工厂按配置 + fetchImpl 生成）。 */
  complete(request: { system: string; user: string; signal: AbortSignal; timeoutMs?: number }): Promise<string>;
  /** 测试超时（毫秒），缺省用配置的 timeoutMs。 */
  timeoutMs: number;
  /** 计时用（测试可注入固定时钟）。 */
  now?: () => number;
}

/**
 * 连通性测试：发一次最小探测请求，按类别回传结果（v4 §5）。
 * 不抛错——所有失败都归为类别 + message；超时用 AbortSignal 控制。
 */
export async function testConnectivity(input: ConnectivityProbeInput): Promise<ConnectivityResult> {
  const now = input.now ?? (() => Date.now());
  const startedAt = now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutMs = input.timeoutMs > 0 ? input.timeoutMs : 4000;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const timedOut = new Error("连通性测试超时");
      timedOut.name = "AbortError";
      reject(timedOut);
    }, timeoutMs);
  });
  try {
    const text = await Promise.race([
      input.complete({
        system: "连通性测试：只回一个字。",
        user: "ping",
        signal: controller.signal,
        timeoutMs,
      }),
      timeoutPromise,
    ]);
    const elapsedMs = Math.max(0, now() - startedAt);
    if (typeof text !== "string") {
      return {
        category: "bad_response",
        ok: false,
        message: "提供商返回了非字符串响应",
        elapsedMs,
      };
    }
    return {
      category: "ok",
      ok: true,
      message: `连得上（返回 ${text.length} 字符）`,
      elapsedMs,
    };
  } catch (error) {
    const elapsedMs = Math.max(0, now() - startedAt);
    const category = classifyProviderError(error);
    const message = error instanceof Error ? error.message : String(error);
    return { category, ok: false, message, elapsedMs };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** 组装某个用途的备选链（主模型 + 备选 id 顺序；有效 id 才纳入，未知 id 忽略并报告）。 */
export function resolveFallbackOrder(
  providers: readonly LlmProviderConfig[],
  primaryId: string | null,
  fallbackIds: readonly string[],
): { order: LlmProviderConfig[]; unknownIds: string[] } {
  const byId = new Map(providers.map((p) => [p.id, p] as const));
  const order: LlmProviderConfig[] = [];
  const unknownIds: string[] = [];
  const seen = new Set<string>();
  for (const id of [primaryId, ...fallbackIds]) {
    if (id === null) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const config = byId.get(id);
    if (!config) {
      unknownIds.push(id);
      continue;
    }
    order.push(config);
  }
  return { order, unknownIds };
}
