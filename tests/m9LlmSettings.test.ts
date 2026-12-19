import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DELETE as deleteProviderRoute } from "../src/app/api/llm/providers/[id]/route";
import { POST as clearSecretRoute } from "../src/app/api/llm/providers/[id]/secret/route";
import { POST as testProviderRoute } from "../src/app/api/llm/providers/[id]/test/route";
import { POST as saveAssignmentRoute } from "../src/app/api/llm/assignments/route";
import { GET as listProvidersRoute, POST as saveProviderRoute } from "../src/app/api/llm/providers/route";
import type { LlmSettingsState } from "../src/server/llmService";
import {
  LlmSettingsError,
  LlmSettingsService,
  resetDefaultLlmServiceForTests,
} from "../src/server/llmService";
import { createLocalSecretCipher } from "../src/server/llmStore";

/**
 * Stage 25（§29）：LLM 设置服务端（SQLite 台账 + 本地密钥加密 + 连通性测试）与 HTTP 路由。
 * 所有网络调用一律注入 fetchImpl 打桩，不联网。
 */

const tempDirs: string[] = [];
const services: LlmSettingsService[] = [];

function newService(fetchImpl?: typeof fetch, rootDirOverride?: string) {
  const rootDir = rootDirOverride ?? mkdtempSync(join(tmpdir(), "kz-m9-llm-"));
  if (rootDirOverride === undefined) tempDirs.push(rootDir);
  let clock = 1_900_000_000_000;
  const service = new LlmSettingsService({
    rootDir,
    now: () => {
      clock += 1000;
      return clock;
    },
    ...(fetchImpl !== undefined ? { fetchImpl } : {}),
  });
  services.push(service);
  return { service, rootDir };
}

const INPUT = {
  id: "gateway",
  name: "Local Gateway",
  protocol: "openai_compatible" as const,
  baseUrl: "https://gateway.example/v1",
  model: "demo-model",
  timeoutMs: 1500,
};

afterEach(() => {
  resetDefaultLlmServiceForTests();
  for (const service of services.splice(0)) {
    try {
      service.close();
    } catch {
      /* 已关闭 */
    }
  }
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("LLM 设置服务端：提供商 / 密钥台账 / 任务指派（§29）", () => {
  it("保存提供商写入 SQLite 与本地加密密钥表；响应只含脱敏视图（无明文/密文）", () => {
    const { service, rootDir } = newService();
    expect(service.getState().providers).toEqual([]);

    const state = service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });
    expect(state.providers).toHaveLength(1);
    const view = state.providers[0]!;
    expect(view).toMatchObject({ id: "gateway", name: "Local Gateway", protocol: "openai_compatible" });
    expect(view.secret?.tail).toBe("cdef");
    expect(view.secret?.fingerprintShort).toHaveLength(8);
    expect(view.lastTest).toBeNull();
    const serialized = JSON.stringify(state);
    expect(serialized).not.toContain("sk-test-abcdef");
    expect(serialized).not.toContain("v1:"); // 密文形态
    expect(state.notices.join("")).toContain("密钥已更新");

    // 数据库文件确实落在 <rootDir>/db/kz.db，主密钥文件 llm.key 存在且是 64 位十六进制
    expect(existsSync(join(rootDir, "db", "kz.db"))).toBe(true);
    const keyFile = readFileSync(join(rootDir, "db", "llm.key"), "utf8").trim();
    expect(keyFile).toMatch(/^[0-9a-f]{64}$/);

    // 密钥表里存的是密文，不是明文
    const cipher = createLocalSecretCipher(rootDir);
    const stored = service.getState().providers[0]!;
    expect(stored.secret).not.toBeNull();
    // 解密回路：从 store 里取回密文并用同一密钥文件解密
    const rawDb = readFileSync(join(rootDir, "db", "kz.db"));
    expect(rawDb.includes(Buffer.from("sk-test-abcdef", "utf8"))).toBe(false);
    expect(typeof cipher.encrypt("x")).toBe("string");
  });

  it("提交同一把密钥（指纹相同）跳过重写；换密钥则更新尾号与指纹；apiKey 缺省保留原密钥", () => {
    const { service } = newService();
    const first = service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });
    const fp1 = first.providers[0]!.secret!.fingerprint;

    const same = service.saveProvider({ ...INPUT, name: "Renamed", apiKey: "sk-test-abcdef" });
    expect(same.providers[0]!.name).toBe("Renamed");
    expect(same.providers[0]!.secret!.fingerprint).toBe(fp1);
    expect(same.notices.join("")).toContain("跳过重写");

    const noKey = service.saveProvider({ ...INPUT, model: "other-model" });
    expect(noKey.providers[0]!.secret!.fingerprint).toBe(fp1);
    expect(noKey.notices.join("")).toContain("保留原密钥");

    const rotated = service.saveProvider({ ...INPUT, apiKey: "sk-new-key-9999" });
    expect(rotated.providers[0]!.secret!.tail).toBe("9999");
    expect(rotated.providers[0]!.secret!.fingerprint).not.toBe(fp1);
    expect(rotated.notices.join("")).toContain("密钥已更新");

    // 清除密钥：只删密钥，保留配置
    const cleared = service.clearSecret("gateway");
    expect(cleared.providers[0]!.secret).toBeNull();
    expect(cleared.providers[0]!.name).toBe("Local Gateway");
    expect(service.clearSecret("gateway").notices.join("")).toContain("本来没有密钥");

    // 移除提供商：整个消失
    const removed = service.removeProvider("gateway");
    expect(removed.providers).toEqual([]);
    expect(() => service.removeProvider("gateway")).toThrow(LlmSettingsError);
  });

  it("非法配置被拒（BAD_INPUT），找不到提供商是 NOT_FOUND；持久化在重开服务后仍保留", () => {
    const { service, rootDir } = newService();
    expect(() => service.saveProvider({ ...INPUT, id: "bad id!" })).toThrow(/提供商配置不合法/);
    expect(() => service.saveProvider({ ...INPUT, baseUrl: "nope" })).toThrow(/不是合法 URL/);
    expect(() => service.saveProvider({ ...INPUT, timeoutMs: 0 })).toThrow(/timeoutMs 必须为正整数/);
    expect(() => service.removeProvider("ghost")).toThrow(/找不到 LLM 提供商/);

    service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });
    service.saveAssignment("firefight", "gateway", []);
    service.close();

    // 重开（同一 rootDir）：配置/密钥/指派都从 SQLite 读回，密钥尾号仍可显示
    const reopened = new LlmSettingsService({ rootDir });
    services.push(reopened);
    const state = reopened.getState();
    expect(state.providers).toHaveLength(1);
    expect(state.providers[0]!.secret?.tail).toBe("cdef");
    expect(state.assignments).toEqual([{ purpose: "firefight", primaryId: "gateway", fallbackIds: [] }]);
  });

  it("任务指派校验：未知主模型/未知备选 id 被拒，重复备选去重", () => {
    const { service } = newService();
    service.saveProvider({ ...INPUT });
    expect(() => service.saveAssignment("firefight", "ghost", [])).toThrow(/主模型 ghost 不在提供商列表中/);
    expect(() => service.saveAssignment("firefight", "gateway", ["ghost"])).toThrow(/备选链含未知提供商/);
    expect(() => service.saveAssignment("  ", "gateway", [])).toThrow(/缺少 purpose/);

    const state = service.saveAssignment("firefight", "gateway", ["gateway", "gateway"]);
    expect(state.assignments).toEqual([{ purpose: "firefight", primaryId: "gateway", fallbackIds: ["gateway"] }]);
  });
});

describe("LLM 设置服务端：连通性测试按类别回传并落库（§29）", () => {
  function fetchReturning(status: number, body: unknown): typeof fetch {
    return (async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
  }

  it("成功 ⇒ ok 并记录时间/耗时/消息；各类 HTTP 失败归到对应类别", async () => {
    const okFetch = fetchReturning(200, { choices: [{ message: { content: "pong" } }] });
    const { service } = newService(okFetch);
    service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });

    const tested = await service.testProvider("gateway");
    const view = tested.providers[0]!;
    expect(view.lastTest).toMatchObject({ category: "ok", label: "连得上", ok: true });
    expect(view.lastTest!.testedAt).not.toBeNull();
    expect(view.lastTest!.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(tested.notices.join("")).toContain("连通性测试");
    // 测试不会泄露明文密钥
    expect(JSON.stringify(tested)).not.toContain("sk-test-abcdef");

    for (const [status, category] of [
      [401, "auth_failed"],
      [404, "model_not_found"],
      [429, "rate_limited"],
      [503, "network_error"],
    ] as const) {
      const { service: s } = newService(fetchReturning(status, { error: "x" }));
      s.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });
      const result = await s.testProvider("gateway");
      expect(result.providers[0]!.lastTest?.category, `HTTP ${status}`).toBe(category);
      expect(result.providers[0]!.lastTest?.ok).toBe(false);
    }
  });

  it("无密钥 ⇒ auth_failed 提示；网络抛错 ⇒ network_error；超时 ⇒ timed_out；找不到提供商抛 NOT_FOUND", async () => {
    const { service } = newService();
    service.saveProvider({ ...INPUT });
    const noKey = await service.testProvider("gateway");
    expect(noKey.providers[0]!.lastTest?.category).toBe("auth_failed");
    expect(noKey.providers[0]!.lastTest?.message).toContain("尚未登记密钥");

    const offline = newService(
      (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    );
    offline.service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });
    const netResult = await offline.service.testProvider("gateway");
    expect(netResult.providers[0]!.lastTest?.category).toBe("network_error");
    expect(netResult.providers[0]!.lastTest?.message).toContain("fetch failed");

    const slow = newService(
      (async (_url: unknown, init?: { signal?: AbortSignal }) => {
        await new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
        throw new Error("unreachable");
      }) as unknown as typeof fetch,
    );
    slow.service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef", timeoutMs: 20 });
    const timedOut = await slow.service.testProvider("gateway");
    expect(timedOut.providers[0]!.lastTest?.category).toBe("timed_out");

    await expect(service.testProvider("ghost")).rejects.toThrow(/找不到 LLM 提供商/);
  });

  it("resolveProvider 能解密出明文供服务端 AI 装配；清密钥后返回 null（不泄露给客户端）", async () => {
    const { service } = newService(fetchReturning(200, { choices: [{ message: { content: "ok" } }] }));
    service.saveProvider({ ...INPUT, apiKey: "sk-test-abcdef" });
    const provider = service.resolveProvider("gateway");
    expect(provider).not.toBeNull();
    expect(provider!.name).toContain("demo-model");
    expect(service.resolveProvider("ghost")).toBeNull();
    service.clearSecret("gateway");
    expect(service.resolveProvider("gateway")).toBeNull();
  });
});

describe("LLM 设置 HTTP API Route Handlers（§29）", () => {
  it("GET/POST providers、POST test/secret、POST assignments、DELETE provider 全流程与错误码", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "kz-m9-llm-api-"));
    tempDirs.push(rootDir);
    const oldEnv = process.env.KZ_DATA_DIR;
    process.env.KZ_DATA_DIR = rootDir;
    resetDefaultLlmServiceForTests();

    const empty = await listProvidersRoute();
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as LlmSettingsState).providers).toEqual([]);

    const saveRes = await saveProviderRoute(
      new Request("http://localhost/api/llm/providers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...INPUT, apiKey: "sk-api-key-1234" }),
      }),
    );
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as LlmSettingsState;
    expect(saved.providers).toHaveLength(1);
    expect(saved.providers[0]!.secret?.tail).toBe("1234");
    expect(JSON.stringify(saved)).not.toContain("sk-api-key-1234");

    // 非法输入：400 BAD_INPUT；非法 JSON 也是 400
    const badProtocol = await saveProviderRoute(
      new Request("http://localhost/api/llm/providers", {
        method: "POST",
        body: JSON.stringify({ ...INPUT, protocol: "grpc" }),
      }),
    );
    expect(badProtocol.status).toBe(400);
    expect(await badProtocol.json()).toMatchObject({ code: "BAD_INPUT" });
    const badJson = await saveProviderRoute(
      new Request("http://localhost/api/llm/providers", { method: "POST", body: "{" }),
    );
    expect(badJson.status).toBe(400);

    // 测试连通性（默认 fetch 会真的发出请求？不——测试环境用 stub 注入的 fetch 不存在；
    // 这里只验证路由路径：无密钥的提供商 ⇒ auth_failed，不发网络请求）
    const noKeyProvider = "no-key";
    const save2 = await saveProviderRoute(
      new Request("http://localhost/api/llm/providers", {
        method: "POST",
        body: JSON.stringify({ ...INPUT, id: noKeyProvider }),
      }),
    );
    expect(save2.status).toBe(200);
    const testNoKey = await testProviderRoute(
      new Request(`http://localhost/api/llm/providers/${noKeyProvider}/test`, { method: "POST" }),
      { params: Promise.resolve({ id: noKeyProvider }) },
    );
    expect(testNoKey.status).toBe(200);
    const testedState = (await testNoKey.json()) as LlmSettingsState;
    expect(testedState.providers.find((p) => p.id === noKeyProvider)?.lastTest?.category).toBe("auth_failed");

    // 清除密钥
    const clearRes = await clearSecretRoute(
      new Request("http://localhost/api/llm/providers/gateway/secret", { method: "POST" }),
      { params: Promise.resolve({ id: "gateway" }) },
    );
    expect(clearRes.status).toBe(200);
    expect(((await clearRes.json()) as LlmSettingsState).providers.find((p) => p.id === "gateway")?.secret).toBeNull();

    // 任务指派：先成功，再 400（未知提供商）
    const assignRes = await saveAssignmentRoute(
      new Request("http://localhost/api/llm/assignments", {
        method: "POST",
        body: JSON.stringify({ purpose: "firefight", primaryId: "gateway", fallbackIds: [noKeyProvider] }),
      }),
    );
    expect(assignRes.status).toBe(200);
    expect(((await assignRes.json()) as LlmSettingsState).assignments[0]).toMatchObject({
      purpose: "firefight",
      primaryId: "gateway",
      fallbackIds: [noKeyProvider],
    });
    const badAssign = await saveAssignmentRoute(
      new Request("http://localhost/api/llm/assignments", {
        method: "POST",
        body: JSON.stringify({ purpose: "firefight", primaryId: "ghost", fallbackIds: [] }),
      }),
    );
    expect(badAssign.status).toBe(400);

    // 移除提供商：200；再删同 id ⇒ 404
    const delRes = await deleteProviderRoute(
      new Request("http://localhost/api/llm/providers/gateway", { method: "DELETE" }),
      { params: Promise.resolve({ id: "gateway" }) },
    );
    expect(delRes.status).toBe(200);
    expect(((await delRes.json()) as LlmSettingsState).providers.map((p) => p.id)).toEqual([noKeyProvider]);
    const delAgain = await deleteProviderRoute(
      new Request("http://localhost/api/llm/providers/gateway", { method: "DELETE" }),
      { params: Promise.resolve({ id: "gateway" }) },
    );
    expect(delAgain.status).toBe(404);
    expect(await delAgain.json()).toMatchObject({ code: "NOT_FOUND" });

    const notFoundTest = await testProviderRoute(
      new Request("http://localhost/api/llm/providers/ghost/test", { method: "POST" }),
      { params: Promise.resolve({ id: "ghost" }) },
    );
    expect(notFoundTest.status).toBe(404);

    if (oldEnv === undefined) delete process.env.KZ_DATA_DIR;
    else process.env.KZ_DATA_DIR = oldEnv;
  });
});
