"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * 知识库校验台（v4 §4.2 / 表 6-1 M8）。
 *
 * - 只在用户点击按钮时手动触发检测，无定时器、无自动检测；
 * - 规则类 / 军表类 / 移除条目 / 文本变更不渲染采纳按钮（服务端也二次拒绝）；
 * - 采纳数值类候选会生成新的不可变快照；旧快照保留，可随时回退。
 * 界面不直接接触 SQLite，只通过 `/api/knowledge/*` Route Handler 读写台账。
 */

interface SourceVM {
  id: string;
  kind: string;
  channel: string;
  title: string;
  localPath: string | null;
  localVersion: string | null;
  upstreamVersion: string | null;
  localHash: string | null;
  upstreamHash: string | null;
  checkedAt: number | null;
  status: string;
}

interface CandidateVM {
  id: string;
  sourceId: string;
  diffType: string;
  path: string;
  oldValue: string | null;
  newValue: string | null;
  autoAppliable: boolean;
  decision: string;
  detectedAt: number;
}

interface SnapshotVM {
  id: string;
  createdAt: number;
  sourceId: string;
  diffIds: string[];
  note: string | null;
  snapshotDir: string;
  dataHash: string;
  parentId: string | null;
  rollbackOf: string | null;
  active: boolean;
}

interface NoticeVM {
  sourceId: string;
  level: string;
  message: string;
}

interface ConsoleStateVM {
  generatedAt: number;
  edition: string;
  sources: SourceVM[];
  candidates: CandidateVM[];
  snapshots: SnapshotVM[];
  activeSnapshotId: string;
  report: string;
  counts: {
    sources: number;
    pending: number;
    accepted: number;
    ignored: number;
    staleSources: number;
    snapshots: number;
  };
  notices: NoticeVM[];
}

const KIND_LABELS: Record<string, string> = {
  datasheet: "数据卡",
  core_rules: "核心规则",
  mission_pack: "任务包",
  lore: "背景书",
  roster: "已保存军表",
};

const DIFF_LABELS: Record<string, string> = {
  value_change: "数值变更",
  added: "新增条目",
  removed: "移除条目",
  text_change: "规则/文本变更",
  roster_stale: "军表失效",
};

const DECISION_LABELS: Record<string, string> = {
  pending: "待裁决",
  accepted: "已采纳",
  ignored: "已忽略",
};

const STATUS_LABELS: Record<string, string> = {
  ok: "正常 ok",
  stale: "需关注 stale",
  unknown: "未知 unknown",
};

function canAccept(candidate: CandidateVM, sources: SourceVM[]): boolean {
  const source = sources.find((s) => s.id === candidate.sourceId);
  return (
    candidate.decision === "pending" &&
    source?.kind === "datasheet" &&
    candidate.autoAppliable === true &&
    (candidate.diffType === "value_change" || candidate.diffType === "added")
  );
}

function manualReason(candidate: CandidateVM): string {
  if (candidate.diffType === "roster_stale") return "军表失效需重新导入核对或标记忽略";
  if (candidate.diffType === "removed") return "移除条目必须人工核对引用";
  if (candidate.diffType === "text_change") return "规则/文本变更请人工核对 PDF 后改引擎代码";
  if (!candidate.autoAppliable) return "该类差异不在自动采纳范围";
  return "";
}

function shortHash(hash: string | null): string {
  return hash ? `${hash.slice(0, 12)}…` : "—";
}

function formatTime(ms: number | null): string {
  if (ms === null) return "—";
  return `${new Date(ms).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

async function requestState(url: string, init?: RequestInit): Promise<ConsoleStateVM> {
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
  if (typeof data !== "object" || data === null) {
    throw new Error("知识库接口返回了无法解析的内容");
  }
  return data as ConsoleStateVM;
}

export function KnowledgeConsole() {
  const [state, setState] = useState<ConsoleStateVM | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await requestState("/api/knowledge/state", { method: "GET" });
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

  const run = useCallback(
    async (label: string, url: string) => {
      setBusy(label);
      setError(null);
      try {
        const next = await requestState(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        setState(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const sourceTitle = (sourceId: string): string => {
    const source = state?.sources.find((s) => s.id === sourceId);
    return source ? source.title : sourceId;
  };

  return (
    <div className="knowledge-shell" data-testid="knowledge-shell">
      <header className="knowledge-header">
        <div className="brand">
          <h1>知识库校验台</h1>
          <p>
            KillZone Local · v4 §4.2 / M8 · 手动触发 · 不在对局路径上 · 固定版本{" "}
            <code>{state?.edition ?? "kt3-ulog-2026-11"}</code>
          </p>
        </div>
        <nav className="app-nav" aria-label="页面导航">
          <a className="btn btn-small" href="/">
            ← 返回棋盘
          </a>
        </nav>
      </header>

      <section className="knowledge-rule-banner" aria-label="校验台硬约束">
        <strong>三条硬约束：</strong>① 检测只出 pending 候选，绝不自动写活动数据或快照；② 只有数值类（数值变更 /
        新增条目）可采纳，每次采纳生成新的不可变快照；③ 规则类、任务包类、背景书台账与军表类
        <strong>没有采纳按钮</strong>，旧快照只增不改、可随时回退。
      </section>

      {error && (
        <div className="banner banner-error" role="alert" data-testid="knowledge-error">
          <span>
            <strong>操作未生效：</strong>
            {error}
          </span>
          <button type="button" className="btn btn-small" onClick={() => setError(null)}>
            关闭
          </button>
        </div>
      )}

      {!loaded && !state && <p className="empty-hint">正在读取本地知识台账…</p>}

      {state && (
        <>
          <section className="knowledge-toolbar" aria-label="手动检测">
            <div className="knowledge-counts">
              <div className="knowledge-count">
                <span>知识源</span>
                <strong data-testid="count-sources">{state.counts.sources}</strong>
              </div>
              <div className="knowledge-count">
                <span>待裁决</span>
                <strong data-testid="count-pending">{state.counts.pending}</strong>
              </div>
              <div className="knowledge-count">
                <span>已采纳</span>
                <strong data-testid="count-accepted">{state.counts.accepted}</strong>
              </div>
              <div className="knowledge-count">
                <span>已忽略</span>
                <strong data-testid="count-ignored">{state.counts.ignored}</strong>
              </div>
              <div className="knowledge-count">
                <span>stale 源</span>
                <strong data-testid="count-stale">{state.counts.staleSources}</strong>
              </div>
              <div className="knowledge-count">
                <span>快照</span>
                <strong data-testid="count-snapshots">{state.counts.snapshots}</strong>
              </div>
            </div>
            <div className="knowledge-actions">
              <button
                type="button"
                className="btn btn-primary"
                data-testid="knowledge-detect-btn"
                disabled={busy !== null}
                onClick={() => void run("detect", "/api/knowledge/detect")}
              >
                {busy === "detect" ? "检测中…" : "运行检测（手动）"}
              </button>
              <span className="knowledge-toolbar-hint">无定时任务、无自动写库；只取轻量标识并生成 pending 候选。</span>
            </div>
            <div className="knowledge-active-meta">
              活动快照：<code data-testid="active-snapshot-id">{state.activeSnapshotId}</code>
            </div>
          </section>

          {state.notices.length > 0 && (
            <section className="panel knowledge-notices" aria-label="最近一次检测提示">
              <div className="panel-head">
                <h3>最近一次检测提示</h3>
                <span className="panel-hint">仅提示，不自动采纳</span>
              </div>
              <ul className="knowledge-notice-list">
                {state.notices.map((notice, index) => (
                  <li key={`${notice.sourceId}-${index}`} className={notice.level === "warn" ? "is-warn" : ""}>
                    <code>{notice.sourceId}</code>：{notice.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <main className="knowledge-grid">
            <section className="panel knowledge-candidates-panel" aria-label="候选差异">
              <div className="panel-head">
                <h3>候选差异（pending 等裁决）</h3>
                <span className="panel-hint">
                  pending {state.counts.pending} · accepted {state.counts.accepted} · ignored {state.counts.ignored}
                </span>
              </div>
              {state.candidates.length === 0 ? (
                <p className="empty-hint">
                  暂无候选差异。点击「运行检测（手动）」比对本地 / 上游轻量标识；或通过 POST
                  /api/knowledge/detect 的 probes 显式构造上游变化。
                </p>
              ) : (
                <div className="knowledge-table-wrap">
                  <table className="knowledge-table" data-testid="candidates-table">
                    <thead>
                      <tr>
                        <th>来源</th>
                        <th>类型</th>
                        <th>字段路径</th>
                        <th>旧值 → 新值</th>
                        <th>裁决</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.candidates.map((candidate) => {
                        const accept = canAccept(candidate, state.sources);
                        return (
                          <tr
                            key={candidate.id}
                            data-testid={`candidate-row-${candidate.id}`}
                            data-auto-appliable={candidate.autoAppliable ? "true" : "false"}
                            data-decision={candidate.decision}
                          >
                            <td>
                              <div className="knowledge-source-cell">
                                <strong>{sourceTitle(candidate.sourceId)}</strong>
                                <code>{candidate.sourceId}</code>
                              </div>
                            </td>
                            <td>
                              <span
                                className={`chip ${
                                  candidate.autoAppliable ? "chip-ok" : "chip-warn"
                                }`}
                              >
                                {DIFF_LABELS[candidate.diffType] ?? candidate.diffType}
                              </span>
                            </td>
                            <td>
                              <code className="knowledge-path">{candidate.path}</code>
                            </td>
                            <td className="knowledge-values">
                              <span>{candidate.oldValue ?? "—"}</span>
                              <span aria-hidden="true"> → </span>
                              <strong>{candidate.newValue ?? "—"}</strong>
                            </td>
                            <td>
                              <span className={`chip chip-decision-${candidate.decision}`}>
                                {DECISION_LABELS[candidate.decision] ?? candidate.decision}
                              </span>
                            </td>
                            <td className="knowledge-row-actions">
                              {candidate.decision === "pending" ? (
                                <>
                                  {accept ? (
                                    <button
                                      type="button"
                                      className="btn btn-small btn-primary"
                                      data-testid={`accept-candidate-${candidate.id}`}
                                      disabled={busy !== null}
                                      onClick={() =>
                                        void run(
                                          `accept:${candidate.id}`,
                                          `/api/knowledge/candidates/${encodeURIComponent(candidate.id)}/accept`,
                                        )
                                      }
                                    >
                                      {busy === `accept:${candidate.id}` ? "采纳中…" : "采纳（数值类）"}
                                    </button>
                                  ) : (
                                    <span
                                      className="knowledge-manual-badge"
                                      data-testid={`manual-only-${candidate.id}`}
                                      title={manualReason(candidate)}
                                    >
                                      需人工 · 无采纳按钮
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-small"
                                    data-testid={`ignore-candidate-${candidate.id}`}
                                    disabled={busy !== null}
                                    onClick={() =>
                                      void run(
                                        `ignore:${candidate.id}`,
                                        `/api/knowledge/candidates/${encodeURIComponent(candidate.id)}/ignore`,
                                      )
                                    }
                                  >
                                    {busy === `ignore:${candidate.id}` ? "处理中…" : "忽略"}
                                  </button>
                                </>
                              ) : (
                                <span className="knowledge-decided-note">
                                  {candidate.decision === "accepted"
                                    ? "已生成新快照（见下方快照列表）"
                                    : "已忽略（未改活动数据）"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel knowledge-snapshots-panel" aria-label="不可变快照">
              <div className="panel-head">
                <h3>不可变快照</h3>
                <span className="panel-hint">snapshots/ 只增不改；回退会新建一条回退快照</span>
              </div>
              <div className="knowledge-snapshot-list">
                {[...state.snapshots].reverse().map((snapshot) => (
                  <article
                    key={snapshot.id}
                    className={`knowledge-snapshot${snapshot.active ? " is-active" : ""}`}
                    data-testid={`snapshot-row-${snapshot.id}`}
                    data-active={snapshot.active ? "true" : "false"}
                  >
                    <div className="knowledge-snapshot-head">
                      <code>{snapshot.id}</code>
                      {snapshot.active ? (
                        <span className="chip chip-active">当前活动</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-small"
                          data-testid={`rollback-snapshot-${snapshot.id}`}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(
                              `rollback:${snapshot.id}`,
                              `/api/knowledge/snapshots/${encodeURIComponent(snapshot.id)}/rollback`,
                            )
                          }
                        >
                          {busy === `rollback:${snapshot.id}` ? "回退中…" : "回退到此快照"}
                        </button>
                      )}
                    </div>
                    <div className="knowledge-snapshot-meta">
                      <span>{formatTime(snapshot.createdAt)}</span>
                      <span>source: {snapshot.sourceId}</span>
                      <span>diff: {snapshot.diffIds.length > 0 ? snapshot.diffIds.join(", ") : "—"}</span>
                      {snapshot.rollbackOf && <span>rollbackOf: {snapshot.rollbackOf}</span>}
                    </div>
                    <div className="knowledge-snapshot-note">{snapshot.note ?? "（无备注）"}</div>
                    <div className="knowledge-snapshot-path">
                      <code>{snapshot.snapshotDir}</code> · 数据哈希 <code>{snapshot.dataHash.slice(0, 16)}…</code>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="panel knowledge-sources-panel" aria-label="知识源台账">
              <div className="panel-head">
                <h3>知识源台账</h3>
                <span className="panel-hint">knowledge_source：本地 / 上游标识对照，不自动更新</span>
              </div>
              <div className="knowledge-table-wrap">
                <table className="knowledge-table" data-testid="sources-table">
                  <thead>
                    <tr>
                      <th>来源</th>
                      <th>类型 / 渠道</th>
                      <th>状态</th>
                      <th>本地版本</th>
                      <th>上游版本</th>
                      <th>本地哈希</th>
                      <th>上游哈希</th>
                      <th>上次检测</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.sources.map((source) => (
                      <tr key={source.id} data-testid={`source-row-${source.id}`} data-status={source.status}>
                        <td>
                          <div className="knowledge-source-cell">
                            <strong>{source.title}</strong>
                            <code>{source.id}</code>
                            {source.localPath && <span className="knowledge-local-path">{source.localPath}</span>}
                          </div>
                        </td>
                        <td>
                          <div className="knowledge-source-cell">
                            <span>{KIND_LABELS[source.kind] ?? source.kind}</span>
                            <code>{source.channel}</code>
                          </div>
                        </td>
                        <td>
                          <span className={`chip chip-status-${source.status}`}>
                            {STATUS_LABELS[source.status] ?? source.status}
                          </span>
                        </td>
                        <td>{source.localVersion ?? "—"}</td>
                        <td>{source.upstreamVersion ?? "—"}</td>
                        <td>
                          <code title={source.localHash ?? undefined}>{shortHash(source.localHash)}</code>
                        </td>
                        <td>
                          <code title={source.upstreamHash ?? undefined}>{shortHash(source.upstreamHash)}</code>
                        </td>
                        <td>{formatTime(source.checkedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="panel knowledge-report-panel" aria-label="检测报告">
              <div className="panel-head">
                <h3>检测报告</h3>
                <span className="panel-hint">由当前台账即时生成（不写库）</span>
              </div>
              <pre className="knowledge-report" data-testid="knowledge-report">
                {state.report}
              </pre>
            </section>
          </main>

          <footer className="app-footer">
            <strong>口径（v4 M8 / rules-notes §19）：</strong>
            本页只做知识台账比对与人工裁决，不在对局路径上、无定时任务、无自动写库；社区 BattleScribe
            仓库名与许可待确认（登记为 unknown，不编造数据）；任务包 missionCount=0 记录本地免费 PDF
            不含任务图与计分的实况；采纳的数值快照保存在 <code>snapshots/</code>，不直接改写引擎代码或历史回放。
          </footer>
        </>
      )}
    </div>
  );
}
