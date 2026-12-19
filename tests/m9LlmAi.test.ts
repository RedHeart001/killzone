import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { POST as aiGameRoute } from "../src/app/api/llm/ai-game/route";
import { GET as listProvidersRoute, POST as saveProviderRoute } from "../src/app/api/llm/providers/route";
import { POST as saveAssignmentRoute } from "../src/app/api/llm/assignments/route";
import { runServerAiGame } from "../src/server/llmAi";
import type { LlmSettingsState } from "../src/server/llmService";
import {
  LlmSettingsService,
  resetDefaultLlmServiceForTests,
} from "../src/server/llmService";
import { replayGame } from "../src/engine/replay";
import { stateHash } from "../src/engine/canonical";
import { KT3_PARAMS } from "../src/engine/params";
import { createOpenPlayGame } from "../src/data/openPlay";
import { defaultAlphaRoster, defaultBetaRoster } from "../src/data/defaultRosters";
import { runAiGame } from "../src/ai/driver";

/**
 * Stage 26（§30）：AI 使用已保存的 LLM 配置——按 `llm_assignment` 组装主模型 + 备选链，
 * 端到端跑到 `ReplayLog.llmWeights`。所有网络调用注入 fetchImpl 打桩，不联网。
 */

const tempDirs: string[] = [];
const services: LlmSettingsService[] = [];

function newService(fetchImpl?: typeof fetch) {
  const rootDir = mkdtempSync(join(tmpdir(), "kz-m9-llm-ai-"));
  tempDirs.push(rootDir);
  const service = new LlmSettingsService({
    rootDir,
    ...(fetchImpl !== undefined ? { fetchImpl } : {}),
  });
  services.push(service);
  return { service, rootDir };
}

const PROVIDER = {
  id: "gateway",
  name: "Local Gateway",
  protocol: "openai_compatible" as const,
  baseUrl: "https://gateway.example/v1",
  model: "demo-model",
  timeoutMs: 2000,
};

const VALID_INTENT = JSON.stringify({ intent: "抢占中央射界", weights: { objective: 2, damage: 1.5 } });

function openAiResponse(content: string): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
}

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

describe("就绪度与备选链装配（§30）", () => {
  it("readinessFor：只把有密钥的 id 放进 chain，缺密钥与未知 id 进 skipped", () => {
    const { service } = newService();
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveProvider({ ...PROVIDER, id: "backup", name: "Backup", apiKey: "sk-key-2222" });
    service.saveProvider({ ...PROVIDER, id: "no-key", name: "No Key" }); // 无密钥
    service.saveAssignment("firefight", "gateway", ["no-key", "backup"]);

    const state = service.getState();
    expect(state.readiness).toHaveLength(1);
    const row = state.readiness[0]!;
    expect(row.purpose).toBe("firefight");
    expect(row.ready).toBe(true);
    expect(row.chain).toEqual(["gateway", "backup"]);
    expect(row.skipped).toEqual(["no-key"]);

    // 主模型无密钥、备选有密钥：仍就绪（chain 只含备选）
    service.saveAssignment("other", "no-key", ["backup"]);
    const row2 = service.listReadiness().find((r) => r.purpose === "other")!;
    expect(row2.ready).toBe(true);
    expect(row2.chain).toEqual(["backup"]);
    expect(row2.skipped).toEqual(["no-key"]);

    // 全都无密钥：not ready
    service.saveAssignment("dead", "no-key", []);
    const row3 = service.listReadiness().find((r) => r.purpose === "dead")!;
    expect(row3.ready).toBe(false);
    expect(row3.chain).toEqual([]);
    expect(row3.skipped).toEqual(["no-key"]);

    // 没有指派：空
    expect(service.listReadiness().map((r) => r.purpose).sort()).toEqual(["dead", "firefight", "other"]);
  });

  it("resolveAssignmentProvider：单节点直接用该 provider；多节点包成备选链（链名含两端）", async () => {
    const { service } = newService(openAiResponse(VALID_INTENT));
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveProvider({ ...PROVIDER, id: "backup", name: "Backup", apiKey: "sk-key-2222" });

    service.saveAssignment("solo", "gateway", []);
    const solo = service.resolveAssignmentProvider("solo");
    expect(solo.provider).not.toBeNull();
    expect(solo.chain).toEqual(["gateway"]);
    expect(solo.provider!.name).toContain("demo-model");

    service.saveAssignment("chained", "gateway", ["backup"]);
    const chained = service.resolveAssignmentProvider("chained");
    expect(chained.chain).toEqual(["gateway", "backup"]);
    expect(chained.provider!.name).toContain("chain(");
    expect(chained.provider!.requestBudget).toBe(2);

    // 没有指派 / 无可用节点 ⇒ null
    expect(service.resolveAssignmentProvider("ghost").provider).toBeNull();
    service.saveProvider({ ...PROVIDER, id: "no-key", name: "No Key" });
    service.saveAssignment("dead", "no-key", []);
    const dead = service.resolveAssignmentProvider("dead");
    expect(dead.provider).toBeNull();
    expect(dead.chain).toEqual([]);
    expect(dead.skipped).toEqual(["no-key"]);
  });

  it("解密失败（密文被破坏）的节点被跳过，不阻断其它可用节点", () => {
    const { service } = newService(openAiResponse(VALID_INTENT));
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveProvider({ ...PROVIDER, id: "backup", name: "Backup", apiKey: "sk-key-2222" });
    service.saveAssignment("firefight", "gateway", ["backup"]);

    // 直接篡改 gateway 的密钥密文（模拟数据损坏）：resolveProvider 返回 null，被跳过
    const store = (service as unknown as { store: { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } } }).store;
    store.db
      .prepare("UPDATE llm_secret SET ciphertext = ? WHERE provider_id = ?")
      .run("v1:bad:bad:bad", "gateway");

    const resolved = service.resolveAssignmentProvider("firefight");
    expect(resolved.chain).toEqual(["backup"]);
    expect(resolved.provider).not.toBeNull();
    // readiness 仍把 gateway 算进 chain（配置+有密钥记录），但实际装配会跳过解不开的
    const row = service.listReadiness().find((r) => r.purpose === "firefight")!;
    expect(row.chain).toEqual(["gateway", "backup"]);
  });
});

describe("服务端 AI 自演：已存配置 → runAiGameAsync → ReplayLog.llmWeights（§30）", () => {
  it("配好主模型后跑一局：走到 game_end、llmUsed=true、4 个 TP 的权重都记录且可重放（N2）", async () => {
    let calls = 0;
    const fetchSpy = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ choices: [{ message: { content: VALID_INTENT } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    const { service } = newService(fetchSpy);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);

    const summary = await runServerAiGame({ service, seed: "m9-server-ai-1" });
    expect(summary.phase).toBe("game_end");
    expect(summary.tp).toBe(4);
    expect(summary.llmUsed).toBe(true);
    expect(summary.chain).toEqual(["gateway"]);
    expect(summary.llmWeightTps).toEqual([1, 2, 3, 4]);
    expect(summary.llmLog).toHaveLength(4);
    expect(summary.llmLog.every((e) => e.fallback === false)).toBe(true);
    expect(summary.llmFallbacks).toBe(0);
    expect(summary.fallbacks).toBe(0);
    expect(summary.hash).toMatch(/^[0-9a-f]{64}$/);
    // 每个 TP 一次调用（4 个 TP）
    expect(calls).toBe(4);

    // 同种子再跑一次（同 provider 同样响应）⇒ 同终局哈希（N2）
    const again = await runServerAiGame({ service, seed: "m9-server-ai-1" });
    expect(again.hash).toBe(summary.hash);
    expect(again.llmWeightTps).toEqual(summary.llmWeightTps);
  }, 60_000);

  it("没有任何可用提供商：不报错、不发网络请求，按无 LLM 路径跑完且哈希与离线 runAiGame 一致", async () => {
    let calls = 0;
    const fetchSpy = (async () => {
      calls += 1;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const { service } = newService(fetchSpy);

    const summary = await runServerAiGame({ service, seed: "m9-server-ai-offline" });
    expect(summary.phase).toBe("game_end");
    expect(summary.llmUsed).toBe(false);
    expect(summary.chain).toEqual([]);
    expect(summary.llmLog).toEqual([]);
    expect(summary.llmWeightTps).toEqual([]);
    expect(calls).toBe(0); // 完全没有网络调用

    // 与离线 runAiGame 的终局哈希一致（同一套默认权重与决策）
    const offline = runAiGame({
      seed: "m9-server-ai-offline",
      alpha: defaultAlphaRoster(),
      beta: defaultBetaRoster(),
    });
    expect(summary.hash).toBe(offline.hash);
  }, 60_000);

  it("LLM 返回非法 JSON：整局仍能跑完，llmLog 标 fallback 且 llmWeights 记默认权重", async () => {
    const fetchBad = openAiResponse("这不是合法 JSON");
    const { service } = newService(fetchBad);
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);

    const summary = await runServerAiGame({ service, seed: "m9-server-ai-badjson" });
    expect(summary.phase).toBe("game_end");
    expect(summary.llmUsed).toBe(true);
    expect(summary.llmLog).toHaveLength(4);
    expect(summary.llmLog.every((e) => e.fallback === true)).toBe(true);
    expect(summary.llmFallbacks).toBe(4);
    expect(summary.fallbacks).toBe(0);
    expect(summary.llmWeightTps).toEqual([1, 2, 3, 4]);
  }, 60_000);

  it("回放可复现：把摘要对应的会话重放得到同一终局哈希（用 driver 直接核对 N2）", async () => {
    const { service } = newService(openAiResponse(VALID_INTENT));
    service.saveProvider({ ...PROVIDER, apiKey: "sk-key-1111" });
    service.saveAssignment("firefight", "gateway", []);

    // 直接走 driver，取完整结果做重放核对
    const { provider } = service.resolveAssignmentProvider("firefight");
    expect(provider).not.toBeNull();
    const { runAiGameAsync } = await import("../src/ai/driver");
    const start = createOpenPlayGame({
      seed: "m9-server-ai-replay",
      alpha: defaultAlphaRoster(),
      beta: defaultBetaRoster(),
    });
    const result = await runAiGameAsync(
      { seed: "m9-server-ai-replay", alpha: defaultAlphaRoster(), beta: defaultBetaRoster() },
      { llm: provider!, llmTimeoutMs: 2000 },
    );
    expect(result.state.phase).toBe("game_end");
    expect(Object.keys(result.replay.llmWeights).map(Number).sort()).toEqual([1, 2, 3, 4]);
    const replayed = replayGame(start, result.replay, KT3_PARAMS);
    expect(stateHash(replayed.state)).toBe(result.hash);
  }, 60_000);
});

describe("AI 自演 HTTP 路由（§30）", () => {
  it("POST /api/llm/ai-game：缺 seed 400；无提供商也可 200（llmUsed=false）", async () => {
    const rootDir = mkdtempSync(join(tmpdir(), "kz-m9-llm-aiapi-"));
    tempDirs.push(rootDir);
    const oldEnv = process.env.KZ_DATA_DIR;
    process.env.KZ_DATA_DIR = rootDir;
    resetDefaultLlmServiceForTests();

    const noSeed = await aiGameRoute(
      new Request("http://localhost/api/llm/ai-game", { method: "POST", body: JSON.stringify({}) }),
    );
    expect(noSeed.status).toBe(400);
    expect(await noSeed.json()).toMatchObject({ code: "BAD_INPUT" });

    const badJson = await aiGameRoute(
      new Request("http://localhost/api/llm/ai-game", { method: "POST", body: "{" }),
    );
    expect(badJson.status).toBe(400);

    // 尚无任何提供商：仍能跑完（无 LLM 路径）
    const offlineRes = await aiGameRoute(
      new Request("http://localhost/api/llm/ai-game", {
        method: "POST",
        body: JSON.stringify({ seed: "m9-aiapi-offline" }),
      }),
    );
    expect(offlineRes.status).toBe(200);
    const offline = (await offlineRes.json()) as {
      phase: string;
      llmUsed: boolean;
      chain: string[];
      llmWeightTps: number[];
      hash: string;
    };
    expect(offline.phase).toBe("game_end");
    expect(offline.llmUsed).toBe(false);
    expect(offline.chain).toEqual([]);
    expect(offline.llmWeightTps).toEqual([]);
    expect(offline.hash).toMatch(/^[0-9a-f]{64}$/);

    // 提供商 + 指派（GET 状态里带 readiness）
    const saveRes = await saveProviderRoute(
      new Request("http://localhost/api/llm/providers", {
        method: "POST",
        body: JSON.stringify({ ...PROVIDER, apiKey: "sk-api-key-1234" }),
      }),
    );
    expect(saveRes.status).toBe(200);
    const assignRes = await saveAssignmentRoute(
      new Request("http://localhost/api/llm/assignments", {
        method: "POST",
        body: JSON.stringify({ purpose: "firefight", primaryId: "gateway", fallbackIds: [] }),
      }),
    );
    expect(assignRes.status).toBe(200);
    const stateRes = await listProvidersRoute();
    const state = (await stateRes.json()) as LlmSettingsState;
    expect(state.readiness).toEqual([
      { purpose: "firefight", ready: true, chain: ["gateway"], skipped: [] },
    ]);

    if (oldEnv === undefined) delete process.env.KZ_DATA_DIR;
    else process.env.KZ_DATA_DIR = oldEnv;
  }, 60_000);
});
