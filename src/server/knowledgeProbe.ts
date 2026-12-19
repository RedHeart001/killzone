import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import type {
  KnowledgeSource,
  KnowledgeSourceDetails,
  UpstreamProbe,
  UpstreamProbeResult,
  VersionIdentity,
} from "../knowledge/types";

/**
 * 默认离线上游探针（不联网、不自动下载任何全文）。
 *
 * 只取轻量标识：
 * - 版本级资料（核心规则 / 任务包 / 背景书）：优先读本地
 *   `data/sources/upstream/<sourceId>.json` 标识清单；否则读取本地 PDF 的
 *   文件哈希 + 页数（不解析正文）。
 * - 数据卡：读本地 `data/sources/upstream/<sourceId>.json` 的结构化字段表
 *   （`{ version?, dataset: { path: value } }`），用于字段级 diff；
 *   未放置时返回不可用，不伪造上游数据。
 * - 已保存军表：不直接探测，由检测流程按引用条目评估 stale。
 *
 * 测试或 API 调用方可以显式注入 `UpstreamProbe` / probes 映射来构造上游变化。
 */

export interface UpstreamManifest {
  available?: boolean;
  reason?: string;
  version?: string | null;
  identity?: VersionIdentity;
  dataset?: Record<string, string>;
  hash?: string | null;
}

export function resolveLocalPath(rootDir: string, localPath: string | null): string | null {
  if (!localPath) return null;
  return isAbsolute(localPath) ? localPath : resolve(rootDir, localPath);
}

export function hashFileSha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** 轻量 PDF 页数统计：数 `/Type /Page`（非 `/Pages`）；不解析压缩正文。 */
export function countPdfPages(path: string): number | null {
  try {
    const text = readFileSync(path).toString("latin1");
    const pageObjects = text.match(/\/Type\s*\/Page\b/g);
    if (pageObjects && pageObjects.length > 0) return pageObjects.length;
    const counts = [...text.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]));
    const max = counts.length > 0 ? Math.max(...counts) : 0;
    return max > 0 ? max : null;
  } catch {
    return null;
  }
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value as Record<string, unknown>).every((v) => typeof v === "string")
  );
}

function readManifest(rootDir: string, sourceId: string): UpstreamManifest | null {
  const file = join(rootDir, "data", "sources", "upstream", `${sourceId}.json`);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return { available: false, reason: `上游标识清单格式非法：${file}` };
    }
    return raw as UpstreamManifest;
  } catch (error) {
    return { available: false, reason: `上游标识清单无法解析：${(error as Error).message}` };
  }
}

function pickIdentity(manifest: UpstreamManifest): VersionIdentity {
  if (manifest.identity && typeof manifest.identity === "object") return manifest.identity;
  const identity: VersionIdentity = {};
  const keys: (keyof VersionIdentity)[] = [
    "title",
    "version",
    "batch",
    "publishedAt",
    "pages",
    "tocHash",
    "missionCount",
    "missions",
    "complete",
    "fileHash",
  ];
  for (const key of keys) {
    if (Object.hasOwn(manifest, key)) {
      (identity as Record<string, unknown>)[key] = (manifest as Record<string, unknown>)[key];
    }
  }
  if (manifest.version !== undefined) identity.version = manifest.version;
  return identity;
}

function probeFromManifest(manifest: UpstreamManifest, source: KnowledgeSource): UpstreamProbeResult {
  if (manifest.available === false) {
    return { available: false, reason: manifest.reason ?? "上游探针标记不可用" };
  }
  const identity = pickIdentity(manifest);
  const hash = typeof manifest.hash === "string" && manifest.hash.length > 0 ? manifest.hash : undefined;
  if (source.kind === "datasheet") {
    if (!manifest.dataset || !isStringRecord(manifest.dataset)) {
      return { available: false, reason: "上游清单缺 dataset 字段表，无法做数据卡字段级 diff" };
    }
    return {
      available: true,
      version: identity.version ?? manifest.version ?? null,
      identity,
      dataset: manifest.dataset,
      hash,
    };
  }
  return {
    available: true,
    version: identity.version ?? manifest.version ?? null,
    identity,
    hash,
  };
}

export function probeLocalSource(
  rootDir: string,
  source: KnowledgeSource,
  details: KnowledgeSourceDetails,
): UpstreamProbeResult {
  const manifest = readManifest(rootDir, source.id);
  if (manifest) return probeFromManifest(manifest, source);

  if (source.kind === "roster") {
    return { available: false, reason: "已保存军表由检测流程按引用条目评估失效，不单独探测" };
  }
  if (source.kind === "datasheet") {
    return {
      available: false,
      reason: "未配置结构化上游清单（data/sources/upstream/<source_id>.json）；不伪造上游数据",
    };
  }
  if (source.kind === "lore") {
    return { available: false, reason: "背景书未配置台账清单（data/sources/upstream/<source_id>.json）" };
  }

  // 版本级规则 / 任务包：读取本地 PDF 文件哈希 + 页数（只取轻量标识）
  const file = resolveLocalPath(rootDir, source.localPath);
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    return {
      available: false,
      reason: "本地 PDF 不存在且未配置上游标识清单（data/sources/upstream/<source_id>.json）",
    };
  }
  const fileHash = hashFileSha256(file);
  const pages = countPdfPages(file);
  const base = details.localMeta ?? {};
  const identity: VersionIdentity = {
    ...base,
    version: base.version ?? source.localVersion ?? null,
    ...(pages !== null ? { pages } : {}),
    fileHash,
  };
  return {
    available: true,
    version: identity.version ?? null,
    identity,
    hash: fileHash,
  };
}

export function createFileSystemProbe(rootDir: string): UpstreamProbe {
  return {
    probe(source, details) {
      return probeLocalSource(rootDir, source, details);
    },
  };
}
