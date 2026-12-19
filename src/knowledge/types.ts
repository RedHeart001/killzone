/**
 * 知识库校验台的领域类型（v4 §4.2 / 表 6-1 M8 / 附录 A）。
 *
 * 本模块只描述工程数据结构，不含任何 Kill Team 规则取值：
 * 所有数值都由数据目录 / 官方 PDF 指纹 / 已核实的数据卡常量提供。
 */

export const SOURCE_KINDS = ["datasheet", "core_rules", "mission_pack", "lore", "roster"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_CHANNELS = ["official_download", "community_repo", "local_pdf", "app"] as const;
export type SourceChannel = (typeof SOURCE_CHANNELS)[number];

export const SOURCE_STATUSES = ["ok", "stale", "unknown"] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

export const DIFF_TYPES = ["value_change", "added", "removed", "text_change", "roster_stale"] as const;
export type DiffType = (typeof DIFF_TYPES)[number];

export const DECISIONS = ["pending", "accepted", "ignored"] as const;
export type Decision = (typeof DECISIONS)[number];

/** 每个知识源一行（对应 v4 附录 A `knowledge_source` 表字段）。 */
export interface KnowledgeSource {
  id: string;
  kind: SourceKind;
  channel: SourceChannel;
  title: string;
  /** 本地文件或目录（相对数据根目录或绝对路径）；台账要能回到实际文件。 */
  localPath: string | null;
  localVersion: string | null;
  upstreamVersion: string | null;
  localHash: string | null;
  upstreamHash: string | null;
  /** 上次检测时间（Unix ms）。 */
  checkedAt: number | null;
  status: SourceStatus;
}

/**
 * 版本级资料（核心规则 / 任务包 / 背景书）的轻量标识。
 * 只做版本号、批次号、发布日期、页数、条款目录指纹等元数据比对，不解析正文。
 */
export interface VersionIdentity {
  title?: string | null;
  version?: string | null;
  batch?: string | null;
  publishedAt?: string | null;
  pages?: number | null;
  tocHash?: string | null;
  missionCount?: number | null;
  missions?: string[] | null;
  complete?: boolean | null;
  fileHash?: string | null;
}

export type IdentityField = keyof VersionIdentity;

/** 每类版本级资料参与比对的字段（v4 表 4-2 的检测粒度）。 */
export const IDENTITY_FIELDS: Record<"core_rules" | "mission_pack" | "lore", readonly IdentityField[]> = {
  core_rules: ["version", "batch", "publishedAt", "pages", "tocHash", "fileHash"],
  mission_pack: ["version", "batch", "publishedAt", "pages", "tocHash", "missionCount", "missions", "fileHash"],
  lore: ["title", "version", "complete", "fileHash"],
};

/** 已保存军表引用的建表条目（字段级失效检查用）。 */
export interface RosterRef {
  /** 被引用的数据源 id（通常是 datasheet 源）。 */
  sourceId: string;
  /** 被引用的字段路径，与 dataset 路径一致。 */
  path: string;
  /** 保存军表时记录的值；上游删除或改动它即标记 stale。 */
  value: string;
}

/** 知识源的附加台账（不改变 v4 `knowledge_source` 必需列）。 */
export interface KnowledgeSourceDetails {
  sourceId: string;
  localMeta: VersionIdentity | null;
  upstreamMeta: VersionIdentity | null;
  rosterRefs: RosterRef[] | null;
}

/** 候选差异（对应 v4 `diff_candidate` 表）。 */
export interface DiffCandidate {
  id: string;
  sourceId: string;
  diffType: DiffType;
  path: string;
  oldValue: string | null;
  newValue: string | null;
  autoAppliable: boolean;
  decision: Decision;
  detectedAt: number;
}

/** 数据集：sourceId -> (字段路径 -> 规范字符串值)。 */
export type KnowledgeDataset = Record<string, Record<string, string>>;

/** 不可变快照载荷（写入 `snapshots/{ts}_{source}_{hash}/snapshot.json`）。 */
export interface SnapshotPayload {
  format: "kz.knowledge.snapshot";
  version: 1;
  id: string;
  createdAt: number;
  sourceId: string;
  diffIds: string[];
  /** 当前快照累计包含的已采纳候选（回退时据此重开被撤销的候选）。 */
  appliedCandidateIds: string[];
  parentId: string | null;
  rollbackOf: string | null;
  note: string;
  dataHash: string;
  dataset: KnowledgeDataset;
}

/** 快照索引行（对应 v4 `snapshot` 表，并扩展不可变文件定位字段）。 */
export interface SnapshotRow {
  id: string;
  createdAt: number;
  sourceId: string;
  diffIds: string[];
  note: string | null;
  snapshotDir: string;
  dataHash: string;
  payloadHash: string;
  parentId: string | null;
  rollbackOf: string | null;
}

export interface SnapshotSummary {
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

/** 上游轻量标识探测结果；默认离线探针、测试注入与 API 手动输入共用此形状。 */
export type UpstreamProbeResult =
  | { available: false; reason?: string }
  | {
      available: true;
      version?: string | null;
      identity?: VersionIdentity;
      /** 仅 datasheet 源使用：完整的上游结构化字段表（字段级 diff）。 */
      dataset?: Record<string, string>;
      /** 上游标识哈希；缺省时由 identity / dataset 规范哈希推导。 */
      hash?: string;
    };

export interface UpstreamProbe {
  probe(source: KnowledgeSource, details: KnowledgeSourceDetails): UpstreamProbeResult;
}

export interface SourceProbeMap {
  [sourceId: string]: UpstreamProbeResult;
}

export interface DetectOptions {
  /** 按 sourceId 显式注入上游标识（测试或 API 手动构造上游变化）。 */
  probes?: SourceProbeMap;
  /** 覆盖默认文件系统探针。 */
  probe?: UpstreamProbe;
  now?: number;
}

export interface DetectionNotice {
  sourceId: string;
  level: "info" | "warn";
  message: string;
}

export interface DetectionOutcome {
  state: KnowledgeConsoleState;
  newCandidateIds: string[];
  notices: DetectionNotice[];
}

export interface RegisterSourceInput {
  source: KnowledgeSource;
  localMeta?: VersionIdentity | null;
  upstreamMeta?: VersionIdentity | null;
  rosterRefs?: RosterRef[] | null;
}

export interface KnowledgeCounts {
  sources: number;
  pending: number;
  accepted: number;
  ignored: number;
  staleSources: number;
  snapshots: number;
}

/** 校验台页面/API 的完整只读视图。 */
export interface KnowledgeConsoleState {
  generatedAt: number;
  edition: string;
  sources: KnowledgeSource[];
  sourceDetails: Record<string, KnowledgeSourceDetails>;
  candidates: DiffCandidate[];
  snapshots: SnapshotSummary[];
  activeSnapshotId: string;
  activeDataset: KnowledgeDataset;
  report: string;
  counts: KnowledgeCounts;
  notices: DetectionNotice[];
}

export type KnowledgeErrorCode = "NOT_FOUND" | "CONFLICT" | "MANUAL_ONLY" | "INTEGRITY" | "BAD_INPUT";

export class KnowledgeError extends Error {
  readonly code: KnowledgeErrorCode;

  constructor(code: KnowledgeErrorCode, message: string) {
    super(message);
    this.name = "KnowledgeError";
    this.code = code;
  }
}
