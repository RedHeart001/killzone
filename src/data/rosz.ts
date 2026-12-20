import { exportRos, importRos, RosImportError } from "./ros";
import type { Roster } from "./roster";

/**
 * BattleScribe `.rosz`（ZIP 压缩包）导入 / 导出（M9 打磨，§26 / §41 / §55）。
 *
 * `.rosz` 是 ZIP 归档（v4 §5 表 5-1「军表互通 BattleScribe .ros / .rosz（XML）导入导出」）：
 * 归档内通常是若干 `.ros` XML（以及可选的 `.gst` 等元数据文件）。
 *
 * 本模块**不引入第三方依赖，也不依赖 Node 内置模块或 Buffer**（Stage 50 起浏览器端直接调用）：
 * - 导入：读取 ZIP 中央目录（EOCD + Central Directory + local header），支持 STORED（0）与
 *   DEFLATE（8，纯 TS 实现的 raw inflate，支持 stored / fixed / dynamic Huffman 块），
 *   并做基本的越界/尺寸校验；不支持 ZIP64、加密、分卷；
 * - 导出：自行写 local header + central directory + EOCD；`deflate: true` 时写出合法的
 *   DEFLATE（方式 8，stored blocks；确定性、无压缩率收益，但可被所有标准 ZIP 工具读取）；
 *   文件名与 DOS 时间戳固定，同输入逐字节一致；
 * - 路径穿越名（含 `..`）与绝对路径直接拒绝。
 *
 * 纪律：
 * - 导入时归档内必须**恰好有 1 个 `.ros` 条目**（多个 ⇒ 拒绝，不猜要用哪个）；
 *   解出的 XML 交给既有 `importRos`，编成/选项/校验口径与未压缩 `.ros` 完全一致；
 * - 导出时先 `exportRos`（含 `assertValidRoster` 校验），打包为单 `.ros` 条目；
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
  /** 解压后的字节（Node 下为 Buffer；浏览器下为 Uint8Array，按 Buffer 类型标注以兼容既有调用）。 */
  data: Buffer;
}

export function isZipArchive(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function fail(message: string): never {
  throw new RosImportError(`.rosz 不是合法 ZIP：${message}`);
}

function pathSafetyCheck(name: string): void {
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) fail(`条目路径不允许是绝对路径：${name}`);
  const segments = name.split(/[\\/]/);
  if (segments.some((s) => s === "..")) fail(`条目路径不允许含 ..：${name}`);
}

// ---------------------------------------------------------------------------
// 字节工具（Uint8Array；浏览器与 Node 通用）
// ---------------------------------------------------------------------------

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Node 下返回 Buffer（兼容既有 Buffer API/测试）；浏览器下返回 Uint8Array 本体。 */
function asBufferLike(bytes: Uint8Array): Buffer {
  return (typeof Buffer !== "undefined" ? Buffer.from(bytes) : bytes) as unknown as Buffer;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
    0
  );
}

function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function writeU32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function toUint8Array(data: string | Buffer | Uint8Array): Uint8Array {
  if (typeof data === "string") return encodeUtf8(data);
  return data instanceof Uint8Array ? data : new Uint8Array(data as unknown as ArrayBufferLike);
}

// ---------------------------------------------------------------------------
// CRC32（IEEE 802.3，纯 TS）
// ---------------------------------------------------------------------------

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

function crc32Bytes(bytes: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
// raw DEFLATE（RFC 1951）读取：stored / fixed Huffman / dynamic Huffman
// ---------------------------------------------------------------------------

interface HuffmanTable {
  counts: number[];
  symbols: number[];
  maxBits: number;
}

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
] as const;
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
] as const;
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
  2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
] as const;
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
  13,
] as const;
const CODE_LENGTH_ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
] as const;

function buildHuffman(lengths: readonly number[]): HuffmanTable {
  let maxBits = 0;
  for (const len of lengths) {
    if (len < 0 || len > 15) throw new Error("Huffman 码长非法");
    if (len > maxBits) maxBits = len;
  }
  const counts = new Array<number>(maxBits + 1).fill(0);
  for (const len of lengths) if (len > 0) counts[len] = (counts[len] ?? 0) + 1;
  const offsets = new Array<number>(maxBits + 1).fill(0);
  for (let len = 1; len <= maxBits; len++) {
    offsets[len] = offsets[len - 1]! + counts[len - 1]!;
  }
  const symbols = new Array<number>(lengths.length).fill(0);
  for (let sym = 0; sym < lengths.length; sym++) {
    const len = lengths[sym]!;
    if (len > 0) {
      const at = offsets[len]!;
      symbols[at] = sym;
      offsets[len] = at + 1;
    }
  }
  return { counts, symbols, maxBits };
}

function fixedLiteralTable(): HuffmanTable {
  const lengths = new Array<number>(288).fill(8);
  for (let i = 144; i <= 255; i++) lengths[i] = 9;
  for (let i = 256; i <= 279; i++) lengths[i] = 7;
  return buildHuffman(lengths);
}

function fixedDistanceTable(): HuffmanTable {
  return buildHuffman(new Array<number>(32).fill(5));
}

function inflateRaw(data: Uint8Array, maxOutputLength: number): Uint8Array {
  let bitPos = 0;
  const totalBits = data.length * 8;

  function readBit(): number {
    if (bitPos >= totalBits) throw new Error("DEFLATE 数据提前结束");
    const bit = (data[bitPos >> 3]! >> (bitPos & 7)) & 1;
    bitPos++;
    return bit;
  }

  function readBits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) value |= readBit() << i;
    return value;
  }

  function alignToByte(): void {
    bitPos = (bitPos + 7) & ~7;
  }

  let out = new Uint8Array(Math.min(Math.max(data.length * 2, 64), maxOutputLength));
  let outLen = 0;

  function ensure(extra: number): void {
    const needed = outLen + extra;
    if (needed > maxOutputLength) throw new Error("解压后超过最大允许字节数");
    if (needed <= out.length) return;
    let nextLen = out.length === 0 ? 64 : out.length;
    while (nextLen < needed) nextLen *= 2;
    if (nextLen > maxOutputLength) nextLen = maxOutputLength;
    const grown = new Uint8Array(nextLen);
    grown.set(out.subarray(0, outLen));
    out = grown;
  }

  function pushByte(byte: number): void {
    ensure(1);
    out[outLen++] = byte;
  }

  function decodeSymbol(table: HuffmanTable): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= table.maxBits; len++) {
      code |= readBit();
      const count = table.counts[len] ?? 0;
      if (code - first < count) return table.symbols[index + (code - first)]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error("无效的 Huffman 编码");
  }

  function decodeHuffmanBlock(litTable: HuffmanTable, distTable: HuffmanTable): void {
    for (;;) {
      const sym = decodeSymbol(litTable);
      if (sym < 256) {
        pushByte(sym);
        continue;
      }
      if (sym === 256) return;
      if (sym > 285) throw new Error("无效的长度符号");
      const lenIndex = sym - 257;
      const length = LENGTH_BASE[lenIndex]! + readBits(LENGTH_EXTRA[lenIndex]!);
      const distSym = decodeSymbol(distTable);
      if (distSym > 29) throw new Error("无效的距离符号");
      const distance = DIST_BASE[distSym]! + readBits(DIST_EXTRA[distSym]!);
      if (distance <= 0 || distance > outLen) throw new Error("距离超出已解压数据范围");
      ensure(length);
      for (let i = 0; i < length; i++) {
        out[outLen] = out[outLen - distance]!;
        outLen++;
      }
    }
  }

  let finalBlock = false;
  while (!finalBlock) {
    finalBlock = readBit() === 1;
    const blockType = readBits(2);
    if (blockType === 0) {
      alignToByte();
      if (bitPos + 32 > totalBits) throw new Error("stored 块头不完整");
      const bytePos = bitPos >> 3;
      const len = readU16(data, bytePos);
      const nlen = readU16(data, bytePos + 2);
      if ((len ^ 0xffff) !== nlen) throw new Error("stored 块长度校验失败");
      bitPos += 32;
      const start = bitPos >> 3;
      if (start + len > data.length) throw new Error("stored 块数据越界");
      ensure(len);
      out.set(data.subarray(start, start + len), outLen);
      outLen += len;
      bitPos += len * 8;
    } else if (blockType === 1) {
      decodeHuffmanBlock(fixedLiteralTable(), fixedDistanceTable());
    } else if (blockType === 2) {
      const hlit = readBits(5) + 257;
      const hdist = readBits(5) + 1;
      const hclen = readBits(4) + 4;
      if (hlit > 286) throw new Error("HLIT 超出范围");
      if (hdist > 30) throw new Error("HDIST 超出范围");
      const codeLengths = new Array<number>(19).fill(0);
      for (let i = 0; i < hclen; i++) codeLengths[CODE_LENGTH_ORDER[i]!] = readBits(3);
      const codeTable = buildHuffman(codeLengths);
      const lengths = new Array<number>(hlit + hdist).fill(0);
      let index = 0;
      while (index < lengths.length) {
        const sym = decodeSymbol(codeTable);
        if (sym <= 15) {
          lengths[index++] = sym;
        } else if (sym === 16) {
          if (index === 0) throw new Error("码长重复缺少前项");
          const repeat = readBits(2) + 3;
          const prev = lengths[index - 1]!;
          if (index + repeat > lengths.length) throw new Error("码长重复越界");
          for (let i = 0; i < repeat; i++) lengths[index++] = prev;
        } else if (sym === 17) {
          const repeat = readBits(3) + 3;
          if (index + repeat > lengths.length) throw new Error("码长重复越界");
          for (let i = 0; i < repeat; i++) lengths[index++] = 0;
        } else if (sym === 18) {
          const repeat = readBits(7) + 11;
          if (index + repeat > lengths.length) throw new Error("码长重复越界");
          for (let i = 0; i < repeat; i++) lengths[index++] = 0;
        } else {
          throw new Error("无效的码长符号");
        }
      }
      if (lengths[256] === 0) throw new Error("缺少块结束符号");
      const litLengths = lengths.slice(0, hlit);
      const distLengths = lengths.slice(hlit);
      decodeHuffmanBlock(buildHuffman(litLengths), buildHuffman(distLengths));
    } else {
      throw new Error("不支持的 DEFLATE 块类型 3");
    }
  }
  return out.subarray(0, outLen);
}

/**
 * 写出合法的 raw DEFLATE 流（方式 8）：按 65535 字节切分为 stored blocks。
 * 不压缩但确定性、浏览器可用，所有标准 ZIP 工具均可读取。
 */
function deflateStored(data: Uint8Array): Uint8Array {
  if (data.length === 0) return new Uint8Array([1, 0, 0, 0xff, 0xff]);
  const chunks: Uint8Array[] = [];
  let pos = 0;
  while (pos < data.length) {
    const len = Math.min(0xffff, data.length - pos);
    const final = pos + len >= data.length ? 1 : 0;
    const block = new Uint8Array(5 + len);
    block[0] = final; // BFINAL 在 bit0；BTYPE=00 在 bit1-2；余位补 0 完成字节对齐
    writeU16(block, 1, len);
    writeU16(block, 3, ~len & 0xffff);
    block.set(data.subarray(pos, pos + len), 5);
    chunks.push(block);
    pos += len;
  }
  return concatBytes(chunks);
}

// ---------------------------------------------------------------------------
// ZIP 读取
// ---------------------------------------------------------------------------

/** 找 EOCD（签名 0x06054b50），从文件末尾往前找（注释最长 65535 字节）。 */
function findEocd(bytes: Uint8Array): number {
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= min; i--) {
    if (readU32(bytes, i) === SIG_EOCD) return i;
  }
  fail("找不到 End of Central Directory（文件被截断或不是 ZIP）");
}

/**
 * 读取 ZIP 中央目录并解压全部条目（只支持 STORED / DEFLATE，不支持 ZIP64 与加密）。
 * 任何结构问题都抛 `RosImportError`（不返回部分结果）。
 */
export function readZipEntries(input: Uint8Array): RoszEntry[] {
  const bytes = toUint8Array(input);
  if (!isZipArchive(bytes)) fail("缺少 ZIP 文件头 PK\\x03\\x04");
  const eocd = findEocd(bytes);
  if (eocd + 22 > bytes.length) fail("End of Central Directory 不完整");
  const totalEntries = readU16(bytes, eocd + 10);
  const cdSize = readU32(bytes, eocd + 12);
  const cdOffset = readU32(bytes, eocd + 16);
  if (totalEntries === 0xffff || cdOffset === 0xffffffff) fail("不支持 ZIP64 归档");
  if (totalEntries === 0) fail("归档内没有任何条目");
  if (totalEntries > MAX_ENTRIES) fail(`条目过多（${totalEntries} > ${MAX_ENTRIES}）`);
  if (cdOffset + cdSize > bytes.length) fail("中央目录越界");

  const entries: RoszEntry[] = [];
  let cursor = cdOffset;
  for (let index = 0; index < totalEntries; index++) {
    if (cursor + 46 > bytes.length || readU32(bytes, cursor) !== SIG_CENTRAL) {
      fail(`中央目录第 ${index} 项签名非法`);
    }
    const flags = readU16(bytes, cursor + 8);
    const method = readU16(bytes, cursor + 10);
    const compressedSize = readU32(bytes, cursor + 20);
    const uncompressedSize = readU32(bytes, cursor + 24);
    const nameLen = readU16(bytes, cursor + 28);
    const extraLen = readU16(bytes, cursor + 30);
    const commentLen = readU16(bytes, cursor + 32);
    const localOffset = readU32(bytes, cursor + 42);
    const nameStart = cursor + 46;
    if (nameStart + nameLen > bytes.length) fail(`中央目录第 ${index} 项文件名越界`);
    const name = decodeUtf8(bytes.subarray(nameStart, nameStart + nameLen));
    cursor = nameStart + nameLen + extraLen + commentLen;

    if ((flags & 0x1) !== 0) fail(`条目 ${name} 已加密，不支持`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) fail("不支持 ZIP64 条目");
    if (uncompressedSize > MAX_ENTRY_BYTES) fail(`条目 ${name} 解压后过大（${uncompressedSize} 字节）`);
    pathSafetyCheck(name);
    if (name.endsWith("/")) continue; // 目录条目

    if (localOffset + 30 > bytes.length || readU32(bytes, localOffset) !== SIG_LOCAL) {
      fail(`条目 ${name} 的本地文件头非法`);
    }
    const localNameLen = readU16(bytes, localOffset + 26);
    const localExtraLen = readU16(bytes, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compressedSize > bytes.length) fail(`条目 ${name} 数据越界`);
    const raw = bytes.subarray(dataStart, dataStart + compressedSize);

    let data: Uint8Array;
    if (method === 0) {
      data = raw.slice();
    } else if (method === 8) {
      try {
        data = inflateRaw(raw, MAX_ENTRY_BYTES);
      } catch (error) {
        fail(`条目 ${name} 解压失败：${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      fail(`条目 ${name} 使用了不支持的压缩方式 ${method}（只支持 STORED/DEFLATE）`);
    }
    if (data.length !== uncompressedSize) {
      fail(`条目 ${name} 解压长度 ${data.length} 与声明的 ${uncompressedSize} 不符`);
    }
    entries.push({ name, data: asBufferLike(data) });
  }
  return entries;
}

/**
 * 从 `.rosz` ZIP 字节导入军表：必须恰好含 1 个 `.ros` 条目，其内容交给 `importRos`。
 * 结构/内容任何不合规都抛 `RosImportError`。
 */
export function importRosz(bytes: Buffer | Uint8Array): Roster {
  const buffer = toUint8Array(bytes);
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
  const xml = decodeUtf8(toUint8Array(rosEntries[0]!.data));
  return importRos(xml);
}

// ---------------------------------------------------------------------------
// ZIP 导出（Stage 36，§41）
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
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  const seenNames = new Set<string>();
  let offset = 0;
  for (const entry of entries) {
    entryNameCheck(entry.name);
    if (seenNames.has(entry.name)) fail(`条目名重复：${entry.name}`);
    seenNames.add(entry.name);
    const raw = toUint8Array(entry.data);
    if (raw.length > MAX_ENTRY_BYTES) {
      fail(`条目 ${entry.name} 过大（${raw.length} > ${MAX_ENTRY_BYTES} 字节）`);
    }
    const deflated = entry.deflate === true;
    const payload = deflated ? deflateStored(raw) : raw;
    const method = deflated ? 8 : 0;
    const nameBuf = encodeUtf8(entry.name);
    if (nameBuf.length > 0xffff) fail(`条目名过长：${entry.name}`);
    const crc = crc32Bytes(raw);

    const local = new Uint8Array(30);
    writeU32(local, 0, SIG_LOCAL);
    writeU16(local, 4, 20); // version needed to extract
    writeU16(local, 6, 0); // flags（UTF-8 名仅当需要；此处保持 0 以兼容旧工具）
    writeU16(local, 8, method);
    writeU16(local, 10, DOS_TIME_FIXED);
    writeU16(local, 12, DOS_DATE_FIXED);
    writeU32(local, 14, crc);
    writeU32(local, 18, payload.length);
    writeU32(local, 22, raw.length);
    writeU16(local, 26, nameBuf.length);
    writeU16(local, 28, 0); // extra length
    localParts.push(local, nameBuf, payload);

    const cd = new Uint8Array(46);
    writeU32(cd, 0, SIG_CENTRAL);
    writeU16(cd, 4, 20); // version made by
    writeU16(cd, 6, 20); // version needed
    writeU16(cd, 8, 0); // flags
    writeU16(cd, 10, method);
    writeU16(cd, 12, DOS_TIME_FIXED);
    writeU16(cd, 14, DOS_DATE_FIXED);
    writeU32(cd, 16, crc);
    writeU32(cd, 20, payload.length);
    writeU32(cd, 24, raw.length);
    writeU16(cd, 28, nameBuf.length);
    writeU16(cd, 30, 0); // extra length
    writeU16(cd, 32, 0); // comment length
    writeU16(cd, 34, 0); // disk number start
    writeU16(cd, 36, 0); // internal attributes
    writeU32(cd, 38, 0); // external attributes
    writeU32(cd, 42, offset); // local header offset
    centralParts.push(cd, nameBuf);

    offset += local.length + nameBuf.length + payload.length;
    if (offset > 0xffffffff) fail("归档超过 4 GiB：不支持 ZIP64");
  }
  const centralBuf = concatBytes(centralParts);
  const localBuf = concatBytes(localParts);
  if (localBuf.length > 0xffffffff || centralBuf.length > 0xffffffff) {
    fail("归档超过 4 GiB：不支持 ZIP64");
  }
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, SIG_EOCD);
  writeU16(eocd, 4, 0); // disk number
  writeU16(eocd, 6, 0); // disk with central directory
  writeU16(eocd, 8, entries.length);
  writeU16(eocd, 10, entries.length);
  writeU32(eocd, 12, centralBuf.length);
  writeU32(eocd, 16, localBuf.length);
  writeU16(eocd, 20, 0); // comment length
  return asBufferLike(concatBytes([localBuf, centralBuf, eocd]));
}

/**
 * 导出 `.rosz`（ZIP）字节（Stage 36，§41；Stage 50 起浏览器可用）：先 `exportRos` 校验并生成规范
 * `.ros` XML（含 `assertValidRoster`，非法军表抛 `RosterValidationError`），再打包为单 `.ros` 条目。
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
