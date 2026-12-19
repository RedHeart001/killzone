/**
 * LLM 提供商抽象（M5；v4 §4.5、§5「LLM 接入」）。
 *
 * 智能层只依赖这里的 `LlmProvider` 接口：
 * - 调用方负责超时（AbortSignal）与输出校验/重试（见 intent.ts）；
 * - 提供商可插拔，主模型失败时可用 `createFallbackChainProvider` 依次尝试备选；
 * - 所有失败都只影响意图权重，游戏自动退回默认权重继续（N1）。
 */

export type LlmProviderErrorKind =
  | "auth"
  | "model_not_found"
  | "rate_limited"
  | "timeout"
  | "network"
  | "bad_response"
  | "unknown";

export class LlmProviderError extends Error {
  readonly kind: LlmProviderErrorKind;

  constructor(kind: LlmProviderErrorKind, message: string) {
    super(message);
    this.name = "LlmProviderError";
    this.kind = kind;
  }
}

export interface LlmPromptRequest {
  system: string;
  user: string;
  /** 由调用方在超时时 abort；HTTP 提供商把它透传给 fetch。 */
  signal: AbortSignal;
  /**
   * 单次提供商尝试的超时预算（毫秒，可选）。
   * 备选链用它给每个供应商单独计时，避免主模型卡死时备选链来不及接管。
   */
  timeoutMs?: number;
}

export interface LlmProvider {
  readonly name: string;
  /**
   * 一次 `complete` 内最多包含的独立提供商尝试次数（备选链 > 1；默认 1）。
   * 调用方据此放宽整次调用的外层超时；单个提供商超时仍按 request.timeoutMs 控制。
   */
  readonly requestBudget?: number;
  /** 返回模型原始文本（约定为 JSON 字符串）；失败时抛错。 */
  complete(request: LlmPromptRequest): Promise<string>;
}

export interface OpenAiCompatibleProviderConfig {
  name?: string;
  /** 例如 `https://api.openai.com/v1` 或本地兼容网关地址（末尾斜杠会被去掉）。 */
  baseUrl: string;
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function classifyHttpStatus(status: number): LlmProviderErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "model_not_found";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "network";
  return "unknown";
}

async function responseError(res: Response, providerName: string): Promise<LlmProviderError> {
  let detail = "";
  try {
    const text = await res.text();
    detail = text.length > 300 ? `${text.slice(0, 300)}…` : text;
  } catch {
    detail = "";
  }
  const kind = classifyHttpStatus(res.status);
  return new LlmProviderError(
    kind,
    `${providerName} 请求失败（HTTP ${res.status}${detail ? `：${detail}` : ""}）`,
  );
}

function networkError(providerName: string, error: unknown): LlmProviderError {
  if (error instanceof LlmProviderError) return error;
  if (error instanceof Error && error.name === "AbortError") {
    return new LlmProviderError("timeout", `${providerName} 请求被中止/超时`);
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new LlmProviderError("network", `${providerName} 网络请求失败：${detail}`);
}

/**
 * OpenAI Chat Completions 兼容协议（可指向 OpenAI 或兼容网关）。
 * 使用 `POST {baseUrl}/chat/completions`，返回 `choices[0].message.content`。
 */
export function createOpenAiCompatibleProvider(
  config: OpenAiCompatibleProviderConfig,
): LlmProvider {
  const name = config.name ?? `openai:${config.model}`;
  const baseUrl = trimTrailingSlash(config.baseUrl);
  const doFetch = config.fetchImpl ?? globalThis.fetch;
  return {
    name,
    async complete(request) {
      if (typeof doFetch !== "function") {
        throw new LlmProviderError("network", `${name} 当前环境没有 fetch`);
      }
      let res: Response;
      try {
        res = await doFetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            temperature: 0.2,
            messages: [
              { role: "system", content: request.system },
              { role: "user", content: request.user },
            ],
          }),
          signal: request.signal,
        });
      } catch (error) {
        throw networkError(name, error);
      }
      if (!res.ok) throw await responseError(res, name);
      let payload: unknown;
      try {
        payload = await res.json();
      } catch (error) {
        throw new LlmProviderError(
          "bad_response",
          `${name} 返回了非 JSON 响应：${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const record = payload as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = record?.choices?.[0]?.message?.content;
      if (typeof content !== "string") {
        throw new LlmProviderError("bad_response", `${name} 响应缺少 choices[0].message.content 字符串`);
      }
      return content;
    },
  };
}

export interface AnthropicProviderConfig {
  name?: string;
  /** 例如 `https://api.anthropic.com/v1`（末尾斜杠会被去掉）。 */
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

/** Anthropic Messages 协议：`POST {baseUrl}/messages`，返回第一个 text block。 */
export function createAnthropicProvider(config: AnthropicProviderConfig): LlmProvider {
  const name = config.name ?? `anthropic:${config.model}`;
  const baseUrl = trimTrailingSlash(config.baseUrl);
  const doFetch = config.fetchImpl ?? globalThis.fetch;
  return {
    name,
    async complete(request) {
      if (typeof doFetch !== "function") {
        throw new LlmProviderError("network", `${name} 当前环境没有 fetch`);
      }
      let res: Response;
      try {
        res = await doFetch(`${baseUrl}/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": config.apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: config.model,
            max_tokens: config.maxTokens ?? 256,
            system: request.system,
            messages: [{ role: "user", content: request.user }],
          }),
          signal: request.signal,
        });
      } catch (error) {
        throw networkError(name, error);
      }
      if (!res.ok) throw await responseError(res, name);
      let payload: unknown;
      try {
        payload = await res.json();
      } catch (error) {
        throw new LlmProviderError(
          "bad_response",
          `${name} 返回了非 JSON 响应：${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const record = payload as { content?: Array<{ type?: string; text?: unknown }> };
      const block = record?.content?.find((item) => item.type === "text");
      if (!block || typeof block.text !== "string") {
        throw new LlmProviderError("bad_response", `${name} 响应缺少 text content`);
      }
      return block.text;
    },
  };
}

function providerBudget(provider: LlmProvider): number {
  const budget = provider.requestBudget;
  return typeof budget === "number" && Number.isInteger(budget) && budget >= 1 ? budget : 1;
}

/** 单个提供商尝试：支持父 signal 中止，也允许备选链按 request.timeoutMs 单独超时。 */
async function attemptProvider(
  provider: LlmProvider,
  parentRequest: LlmPromptRequest,
  timeoutMs: number,
): Promise<string> {
  if (parentRequest.signal.aborted) {
    throw new LlmProviderError("timeout", `${provider.name} 请求已被中止`);
  }
  const local = new AbortController();
  const onParentAbort = (): void => local.abort();
  parentRequest.signal.addEventListener("abort", onParentAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timeoutPromise: Promise<never> | null = null;
  if (timeoutMs > 0) {
    timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        local.abort();
        reject(new LlmProviderError("timeout", `${provider.name} 调用超时（${timeoutMs}ms）`));
      }, timeoutMs);
    });
  }
  try {
    const call = Promise.resolve().then(() =>
      provider.complete({ ...parentRequest, signal: local.signal }),
    );
    const text = timeoutPromise ? await Promise.race([call, timeoutPromise]) : await call;
    if (typeof text !== "string") {
      throw new LlmProviderError("bad_response", `${provider.name} 返回了非字符串`);
    }
    return text;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    parentRequest.signal.removeEventListener("abort", onParentAbort);
  }
}

/**
 * 主模型失败走备选链（v4 §5）。每次 `complete` 依次尝试各提供商：
 * - 按 `request.timeoutMs` 为每个提供商单独计时；主模型超时/报错/返回非字符串都会继续尝试备选；
 * - 父 signal 被中止（调用方总超时）时立即停止，不再尝试后续提供商；
 * - 全部失败时抛出最后一个错误，由意图层记为 fallback。
 */
export function createFallbackChainProvider(providers: LlmProvider[]): LlmProvider {
  if (providers.length === 0) {
    throw new Error("备选链至少需要一个 LLM 提供商");
  }
  const chain = [...providers];
  const name = `chain(${chain.map((p) => p.name).join(" → ")})`;
  const budget = chain.reduce((sum, provider) => sum + providerBudget(provider), 0);
  return {
    name,
    requestBudget: budget,
    async complete(request) {
      const requestTimeout = request.timeoutMs;
      let lastError: unknown = new LlmProviderError("unknown", "所有 LLM 提供商均不可用");
      for (const provider of chain) {
        if (request.signal.aborted) {
          throw new LlmProviderError("timeout", `${name} 请求已被中止`);
        }
        const perProviderTimeout =
          typeof requestTimeout === "number" && Number.isFinite(requestTimeout) && requestTimeout > 0
            ? requestTimeout * providerBudget(provider)
            : 0;
        try {
          return await attemptProvider(provider, request, perProviderTimeout);
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError;
    },
  };
}
