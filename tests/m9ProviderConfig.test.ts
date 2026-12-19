import { describe, expect, it } from "vitest";
import {
  CONNECTIVITY_LABELS,
  LLM_PROTOCOLS,
  LlmConfigError,
  buildProviderView,
  buildSecretRecord,
  classifyProviderError,
  keyFingerprint,
  keyTailOf,
  redactSecret,
  resolveFallbackOrder,
  secretMatches,
  testConnectivity,
  validateLlmProviderConfig,
  type LlmProviderConfig,
  type SecretCipher,
  type SecretRecord,
} from "../src/ai/providerConfig";
import { LlmProviderError, createOpenAiCompatibleProvider } from "../src/ai/llm";

/**
 * Stage 24（§28）：LLM 提供商配置、密钥台账与连通性测试类别（纯领域层，不联网）。
 * 所有网络调用都用注入的 fetchImpl / complete 打桩。
 */

const BASE: LlmProviderConfig = {
  id: "local-gateway",
  name: "Local Gateway",
  protocol: "openai_compatible",
  baseUrl: "https://gateway.example/v1",
  model: "demo-model",
  timeoutMs: 4000,
  keyTail: "cdef",
};

/** 最简可逆「加密器」：只用于测试台账记录形状，不代表真实加密算法。 */
const fakeCipher: SecretCipher = {
  encrypt: (plain) => `enc:${Buffer.from(plain, "utf8").toString("base64")}`,
  decrypt: (cipher) => Buffer.from(cipher.replace(/^enc:/, ""), "base64").toString("utf8"),
};

describe("LLM 提供商配置校验与脱敏视图（§28）", () => {
  it("配置自洽通过校验；非法字段逐项拒绝", () => {
    expect(validateLlmProviderConfig(BASE)).toEqual([]);
    expect(validateLlmProviderConfig({ ...BASE, keyTail: null })).toEqual([]);
    expect(validateLlmProviderConfig({ ...BASE, protocol: "anthropic", baseUrl: "http://localhost:8080" })).toEqual(
      [],
    );
    expect(LLM_PROTOCOLS).toEqual(["openai_compatible", "anthropic"]);

    expect(validateLlmProviderConfig({ ...BASE, id: "bad id!" }).join("\n")).toMatch(/id 非法/);
    expect(validateLlmProviderConfig({ ...BASE, id: "" }).join("\n")).toMatch(/id 非法/);
    expect(validateLlmProviderConfig({ ...BASE, name: "  " }).join("\n")).toMatch(/缺少 name/);
    expect(
      validateLlmProviderConfig({ ...BASE, protocol: "grpc" as never }).join("\n"),
    ).toMatch(/协议非法：grpc/);
    expect(validateLlmProviderConfig({ ...BASE, baseUrl: "" }).join("\n")).toMatch(/缺少 baseUrl/);
    expect(validateLlmProviderConfig({ ...BASE, baseUrl: "not a url" }).join("\n")).toMatch(/不是合法 URL/);
    expect(
      validateLlmProviderConfig({ ...BASE, baseUrl: "ftp://example/v1" }).join("\n"),
    ).toMatch(/协议必须是 http\/https/);
    expect(validateLlmProviderConfig({ ...BASE, model: "" }).join("\n")).toMatch(/缺少 model/);
    expect(validateLlmProviderConfig({ ...BASE, timeoutMs: 0 }).join("\n")).toMatch(/timeoutMs 必须为正整数/);
    expect(validateLlmProviderConfig({ ...BASE, timeoutMs: 1.5 }).join("\n")).toMatch(
      /timeoutMs 必须为正整数/,
    );
    expect(validateLlmProviderConfig({ ...BASE, keyTail: "abcdef" }).join("\n")).toMatch(/keyTail/);
    expect(validateLlmProviderConfig({ ...BASE, keyTail: "a b" }).join("\n")).toMatch(/keyTail/);
  });

  it("密钥台账：只存密文/尾号/指纹；尾号取末 4 位；指纹可判断「同一把」", () => {
    expect(keyTailOf("sk-test-abcdef")).toBe("cdef");
    expect(keyTailOf("abc")).toBe("abc");
    expect(keyTailOf("")).toBeNull();
    expect(keyTailOf("   ")).toBeNull();
    expect(keyFingerprint("sk-test-abcdef")).toMatch(/^[0-9a-f]{64}$/);
    expect(keyFingerprint("sk-test-abcdef")).toBe(keyFingerprint("sk-test-abcdef"));
    expect(keyFingerprint("sk-test-abcdef")).not.toBe(keyFingerprint("sk-test-abcdeg"));

    const record = buildSecretRecord("sk-test-abcdef", fakeCipher);
    expect(record.tail).toBe("cdef");
    expect(record.fingerprint).toBe(keyFingerprint("sk-test-abcdef"));
    expect(record.ciphertext).toBe(fakeCipher.encrypt("sk-test-abcdef"));
    expect(record.ciphertext).not.toContain("sk-test-abcdef");
    expect(fakeCipher.decrypt(record.ciphertext)).toBe("sk-test-abcdef");

    expect(secretMatches(record, "sk-test-abcdef")).toBe(true);
    expect(secretMatches(record, "sk-other-abcdef")).toBe(false);
    expect(secretMatches(null, "sk-test-abcdef")).toBe(false);
    expect(secretMatches(undefined, "sk-test-abcdef")).toBe(false);
    expect(() => buildSecretRecord("   ", fakeCipher)).toThrow(LlmConfigError);
    expect(() => buildSecretRecord("", fakeCipher)).toThrow(/密钥不能为空/);
  });

  it("脱敏视图：不含明文密钥与密文，只给尾号与指纹短码", () => {
    const record = buildSecretRecord("sk-test-abcdef", fakeCipher);
    const redacted = redactSecret(record)!;
    expect(redacted.tail).toBe("cdef");
    expect(redacted.fingerprintShort).toBe(record.fingerprint.slice(0, 8));
    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain("sk-test-abcdef");
    expect(serialized).not.toContain(record.ciphertext);
    expect(redactSecret(null)).toBeNull();

    const view = buildProviderView(BASE, record, {
      category: "ok",
      ok: true,
      testedAt: 1700000000000,
      elapsedMs: 12,
      message: "连得上（返回 2 字符）",
    });
    expect(view.secret?.tail).toBe("cdef");
    expect(view.lastTest).toMatchObject({ category: "ok", label: "连得上", ok: true });
    expect(JSON.stringify(view)).not.toContain("sk-test-abcdef");
    expect(JSON.stringify(view)).not.toContain(record.ciphertext);
    // 没有测试记录时 lastTest 为 null；没有密钥时 secret 为 null
    const bare = buildProviderView({ ...BASE, keyTail: null }, null, null);
    expect(bare.secret).toBeNull();
    expect(bare.lastTest).toBeNull();
  });

  it("错误归类不吞类别：七种 LlmProviderErrorKind 映射到清晰类别，未知错误归 unknown_error", () => {
    const map: Array<[string, string]> = [
      ["auth", "auth_failed"],
      ["model_not_found", "model_not_found"],
      ["rate_limited", "rate_limited"],
      ["timeout", "timed_out"],
      ["network", "network_error"],
      ["bad_response", "bad_response"],
      ["unknown", "unknown_error"],
    ];
    for (const [kind, category] of map) {
      const error = new LlmProviderError(kind as never, "x");
      expect(classifyProviderError(error)).toBe(category);
    }
    const abort = new Error("aborted");
    abort.name = "AbortError";
    expect(classifyProviderError(abort)).toBe("timed_out");
    expect(classifyProviderError(new Error("plain"))).toBe("unknown_error");
    expect(classifyProviderError("string error")).toBe("unknown_error");
    expect(Object.keys(CONNECTIVITY_LABELS).sort()).toEqual([
      "auth_failed",
      "bad_response",
      "model_not_found",
      "network_error",
      "ok",
      "rate_limited",
      "timed_out",
      "unknown_error",
    ]);
    expect(CONNECTIVITY_LABELS.auth_failed).toBe("密钥不对");
    expect(CONNECTIVITY_LABELS.model_not_found).toBe("模型名不存在");
    expect(CONNECTIVITY_LABELS.rate_limited).toBe("被限流");
    expect(CONNECTIVITY_LABELS.network_error).toBe("网络不通");
    expect(CONNECTIVITY_LABELS.timed_out).toBe("超时");
  });

  it("备选链顺序：主模型优先、去重、未知 id 报告；不修改入参", () => {
    const providers: LlmProviderConfig[] = [
      BASE,
      { ...BASE, id: "backup-a", name: "Backup A" },
      { ...BASE, id: "backup-b", name: "Backup B" },
    ];
    const { order, unknownIds } = resolveFallbackOrder(providers, "local-gateway", [
      "backup-a",
      "backup-a",
      "ghost",
      "local-gateway",
      "backup-b",
    ]);
    expect(order.map((p) => p.id)).toEqual(["local-gateway", "backup-a", "backup-b"]);
    expect(unknownIds).toEqual(["ghost"]);
    expect(providers.map((p) => p.id)).toEqual(["local-gateway", "backup-a", "backup-b"]);

    const noPrimary = resolveFallbackOrder(providers, null, ["backup-b"]);
    expect(noPrimary.order.map((p) => p.id)).toEqual(["backup-b"]);
    expect(noPrimary.unknownIds).toEqual([]);

    const empty = resolveFallbackOrder(providers, null, []);
    expect(empty.order).toEqual([]);
    expect(empty.unknownIds).toEqual([]);
  });
});

describe("连通性测试：按类别回传（§28）", () => {
  const clock = (() => {
    let t = 1000;
    return {
      now: () => {
        t += 5;
        return t;
      },
    };
  })();

  it("成功返回文本 ⇒ ok；非字符串 ⇒ bad_response", async () => {
    const ok = await testConnectivity({
      complete: async () => "{\"intent\":\"x\",\"weights\":{}}",
      timeoutMs: 1000,
      now: clock.now,
    });
    expect(ok.category).toBe("ok");
    expect(ok.ok).toBe(true);
    expect(ok.message).toContain("连得上");
    expect(ok.elapsedMs).toBeGreaterThanOrEqual(0);

    const weird = await testConnectivity({
      complete: async () => 123 as unknown as string,
      timeoutMs: 1000,
      now: clock.now,
    });
    expect(weird.category).toBe("bad_response");
    expect(weird.ok).toBe(false);
  });

  it("提供商错误的 kind 原样归类（auth / model_not_found / rate_limited / network / bad_response）", async () => {
    for (const [kind, category] of [
      ["auth", "auth_failed"],
      ["model_not_found", "model_not_found"],
      ["rate_limited", "rate_limited"],
      ["network", "network_error"],
      ["bad_response", "bad_response"],
      ["unknown", "unknown_error"],
    ] as const) {
      const result = await testConnectivity({
        complete: async () => {
          throw new LlmProviderError(kind, `boom-${kind}`);
        },
        timeoutMs: 1000,
        now: clock.now,
      });
      expect(result.category, kind).toBe(category);
      expect(result.ok).toBe(false);
      expect(result.message).toContain(`boom-${kind}`);
    }
  });

  it("超时 ⇒ timed_out（AbortSignal 被触发，不悬挂）", async () => {
    let aborted = false;
    const result = await testConnectivity({
      complete: (request) => {
        request.signal.addEventListener("abort", () => {
          aborted = true;
        });
        return new Promise<string>(() => {
          /* 永不 resolve：由 timed_out 兜底 */
        });
      },
      timeoutMs: 20,
    });
    expect(result.category).toBe("timed_out");
    expect(result.ok).toBe(false);
    expect(aborted).toBe(true);
    expect(result.message).toContain("超时");
  });

  it("用真实 OpenAI 兼容 provider + 注入 fetchImpl：HTTP 状态分类到对应类别（不联网）", async () => {
    const respond = (status: number, body: unknown) =>
      createOpenAiCompatibleProvider({
        baseUrl: BASE.baseUrl,
        apiKey: "sk-test-abcdef",
        model: BASE.model,
        fetchImpl: (async () =>
          new Response(JSON.stringify(body), {
            status,
            headers: { "content-type": "application/json" },
          })) as unknown as typeof fetch,
      });

    const okProvider = respond(200, { choices: [{ message: { content: "pong" } }] });
    const ok = await testConnectivity({
      complete: (req) => okProvider.complete(req),
      timeoutMs: 1000,
    });
    expect(ok.category).toBe("ok");

    const auth = await testConnectivity({
      complete: (req) => respond(401, { error: "bad key" }).complete(req),
      timeoutMs: 1000,
    });
    expect(auth.category).toBe("auth_failed");

    const notFound = await testConnectivity({
      complete: (req) => respond(404, { error: "no model" }).complete(req),
      timeoutMs: 1000,
    });
    expect(notFound.category).toBe("model_not_found");

    const limited = await testConnectivity({
      complete: (req) => respond(429, { error: "slow down" }).complete(req),
      timeoutMs: 1000,
    });
    expect(limited.category).toBe("rate_limited");

    const server = await testConnectivity({
      complete: (req) => respond(503, { error: "down" }).complete(req),
      timeoutMs: 1000,
    });
    expect(server.category).toBe("network_error");

    const badShape = await testConnectivity({
      complete: (req) => respond(200, { nothing: true }).complete(req),
      timeoutMs: 1000,
    });
    expect(badShape.category).toBe("bad_response");

    // 网络层抛错（fetch 失败）
    const offline = createOpenAiCompatibleProvider({
      baseUrl: BASE.baseUrl,
      apiKey: "sk-test-abcdef",
      model: BASE.model,
      fetchImpl: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });
    const netResult = await testConnectivity({
      complete: (req) => offline.complete(req),
      timeoutMs: 1000,
    });
    expect(netResult.category).toBe("network_error");
    expect(netResult.message).toContain("fetch failed");
  });

  it("台账记录经 JSON 往返仍是同一形状（可入库/出库），指纹决定是否同一把密钥", () => {
    const record = buildSecretRecord("sk-test-abcdef", fakeCipher);
    const roundTrip = JSON.parse(JSON.stringify(record)) as SecretRecord;
    expect(roundTrip).toEqual(record);
    expect(secretMatches(roundTrip, "sk-test-abcdef")).toBe(true);
    // 换了密钥但尾号相同（最后 4 位一致）：指纹不同 ⇒ 视为新密钥
    const sameTailNewKey = buildSecretRecord("sk-other-abcdef", fakeCipher);
    expect(sameTailNewKey.tail).toBe(record.tail);
    expect(sameTailNewKey.fingerprint).not.toBe(record.fingerprint);
    expect(secretMatches(record, "sk-other-abcdef")).toBe(false);
  });
});
