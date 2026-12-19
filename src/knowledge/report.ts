import {
  DIFF_TYPE_LABELS,
  sourceChannelLabel,
  sourceKindLabel,
} from "./diff";
import type { DiffCandidate, KnowledgeSource, VersionIdentity } from "./types";

/**
 * 检测报告文本（对齐 v4 §4.2 报告样例）。
 * 纯函数：由当前台账（sources + candidates）即时生成，不写库。
 */

export interface ReportSourceContext {
  source: KnowledgeSource;
  details?: { localMeta: VersionIdentity | null; upstreamMeta: VersionIdentity | null } | null;
}

function formatTime(ms: number | null): string {
  if (ms === null) return "—";
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

function versionTransition(source: KnowledgeSource): string {
  const parts: string[] = [];
  if (source.localVersion || source.upstreamVersion) {
    if (source.localVersion === source.upstreamVersion) {
      parts.push(source.localVersion ?? "未定版");
    } else {
      parts.push(`${source.localVersion ?? "—"} → ${source.upstreamVersion ?? "—"}`);
    }
  }
  if (source.channel === "official_download" || source.channel === "app" || source.channel === "community_repo") {
    if (source.kind === "datasheet" && source.localHash && source.upstreamHash && source.localHash !== source.upstreamHash) {
      parts.push(`哈希 ${source.localHash.slice(0, 8)} → ${source.upstreamHash.slice(0, 8)}`);
    }
  }
  if (source.checkedAt !== null) parts.push(`检测于 ${formatTime(source.checkedAt)} UTC`);
  return parts.join("，");
}

export function candidateTag(candidate: DiffCandidate): string {
  if (candidate.diffType === "value_change") return "数值";
  if (candidate.diffType === "added") return "新增";
  if (candidate.diffType === "removed") return "移除";
  if (candidate.diffType === "roster_stale") return "军表";
  return "规则";
}

export function candidateHint(candidate: DiffCandidate): string {
  if (candidate.diffType === "roster_stale") {
    return "重新从 .ros 导入并核对点数/条目，或标记忽略";
  }
  if (candidate.diffType === "removed") {
    return "移除条目需人工核对引用后处理（无采纳按钮）";
  }
  if (candidate.autoAppliable) return "数值类，可勾选采纳并生成不可变快照";
  if (candidate.sourceId.startsWith("killzone_")) {
    return "任务包版本/任务台账变化，请人工核对（无采纳按钮）";
  }
  return "打开新 PDF 核对变更页，确认后手动更新引擎参数（无采纳按钮）";
}

export function buildKnowledgeReport(
  sources: KnowledgeSource[],
  candidates: DiffCandidate[],
  generatedAt: number,
): string {
  const lines: string[] = [];
  lines.push(`[检测报告] ${formatTime(generatedAt)} UTC`);
  lines.push("说明：手动触发 · 只出候选，不自动写库；规则类与军表类无采纳按钮，采纳数值类会生成不可变快照。");

  const bySource = new Map<string, DiffCandidate[]>();
  for (const candidate of candidates) {
    const list = bySource.get(candidate.sourceId) ?? [];
    list.push(candidate);
    bySource.set(candidate.sourceId, list);
  }

  if (sources.length === 0) {
    lines.push("（尚未登记任何知识源）");
    return lines.join("\n");
  }

  const ordered = [...sources].sort((a, b) => a.id.localeCompare(b.id));
  for (const source of ordered) {
    const list = [...(bySource.get(source.id) ?? [])].sort((a, b) =>
      a.path === b.path ? a.id.localeCompare(b.id) : a.path.localeCompare(b.path),
    );
    const pending = list.filter((c) => c.decision === "pending");
    const accepted = list.filter((c) => c.decision === "accepted");
    const ignored = list.filter((c) => c.decision === "ignored");
    lines.push("");
    const transition = versionTransition(source);
    lines.push(
      `源：${source.title}（${sourceKindLabel(source.kind)} / 渠道：${sourceChannelLabel(source.channel)}，id: ${source.id}）` +
        (transition ? `（${transition}）` : ""),
    );
    lines.push(`  状态：${source.status}；候选 ${list.length}（pending ${pending.length} / accepted ${accepted.length} / ignored ${ignored.length}）`);
    if (source.kind === "lore") {
      lines.push("  [台账] 背景书只做书名/版本/齐套台账检查，不参与规则校验，不产生规则候选。");
      continue;
    }
    if (list.length === 0) {
      lines.push("  无差异。");
      continue;
    }
    for (const candidate of list) {
      const decisionLabel =
        candidate.decision === "accepted" ? "已采纳" : candidate.decision === "ignored" ? "已忽略" : "pending";
      const autoLabel = candidate.autoAppliable ? "[可采纳]" : "[需人工]";
      const oldText = candidate.oldValue ?? "—";
      const newText = candidate.newValue ?? "—";
      lines.push(
        `  [${candidateTag(candidate)}] ${candidate.path}    ${oldText} → ${newText}    ${autoLabel}（${DIFF_TYPE_LABELS[candidate.diffType]} / ${decisionLabel}）`,
      );
      if (candidate.decision === "pending" && !candidate.autoAppliable) {
        lines.push(`         → ${candidateHint(candidate)}`);
      }
      if (candidate.decision === "pending" && candidate.autoAppliable) {
        lines.push(`         → ${candidateHint(candidate)}`);
      }
    }
  }
  return lines.join("\n");
}
