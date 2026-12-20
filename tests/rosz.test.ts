import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { RosImportError, exportRos, importRos } from "../src/data/ros";
import {
  ROSZ_DEFAULT_ENTRY_NAME,
  exportRosz,
  importRosz,
  isZipArchive,
  readZipEntries,
  writeZipEntries,
} from "../src/data/rosz";
import { RosterValidationError, type Roster } from "../src/data/roster";

/**
 * Stage 22（§26）：`.rosz`（ZIP 压缩包）只读导入。
 *
 * 测试自建最小 ZIP 归档（STORED 与 DEFLATE 两种压缩方式），不引入第三方依赖。
 */

interface ZipFileInput {
  name: string;
  data: string | Buffer;
  /** true = DEFLATE（方式 8），false = STORED（方式 0）。 */
  deflate?: boolean;
}

/** 构造最小 ZIP 归档（无 data descriptor、无 ZIP64、无加密）。 */
function buildZip(files: ZipFileInput[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, "utf8");
    const deflated = file.deflate === true;
    const payload = deflated ? deflateRawSync(raw) : raw;
    const method = deflated ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0, 12); // date
    local.writeUInt32LE(0, 14); // crc32（本解析器不校验）
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + payload.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, centralBuf, eocd]);
}

const DEFAULT_ROSTER: Roster = {
  team: "legionaries",
  name: "Rosz Test Team",
  points: 480,
  operatives: [
    { id: "lead", role: "aspiring_champion", loadout: ["tainted_bolt_pistol", "power_maul"], mark: "KHORNE" },
    { id: "chosen", role: "anointed", loadout: ["bolt_pistol", "daemonic_claw"], mark: "NURGLE" },
    { id: "psyker", role: "balefire_acolyte", loadout: ["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"], mark: "TZEENTCH" },
    { id: "butcher", role: "butcher", loadout: ["bolt_pistol", "double_handed_chainaxe"], mark: "SLAANESH" },
    { id: "gunner", role: "gunner", loadout: ["bolt_pistol", "plasma_gun", "fists"], mark: "UNDIVIDED" },
    { id: "warrior", role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "NURGLE" },
  ],
};

const XML = exportRos(DEFAULT_ROSTER);

describe(".rosz（ZIP）只读导入（§26）", () => {
  it("DEFLATE 与 STORED 两种归档都能导入，结果与 importRos 完全一致", () => {
    for (const deflate of [true, false]) {
      const zip = buildZip([{ name: "killteam.ros", data: XML, deflate }]);
      expect(isZipArchive(zip)).toBe(true);
      const roster = importRosz(zip);
      expect(roster).toEqual(importRos(XML));
      expect(roster.team).toBe("legionaries");
      expect(roster.operatives).toHaveLength(6);
      expect(roster.points).toBe(DEFAULT_ROSTER.points);
      // 往返：导出 → 打包 → 导入 → 再导出逐字符一致
      expect(exportRos(roster)).toBe(XML);
    }
  });

  it("归档里可夹带其他文件（如 .gst / 目录条目），只取唯一的 .ros；Uint8Array 也可导入", () => {
    const zip = buildZip([
      { name: "meta/", data: "", deflate: false },
      { name: "meta/catalogue.gst", data: "<gameSystem/>", deflate: true },
      { name: "army/legionaries.ROS", data: XML, deflate: true },
      { name: "notes.txt", data: "hello", deflate: false },
    ]);
    const entries = readZipEntries(zip);
    expect(entries.map((e) => e.name)).toEqual([
      "meta/catalogue.gst",
      "army/legionaries.ROS",
      "notes.txt",
    ]);
    const roster = importRosz(new Uint8Array(zip));
    expect(roster).toEqual(importRos(XML));
  });

  it("拒绝：无 .ros、多个 .ros、非 ZIP 字节、空内容", () => {
    expect(() => importRosz(Buffer.alloc(0))).toThrow(RosImportError);
    expect(() => importRosz(Buffer.alloc(0))).toThrow(/内容为空/);
    expect(() => importRosz(Buffer.from("not a zip at all"))).toThrow(/不是合法 ZIP/);
    expect(() => importRosz(Buffer.from("PK\u0003\u0004truncated"))).toThrow(RosImportError);

    const noRos = buildZip([{ name: "readme.txt", data: "no roster here", deflate: true }]);
    expect(() => importRosz(noRos)).toThrow(/没有 \.ros 文件/);
    expect(() => importRosz(noRos)).toThrow(/readme\.txt/);

    const twoRos = buildZip([
      { name: "a.ros", data: XML, deflate: true },
      { name: "b.ros", data: XML, deflate: false },
    ]);
    expect(() => importRosz(twoRos)).toThrow(/多个 \.ros 文件/);
    expect(() => importRosz(twoRos)).toThrow(/a\.ros, b\.ros/);
  });

  it("拒绝畸形 ZIP：签名/目录越界、截断、不支持的压缩方式、路径穿越、加密位", () => {
    const good = buildZip([{ name: "army.ros", data: XML, deflate: true }]);
    // 截断
    expect(() => importRosz(good.subarray(0, good.length - 10))).toThrow(RosImportError);
    // 中央目录签名被改
    const badCentral = Buffer.from(good);
    const cdIndex = badCentral.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    expect(cdIndex).toBeGreaterThan(0);
    badCentral.writeUInt32LE(0xdeadbeef, cdIndex);
    expect(() => importRosz(badCentral)).toThrow(/中央目录第 0 项签名非法/);
    // 本地文件头签名被改（文件头 PK\x03\x04 检查先拦下）
    const badLocal = Buffer.from(good);
    badLocal.writeUInt32LE(0xdeadbeef, 0);
    expect(() => importRosz(badLocal)).toThrow(/缺少 ZIP 文件头/);
    // 中央目录偏移越界
    const badCdOffset = Buffer.from(good);
    const eocdIdx = badCdOffset.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    badCdOffset.writeUInt32LE(badCdOffset.length, eocdIdx + 16);
    expect(() => importRosz(badCdOffset)).toThrow(/中央目录越界/);
    // 中央目录记录的本地文件头偏移指向非法签名
    const badLocalOffset = Buffer.from(good);
    const cdFirst = badLocalOffset.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    badLocalOffset.writeUInt32LE(1, cdFirst + 42);
    expect(() => importRosz(badLocalOffset)).toThrow(/本地文件头非法/);

    // 路径穿越条目
    const traversal = buildZip([{ name: "../evil.ros", data: XML, deflate: false }]);
    expect(() => importRosz(traversal)).toThrow(/不允许含 \.\./);
    const absolute = buildZip([{ name: "/abs.ros", data: XML, deflate: false }]);
    expect(() => importRosz(absolute)).toThrow(/绝对路径/);
    const windowsAbs = buildZip([{ name: "C:evil.ros", data: XML, deflate: false }]);
    expect(() => importRosz(windowsAbs)).toThrow(/绝对路径/);

    // 不支持的压缩方式（把 method 改成 12 = bzip2）
    const bzip = buildZip([{ name: "a.ros", data: XML, deflate: false }]);
    const methodIndex = 8;
    bzip.writeUInt16LE(12, methodIndex);
    const cdIdx = bzip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bzip.writeUInt16LE(12, cdIdx + 10);
    expect(() => importRosz(bzip)).toThrow(/不支持的压缩方式 12/);

    // 加密位（flag bit 0）
    const encrypted = buildZip([{ name: "a.ros", data: XML, deflate: false }]);
    encrypted.writeUInt16LE(0x0001, 6);
    const encCd = encrypted.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    encrypted.writeUInt16LE(0x0001, encCd + 8);
    expect(() => importRosz(encrypted)).toThrow(/已加密/);

    // 声明长度与实际不符
    const wrongSize = buildZip([{ name: "a.ros", data: XML, deflate: false }]);
    const wrongCd = wrongSize.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    wrongSize.writeUInt32LE(XML.length - 5, wrongCd + 24);
    expect(() => importRosz(wrongSize)).toThrow(/解压长度/);
  });

  it("归档内 XML 不合规仍按 .ros 口径拒绝（未知干员/畸形 XML）", () => {
    const badXml = buildZip([
      {
        name: "bad.ros",
        data: `<roster name="x"><forces><force><selections><selection id="m1" name="Legionary Terminator"><selections/></selection></selections></force></forces></roster>`,
        deflate: true,
      },
    ]);
    expect(() => importRosz(badXml)).toThrow(/未知干员/);
    const malformed = buildZip([{ name: "broken.ros", data: "<roster><forces></roster>", deflate: false }]);
    expect(() => importRosz(malformed)).toThrow(RosImportError);
  });
});

describe(".rosz（ZIP）导出（Stage 36，§41）", () => {
  it("exportRosz 打包为单 .ros 条目：DEFLATE 与 STORED 均可被 importRosz 读回且等于 importRos(XML)", () => {
    for (const deflate of [true, false]) {
      const zip = exportRosz(DEFAULT_ROSTER, { deflate });
      expect(isZipArchive(zip)).toBe(true);
      const entries = readZipEntries(zip);
      expect(entries.map((e) => e.name)).toEqual([ROSZ_DEFAULT_ENTRY_NAME]);
      expect(entries[0]!.data.toString("utf8")).toBe(XML);
      expect(importRosz(zip)).toEqual(importRos(XML));
      // 往返：导入再导出仍是同一份 XML
      expect(exportRos(importRosz(zip))).toBe(XML);
    }
  });

  it("导出确定性：同军表重复导出逐字节一致；自定义条目名必须 .ros 结尾且不能含路径穿越", () => {
    const a = exportRosz(DEFAULT_ROSTER);
    const b = exportRosz(DEFAULT_ROSTER);
    expect(Buffer.compare(a, b)).toBe(0);
    const stored1 = exportRosz(DEFAULT_ROSTER, { deflate: false });
    const stored2 = exportRosz(DEFAULT_ROSTER, { deflate: false });
    expect(Buffer.compare(stored1, stored2)).toBe(0);
    // 压缩与非压缩方式字节不同，但解出的内容一致
    expect(readZipEntries(stored1)[0]!.data.toString("utf8")).toBe(XML);

    expect(readZipEntries(exportRosz(DEFAULT_ROSTER, { name: "army.ROS" }))[0]!.name).toBe("army.ROS");
    expect(() => exportRosz(DEFAULT_ROSTER, { name: "army.txt" })).toThrow(RosImportError);
    expect(() => exportRosz(DEFAULT_ROSTER, { name: "../evil.ros" })).toThrow(/不允许含 \.\./);
    expect(() => exportRosz(DEFAULT_ROSTER, { name: "/abs.ros" })).toThrow(/绝对路径/);
    expect(() => exportRosz(DEFAULT_ROSTER, { name: "  " })).toThrow(RosImportError);
  });

  it("导出的 ZIP 结构字段正确（local header / central directory / EOCD 与 CRC32）", () => {
    const zip = exportRosz(DEFAULT_ROSTER, { deflate: false });
    const nameBuf = Buffer.from(ROSZ_DEFAULT_ENTRY_NAME, "utf8");
    const xmlBuf = Buffer.from(XML, "utf8");
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt16LE(8)).toBe(0); // method STORED
    expect(zip.readUInt32LE(14)).toBe(crc32(xmlBuf) >>> 0);
    expect(zip.readUInt32LE(18)).toBe(xmlBuf.length);
    expect(zip.readUInt32LE(22)).toBe(xmlBuf.length);
    expect(zip.readUInt16LE(26)).toBe(nameBuf.length);
    expect(zip.readUInt16LE(10)).toBe(0); // 固定 DOS 时间
    expect(zip.readUInt16LE(12)).toBe((1 << 5) | 1); // 固定 DOS 日期

    const cdOffset = 30 + nameBuf.length + xmlBuf.length;
    expect(zip.readUInt32LE(cdOffset)).toBe(0x02014b50);
    expect(zip.readUInt32LE(cdOffset + 16)).toBe(crc32(xmlBuf) >>> 0);
    expect(zip.readUInt32LE(cdOffset + 20)).toBe(xmlBuf.length);
    expect(zip.readUInt32LE(cdOffset + 24)).toBe(xmlBuf.length);
    expect(zip.readUInt16LE(cdOffset + 28)).toBe(nameBuf.length);
    expect(zip.readUInt32LE(cdOffset + 42)).toBe(0);

    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocdOffset + 8)).toBe(1);
    expect(zip.readUInt16LE(eocdOffset + 10)).toBe(1);
    expect(zip.readUInt32LE(eocdOffset + 12)).toBe(46 + nameBuf.length);
    expect(zip.readUInt32LE(eocdOffset + 16)).toBe(cdOffset);
  });

  it("非法军表在导出前按 .ros 口径拒绝（RosterValidationError），不产生字节", () => {
    const bad: Roster = {
      ...DEFAULT_ROSTER,
      operatives: DEFAULT_ROSTER.operatives.slice(0, 2),
    };
    expect(() => exportRosz(bad)).toThrow(RosterValidationError);
    expect(() => exportRosz({ ...DEFAULT_ROSTER, team: "unknown-team" })).toThrow(
      RosterValidationError,
    );
  });

  it("writeZipEntries：拒绝空归档、重复条目名、非法路径、超限/超长条目", () => {
    expect(() => writeZipEntries([])).toThrow(/没有任何条目/);
    expect(() =>
      writeZipEntries([
        { name: "a.ros", data: "x" },
        { name: "a.ros", data: "y" },
      ]),
    ).toThrow(/条目名重复/);
    expect(() => writeZipEntries([{ name: "../a.ros", data: "x" }])).toThrow(/不允许含 \.\./);
    expect(() => writeZipEntries([{ name: "C:a.ros", data: "x" }])).toThrow(/绝对路径/);
    expect(() => writeZipEntries([{ name: "", data: "x" }])).toThrow(/不能为空/);
    expect(() => writeZipEntries([{ name: "a\u0000.ros", data: "x" }])).toThrow(/NUL/);
    expect(() =>
      writeZipEntries([{ name: `${"x".repeat(5)}.ros`, data: Buffer.alloc(16 * 1024 * 1024 + 1) }]),
    ).toThrow(/过大/);
    // 目录条目在读取时会被跳过，写出时直接拒绝以保持往返一致
    expect(() => writeZipEntries([{ name: "meta/", data: "" }])).toThrow(/目录条目/);
    // 多条目也能读回
    const multi = writeZipEntries([
      { name: "meta/catalogue.gst", data: "<gameSystem/>", deflate: false },
      { name: "a.ros", data: XML, deflate: true },
    ]);
    expect(readZipEntries(multi).map((e) => e.name)).toEqual(["meta/catalogue.gst", "a.ros"]);
    expect(readZipEntries(multi)[1]!.data.toString("utf8")).toBe(XML);
  });
});
