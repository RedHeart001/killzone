import { canonicalJsonKnowledge } from "./hash";
import {
  IDENTITY_FIELDS,
  type DiffType,
  type IdentityField,
  type KnowledgeSource,
  type SourceKind,
  type VersionIdentity,
} from "./types";

/**
 * 字段级 / 版本级差异分类（v4 §4.2 表 4-3）。
 *
 * 自动可采纳只对数据卡（datasheet）的「数值变更」和「新增条目」开放；
 * 移除条目、规则文本变更、核心规则 / 任务包版本变化、军表失效一律需人工，
 * `autoAppliable = false`，服务端与界面都没有采纳入口。
 */

export interface ClassifiedDiff {
  diffType: DiffType;
  path: string;
  oldValue: string | null;
  newValue: string | null;
  autoAppliable: boolean;
  /** 界面与报告用的简短处理提示。 */
  hint: string;
}

const NUMERIC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

export function isNumericString(value: string): boolean {
  return NUMERIC_RE.test(value.trim()) && Number.isFinite(Number(value));
}

/** 规则/文本类字段（数据卡里的非数值文本字段）变更时不能自动采纳。 */
function looksLikeRuleTextPath(path: string): boolean {
  return /(^|\.)(rules|text|ability|abilities|keywords)(\.|$)/.test(path);
}

export function classifyFieldDiff(
  path: string,
  oldValue: string | null,
  newValue: string | null,
): ClassifiedDiff {
  if (oldValue === null && newValue !== null) {
    if (looksLikeRuleTextPath(path) || !isNumericString(newValue)) {
      return {
        diffType: "text_change",
        path,
        oldValue,
        newValue,
        autoAppliable: false,
        hint: "新增文本/规则类条目需人工核对，不自动采纳",
      };
    }
    return {
      diffType: "added",
      path,
      oldValue,
      newValue,
      autoAppliable: true,
      hint: "新增数值条目可勾选采纳",
    };
  }
  if (oldValue !== null && newValue === null) {
    return {
      diffType: "removed",
      path,
      oldValue,
      newValue,
      autoAppliable: false,
      hint: "移除条目可能影响已保存军表，必须人工核对",
    };
  }
  if (oldValue !== null && newValue !== null) {
    if (isNumericString(oldValue) && isNumericString(newValue) && !looksLikeRuleTextPath(path)) {
      return {
        diffType: "value_change",
        path,
        oldValue,
        newValue,
        autoAppliable: true,
        hint: "数值变更可勾选采纳",
      };
    }
    return {
      diffType: "text_change",
      path,
      oldValue,
      newValue,
      autoAppliable: false,
      hint: "文本/规则类变更需人工核对，不自动采纳",
    };
  }
  return {
    diffType: "text_change",
    path,
    oldValue,
    newValue,
    autoAppliable: false,
    hint: "无法判定的变更需人工核对",
  };
}

/** 数据卡字段级 diff：按路径字典序输出，便于确定性测试与报告。 */
export function diffDatasheetFields(
  oldFields: Record<string, string>,
  newFields: Record<string, string>,
): ClassifiedDiff[] {
  const paths = new Set([...Object.keys(oldFields), ...Object.keys(newFields)]);
  const out: ClassifiedDiff[] = [];
  for (const path of [...paths].sort()) {
    const hasOld = Object.hasOwn(oldFields, path);
    const hasNew = Object.hasOwn(newFields, path);
    const oldValue = hasOld ? oldFields[path]! : null;
    const newValue = hasNew ? newFields[path]! : null;
    if (oldValue === newValue) continue;
    out.push(classifyFieldDiff(path, oldValue, newValue));
  }
  return out;
}

function identityValueToString(field: IdentityField, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return canonicalJsonKnowledge(value);
  if (field === "complete") return value ? "true" : "false";
  return String(value);
}

function identityValuesEqual(field: IdentityField, a: unknown, b: unknown): boolean {
  if (a === undefined || a === null) return b === undefined || b === null;
  if (b === undefined || b === null) return false;
  if (field === "missions" && Array.isArray(a) && Array.isArray(b)) {
    return canonicalJsonKnowledge(a) === canonicalJsonKnowledge(b);
  }
  return a === b;
}

/**
 * 核心规则 / 任务包 / 背景书的版本级 diff。
 * 字段清单由 `IDENTITY_FIELDS` 决定；返回的每条均为 `text_change` 且 `autoAppliable=false`。
 * 背景书（lore）不参与规则校验，因此返回空数组（由调用方作为台账提示处理）。
 */
export function diffVersionIdentity(
  kind: SourceKind,
  previous: VersionIdentity | null,
  next: VersionIdentity,
): ClassifiedDiff[] {
  if (kind === "lore" || kind === "datasheet" || kind === "roster") return [];
  const fields = IDENTITY_FIELDS[kind];
  const out: ClassifiedDiff[] = [];
  for (const field of fields) {
    const oldRaw = previous?.[field];
    const newRaw = next[field];
    if (identityValuesEqual(field, oldRaw, newRaw)) continue;
    const oldValue = identityValueToString(field, oldRaw);
    const newValue = identityValueToString(field, newRaw);
    out.push({
      diffType: "text_change",
      path: `${kind}.${field}`,
      oldValue,
      newValue,
      autoAppliable: false,
      hint:
        kind === "mission_pack"
          ? "任务包版本/任务台账变化，请人工核对（不自动采纳）"
          : "规则标识变化：请打开新 PDF 核对变更页，确认后手动更新引擎参数",
    });
  }
  return out;
}

/** 上游标识哈希变了但可比对字段没有变化时，仍产出一条需人工的候选。 */
export function versionFingerprintDiff(
  kind: SourceKind,
  oldLabel: string,
  newLabel: string,
): ClassifiedDiff {
  return {
    diffType: "text_change",
    path: `${kind}.version_fingerprint`,
    oldValue: oldLabel,
    newValue: newLabel,
    autoAppliable: false,
    hint: "版本指纹变化：请打开新 PDF 核对变更页，确认后手动更新引擎参数",
  };
}

export function rosterStaleDiff(ref: { sourceId: string; path: string; value: string }, latestValue: string | null): ClassifiedDiff {
  const removed = latestValue === null;
  return {
    diffType: "roster_stale",
    path: `${ref.sourceId}::${ref.path}`,
    oldValue: ref.value,
    newValue: latestValue,
    autoAppliable: false,
    hint: removed
      ? "已保存军表引用的条目已被上游移除：重新从 .ros 导入并核对，或标记忽略"
      : "已保存军表引用的条目数值已被上游修改：重新从 .ros 导入并核对，或标记忽略",
  };
}

/** 供服务层构造候选时统一判断：只有数值类 datasheet 候选可被服务端采纳。 */
export function isAutoAppliableCandidate(input: {
  sourceKind: SourceKind;
  diffType: DiffType;
  autoAppliable: boolean;
}): boolean {
  return (
    input.sourceKind === "datasheet" &&
    input.autoAppliable === true &&
    (input.diffType === "value_change" || input.diffType === "added")
  );
}

export const DIFF_TYPE_LABELS: Record<DiffType, string> = {
  value_change: "数值变更",
  added: "新增条目",
  removed: "移除条目",
  text_change: "规则/文本变更",
  roster_stale: "军表失效",
};

export function sourceKindLabel(kind: SourceKind): string {
  switch (kind) {
    case "datasheet":
      return "数据卡";
    case "core_rules":
      return "核心规则";
    case "mission_pack":
      return "任务包";
    case "lore":
      return "背景书";
    case "roster":
      return "已保存军表";
  }
}

export function sourceChannelLabel(channel: KnowledgeSource["channel"]): string {
  switch (channel) {
    case "official_download":
      return "official_download";
    case "community_repo":
      return "community_repo";
    case "local_pdf":
      return "local_pdf";
    case "app":
      return "app";
  }
}
