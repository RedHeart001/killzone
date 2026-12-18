import { describe, expect, it } from "vitest";
import {
  RosImportError,
  exportRos,
  importRos,
} from "../src/data/ros";
import {
  RosterValidationError,
  type Roster,
  type RosterOperative,
} from "../src/data/roster";

function sampleRoster(over: Partial<Roster> = {}): Roster {
  return {
    team: "legionaries",
    name: "Black Legion Strike Team",
    points: 500,
    operatives: [
      { id: "lead", role: "aspiring_champion", loadout: ["tainted_bolt_pistol", "power_maul"], mark: "KHORNE" },
      { id: "chosen", role: "anointed", loadout: ["bolt_pistol", "daemonic_claw"], mark: "NURGLE" },
      { id: "psyker", role: "balefire_acolyte", loadout: ["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"], mark: "TZEENTCH" },
      { id: "butcher", role: "butcher", loadout: ["bolt_pistol", "double_handed_chainaxe"], mark: "SLAANESH" },
      { id: "gunner", role: "gunner", loadout: ["bolt_pistol", "plasma_gun", "fists"], mark: "UNDIVIDED" },
      { id: "warrior", role: "warrior", loadout: ["bolt_pistol", "chainsword"], mark: "NURGLE" },
    ],
    ...over,
  };
}

function modelXml(
  id: string | null,
  name: string,
  children: string[],
): string {
  const idAttr = id === null ? "" : ` id="${id}"`;
  const inner = children
    .map((c) => `            <selection id="x" name="${c}" type="upgrade" number="1"/>`)
    .join("\n");
  return `        <selection${idAttr} name="${name}" type="model" number="1">
          <selections>
${inner}
          </selections>
        </selection>`;
}

function wrapRoster(models: string[], opts: { costs?: string; forceCosts?: string; name?: string } = {}): string {
  const costs = opts.costs ?? "";
  const forceCosts = opts.forceCosts ?? "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<roster id="r1" name="${opts.name ?? "Test"}" battleScribeVersion="2.03">
${costs}  <forces>
    <force id="f1" name="Kill Team" catalogueName="Legionaries">
${forceCosts}      <selections>
${models.join("\n")}
      </selections>
    </force>
  </forces>
</roster>`;
}

describe(".ros 导入导出（Legionaries 子集）", () => {
  it("exportRos → importRos 往返保留编成、装备、Mark、点数与军表名", () => {
    const roster = sampleRoster({
      name: `A & B <"quoted"> 'team'`,
      points: 499.5,
    });
    const xml = exportRos(roster);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true);
    expect(xml).toContain("<roster ");
    expect(xml).toContain('battleScribeVersion="2.03"');
    expect(xml).toContain('<cost name="pts" typeId="points" value="499.5"/>');
    expect(xml).toContain("Mark of Chaos: KHORNE");
    expect(xml).toContain("Legionary Balefire Acolyte");
    // 导出确定性
    expect(exportRos(roster)).toBe(xml);

    const back = importRos(xml);
    expect(back).toEqual(roster);
    // loadout 按数据卡顺序规范化
    expect(back.operatives[0]!.loadout).toEqual(["tainted_bolt_pistol", "power_maul"]);
    expect(back.operatives[2]!.loadout).toEqual(["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"]);
    expect(back.operatives[4]!.loadout).toEqual(["bolt_pistol", "plasma_gun", "fists"]);
  });

  it("未声明点数（null）往返保持 null，且导出空 <costs/>", () => {
    const roster = sampleRoster({ points: null });
    const xml = exportRos(roster);
    expect(xml).toContain("<costs/>");
    const back = importRos(xml);
    expect(back.points).toBeNull();
    expect(back).toEqual(roster);
  });

  it("容错导入：大小写/空白/注释/单引号属性/省略 id/实体解码/force 层点数", () => {
    const models = [
      modelXml("lead-1", " LEGIONARY   ASPIRING CHAMPION ", ["plasma pistol", "POWER  WEAPON", "Mark of Chaos: khorne"]),
      // 无 id：生成 op-2（按 index + 1）
      modelXml(null, "Anointed", ["bolt pistol", "daemonic claw", "Nurgle"]),
      modelXml("psyker", "balefire_acolyte", ["Bolt pistol", "fireblast", "life_siphon", "fell dagger", "Mark of Chaos: TZEENTCH"]),
      modelXml("butcher", "LEGIONARY BUTCHER", ["Bolt pistol", "Double-handed Chainaxe", "Mark of Chaos: Slaanesh"]),
      modelXml("gunner", "legionary gunner", ["BOLT PISTOL", "plasma-gun", "Fists", "Mark of Chaos: UNDIVIDED"]),
      modelXml("warrior", "LEGIONARY WARRIOR", ["Boltgun", "fists", "Mark of Chaos: NURGLE"]),
    ];
    const xml = `\uFEFF<?xml version='1.0' encoding='UTF-8'?>
<!-- exported by BattleScribe -->
<roster name='My &amp; Team &#x4E2D;' battleScribeVersion='2.03'>
  <costs/>
  <forces>
    <force id="f1" name="Kill Team">
      <costs><cost name="pts" value="123.5"/></costs>
      <selections>
        <!-- leader -->
${models.join("\n")}
      </selections>
    </force>
  </forces>
</roster>`;
    const roster = importRos(xml);
    expect(roster.name).toBe("My & Team 中");
    expect(roster.points).toBe(123.5);
    expect(roster.team).toBe("legionaries");
    expect(roster.operatives.map((o) => o.id)).toEqual(["lead-1", "op-2", "psyker", "butcher", "gunner", "warrior"]);
    expect(roster.operatives.map((o) => o.role)).toEqual([
      "aspiring_champion",
      "anointed",
      "balefire_acolyte",
      "butcher",
      "gunner",
      "warrior",
    ]);
    expect(roster.operatives[0]!.loadout).toEqual(["plasma_pistol", "power_weapon"]);
    expect(roster.operatives[4]!.loadout).toEqual(["bolt_pistol", "plasma_gun", "fists"]);
    expect(roster.operatives.map((o) => o.mark)).toEqual([
      "KHORNE",
      "NURGLE",
      "TZEENTCH",
      "SLAANESH",
      "UNDIVIDED",
      "NURGLE",
    ]);
  });

  it("优先读取 roster 层点数；roster 层缺失时回退 force 层", () => {
    const models = sampleRoster().operatives.map((o) =>
      modelXml(
        o.id,
        `Legionary ${o.role.replace(/_/g, " ")}`,
        [...o.loadout.map((id) => id.replace(/_/g, " ")), `Mark of Chaos: ${o.mark}`],
      ),
    );
    const root = wrapRoster(models, {
      costs: '  <costs><cost name="pts" value="200"/></costs>\n',
      forceCosts: '      <costs><cost name="PTS" value="999"/></costs>\n',
    });
    expect(importRos(root).points).toBe(200);

    const noRoot = wrapRoster(models, {
      forceCosts: '      <costs><cost name="points" value="321"/></costs>\n',
    });
    expect(importRos(noRoot).points).toBe(321);

    const noCostsAtAll = wrapRoster(models);
    expect(importRos(noCostsAtAll).points).toBeNull();
    expect(importRos(noCostsAtAll).name).toBe("Test");
  });

  it("缺少 roster name 时使用默认名；未知 cost 名忽略（不当作点数）", () => {
    const models = sampleRoster().operatives.map((o) =>
      modelXml(
        o.id,
        `Legionary ${o.role.replace(/_/g, " ")}`,
        [...o.loadout.map((id) => id.replace(/_/g, " ")), `Mark of Chaos: ${o.mark}`],
      ),
    );
    const xml = wrapRoster(models, {
      costs: '  <costs><cost name="PL" value="7"/></costs>\n',
    }).replace(' name="Test"', "");
    const roster = importRos(xml);
    expect(roster.name).toBe("Unnamed Roster");
    expect(roster.points).toBeNull();
  });

  it("拒绝 .rosz（ZIP）与非 XML / 畸形 XML", () => {
    expect(() => importRos("PK\u0003\u0004binary")).toThrow(RosImportError);
    expect(() => importRos("  PK\u0003\u0004binary")).toThrow(/rosz/);
    expect(() => importRos("")).toThrow(RosImportError);
    expect(() => importRos("   ")).toThrow(RosImportError);
    expect(() => importRos("not xml")).toThrow(RosImportError);
    expect(() => importRos("<roster>")).toThrow(RosImportError);
    expect(() => importRos("<roster></forces>")).toThrow(RosImportError);
    expect(() => importRos("<roster a='1' a='2'></roster>")).toThrow(RosImportError);
    expect(() => importRos("<roster>&bogus;</roster>")).toThrow(RosImportError);
    expect(() => importRos("<roster><!-- x</roster>")).toThrow(RosImportError);
    expect(() => importRos("<roster/>extra")).toThrow(RosImportError);
    expect(() => importRos("<roster>text")).toThrow(RosImportError);
    expect(() => importRos("<roster><![CDATA[x</roster>")).toThrow(RosImportError);
    expect(() => importRos("<force/>")).toThrow(/roster/);
    expect(() => importRos("<roster><forces/></roster>")).toThrow(RosImportError);
    expect(() => importRos("<roster><forces><force/><force/></forces></roster>")).toThrow(RosImportError);
    expect(() => importRos("<roster><forces><force><selections/></force></forces></roster>")).toThrow(/没有干员/);
    expect(() => importRos("<?xml version=\"1.0\"?><roster>\u0000</roster>")).toThrow(RosImportError);
  });

  it("拒绝未知干员 / 未知装备 / 缺失或多个 Mark / 重复装备 / 重复 id", () => {
    const baseChildren = ["Boltgun", "Fists", "Mark of Chaos: KHORNE"];
    const oneModel = (name: string, children: string[], id: string | null = "m1") =>
      wrapRoster([modelXml(id, name, children)]);

    expect(() => importRos(oneModel("Legionary Terminator", baseChildren))).toThrow(/未知干员/);
    expect(() => importRos(oneModel("Legionary Warrior", ["Boltgun", "Power fist", "Mark of Chaos: KHORNE"]))).toThrow(
      /不支持的 selection/,
    );
    expect(() => importRos(oneModel("Legionary Warrior", ["Boltgun", "Fists"]))).toThrow(/缺少 Mark of Chaos/);
    expect(() =>
      importRos(oneModel("Legionary Warrior", ["Boltgun", "Fists", "KHORNE", "NURGLE"])),
    ).toThrow(/多个 Mark of Chaos/);
    expect(() =>
      importRos(oneModel("Legionary Warrior", ["Boltgun", "Boltgun", "Mark of Chaos: KHORNE"])),
    ).toThrow(/重复选择/);
    const noName = `<roster><forces><force><selections><selection name="Legionary Warrior"><selections><selection name="Boltgun"/><selection name="Fists"/><selection name="Mark of Chaos: KHORNE"/></selections></selection></selections></force></forces></roster>`;
    expect(() => importRos(noName)).toThrow(RosImportError);
  });

  it("导入结果必须通过军表校验：数量/Leader/唯一性/Balefire 禁 Khorne/id 重复", () => {
    const mk = (
      id: string,
      roleName: string,
      loadoutNames: string[],
      mark: string,
    ) => modelXml(id, roleName, [...loadoutNames, `Mark of Chaos: ${mark}`]);

    const twoSameIds = wrapRoster([
      mk("dup", "Legionary Aspiring Champion", ["Plasma pistol", "Power weapon"], "KHORNE"),
      mk("dup", "Legionary Anointed", ["Bolt pistol", "Daemonic claw"], "NURGLE"),
      mk("b", "Legionary Balefire Acolyte", ["Bolt pistol", "Fireblast", "Life siphon", "Fell dagger"], "TZEENTCH"),
      mk("c", "Legionary Butcher", ["Bolt pistol", "Double-handed chainaxe"], "SLAANESH"),
      mk("d", "Legionary Shrivetalon", ["Bolt pistol", "Flensing blades"], "UNDIVIDED"),
      mk("e", "Legionary Warrior", ["Boltgun", "Fists"], "KHORNE"),
    ]);
    expect(() => importRos(twoSameIds)).toThrow(/id 重复/);

    const fiveOps = wrapRoster([
      mk("a", "Legionary Aspiring Champion", ["Plasma pistol", "Power weapon"], "KHORNE"),
      mk("b", "Legionary Anointed", ["Bolt pistol", "Daemonic claw"], "NURGLE"),
      mk("c", "Legionary Butcher", ["Bolt pistol", "Double-handed chainaxe"], "SLAANESH"),
      mk("d", "Legionary Shrivetalon", ["Bolt pistol", "Flensing blades"], "UNDIVIDED"),
      mk("e", "Legionary Warrior", ["Boltgun", "Fists"], "KHORNE"),
    ]);
    expect(() => importRos(fiveOps)).toThrow(/编成不合法/);

    const khorneAcolyte = wrapRoster([
      mk("a", "Legionary Aspiring Champion", ["Plasma pistol", "Power weapon"], "KHORNE"),
      mk("b", "Legionary Balefire Acolyte", ["Bolt pistol", "Fireblast", "Life siphon", "Fell dagger"], "KHORNE"),
      mk("c", "Legionary Butcher", ["Bolt pistol", "Double-handed chainaxe"], "SLAANESH"),
      mk("d", "Legionary Shrivetalon", ["Bolt pistol", "Flensing blades"], "UNDIVIDED"),
      mk("e", "Legionary Warrior", ["Boltgun", "Fists"], "KHORNE"),
      mk("f", "Legionary Warrior", ["Bolt pistol", "Chainsword"], "NURGLE"),
    ]);
    expect(() => importRos(khorneAcolyte)).toThrow(/不能选 KHORNE/);

    const badOptionForRole = wrapRoster([
      mk("a", "Legionary Aspiring Champion", ["Plasma pistol", "Power weapon"], "NURGLE"),
      mk("b", "Legionary Warrior", ["Boltgun", "Flensing blades"], "KHORNE"),
      mk("c", "Legionary Butcher", ["Bolt pistol", "Double-handed chainaxe"], "SLAANESH"),
      mk("d", "Legionary Shrivetalon", ["Bolt pistol", "Flensing blades"], "UNDIVIDED"),
      mk("e", "Legionary Warrior", ["Boltgun", "Fists"], "KHORNE"),
      mk("f", "Legionary Warrior", ["Bolt pistol", "Chainsword"], "NURGLE"),
    ]);
    expect(() => importRos(badOptionForRole)).toThrow(/不支持的 selection/);
  });

  it("拒绝非法点数与缺少 name 的 selection", () => {
    const one = (cost: string) =>
      wrapRoster(
        [modelXml("m", "Legionary Warrior", ["Boltgun", "Fists", "Mark of Chaos: KHORNE"])],
        { costs: `  <costs><cost name="pts" value="${cost}"/></costs>\n` },
      );
    for (const cost of ["abc", "-1", "", "NaN", "Infinity"]) {
      expect(() => importRos(one(cost))).toThrow(RosImportError);
    }
    const missingValue = wrapRoster(
      [modelXml("m", "Legionary Warrior", ["Boltgun", "Fists", "Mark of Chaos: KHORNE"])],
      { costs: '  <costs><cost name="pts"/></costs>\n' },
    );
    expect(() => importRos(missingValue)).toThrow(RosImportError);
    const missingSelectionName = `<roster><forces><force><selections><selection id="m"/></selections></force></forces></roster>`;
    expect(() => importRos(missingSelectionName)).toThrow(/缺少 name/);
  });

  it("exportRos 拒绝非法军表（composition）", () => {
    const bad: Roster = {
      ...sampleRoster(),
      operatives: sampleRoster().operatives.slice(0, 5) as RosterOperative[],
    };
    expect(() => exportRos(bad)).toThrow(RosterValidationError);
    const badMark: Roster = {
      ...sampleRoster(),
      operatives: sampleRoster().operatives.map((o) =>
        o.role === "balefire_acolyte" ? { ...o, mark: "KHORNE" } : o,
      ),
    };
    expect(() => exportRos(badMark)).toThrow(RosterValidationError);
  });
});
