import { resolve } from "node:path";
import {
  createAnthropicProvider,
  createFallbackChainProvider,
  createOpenAiCompatibleProvider,
  type LlmProvider,
} from "../ai/llm";
import {
  buildProviderView,
  keyFingerprint,
  resolveFallbackOrder,
  secretMatches,
  testConnectivity,
  validateLlmProviderConfig,
  type ConnectivityCategory,
  type LlmProtocol,
  type LlmProviderConfig,
  type ProviderView,
  type SecretCipher,
} from "../ai/providerConfig";
import {
  LlmStore,
  buildSecretRecordForStore,
  createLocalSecretCipher,
  type StoredAssignment,
} from "./llmStore";

/**
 * LLM 设置服务编排（M9 打磨，§29；v4 §5「模型配置入口」）。
 *
 * - 提供商列表：名称 / 协议 / 地址 / 模型 / 超时 / 密钥尾号 / 最后一次连通性测试结果与时间；
 * - 密钥单独存表（密文 + 尾号 + 指纹）；提交同一把密钥（指纹相同）时**跳过重写**；
 * - 连通性测试按类别回传（连得上 / 密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时 …）；
 * - **只读状态与写操作都返回脱敏视图**（永不返回明文密钥或密文）；
 * - 无定时任务：只有用户在界面上点「测试」或保存时才走服务端。
 *
 * 网络调用通过 `src/ai/llm.ts` 的 provider 工厂发出（该处默认 `globalThis.fetch`，
 * 本模块不直接 `fetch(`；测试注入 `fetchImpl` 不联网）。
 */

export class LlmSettingsError extends Error {
  readonly code: "NOT_FOUND" | "BAD_INPUT" | "CONFLICT" | "INTERNAL";

  constructor(code: LlmSettingsError["code"], message: string) {
    super(message);
    this.name = "LlmSettingsError";
    this.code = code;
  }
}

export interface LlmProviderInput {
  id: string;
  name: string;
  protocol: LlmProtocol;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** 新密钥（可选）；null/空串 = 不改密钥（不传则保持原密钥）。 */
  apiKey?: string | null;
}

export type { LlmProtocol };

export interface LlmSettingsState {
  generatedAt: number;
  edition: string;
  providers: ProviderView[];
  assignments: StoredAssignment[];
  /** 每条任务指派的就绪度（主模型 + 备选链里实际有密钥的 id）。 */
  readiness: LlmReadyRow[];
  notices: string[];
}

/** 任务指派的可用性：`chain` 是有密钥且已登记的可按序调用 id，`skipped` 是缺密钥/未知 id。 */
export interface LlmReadyRow {
  purpose: string;
  ready: boolean;
  chain: string[];
  skipped: string[];
}

export interface LlmSettingsServiceOptions {
  /** 根目录（与知识库共用 `<rootDir>/db/kz.db`，表名独立）。 */
  rootDir: string;
  now?: () => number;
  /** 覆盖默认本地 AES-256-GCM 加密器（测试可注入；仅服务端）。 */
  cipher?: SecretCipher;
  /** 覆盖连通性测试用的 fetch（测试注入，不联网）。 */
  fetchImpl?: typeof fetch;
}

export class LlmSettingsService {
  private readonly store: LlmStore;
  private readonly now: () => number;
  private readonly cipher: SecretCipher;
  private readonly fetchImpl?: typeof fetch;
  private readonly edition: string;

  constructor(options: LlmSettingsServiceOptions) {
    this.store = new LlmStore(options.rootDir);
    this.now = options.now ?? (() => Date.now());
    this.cipher = options.cipher ?? createLocalSecretCipher(options.rootDir);
    this.fetchImpl = options.fetchImpl;
    this.edition = "llm-settings/1";
  }

  close(): void {
    this.store.close();
  }

  getState(notices: string[] = []): LlmSettingsState {
    const stored = this.store.listProviders();
    const providers = stored.map((item) =>
      buildProviderView(item.config, item.secret, item.lastTest),
    );
    const assignments = this.store.listAssignments();
    const readiness = assignments.map((a) => this.readinessFor(a));
    return {
      generatedAt: this.now(),
      edition: this.edition,
      providers,
      assignments,
      readiness,
      notices,
    };
  }

  /**
   * 计算某条任务指派的可用性：主模型 + 备选链里有密钥的 id 依序进 `chain`，
   * 未知 id 或缺密钥的进 `skipped`（保持输入顺序、去重）。
   * 只看配置与密钥台账，不发网络请求。
   */
  readinessFor(assignment: StoredAssignment): LlmReadyRow {
    const stored = this.store.listProviders();
    const configs = stored.map((s) => s.config);
    const hasSecret = new Set(
      stored.filter((s) => s.secret !== null).map((s) => s.config.id),
    );
    const { order, unknownIds } = resolveFallbackOrder(
      configs,
      assignment.primaryId,
      assignment.fallbackIds,
    );
    const chain: string[] = [];
    const skipped: string[] = [];
    for (const config of order) {
      if (hasSecret.has(config.id)) chain.push(config.id);
      else skipped.push(config.id);
    }
    // 未知 id 也要报告（放在 skipped 末尾，保持稳定顺序）
    for (const id of unknownIds) if (!skipped.includes(id)) skipped.push(id);
    return { purpose: assignment.purpose, ready: chain.length > 0, chain, skipped };
  }

  /** 全部任务指派的就绪度（供状态与 AI 装配用）。 */
  listReadiness(): LlmReadyRow[] {
    return this.store.listAssignments().map((a) => this.readinessFor(a));
  }

  getProviderView(id: string): ProviderView | null {
    const stored = this.store.getProvider(id);
    if (!stored) return null;
    return buildProviderView(stored.config, stored.secret, stored.lastTest);
  }

  private requireProvider(id: string) {
    const stored = this.store.getProvider(id);
    if (!stored) throw new LlmSettingsError("NOT_FOUND", `找不到 LLM 提供商：${id}`);
    return stored;
  }

  /**
   * 保存（新增或更新）一个提供商配置；给出 apiKey 时写入/更新密钥台账。
   * 提交的密钥与库里指纹相同 ⇒ **跳过重写**（v4 §5）。
   */
  saveProvider(input: LlmProviderInput): LlmSettingsState {
    const notices: string[] = [];
    const config: LlmProviderConfig = {
      id: typeof input.id === "string" ? input.id.trim() : String(input.id),
      name: typeof input.name === "string" ? input.name.trim() : String(input.name),
      protocol: input.protocol,
      baseUrl: typeof input.baseUrl === "string" ? input.baseUrl.trim() : String(input.baseUrl),
      model: typeof input.model === "string" ? input.model.trim() : String(input.model),
      timeoutMs: input.timeoutMs,
      keyTail: null,
    };
    const errors = validateLlmProviderConfig(config);
    if (errors.length > 0) throw new LlmSettingsError("BAD_INPUT", `提供商配置不合法：${errors.join("；")}`);

    const now = this.now();
    this.store.upsertProvider(config, now);
    const apiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
    if (apiKey !== "") {
      const existing = this.store.getProvider(config.id)?.secret ?? null;
      if (secretMatches(existing, apiKey)) {
        notices.push(`密钥未变（指纹 ${keyFingerprint(apiKey).slice(0, 8)}），跳过重写`);
      } else {
        this.store.saveSecret(config.id, buildSecretRecordForStore(apiKey, this.cipher), now);
        notices.push(`密钥已更新（尾号 ${apiKey.slice(-4)}）`);
      }
    } else {
      notices.push("未提交新密钥，保留原密钥");
    }
    return this.getState(notices);
  }

  removeProvider(id: string): LlmSettingsState {
    this.requireProvider(id);
    this.store.deleteProvider(id);
    return this.getState([`已移除提供商 ${id}`]);
  }

  clearSecret(id: string): LlmSettingsState {
    this.requireProvider(id);
    const removed = this.store.clearSecret(id);
    return this.getState([removed ? `已清除 ${id} 的密钥` : `${id} 本来没有密钥`]);
  }

  /**
   * 连通性测试：用存储的配置 + 解密出的密钥构造 provider 发一次最小探测，按类别回传并落库。
   * 所有失败都归为类别，不抛错（除了找不到提供商）。
   */
  async testProvider(id: string): Promise<LlmSettingsState> {
    const stored = this.requireProvider(id);
    const testedAt = this.now();
    const config = stored.config;
    const startClock = this.now;

    let result: { category: ConnectivityCategory; ok: boolean; message: string; elapsedMs: number };
    if (!stored.secret) {
      result = {
        category: "auth_failed",
        ok: false,
        message: "尚未登记密钥：请先在设置页填写 API Key 再测试",
        elapsedMs: 0,
      };
    } else {
      let provider: LlmProvider | null = null;
      let decryptError: string | null = null;
      try {
        const apiKey = this.cipher.decrypt(stored.secret.ciphertext);
        provider = this.buildProvider(config, apiKey);
      } catch (error) {
        decryptError = error instanceof Error ? error.message : String(error);
      }
      if (provider === null) {
        result = {
          category: "unknown_error",
          ok: false,
          message: `无法解密已存密钥：${decryptError ?? "未知原因"}`,
          elapsedMs: 0,
        };
      } else {
        const probe = await testConnectivity({
          complete: (request) => provider!.complete(request),
          timeoutMs: config.timeoutMs,
          now: startClock,
        });
        result = {
          category: probe.category,
          ok: probe.ok,
          message: probe.message,
          elapsedMs: probe.elapsedMs,
        };
      }
    }

    this.store.saveLastTest(
      id,
      { ...result, testedAt },
      this.now(),
    );
    return this.getState([`连通性测试：${id} → ${result.message}`]);
  }

  private buildProvider(config: LlmProviderConfig, apiKey: string): LlmProvider {
    const shared = {
      baseUrl: config.baseUrl,
      apiKey,
      model: config.model,
      ...(this.fetchImpl !== undefined ? { fetchImpl: this.fetchImpl } : {}),
    };
    if (config.protocol === "anthropic") return createAnthropicProvider(shared);
    return createOpenAiCompatibleProvider(shared);
  }

  saveAssignment(purpose: string, primaryId: string | null, fallbackIds: string[]): LlmSettingsState {
    const text = typeof purpose === "string" ? purpose.trim() : "";
    if (text === "") throw new LlmSettingsError("BAD_INPUT", "任务指派缺少 purpose");
    if (primaryId !== null && this.store.getProvider(primaryId) === null) {
      throw new LlmSettingsError("BAD_INPUT", `主模型 ${primaryId} 不在提供商列表中`);
    }
    const ids = Array.isArray(fallbackIds) ? fallbackIds : [];
    const unknown = ids.filter((id) => this.store.getProvider(id) === null);
    if (unknown.length > 0) {
      throw new LlmSettingsError("BAD_INPUT", `备选链含未知提供商：${unknown.join(", ")}`);
    }
    this.store.saveAssignment({ purpose: text, primaryId, fallbackIds: [...new Set(ids)] });
    return this.getState([`已保存任务指派：${text}`]);
  }

  /** 供服务端 AI 装配用：按 id 取解密后的 provider（不返回给客户端）。 */
  resolveProvider(id: string): LlmProvider | null {
    const stored = this.store.getProvider(id);
    if (!stored || !stored.secret) return null;
    let apiKey: string;
    try {
      apiKey = this.cipher.decrypt(stored.secret.ciphertext);
    } catch {
      return null;
    }
    return this.buildProvider(stored.config, apiKey);
  }

  /**
   * 按任务指派组装可用的 LLM 提供商（§30）：主模型优先 + 备选链，
   * 只纳入已登记密钥且能解密的 id；单节点直接用该 provider，多节点包成
   * `createFallbackChainProvider`（主模型失败/超时自动落到备选，见 §17）。
   * 无可用节点返回 `null`（调用方应退回无 LLM 的默认权重路径，N1）。
   */
  resolveAssignmentProvider(purpose: string): {
    provider: LlmProvider | null;
    chain: string[];
    skipped: string[];
  } {
    const assignment = this.store.listAssignments().find((a) => a.purpose === purpose);
    if (!assignment) return { provider: null, chain: [], skipped: [] };
    const readiness = this.readinessFor(assignment);
    const providers: LlmProvider[] = [];
    const chain: string[] = [];
    for (const id of readiness.chain) {
      const provider = this.resolveProvider(id);
      if (provider !== null) {
        providers.push(provider);
        chain.push(id);
      }
    }
    if (providers.length === 0) {
      return { provider: null, chain: [], skipped: readiness.skipped };
    }
    const provider =
      providers.length === 1 ? providers[0]! : createFallbackChainProvider(providers);
    return { provider, chain, skipped: readiness.skipped };
  }
}

// ---------------------------------------------------------------------------
// 默认单例（只在请求时创建，不在模块加载时写库）
// ---------------------------------------------------------------------------

declare global {
  // eslint-disable-next-line no-var
  var __killzoneLlmService: { rootDir: string; service: LlmSettingsService } | undefined;
}

export function getDefaultLlmService(): LlmSettingsService {
  const rootDir = process.env.KZ_DATA_DIR ? resolve(process.env.KZ_DATA_DIR) : process.cwd();
  const existing = globalThis.__killzoneLlmService;
  if (existing && existing.rootDir === rootDir) return existing.service;
  if (existing) existing.service.close();
  const service = new LlmSettingsService({ rootDir });
  globalThis.__killzoneLlmService = { rootDir, service };
  return service;
}

export function resetDefaultLlmServiceForTests(): void {
  const existing = globalThis.__killzoneLlmService;
  if (existing) {
    existing.service.close();
    globalThis.__killzoneLlmService = undefined;
  }
}
