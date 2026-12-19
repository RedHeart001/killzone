import { inflateRawSync } from "node:zlib";
import { importRos, RosImportError } from "./ros";
import type { Roster } from "./roster";

/**
 * BattleScribe `.rosz`（ZIP 压缩包）只读导入（M9 打磨，§26）。
 *
 * `.rosz` 是 ZIP 归档（v4 §5 表 5-1「军表互通 BattleScribe .ros / .rosz（XML）导入导出」）：
 * 归档内通常是若干 `.ros` XML（以及可选的 `.gst` 等元数据文件）。
 *
 * 本模块**不引入第三方依赖**：只读取 ZIP 中央目录（EOCD + Central Directory + local header），
 * 支持 STORED（0）与 DEFLATE（8，走 Node 内置 `node:zlib` 的 `inflateRawSync`）两种压缩方式，
 * 并做基本的越界/尺寸校验；不支持 ZIP64、加密、分卷、data descriptor 之外的冷门特性。
 *
 * 纪律：
 * - 归档内必须**恰好有 1 个 `.ros` 条目**（多个 ⇒ 拒绝，不猜要用哪个）；
 * - 解出的 XML 交给既有 `importRos`，编成/选项/校验口径与未压缩 `.ros` 完全一致；
 * - 不做安全/权限越权探测：路径穿越名（含 `..`）与绝对路径直接拒绝；
 * - 输出仍只有 `Roster`（不写文件、不联网）。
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
