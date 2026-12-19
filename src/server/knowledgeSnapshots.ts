import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hashDataset, hashKnowledgeValue } from "../knowledge/hash";
import { parseSnapshotPayload, snapshotDirName } from "../knowledge/snapshot";
import { KnowledgeError, type SnapshotPayload, type SnapshotRow } from "../knowledge/types";

/**
 * 不可变快照文件层：`snapshots/{ts}_{source}_{hash}/snapshot.json`。
 * 只新建目录 / 文件（mkdir 非递归 + wx），绝不覆盖已有快照；旧快照保留供随时回退。
 */

export interface WrittenSnapshot {
  dirName: string;
  relativeDir: string;
  payloadHash: string;
}

export function resolveSnapshotFilePath(rootDir: string, snapshotDir: string): string {
  if (!snapshotDir || snapshotDir.includes("..") || snapshotDir.startsWith("/") || /^[a-zA-Z]:/.test(snapshotDir)) {
    throw new KnowledgeError("INTEGRITY", `快照目录路径非法：${snapshotDir}`);
  }
  return join(rootDir, snapshotDir, "snapshot.json");
}

export function writeImmutableSnapshot(rootDir: string, payload: SnapshotPayload): WrittenSnapshot {
  const actualHash = hashDataset(payload.dataset);
  if (actualHash !== payload.dataHash) {
    throw new KnowledgeError("INTEGRITY", "写入快照前数据集哈希校验失败");
  }
  const snapshotsRoot = join(rootDir, "snapshots");
  mkdirSync(snapshotsRoot, { recursive: true });
  const base = snapshotDirName(payload.createdAt, payload.sourceId, payload.dataHash);
  const payloadHash = hashKnowledgeValue(payload);
  const text = `${JSON.stringify(payload, null, 2)}\n`;

  for (let attempt = 1; attempt <= 999; attempt++) {
    const dirName = attempt === 1 ? base : `${base}_${attempt}`;
    const dir = join(snapshotsRoot, dirName);
    try {
      mkdirSync(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw error;
    }
    writeFileSync(join(dir, "snapshot.json"), text, { encoding: "utf8", flag: "wx" });
    return { dirName, relativeDir: `snapshots/${dirName}`, payloadHash };
  }
  throw new KnowledgeError("CONFLICT", `快照目录名冲突过多：${base}`);
}

/** 从磁盘读取并校验不可变快照；与数据库索引行交叉核对。 */
export function readAndVerifySnapshot(
  rootDir: string,
  row: SnapshotRow,
): SnapshotPayload {
  const file = resolveSnapshotFilePath(rootDir, row.snapshotDir);
  if (!existsSync(file)) {
    throw new KnowledgeError("INTEGRITY", `快照文件不存在：${row.snapshotDir}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch (error) {
    throw new KnowledgeError(
      "INTEGRITY",
      `快照文件不是合法 JSON：${row.snapshotDir}（${(error as Error).message}）`,
    );
  }
  const payload = parseSnapshotPayload(raw);
  if (payload.id !== row.id) {
    throw new KnowledgeError("INTEGRITY", `快照 id 与索引不一致：索引 ${row.id}，文件 ${payload.id}`);
  }
  if (payload.createdAt !== row.createdAt) {
    throw new KnowledgeError("INTEGRITY", `快照 createdAt 与索引不一致：${row.id}`);
  }
  if (payload.dataHash !== row.dataHash) {
    throw new KnowledgeError("INTEGRITY", `快照 dataHash 与索引不一致：${row.id}`);
  }
  const actualPayloadHash = hashKnowledgeValue(payload);
  if (actualPayloadHash !== row.payloadHash) {
    throw new KnowledgeError("INTEGRITY", `快照载荷哈希与索引不一致（疑似被改写）：${row.id}`);
  }
  return payload;
}
