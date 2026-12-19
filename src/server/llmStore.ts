import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  keyFingerprint,
  keyTailOf,
  type ConnectivityCategory,
  type LlmProtocol,
  type LlmProviderConfig,
  type SecretCipher,
  type SecretRecord,
} from "../ai/providerConfig";

/**
 * LLM 设置持久层（M9 打磨，§29；Node 内置 `node:sqlite`，仅服务端）。
 *
 * 表结构对应 v4 §5「模型配置入口」：
 * - `llm_provider`：提供商列表（名称、协议、地址、模型、超时、最后一次连通性测试结果与时间）；
 * - `llm_secret`：**密钥单独存表**——一个密文、一个尾号、一个指纹（v4 原文）；
 * - `llm_assignment`：任务指派表（用途 → 主模型 + 备选链）。
 *
 * 纪律：本模块只被服务端路由使用；密钥明文永不进日志/响应；`LlmProviderConfig.keyTail`
 * 不落库（读数时由 `llm_secret.tail` 派生），避免两处不一致。
 */

type Row = Record<string, unknown>;

export interface StoredProvider {
  config: LlmProviderConfig;
  secret: SecretRecord | null;
  lastTest: {
    category: ConnectivityCategory;
    ok: boolean;
    testedAt: number;
    elapsedMs: number;
    message: string;
  } | null;
  updatedAt: number;
}

export interface StoredAssignment {
  purpose: string;
  primaryId: string | null;
  fallbackIds: string[];
}

/**
 * 本地密钥加密器（AES-256-GCM）：
 * - 主密钥来源：`KZ_LLM_MASTER_KEY`（64 位十六进制）优先，否则 `<rootDir>/db/llm.key`（首次使用时生成）；
 * - 密文格式 `v1:<iv b64>:<tag b64>:<data b64>`；
 * - 每次加密用随机 IV（同明文两次密文不同，指纹用于判断「是不是同一把」）。
 * 本函数只在服务端调用（服务端才 import 了本模块）。
 */
export function createLocalSecretCipher(rootDir: string): SecretCipher {
  const dbDir = join(rootDir, "db");
  mkdirSync(dbDir, { recursive: true });
  let keyHex: string | null = null;
  const envKey = process.env.KZ_LLM_MASTER_KEY;
  if (typeof envKey === "string" && /^[0-9a-fA-F]{64}$/.test(envKey)) keyHex = envKey.toLowerCase();
  const keyPath = join(dbDir, "llm.key");
  if (keyHex === null && existsSync(keyPath)) {
    const stored = readFileSync(keyPath, "utf8").trim();
    if (/^[0-9a-fA-F]{64}$/.test(stored)) keyHex = stored.toLowerCase();
  }
  if (keyHex === null) {
    keyHex = randomBytes(32).toString("hex");
    writeFileSync(keyPath, keyHex, { encoding: "utf8", mode: 0o600 });
  }
  const key = Buffer.from(keyHex, "hex");
  return {
    encrypt(plaintext: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${data.toString("base64")}`;
    },
    decrypt(ciphertext: string): string {
      const parts = ciphertext.split(":");
      if (parts.length !== 4 || parts[0] !== "v1") throw new Error("密文格式非法");
      const iv = Buffer.from(parts[1]!, "base64");
      const tag = Buffer.from(parts[2]!, "base64");
      const data = Buffer.from(parts[3]!, "base64");
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    },
  };
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export class LlmStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;

  constructor(rootDir: string) {
    const dbDir = join(rootDir, "db");
    mkdirSync(dbDir, { recursive: true });
    this.dbPath = join(dbDir, "kz.db");
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.createSchema();
  }

  private createSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS llm_provider (
        id                 TEXT PRIMARY KEY,
        name               TEXT NOT NULL,
        protocol           TEXT NOT NULL,
        base_url           TEXT NOT NULL,
        model              TEXT NOT NULL,
        timeout_ms         INTEGER NOT NULL,
        last_test_category TEXT,
        last_test_ok       INTEGER,
        last_test_tested_at INTEGER,
        last_test_elapsed_ms INTEGER,
        last_test_message  TEXT,
        updated_at         INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS llm_secret (
        provider_id  TEXT PRIMARY KEY REFERENCES llm_provider(id) ON DELETE CASCADE,
        ciphertext   TEXT NOT NULL,
        tail         TEXT NOT NULL,
        fingerprint  TEXT NOT NULL,
        updated_at   INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS llm_assignment (
        purpose      TEXT PRIMARY KEY,
        primary_id   TEXT,
        fallback_ids TEXT NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  // ---- llm_provider ----

  private rowToStored(row: Row): StoredProvider {
    const secretRow = this.db
      .prepare("SELECT * FROM llm_secret WHERE provider_id = ?")
      .get(String(row.id)) as Row | undefined;
    const secret: SecretRecord | null = secretRow
      ? {
          ciphertext: String(secretRow.ciphertext),
          tail: String(secretRow.tail),
          fingerprint: String(secretRow.fingerprint),
        }
      : null;
    const category = nullableString(row.last_test_category) as ConnectivityCategory | null;
    const testedAt = nullableNumber(row.last_test_tested_at);
    const elapsedMs = nullableNumber(row.last_test_elapsed_ms);
    const lastTest =
      category !== null && testedAt !== null && elapsedMs !== null
        ? {
            category,
            ok: Number(row.last_test_ok) === 1,
            testedAt,
            elapsedMs,
            message: nullableString(row.last_test_message) ?? "",
          }
        : null;
    const config: LlmProviderConfig = {
      id: String(row.id),
      name: String(row.name),
      protocol: String(row.protocol) as LlmProtocol,
      baseUrl: String(row.base_url),
      model: String(row.model),
      timeoutMs: Number(row.timeout_ms),
      keyTail: secret ? secret.tail : null,
    };
    return { config, secret, lastTest, updatedAt: Number(row.updated_at) };
  }

  listProviders(): StoredProvider[] {
    const rows = this.db.prepare("SELECT * FROM llm_provider ORDER BY id ASC").all() as Row[];
    return rows.map((row) => this.rowToStored(row));
  }

  getProvider(id: string): StoredProvider | null {
    const row = this.db.prepare("SELECT * FROM llm_provider WHERE id = ?").get(id) as Row | undefined;
    return row ? this.rowToStored(row) : null;
  }

  upsertProvider(config: LlmProviderConfig, now: number): void {
    this.db
      .prepare(
        `INSERT INTO llm_provider (id, name, protocol, base_url, model, timeout_ms, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           protocol = excluded.protocol,
           base_url = excluded.base_url,
           model = excluded.model,
           timeout_ms = excluded.timeout_ms,
           updated_at = excluded.updated_at`,
      )
      .run(config.id, config.name, config.protocol, config.baseUrl, config.model, config.timeoutMs, now);
  }

  // ---- llm_secret ----

  saveSecret(providerId: string, record: SecretRecord, now: number): void {
    this.db
      .prepare(
        `INSERT INTO llm_secret (provider_id, ciphertext, tail, fingerprint, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(provider_id) DO UPDATE SET
           ciphertext = excluded.ciphertext,
           tail = excluded.tail,
           fingerprint = excluded.fingerprint,
           updated_at = excluded.updated_at`,
      )
      .run(providerId, record.ciphertext, record.tail, record.fingerprint, now);
  }

  clearSecret(providerId: string): boolean {
    const existing = this.db.prepare("SELECT provider_id FROM llm_secret WHERE provider_id = ?").get(providerId);
    this.db.prepare("DELETE FROM llm_secret WHERE provider_id = ?").run(providerId);
    return existing !== undefined;
  }

  /** 删除提供商（连同其密钥；任务指派里对它的引用由调用方/界面自行修正）。 */
  deleteProvider(providerId: string): boolean {
    const existing = this.db.prepare("SELECT id FROM llm_provider WHERE id = ?").get(providerId);
    this.db.prepare("DELETE FROM llm_secret WHERE provider_id = ?").run(providerId);
    this.db.prepare("DELETE FROM llm_provider WHERE id = ?").run(providerId);
    return existing !== undefined;
  }

  // ---- 连通性测试结果 ----

  saveLastTest(
    providerId: string,
    result: {
      category: ConnectivityCategory;
      ok: boolean;
      testedAt: number;
      elapsedMs: number;
      message: string;
    },
    now: number,
  ): void {
    this.db
      .prepare(
        `UPDATE llm_provider SET
           last_test_category = ?,
           last_test_ok = ?,
           last_test_tested_at = ?,
           last_test_elapsed_ms = ?,
           last_test_message = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        result.category,
        result.ok ? 1 : 0,
        result.testedAt,
        result.elapsedMs,
        result.message,
        now,
        providerId,
      );
  }

  // ---- llm_assignment ----

  listAssignments(): StoredAssignment[] {
    const rows = this.db.prepare("SELECT * FROM llm_assignment ORDER BY purpose ASC").all() as Row[];
    return rows.map((row) => ({
      purpose: String(row.purpose),
      primaryId: nullableString(row.primary_id),
      fallbackIds: parseFallbackIds(row.fallback_ids),
    }));
  }

  saveAssignment(assignment: StoredAssignment): void {
    this.db
      .prepare(
        `INSERT INTO llm_assignment (purpose, primary_id, fallback_ids)
         VALUES (?, ?, ?)
         ON CONFLICT(purpose) DO UPDATE SET
           primary_id = excluded.primary_id,
           fallback_ids = excluded.fallback_ids`,
      )
      .run(assignment.purpose, assignment.primaryId, JSON.stringify(assignment.fallbackIds));
  }
}

function parseFallbackIds(raw: unknown): string[] {
  if (typeof raw !== "string" || raw.length === 0) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

/** 供 service 复用的密钥记录构造（不暴露给客户端；只用服务端 cipher 生成密文）。 */
export function buildSecretRecordForStore(apiKey: string, cipher: SecretCipher): SecretRecord {
  return {
    ciphertext: cipher.encrypt(apiKey),
    tail: keyTailOf(apiKey) ?? "",
    fingerprint: keyFingerprint(apiKey),
  };
}
