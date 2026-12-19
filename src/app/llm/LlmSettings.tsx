"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * LLM 设置页（M9 打磨，§29；v4 §5「模型配置入口」）。
 *
 * - 上半：提供商卡片（名称 / 协议 / 地址 / 模型 / 密钥尾号 / 最后一次连通性测试类别与时间），
 *   点开可改地址、换密钥、跑连通性测试；
 * - 下半：任务指派表（主模型 + 备选链，逗号分隔 id）；
 * - 只通过 `/api/llm/*` Route Handler 读写，界面**从不拿到明文密钥或密文**（服务端只回脱敏视图）；
 * - 无定时任务、无自动写库：保存与测试都只在按钮点击时触发。
 */

interface SecretVM {
  tail: string;
  fingerprint: string;
  fingerprintShort: string;
}

interface LastTestVM {
  category: string;
  label: string;
  ok: boolean;
  testedAt: number | null;
  elapsedMs: number | null;
  message: string | null;
}

interface ProviderVM {
  id: string;
  name: string;
  protocol: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  secret: SecretVM | null;
  lastTest: LastTestVM | null;
}

interface AssignmentVM {
  purpose: string;
  primaryId: string | null;
  fallbackIds: string[];
}

interface ReadyRowVM {
  purpose: string;
  ready: boolean;
  chain: string[];
  skipped: string[];
}

interface StateVM {
  generatedAt: number;
  edition: string;
  providers: ProviderVM[];
  assignments: AssignmentVM[];
  readiness?: ReadyRowVM[];
  notices: string[];
}

interface AiGameSummaryVM {
  seed: string;
  purpose: string;
  chain: string[];
  skipped: string[];
  llmUsed: boolean;
  hash: string;
  commits: number;
  fallbacks: number;
  llmFallbacks: number;
  phase: string;
  tp: number;
  llmWeightTps: number[];
}

interface ProviderForm {
  id: string;
  name: string;
  protocol: "openai_compatible" | "anthropic";
  baseUrl: string;
  model: string;
  timeoutMs: string;
  apiKey: string;
}

const EMPTY_FORM: ProviderForm = {
  id: "",
  name: "",
  protocol: "openai_compatible",
  baseUrl: "https://api.openai.com/v1",
  model: "",
  timeoutMs: "4000",
  apiKey: "",
};

const PROTOCOL_LABELS: Record<string, string> = {
  openai_compatible: "OpenAI 兼容协议",
  anthropic: "Anthropic Messages",
};

function formatTime(ms: number | null): string {
  if (ms === null) return "—";
  return `${new Date(ms).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

async function requestState(url: string, init?: RequestInit): Promise<StateVM> {
  const response = await fetch(url, init);
  let data: unknown = null;
  try {
    data = (await response.json()) as unknown;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `请求失败（HTTP ${response.status}）`;
    throw new Error(message);
  }
  if (typeof data !== "object" || data === null) throw new Error("LLM 设置接口返回了无法解析的内容");
  return data as StateVM;
}

export function LlmSettings() {
  const [state, setState] = useState<StateVM | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState<ProviderForm>(EMPTY_FORM);
  const [assignmentDraft, setAssignmentDraft] = useState({
    purpose: "firefight",
    primaryId: "",
    fallbackIds: "",
  });
  const [aiGame, setAiGame] = useState<AiGameSummaryVM | null>(null);
  const [aiSeed, setAiSeed] = useState("llm-settings-demo");

  const load = useCallback(async () => {
    try {
      const next = await requestState("/api/llm/providers", { method: "GET" });
      setState(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const post = useCallback(async (label: string, url: string, body: unknown) => {
    setBusy(label);
    setError(null);
    try {
      const next = await requestState(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const postAiGame = useCallback(async () => {
    setBusy("ai-game");
    setError(null);
    try {
      const response = await fetch("/api/llm/ai-game", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ seed: aiSeed.trim(), purpose: assignmentDraft.purpose.trim() || "firefight" }),
      });
      let data: unknown = null;
      try {
        data = (await response.json()) as unknown;
      } catch {
        data = null;
      }
      if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && typeof (data as { error?: unknown }).error === "string"
            ? (data as { error: string }).error
            : `请求失败（HTTP ${response.status}）`;
        throw new Error(message);
      }
      setAiGame(data as AiGameSummaryVM);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, [aiSeed, assignmentDraft.purpose]);

  const deleteProvider = useCallback(async (id: string) => {
    setBusy(`delete:${id}`);
    setError(null);
    try {
      const next = await requestState(`/api/llm/providers/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const submitForm = () => {
    const payload = {
      id: form.id.trim(),
      name: form.name.trim(),
      protocol: form.protocol,
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      timeoutMs: Number(form.timeoutMs),
      ...(form.apiKey.trim() !== "" ? { apiKey: form.apiKey } : {}),
    };
    void post("save", "/api/llm/providers", payload);
  };

  return (
    <div className="llm-shell" data-testid="llm-shell">
      <header className="knowledge-header">
        <div className="brand">
          <h1>LLM 设置</h1>
          <p>
            KillZone Local · v4 §5 模型配置入口 · 密钥单独存表（密文 / 尾号 / 指纹）· 界面只拿到脱敏视图
          </p>
        </div>
        <nav className="app-nav" aria-label="页面导航">
          <a className="btn btn-small" href="/">
            ← 返回棋盘
          </a>
          <a className="btn btn-small" href="/knowledge">
            知识库校验台
          </a>
        </nav>
      </header>

      <section className="knowledge-rule-banner" aria-label="配置纪律">
        <strong>纪律：</strong>① 界面与接口响应永不返回明文密钥或密文（只给尾号与指纹短码）；
        ② 提交同一把密钥（指纹相同）时跳过重写；③ 连通性测试只在点击按钮时触发，按类别回传
        （连得上 / 密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时）；④ 无定时任务、无自动写库。
      </section>

      {error && (
        <div className="banner banner-error" role="alert" data-testid="llm-error">
          <span>
            <strong>操作未生效：</strong>
            {error}
          </span>
          <button type="button" className="btn btn-small" onClick={() => setError(null)}>
            关闭
          </button>
        </div>
      )}

      {!loaded && !state && <p className="empty-hint">正在读取本地 LLM 配置…</p>}

      {state && (
        <>
          {state.notices.length > 0 && (
            <section className="panel" aria-label="最近一次操作提示">
              <div className="panel-head">
                <h3>最近一次操作提示</h3>
              </div>
              <ul className="knowledge-notice-list" data-testid="llm-notices">
                {state.notices.map((notice, index) => (
                  <li key={index}>{notice}</li>
                ))}
              </ul>
            </section>
          )}

          <main className="llm-grid">
            <section className="panel" aria-label="提供商列表">
              <div className="panel-head">
                <h3>提供商列表</h3>
                <span className="panel-hint" data-testid="llm-provider-count">
                  {state.providers.length} 个
                </span>
              </div>
              {state.providers.length === 0 ? (
                <p className="empty-hint" data-testid="llm-empty">
                  尚未配置提供商。在右侧表单填写名称、协议、地址、模型与密钥后保存（本地台账，不联网）。
                </p>
              ) : (
                <div className="llm-provider-list">
                  {state.providers.map((provider) => (
                    <article
                      key={provider.id}
                      className="llm-provider-card"
                      data-testid={`llm-provider-${provider.id}`}
                    >
                      <div className="llm-provider-head">
                        <strong>{provider.name}</strong>
                        <code>{provider.id}</code>
                        <span className="chip">{PROTOCOL_LABELS[provider.protocol] ?? provider.protocol}</span>
                      </div>
                      <div className="llm-provider-meta">
                        <span>
                          地址 <code>{provider.baseUrl}</code>
                        </span>
                        <span>
                          模型 <code>{provider.model}</code>
                        </span>
                        <span>超时 {provider.timeoutMs}ms</span>
                      </div>
                      <div className="llm-provider-secret" data-testid={`llm-secret-${provider.id}`}>
                        {provider.secret ? (
                          <>
                            密钥尾号 <code>{provider.secret.tail}</code> · 指纹{" "}
                            <code>{provider.secret.fingerprintShort}</code>
                          </>
                        ) : (
                          "尚未登记密钥"
                        )}
                      </div>
                      <div className="llm-provider-test" data-testid={`llm-test-result-${provider.id}`}>
                        {provider.lastTest ? (
                          <>
                            <span className={`chip ${provider.lastTest.ok ? "chip-ok" : "chip-warn"}`}>
                              {provider.lastTest.label}
                            </span>
                            <span className="panel-hint">
                              {formatTime(provider.lastTest.testedAt)} · {provider.lastTest.elapsedMs ?? 0}ms
                              {provider.lastTest.message ? ` · ${provider.lastTest.message}` : ""}
                            </span>
                          </>
                        ) : (
                          "尚未测试连通性"
                        )}
                      </div>
                      <div className="llm-provider-actions">
                        <button
                          type="button"
                          className="btn btn-small"
                          data-testid={`llm-test-btn-${provider.id}`}
                          disabled={busy !== null}
                          onClick={() =>
                            void post(
                              `test:${provider.id}`,
                              `/api/llm/providers/${encodeURIComponent(provider.id)}/test`,
                              {},
                            )
                          }
                        >
                          {busy === `test:${provider.id}` ? "测试中…" : "连通性测试"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-small"
                          data-testid={`llm-clear-secret-${provider.id}`}
                          disabled={busy !== null || !provider.secret}
                          onClick={() =>
                            void post(
                              `clear:${provider.id}`,
                              `/api/llm/providers/${encodeURIComponent(provider.id)}/secret`,
                              {},
                            )
                          }
                        >
                          清除密钥
                        </button>
                        <button
                          type="button"
                          className="btn btn-small"
                          data-testid={`llm-edit-${provider.id}`}
                          disabled={busy !== null}
                          onClick={() =>
                            setForm({
                              id: provider.id,
                              name: provider.name,
                              protocol: provider.protocol as ProviderForm["protocol"],
                              baseUrl: provider.baseUrl,
                              model: provider.model,
                              timeoutMs: String(provider.timeoutMs),
                              apiKey: "",
                            })
                          }
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="btn btn-small"
                          data-testid={`llm-delete-${provider.id}`}
                          disabled={busy !== null}
                          onClick={() => void deleteProvider(provider.id)}
                        >
                          移除
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="panel" aria-label="新增或修改提供商">
              <div className="panel-head">
                <h3>新增 / 修改提供商</h3>
                <span className="panel-hint">密钥留空 = 保留原密钥</span>
              </div>
              <div className="llm-form">
                <label htmlFor="llm-id">ID（字母数字_-）</label>
                <input
                  id="llm-id"
                  data-testid="llm-form-id"
                  value={form.id}
                  spellCheck={false}
                  onChange={(e) => setForm({ ...form, id: e.target.value })}
                  placeholder="local-gateway"
                />
                <label htmlFor="llm-name">名称</label>
                <input
                  id="llm-name"
                  data-testid="llm-form-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="本地网关"
                />
                <label htmlFor="llm-protocol">协议</label>
                <select
                  id="llm-protocol"
                  data-testid="llm-form-protocol"
                  value={form.protocol}
                  onChange={(e) =>
                    setForm({ ...form, protocol: e.target.value as ProviderForm["protocol"] })
                  }
                >
                  <option value="openai_compatible">OpenAI 兼容协议</option>
                  <option value="anthropic">Anthropic Messages</option>
                </select>
                <label htmlFor="llm-base">地址（http/https）</label>
                <input
                  id="llm-base"
                  data-testid="llm-form-baseUrl"
                  value={form.baseUrl}
                  spellCheck={false}
                  onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                />
                <label htmlFor="llm-model">模型</label>
                <input
                  id="llm-model"
                  data-testid="llm-form-model"
                  value={form.model}
                  spellCheck={false}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                />
                <label htmlFor="llm-timeout">超时（毫秒）</label>
                <input
                  id="llm-timeout"
                  data-testid="llm-form-timeoutMs"
                  value={form.timeoutMs}
                  onChange={(e) => setForm({ ...form, timeoutMs: e.target.value })}
                />
                <label htmlFor="llm-key">API Key（只写到服务端密钥表）</label>
                <input
                  id="llm-key"
                  data-testid="llm-form-apiKey"
                  type="password"
                  value={form.apiKey}
                  autoComplete="off"
                  onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                  placeholder="留空表示不改密钥"
                />
                <div className="llm-form-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-testid="llm-save-btn"
                    disabled={busy !== null}
                    onClick={submitForm}
                  >
                    {busy === "save" ? "保存中…" : "保存提供商"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    data-testid="llm-reset-form"
                    onClick={() => setForm(EMPTY_FORM)}
                  >
                    清空表单
                  </button>
                </div>
              </div>
            </section>

            <section className="panel" aria-label="任务指派表">
              <div className="panel-head">
                <h3>任务指派</h3>
                <span className="panel-hint">主模型 + 备选链（逗号分隔 id）</span>
              </div>
              {state.assignments.length > 0 && (
                <ul className="knowledge-notice-list" data-testid="llm-assignment-list">
                  {state.assignments.map((a) => {
                    const ready = state.readiness?.find((r) => r.purpose === a.purpose);
                    return (
                      <li key={a.purpose}>
                        <code>{a.purpose}</code>：主 {a.primaryId ?? "—"} · 备选{" "}
                        {a.fallbackIds.length > 0 ? a.fallbackIds.join(" → ") : "—"}
                        {ready ? (
                          <span className="panel-hint" data-testid={`llm-readiness-${a.purpose}`}>
                            {" "}
                            · 就绪 {ready.ready ? "是" : "否"}（可用链 {ready.chain.length > 0 ? ready.chain.join(" → ") : "—"}
                            {ready.skipped.length > 0 ? ` · 跳过 ${ready.skipped.join(", ")}` : ""}）
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="llm-form">
                <label htmlFor="llm-purpose">用途</label>
                <input
                  id="llm-purpose"
                  data-testid="llm-assignment-purpose"
                  value={assignmentDraft.purpose}
                  onChange={(e) => setAssignmentDraft({ ...assignmentDraft, purpose: e.target.value })}
                />
                <label htmlFor="llm-primary">主模型 id</label>
                <input
                  id="llm-primary"
                  data-testid="llm-assignment-primary"
                  value={assignmentDraft.primaryId}
                  onChange={(e) => setAssignmentDraft({ ...assignmentDraft, primaryId: e.target.value })}
                />
                <label htmlFor="llm-fallback">备选链（逗号分隔）</label>
                <input
                  id="llm-fallback"
                  data-testid="llm-assignment-fallback"
                  value={assignmentDraft.fallbackIds}
                  onChange={(e) => setAssignmentDraft({ ...assignmentDraft, fallbackIds: e.target.value })}
                />
                <div className="llm-form-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    data-testid="llm-assignment-save"
                    disabled={busy !== null}
                    onClick={() =>
                      void post("assignment", "/api/llm/assignments", {
                        purpose: assignmentDraft.purpose.trim(),
                        primaryId: assignmentDraft.primaryId.trim() === "" ? null : assignmentDraft.primaryId.trim(),
                        fallbackIds: assignmentDraft.fallbackIds
                          .split(",")
                          .map((s) => s.trim())
                          .filter((s) => s !== ""),
                      })
                    }
                  >
                    保存指派
                  </button>
                </div>
              </div>
            </section>

            <section className="panel" aria-label="AI 自演验证">
              <div className="panel-head">
                <h3>AI 自演（用已存配置）</h3>
                <span className="panel-hint">点击才触发；无可用提供商则走无 LLM 路径</span>
              </div>
              <div className="llm-form">
                <label htmlFor="llm-ai-seed">种子</label>
                <input
                  id="llm-ai-seed"
                  data-testid="llm-ai-seed"
                  value={aiSeed}
                  spellCheck={false}
                  onChange={(e) => setAiSeed(e.target.value)}
                />
                <div className="llm-form-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    data-testid="llm-ai-run"
                    disabled={busy !== null}
                    onClick={() => void postAiGame()}
                  >
                    {busy === "ai-game" ? "推演中…" : "跑一局 AI 自演"}
                  </button>
                </div>
                {aiGame && (
                  <div className="llm-ai-result" data-testid="llm-ai-result">
                    <div>
                      终局 {aiGame.phase}（TP {aiGame.tp}）· 步数 {aiGame.commits} · 兜底{" "}
                      {aiGame.fallbacks} · LLM 退回 {aiGame.llmFallbacks}
                    </div>
                    <div>
                      提供商链 {aiGame.chain.length > 0 ? aiGame.chain.join(" → ") : "—"} ·{" "}
                      {aiGame.llmUsed ? `LLM 权重 TP ${aiGame.llmWeightTps.join(",") || "—"}` : "未使用 LLM"}
                    </div>
                    <div>
                      哈希 <code>{aiGame.hash.slice(0, 16)}…</code>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </main>
        </>
      )}
    </div>
  );
}
