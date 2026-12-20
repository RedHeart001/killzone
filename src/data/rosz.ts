import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { exportRos, importRos, RosImportError } from "./ros";
import type { Roster } from "./roster";

/**
 * BattleScribe `.rosz`（ZIP 压缩包）导入 / 导出（M9 打磨，§26 / §41）。
 *
 * `.rosz` 是 ZIP 归档（v4 §5 表 5-1「军表互通 BattleScribe .ros / .rosz（XML）导入导出」）：
 * 归档内通常是若干 `.ros` XML（以及可选的 `.gst` 等元数据文件）。
 *
 * 本模块**不引入第三方依赖**：导入只读取 ZIP 中央目录（EOCD + Central Directory + local header），
 * 导出自行写 local header + central directory + EOCD，支持 STORED（0）与
 * DEFLATE（8，走 Node 内置 `node:zlib` 的 `inflateRawSync` / `deflateRawSync`）两种压缩方式，
 * 并做基本的越界/尺寸校验；不支持 ZIP64、加密、分卷。
 *
 * 纪律：
 * - 导入时归档内必须**恰好有 1 个 `.ros` 条目**（多个 ⇒ 拒绝，不猜要用哪个）；
 *   解出的 XML 交给既有 `importRos`，编成/选项/校验口径与未压缩 `.ros` 完全一致；
 * - 导出时先 `exportRos`（含 `assertValidRoster` 校验），打包为单 `.ros` 条目；
 *   文件名与 DOS 时间戳固定，同军表两次导出字节一致（确定性，N2 风格）；
 * - 不做安全/权限越权探测：路径穿越名（含 `..`）与绝对路径直接拒绝；
 * - 输入/输出只有 `Roster` 与字节（不写文件、不联网）。
 */

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

/** 单个条目解压后的最大字节数（防御 zip bomb；军表 XML 远小于此值）。 */
const MAX_ENTRY_BYTES = 16 * 1024 * 1024;
/** 归档内条目数上限。 */
const MAX_ENTRIES = 4096;

export interface RoszEntry {
  /** 归档内路径。 */
  name: string;
  /** 解压后的字节。 */
  data: Buffer;
}

export function isZipArchive(bytes: Buffer): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function fail(message: string): never {
  throw new RosImportError(`.rosz 不是合法 ZIP：${message}`);
}

function pathSafetyCheck(name: string): void {
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) fail(`条目路径不允许是绝对路径：${name}`);
  const segments = name.split(/[\\/]/);
  if (segments.some((s) => s === "..")) fail(`条目路径不允许含 ..：${name}`);
}

/** 找 EOCD（签名 0x06054b50），从文件末尾往前找（注释最长 65535 字节）。 */
function findEocd(bytes: Buffer): number {
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= min; i--) {
    if (bytes.readUInt32LE(i) === SIG_EOCD) return i;
  }
  fail("找不到 End of Central Directory（文件被截断或不是 ZIP）");
}

/**
 * 读取 ZIP 中央目录并解压全部条目（只支持 STORED / DEFLATE，不支持 ZIP64 与加密）。
 * 任何结构问题都抛 `RosImportError`（不返回部分结果）。
 */
export function readZipEntries(bytes: Buffer): RoszEntry[] {
  if (!isZipArchive(bytes)) fail("缺少 ZIP 文件头 PK\\x03\\x04");
  const eocd = findEocd(bytes);
  const totalEntries = bytes.readUInt16LE(eocd + 10);
  const cdSize = bytes.readUInt32LE(eocd + 12);
  const cdOffset = bytes.readUInt32LE(eocd + 16);
  if (totalEntries === 0xffff || cdOffset === 0xffffffff) fail("不支持 ZIP64 归档");
  if (totalEntries === 0) fail("归档内没有任何条目");
  if (totalEntries > MAX_ENTRIES) fail(`条目过多（${totalEntries} > ${MAX_ENTRIES}）`);
  if (cdOffset + cdSize > bytes.length) fail("中央目录越界");

  const entries: RoszEntry[] = [];
  let cursor = cdOffset;
  for (let index = 0; index < totalEntries; index++) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== SIG_CENTRAL) {
      fail(`中央目录第 ${index} 项签名非法`);
    }
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLen = bytes.readUInt16LE(cursor + 28);
    const extraLen = bytes.readUInt16LE(cursor + 30);
    const commentLen = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    if (nameStart + nameLen > bytes.length) fail(`中央目录第 ${index} 项文件名越界`);
    const name = bytes.toString("utf8", nameStart, nameStart + nameLen);
    cursor = nameStart + nameLen + extraLen + commentLen;

    if ((flags & 0x1) !== 0) fail(`条目 ${name} 已加密，不支持`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) fail("不支持 ZIP64 条目");
    if (uncompressedSize > MAX_ENTRY_BYTES) fail(`条目 ${name} 解压后过大（${uncompressedSize} 字节）`);
    pathSafetyCheck(name);
    if (name.endsWith("/")) continue; // 目录条目

    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== SIG_LOCAL) {
      fail(`条目 ${name} 的本地文件头非法`);
    }
    const localNameLen = bytes.readUInt16LE(localOffset + 26);
    const localExtraLen = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compressedSize > bytes.length) fail(`条目 ${name} 数据越界`);
    const raw = bytes.subarray(dataStart, dataStart + compressedSize);

    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(raw);
    } else if (method === 8) {
      try {
        data = inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
      } catch (error) {
        fail(`条目 ${name} 解压失败：${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      fail(`条目 ${name} 使用了不支持的压缩方式 ${method}（只支持 STORED/DEFLATE）`);
    }
    if (data.length !== uncompressedSize) {
      fail(`条目 ${name} 解压长度 ${data.length} 与声明的 ${uncompressedSize} 不符`);
    }
    entries.push({ name, data });
  }
  return entries;
}

/**
 * 从 `.rosz` ZIP 字节导入军表：必须恰好含 1 个 `.ros` 条目，其内容交给 `importRos`。
 * 结构/内容任何不合规都抛 `RosImportError`。
 */
export function importRosz(bytes: Buffer | Uint8Array): Roster {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buffer.length === 0) throw new RosImportError(".rosz 内容为空");
  const entries = readZipEntries(buffer);
  const rosEntries = entries.filter((e) => /\.ros$/i.test(e.name));
  if (rosEntries.length === 0) {
    const names = entries.map((e) => e.name).join(", ");
    throw new RosImportError(`.rosz 归档内没有 .ros 文件（找到：${names || "无"}）`);
  }
  if (rosEntries.length > 1) {
    throw new RosImportError(
      `.rosz 归档内有多个 .ros 文件（${rosEntries.map((e) => e.name).join(", ")}）：请拆开分别导入`,
    );
  }
  const xml = rosEntries[0]!.data.toString("utf8");
  return importRos(xml);
}

// ---------------------------------------------------------------------------
// 导出（Stage 36，§41）
// ---------------------------------------------------------------------------

/** 导出归档的默认 `.ros` 条目名（固定，保证同军表导出字节一致）。 */
export const ROSZ_DEFAULT_ENTRY_NAME = "killteam.ros";
/** 固定 DOS 时间 / 日期（1980-01-01 00:00:00），避免导出字节随系统时间变化。 */
const DOS_TIME_FIXED = 0;
const DOS_DATE_FIXED = (1 << 5) | 1;

export interface RoszWriteEntry {
  /** 归档内路径（不允许绝对路径、`..` 或空名）。 */
  name: string;
  data: string | Buffer | Uint8Array;
  /** true = DEFLATE（方式 8）；false / 缺省 = STORED（方式 0）。 */
  deflate?: boolean;
}

export interface ExportRoszOptions {
  /** 归档内 `.ros` 条目名（缺省 `killteam.ros`；必须 `.ros` 结尾且通过路径安全检查）。 */
  name?: string;
  /** 压缩方式：true = DEFLATE（缺省）；false = STORED。 */
  deflate?: boolean;
}

function toBuffer(data: string | Buffer | Uint8Array): Buffer {
  if (typeof data === "string") return Buffer.from(data, "utf8");
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
}

function entryNameCheck(name: string): void {
  if (typeof name !== "string" || name.trim() === "") fail("条目名不能为空");
  if (name.includes("\u0000")) fail("条目名不能含 NUL");
  if (name.endsWith("/")) fail(`不支持目录条目：${name}`);
  pathSafetyCheck(name);
}

/**
 * 写一个标准 ZIP 归档（local header + central directory + EOCD；无 data descriptor、无 ZIP64、无加密）。
 * 条目顺序 / 文件名 / 固定 DOS 时间戳 / 字节内容决定唯一输出（同输入重复调用逐字节一致）。
 * 任一结构限制（空归档、条目过多、过大、名称非法、超过 4 GiB 偏移）都抛 `RosImportError`。
 */
export function writeZipEntries(entries: readonly RoszWriteEntry[]): Buffer {
  if (!Array.isArray(entries) || entries.length === 0) fail("归档内没有任何条目");
  if (entries.length > MAX_ENTRIES) fail(`条目过多（${entries.length} > ${MAX_ENTRIES}）`);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  const seenNames = new Set<string>();
  let offset = 0;
  for (const entry of entries) {
    entryNameCheck(entry.name);
    if (seenNames.has(entry.name)) fail(`条目名重复：${entry.name}`);
    seenNames.add(entry.name);
    const raw = toBuffer(entry.data);
    if (raw.length > MAX_ENTRY_BYTES) {
      fail(`条目 ${entry.name} 过大（${raw.length} > ${MAX_ENTRY_BYTES} 字节）`);
    }
    const deflated = entry.deflate === true;
    const payload = deflated ? deflateRawSync(raw) : raw;
    const method = deflated ? 8 : 0;
    const nameBuf = Buffer.from(entry.name, "utf8");
    if (nameBuf.length > 0xffff) fail(`条目名过长：${entry.name}`);
    const crc = crc32(raw) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4); // version needed to extract
    local.writeUInt16LE(0, 6); // flags（UTF-8 名仅当需要；此处保持 0 以兼容旧工具）
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME_FIXED, 10);
    local.writeUInt16LE(DOS_DATE_FIXED, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    localParts.push(local, nameBuf, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(SIG_CENTRAL, 0);
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0, 8); // flags
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(DOS_TIME_FIXED, 12);
    cd.writeUInt16LE(DOS_DATE_FIXED, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30); // extra length
    cd.writeUInt16LE(0, 32); // comment length
    cd.writeUInt16LE(0, 34); // disk number start
    cd.writeUInt16LE(0, 36); // internal attributes
    cd.writeUInt32LE(0, 38); // external attributes
    cd.writeUInt32LE(offset, 42); // local header offset
    centralParts.push(cd, nameBuf);

    offset += local.length + nameBuf.length + payload.length;
    if (offset > 0xffffffff) fail("归档超过 4 GiB：不支持 ZIP64");
  }
  const centralBuf = Buffer.concat(centralParts);
  const localBuf = Buffer.concat(localParts);
  if (localBuf.length > 0xffffffff || centralBuf.length > 0xffffffff) {
    fail("归档超过 4 GiB：不支持 ZIP64");
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk with central directory
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(localBuf.length, 16);
  eocd.writeUInt16LE(0, 20); // comment length
  return Buffer.concat([localBuf, centralBuf, eocd]);
}

/**
 * 导出 `.rosz`（ZIP）字节（Stage 36，§41）：先 `exportRos` 校验并生成规范 `.ros` XML
 * （含 `assertValidRoster`，非法军表抛 `RosterValidationError`），再打包为单 `.ros` 条目。
 * 与 `importRosz` 往返一致：`importRosz(exportRosz(r))` 等于 `importRos(exportRos(r))`；
 * 同名军表重复导出逐字节一致（固定条目名与 DOS 时间戳）。
 */
export function exportRosz(roster: Roster, options: ExportRoszOptions = {}): Buffer {
  const xml = exportRos(roster);
  const name = options.name ?? ROSZ_DEFAULT_ENTRY_NAME;
  if (!/\.ros$/i.test(name)) {
    fail(`条目名必须以 .ros 结尾（收到：${name}）`);
  }
  return writeZipEntries([{ name, data: xml, deflate: options.deflate !== false }]);
}
