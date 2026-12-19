import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  KnowledgeError,
  type Decision,
  type DiffCandidate,
  type KnowledgeSource,
  type KnowledgeSourceDetails,
  type RosterRef,
  type SnapshotRow,
  type SourceStatus,
  type VersionIdentity,
} from "../knowledge/types";

/**
 * SQLite 持久层（Node 内置 `node:sqlite`，仅服务端使用；v4 R4 的 Windows 规避方案）。
 *
 * 表结构对应 v4 §4.2 / 附录 A：knowledge_source、diff_candidate、snapshot，
 * 外加 source_details（版本级/军表引用台账）与 knowledge_meta（活动快照指针）。
 * 检测只写候选与对照元数据；采纳 / 回退才写快照与活动数据集。
 */

type Row = Record<string, unknown>;

function parseJson<T>(text: unknown, fallback: T): T {
  if (typeof text !== "string" || text.length === 0) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function rowToSource(row: Row): KnowledgeSource {
  return {
    id: String(row.id),
    kind: String(row.kind) as KnowledgeSource["kind"],
    channel: String(row.channel) as KnowledgeSource["channel"],
    title: String(row.title),
    localPath: row.local_path === null || row.local_path === undefined ? null : String(row.local_path),
    localVersion: row.local_version === null || row.local_version === undefined ? null : String(row.local_version),
    upstreamVersion:
      row.upstream_version === null || row.upstream_version === undefined ? null : String(row.upstream_version),
    localHash: row.local_hash === null || row.local_hash === undefined ? null : String(row.local_hash),
    upstreamHash: row.upstream_hash === null || row.upstream_hash === undefined ? null : String(row.upstream_hash),
    checkedAt: row.checked_at === null || row.checked_at === undefined ? null : Number(row.checked_at),
    status: String(row.status) as KnowledgeSource["status"],
  };
}

function rowToDetails(row: Row): KnowledgeSourceDetails {
  return {
    sourceId: String(row.source_id),
    localMeta: parseJson<VersionIdentity | null>(row.local_meta, null),
    upstreamMeta: parseJson<VersionIdentity | null>(row.upstream_meta, null),
    rosterRefs: parseJson<RosterRef[] | null>(row.roster_refs, null),
  };
}

function rowToCandidate(row: Row): DiffCandidate {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    diffType: String(row.diff_type) as DiffCandidate["diffType"],
    path: String(row.path),
    oldValue: row.old_value === null || row.old_value === undefined ? null : String(row.old_value),
    newValue: row.new_value === null || row.new_value === undefined ? null : String(row.new_value),
    autoAppliable: Number(row.auto_appliable) === 1,
    decision: String(row.decision) as Decision,
    detectedAt: Number(row.detected_at),
  };
}

function rowToSnapshot(row: Row): SnapshotRow {
  return {
    id: String(row.id),
    createdAt: Number(row.created_at),
    sourceId: String(row.source_id),
    diffIds: parseJson<string[]>(row.diff_ids, []),
    note: row.note === null || row.note === undefined ? null : String(row.note),
    snapshotDir: String(row.snapshot_dir),
    dataHash: String(row.data_hash),
    payloadHash: String(row.payload_hash),
    parentId: row.parent_id === null || row.parent_id === undefined ? null : String(row.parent_id),
    rollbackOf: row.rollback_of === null || row.rollback_of === undefined ? null : String(row.rollback_of),
  };
}

export class KnowledgeStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;

  constructor(rootDir: string) {
    const dbDir = join(rootDir, "db");
    mkdirSync(dbDir, { recursive: true });
    this.dbPath = join(dbDir, "kz.db");
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.createSchema();
  }

  private createSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_source (
        id                TEXT PRIMARY KEY,
        kind              TEXT NOT NULL,
        channel           TEXT NOT NULL,
        title             TEXT NOT NULL,
        local_path        TEXT,
        local_version     TEXT,
        upstream_version  TEXT,
        local_hash        TEXT,
        upstream_hash     TEXT,
        checked_at        INTEGER,
        status            TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS source_details (
        source_id      TEXT PRIMARY KEY REFERENCES knowledge_source(id) ON DELETE CASCADE,
        local_meta     TEXT,
        upstream_meta  TEXT,
        roster_refs    TEXT
      );

      CREATE TABLE IF NOT EXISTS diff_candidate (
        id              TEXT PRIMARY KEY,
        source_id       TEXT NOT NULL REFERENCES knowledge_source(id),
        diff_type       TEXT NOT NULL,
        path            TEXT NOT NULL,
        old_value       TEXT,
        new_value       TEXT,
        auto_appliable  INTEGER NOT NULL,
        decision        TEXT NOT NULL,
        detected_at     INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS snapshot (
        id            TEXT PRIMARY KEY,
        created_at    INTEGER NOT NULL,
        source_id     TEXT NOT NULL,
        diff_ids      TEXT NOT NULL,
        note          TEXT,
        snapshot_dir  TEXT NOT NULL,
        data_hash     TEXT NOT NULL,
        payload_hash  TEXT NOT NULL,
        parent_id     TEXT,
        rollback_of   TEXT
      );

      CREATE TABLE IF NOT EXISTS knowledge_meta (
        key    TEXT PRIMARY KEY,
        value  TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_diff_candidate_source ON diff_candidate(source_id);
      CREATE INDEX IF NOT EXISTS idx_diff_candidate_decision ON diff_candidate(decision);
      CREATE INDEX IF NOT EXISTS idx_snapshot_created ON snapshot(created_at);
    `);
    this.setMetaIfMissing("schema_version", "1");
  }

  close(): void {
    this.db.close();
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  // ---- meta ----

  getMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM knowledge_meta WHERE key = ?").get(key) as Row | undefined;
    return row ? String(row.value) : null;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        "INSERT INTO knowledge_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  setMetaIfMissing(key: string, value: string): void {
    this.db.prepare("INSERT OR IGNORE INTO knowledge_meta (key, value) VALUES (?, ?)").run(key, value);
  }

  // ---- knowledge_source ----

  countSources(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM knowledge_source").get() as Row;
    return Number(row.n);
  }

  listSources(): KnowledgeSource[] {
    const rows = this.db.prepare("SELECT * FROM knowledge_source ORDER BY id ASC").all() as Row[];
    return rows.map(rowToSource);
  }

  getSource(id: string): KnowledgeSource | null {
    const row = this.db.prepare("SELECT * FROM knowledge_source WHERE id = ?").get(id) as Row | undefined;
    return row ? rowToSource(row) : null;
  }

  insertSource(source: KnowledgeSource, details?: KnowledgeSourceDetails | null): void {
    const exists = this.getSource(source.id);
    if (exists) throw new KnowledgeError("CONFLICT", `知识源已存在：${source.id}`);
    this.db
      .prepare(
        `INSERT INTO knowledge_source
          (id, kind, channel, title, local_path, local_version, upstream_version,
           local_hash, upstream_hash, checked_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        source.id,
        source.kind,
        source.channel,
        source.title,
        source.localPath,
        source.localVersion,
        source.upstreamVersion,
        source.localHash,
        source.upstreamHash,
        source.checkedAt,
        source.status,
      );
    if (details) this.saveSourceDetails({ ...details, sourceId: source.id });
  }

  updateSourceFields(
    id: string,
    patch: Partial<
      Pick<
        KnowledgeSource,
        "localVersion" | "upstreamVersion" | "localHash" | "upstreamHash" | "checkedAt" | "status"
      >
    >,
  ): void {
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    const columns: [keyof typeof patch, string][] = [
      ["localVersion", "local_version"],
      ["upstreamVersion", "upstream_version"],
      ["localHash", "local_hash"],
      ["upstreamHash", "upstream_hash"],
      ["checkedAt", "checked_at"],
      ["status", "status"],
    ];
    for (const [key, column] of columns) {
      if (Object.hasOwn(patch, key)) {
        sets.push(`${column} = ?`);
        values.push(patch[key] ?? null);
      }
    }
    if (sets.length === 0) return;
    values.push(id);
    this.db.prepare(`UPDATE knowledge_source SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  }

  setSourceStatus(id: string, status: SourceStatus): void {
    this.updateSourceFields(id, { status });
  }

  // ---- source_details ----

  getSourceDetails(id: string): KnowledgeSourceDetails {
    const row = this.db.prepare("SELECT * FROM source_details WHERE source_id = ?").get(id) as Row | undefined;
    if (row) return rowToDetails(row);
    return { sourceId: id, localMeta: null, upstreamMeta: null, rosterRefs: null };
  }

  listSourceDetails(): Record<string, KnowledgeSourceDetails> {
    const rows = this.db.prepare("SELECT * FROM source_details ORDER BY source_id ASC").all() as Row[];
    const out: Record<string, KnowledgeSourceDetails> = {};
    for (const row of rows) {
      const detail = rowToDetails(row);
      out[detail.sourceId] = detail;
    }
    return out;
  }

  saveSourceDetails(details: KnowledgeSourceDetails): void {
    this.db
      .prepare(
        `INSERT INTO source_details (source_id, local_meta, upstream_meta, roster_refs)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(source_id) DO UPDATE SET
           local_meta = excluded.local_meta,
           upstream_meta = excluded.upstream_meta,
           roster_refs = excluded.roster_refs`,
      )
      .run(
        details.sourceId,
        details.localMeta === null ? null : JSON.stringify(details.localMeta),
        details.upstreamMeta === null ? null : JSON.stringify(details.upstreamMeta),
        details.rosterRefs === null ? null : JSON.stringify(details.rosterRefs),
      );
  }

  // ---- diff_candidate ----

  listCandidates(): DiffCandidate[] {
    const rows = this.db.prepare("SELECT * FROM diff_candidate ORDER BY detected_at ASC, id ASC").all() as Row[];
    return rows.map(rowToCandidate);
  }

  getCandidate(id: string): DiffCandidate | null {
    const row = this.db.prepare("SELECT * FROM diff_candidate WHERE id = ?").get(id) as Row | undefined;
    return row ? rowToCandidate(row) : null;
  }

  findPendingDuplicate(sourceId: string, diffType: string, path: string, newValue: string | null): DiffCandidate | null {
    const row = this.db
      .prepare(
        `SELECT * FROM diff_candidate
         WHERE source_id = ? AND diff_type = ? AND path = ? AND decision = 'pending'
           AND ((new_value IS NULL AND ? IS NULL) OR new_value = ?)
         LIMIT 1`,
      )
      .get(sourceId, diffType, path, newValue, newValue) as Row | undefined;
    return row ? rowToCandidate(row) : null;
  }

  insertCandidate(candidate: DiffCandidate): void {
    this.db
      .prepare(
        `INSERT INTO diff_candidate
          (id, source_id, diff_type, path, old_value, new_value, auto_appliable, decision, detected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        candidate.id,
        candidate.sourceId,
        candidate.diffType,
        candidate.path,
        candidate.oldValue,
        candidate.newValue,
        candidate.autoAppliable ? 1 : 0,
        candidate.decision,
        candidate.detectedAt,
      );
  }

  updateCandidateDecision(id: string, decision: Decision): void {
    this.db.prepare("UPDATE diff_candidate SET decision = ? WHERE id = ?").run(decision, id);
  }

  // ---- snapshot ----

  listSnapshots(): SnapshotRow[] {
    const rows = this.db.prepare("SELECT * FROM snapshot ORDER BY created_at ASC, rowid ASC").all() as Row[];
    return rows.map(rowToSnapshot);
  }

  getSnapshot(id: string): SnapshotRow | null {
    const row = this.db.prepare("SELECT * FROM snapshot WHERE id = ?").get(id) as Row | undefined;
    return row ? rowToSnapshot(row) : null;
  }

  insertSnapshot(row: SnapshotRow): void {
    this.db
      .prepare(
        `INSERT INTO snapshot
          (id, created_at, source_id, diff_ids, note, snapshot_dir, data_hash, payload_hash, parent_id, rollback_of)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.id,
        row.createdAt,
        row.sourceId,
        JSON.stringify(row.diffIds),
        row.note,
        row.snapshotDir,
        row.dataHash,
        row.payloadHash,
        row.parentId,
        row.rollbackOf,
      );
  }

  getActiveSnapshotId(): string | null {
    return this.getMeta("active_snapshot_id");
  }

  setActiveSnapshotId(id: string): void {
    this.setMeta("active_snapshot_id", id);
  }
}
