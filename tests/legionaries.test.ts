import { describe, expect, it } from "vitest";
import {
  LEGIONARY_ARCHETYPES,
  LEGIONARY_DATASHEETS,
  LEGIONARY_FACTION_RULES,
  LEGIONARY_MARKS,
  LEGIONARY_WEAPON_OPTIONS,
  LEGIONARY_WEAPONS,
  type LegionaryRole,
} from "../src/data/legionaries";
import {
  LEGIONARY_KILL_TEAM_SIZE,
  RosterValidationError,
  assertValidRoster,
  canonicalLoadout,
  loadoutWeapons,
  rosterOperativeToEngine,
  rosterToOperatives,
  validateRoster,
  type Roster,
  type RosterOperative,
} from "../src/data/roster";

const ALL_ROLES: LegionaryRole[] = [
  "aspiring_champion",
  "chosen",
  "anointed",
  "balefire_acolyte",
  "butcher",
  "gunner",
  "heavy_gunner",
  "icon_bearer",
  "shrivetalon",
  "warrior",
];

function op(over: Partial<RosterOperative> & Pick<RosterOperative, "id" | "role">): RosterOperative {
  const ds = LEGIONARY_DATASHEETS[over.role];
  return {
    loadout: over.role === "chosen"
      ? ["plasma_pistol", "daemon_blade"]
      : over.role === "warrior"
        ? ["boltgun", "fists"]
        : over.role === "aspiring_champion"
          ? ["plasma_pistol", "power_weapon"]
          : ds.allowedLoadouts[0]!,
    mark: "UNDIVIDED",
    ...over,
  };
}

function validAlpha(): Roster {
  return {
    team: "legionaries",
    name: "Alpha Legionaries",
    points: null,
    operatives: [
      op({ id: "a-lead", role: "aspiring_champion", loadout: ["plasma_pistol", "power_fist"], mark: "KHORNE" }),
      op({ id: "a-anointed", role: "anointed", mark: "NURGLE" }),
      op({ id: "a-balefire", role: "balefire_acolyte", mark: "TZEENTCH" }),
      op({ id: "a-butcher", role: "butcher", mark: "SLAANESH" }),
      op({ id: "a-gunner", role: "gunner", loadout: ["bolt_pistol", "meltagun", "fists"] }),
      op({ id: "a-warrior", role: "warrior", loadout: ["boltgun", "fists"], mark: "UNDIVIDED" }),
    ],
  };
}

describe("Legionaries 数据卡（[LG] p.1–3）", () => {
  it("收录全部 10 种干员，APL 3 / MOVE 6\" / SAVE 3+，Leader 15 伤口、其余 14", () => {
    expect(Object.keys(LEGIONARY_DATASHEETS).sort()).toEqual([...ALL_ROLES].sort());
    expect(LEGIONARY_ARCHETYPES).toEqual(["SECURITY", "SEEK & DESTROY"]);
    expect(LEGIONARY_FACTION_RULES).toEqual(["marks_of_chaos", "astartes"]);
    expect(LEGIONARY_MARKS).toEqual(["KHORNE", "NURGLE", "SLAANESH", "TZEENTCH", "UNDIVIDED"]);

    for (const role of ALL_ROLES) {
      const ds = LEGIONARY_DATASHEETS[role];
      expect(ds.role).toBe(role);
      expect(ds.apl).toBe(3);
      expect(ds.moveIn).toBe(6);
      expect(ds.save).toBe(3);
      expect(ds.wounds).toBe(ds.leader ? 15 : 14);
      expect(ds.keywords).toContain("LEGIONARY");
      expect(ds.keywords).toContain("CHAOS");
      expect(ds.keywords).toContain("HERETIC ASTARTES");
      expect(ds.keywords).toContain(role.toUpperCase().replace(/_/g, " "));
      expect(ds.source).toMatch(/\[LG\]/);
      expect(ds.allowedLoadouts.length).toBeGreaterThan(0);
      for (const loadout of ds.allowedLoadouts) {
        for (const optionId of loadout) {
          expect(LEGIONARY_WEAPON_OPTIONS[optionId], `${role} 的选项 ${optionId}`).toBeDefined();
        }
      }
    }
    expect(LEGIONARY_DATASHEETS.aspiring_champion.leader).toBe(true);
    expect(LEGIONARY_DATASHEETS.chosen.leader).toBe(true);
    expect(LEGIONARY_DATASHEETS.aspiring_champion.keywords).toEqual(
      expect.arrayContaining(["LEADER", "ASPIRING CHAMPION"]),
    );
    expect(LEGIONARY_DATASHEETS.chosen.keywords).toEqual(expect.arrayContaining(["LEADER", "CHOSEN"]));
    expect(LEGIONARY_DATASHEETS.balefire_acolyte.forbiddenMarks).toEqual(["KHORNE"]);
    expect(LEGIONARY_DATASHEETS.warrior.unique).toBe(false);
    for (const role of ALL_ROLES) {
      if (role !== "warrior") expect(LEGIONARY_DATASHEETS[role].unique).toBe(true);
    }
  });

  it("编成选项与 [LG] p.4、p.14 一致", () => {
    const champ = LEGIONARY_DATASHEETS.aspiring_champion.allowedLoadouts;
    expect(champ).toHaveLength(8);
    expect(champ).toContainEqual(["plasma_pistol", "power_weapon"]);
    expect(champ).toContainEqual(["tainted_bolt_pistol", "tainted_chainsword"]);

    expect(LEGIONARY_DATASHEETS.chosen.allowedLoadouts).toEqual([
      ["plasma_pistol", "daemon_blade"],
      ["tainted_bolt_pistol", "daemon_blade"],
    ]);
    expect(LEGIONARY_DATASHEETS.gunner.allowedLoadouts).toEqual([
      ["bolt_pistol", "flamer", "fists"],
      ["bolt_pistol", "meltagun", "fists"],
      ["bolt_pistol", "plasma_gun", "fists"],
    ]);
    expect(LEGIONARY_DATASHEETS.heavy_gunner.allowedLoadouts).toEqual([
      ["bolt_pistol", "heavy_bolter", "fists"],
      ["bolt_pistol", "missile_launcher", "fists"],
      ["bolt_pistol", "reaper_chaincannon", "fists"],
    ]);
    expect(LEGIONARY_DATASHEETS.icon_bearer.allowedLoadouts).toEqual([
      ["boltgun", "fists"],
      ["bolt_pistol", "chainsword"],
    ]);
    expect(LEGIONARY_DATASHEETS.warrior.allowedLoadouts).toEqual([
      ["boltgun", "fists"],
      ["bolt_pistol", "chainsword"],
    ]);
  });

  it("武器档案数值与数据卡一致（多档案武器按档案分列）", () => {
    expect(Object.keys(LEGIONARY_WEAPONS)).toHaveLength(28);
    expect(LEGIONARY_WEAPONS.plasma_pistol_standard).toMatchObject({
      kind: "ranged", atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 5, rangeIn: 8,
      rules: [{ type: "piercing", x: 1 }],
    });
    expect(LEGIONARY_WEAPONS.plasma_pistol_supercharge.rules).toEqual([
      { type: "hot" },
      { type: "lethal", x: 5 },
      { type: "piercing", x: 1 },
    ]);
    expect(LEGIONARY_WEAPONS.tainted_bolt_pistol).toMatchObject({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 5, rangeIn: 8 });
    expect(LEGIONARY_WEAPONS.power_fist).toMatchObject({ kind: "melee", atk: 5, hit: 4, dmgNormal: 5, dmgCrit: 7 });
    expect(LEGIONARY_WEAPONS.meltagun).toMatchObject({
      kind: "ranged", atk: 4, hit: 3, dmgNormal: 6, dmgCrit: 3, rangeIn: 6,
    });
    expect(LEGIONARY_WEAPONS.fireblast).toMatchObject({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4, rangeIn: null });
    expect(LEGIONARY_WEAPONS.fireblast.rules).toEqual([
      { type: "psychic" },
      { type: "blast", x: 2 },
      { type: "devastating", x: 1, distanceIn: 1 },
      { type: "saturate" },
    ]);
    expect(LEGIONARY_WEAPONS.life_siphon).toMatchObject({ atk: 5, hit: 3, dmgNormal: 3, dmgCrit: 3, rangeIn: null });
    expect(LEGIONARY_WEAPONS.fell_dagger.rules).toEqual([{ type: "psychic" }, { type: "rending" }]);
    expect(LEGIONARY_WEAPONS.flamer).toMatchObject({ atk: 4, hit: 2, dmgNormal: 3, dmgCrit: 3, rangeIn: 8 });
    expect(LEGIONARY_WEAPONS.flamer.rules).toEqual([{ type: "saturate" }, { type: "torrent", x: 2 }]);
    expect(LEGIONARY_WEAPONS.heavy_bolter_focused).toMatchObject({ atk: 5, hit: 3, dmgNormal: 4, dmgCrit: 5 });
    expect(LEGIONARY_WEAPONS.heavy_bolter_sweeping).toMatchObject({ atk: 4, hit: 3, dmgNormal: 4, dmgCrit: 5 });
    expect(LEGIONARY_WEAPONS.heavy_bolter_sweeping.rules).toEqual([
      { type: "heavy", only: ["reposition"] },
      { type: "piercing_crits", x: 1 },
      { type: "torrent", x: 1 },
    ]);
    expect(LEGIONARY_WEAPONS.missile_launcher_frag.rules).toEqual([
      { type: "blast", x: 2 },
      { type: "heavy", only: ["reposition"] },
    ]);
    expect(LEGIONARY_WEAPONS.missile_launcher_krak).toMatchObject({ atk: 4, dmgNormal: 5, dmgCrit: 7 });
    expect(LEGIONARY_WEAPONS.reaper_chaincannon_focused.rules).toEqual([
      { type: "ceaseless" },
      { type: "heavy", only: ["reposition"] },
      { type: "punishing" },
    ]);
    expect(LEGIONARY_WEAPONS.reaper_chaincannon_sweeping.rules).toEqual([
      { type: "ceaseless" },
      { type: "heavy", only: ["reposition"] },
      { type: "punishing" },
      { type: "torrent", x: 2 },
    ]);
    expect(LEGIONARY_WEAPONS.fists).toMatchObject({ atk: 4, hit: 3, dmgNormal: 3, dmgCrit: 4 });
    expect(LEGIONARY_WEAPONS.flensing_blades).toMatchObject({ atk: 5, hit: 3, dmgNormal: 3, dmgCrit: 5 });
  });
});

describe("军表校验与转换（[LG] p.4、p.14）", () => {
  it("合法军表：1 Leader + 5 名，每种非 WARRIOR 至多一次", () => {
    const roster = validAlpha();
    expect(validateRoster(roster)).toEqual([]);
    expect(() => assertValidRoster(roster)).not.toThrow();

    // 两名 WARRIOR 合法（非 WARRIOR 才限一次）
    const twoWarriors: Roster = {
      ...roster,
      operatives: [
        ...roster.operatives.slice(0, 4),
        op({ id: "w1", role: "warrior" }),
        op({ id: "w2", role: "warrior", loadout: ["bolt_pistol", "chainsword"] }),
      ],
    };
    expect(validateRoster(twoWarriors)).toEqual([]);
    expect(twoWarriors.operatives).toHaveLength(LEGIONARY_KILL_TEAM_SIZE);
  });

  it("canonicalLoadout：顺序无关，拒绝缺项/多项/重复/非法选项", () => {
    expect(canonicalLoadout("gunner", ["fists", "meltagun", "bolt_pistol"])).toEqual([
      "bolt_pistol",
      "meltagun",
      "fists",
    ]);
    expect(canonicalLoadout("gunner", ["bolt_pistol", "meltagun"])).toBeNull();
    expect(canonicalLoadout("gunner", ["bolt_pistol", "meltagun", "fists", "flamer"])).toBeNull();
    expect(canonicalLoadout("gunner", ["bolt_pistol", "meltagun", "meltagun"])).toBeNull();
    expect(canonicalLoadout("warrior", ["power_fist", "fists"])).toBeNull();
    expect(canonicalLoadout("aspiring_champion", ["plasma_pistol", "power_fist"])).toEqual([
      "plasma_pistol",
      "power_fist",
    ]);
  });

  it("拒绝不合法编成并给出可读错误", () => {
    const base = validAlpha();

    const noLeader: Roster = {
      ...base,
      operatives: [
        ...base.operatives.slice(1),
        op({ id: "w2", role: "warrior" }),
      ],
    };
    expect(validateRoster(noLeader).join("\n")).toMatch(/Leader/);

    const twoLeaders: Roster = {
      ...base,
      operatives: [
        ...base.operatives.slice(0, 5),
        op({ id: "c2", role: "chosen" }),
      ],
    };
    expect(validateRoster(twoLeaders).join("\n")).toMatch(/Leader/);

    const dupUnique: Roster = {
      ...base,
      operatives: [
        ...base.operatives.slice(0, 5),
        op({ id: "a-butcher-2", role: "butcher" }),
      ],
    };
    expect(validateRoster(dupUnique).join("\n")).toMatch(/BUTCHER|Butcher/);

    const dupId: Roster = {
      ...base,
      operatives: base.operatives.map((o, i) => (i === 5 ? { ...o, id: "a-lead" } : o)),
    };
    expect(validateRoster(dupId).join("\n")).toMatch(/id 重复/);

    const wrongCount: Roster = { ...base, operatives: base.operatives.slice(0, 5) };
    expect(validateRoster(wrongCount).join("\n")).toMatch(/恰好 6/);

    const badLoadout: Roster = {
      ...base,
      operatives: base.operatives.map((o, i) =>
        i === 4 ? { ...o, loadout: ["bolt_pistol", "flamer", "fists", "meltagun"] } : o,
      ),
    };
    expect(validateRoster(badLoadout).join("\n")).toMatch(/装备组合/);

    const badMark: Roster = {
      ...base,
      operatives: base.operatives.map((o, i) =>
        i === 2 ? { ...o, mark: "KHORNE" } : o,
      ),
    };
    expect(validateRoster(badMark).join("\n")).toMatch(/BALEFIRE|KHORNE/);

    const unknownMark = {
      ...base,
      operatives: base.operatives.map((o, i) =>
        i === 1 ? { ...o, mark: "MALAL" as RosterOperative["mark"] } : o,
      ),
    } as Roster;
    expect(validateRoster(unknownMark).join("\n")).toMatch(/Mark of Chaos/);

    const unknownRole = {
      ...base,
      operatives: base.operatives.map((o, i) =>
        i === 1 ? { ...o, role: "terminator" as LegionaryRole } : o,
      ),
    } as Roster;
    expect(validateRoster(unknownRole).join("\n")).toMatch(/未知/);

    expect(validateRoster({ ...base, team: "other" as Roster["team"] }).join("\n")).toMatch(/不支持/);
    expect(validateRoster({ ...base, points: -1 }).join("\n")).toMatch(/点数/);
    expect(validateRoster({ ...base, points: Number.NaN }).join("\n")).toMatch(/点数/);
    expect(validateRoster({ ...base, operatives: null } as unknown as Roster).join("\n")).toMatch(/operatives/);

    expect(() => assertValidRoster(wrongCount)).toThrow(RosterValidationError);
  });

  it("rosterToOperatives：数据卡属性/武器/关键词（含 Mark）正确带入引擎", () => {
    const roster = validAlpha();
    const ops = rosterToOperatives(roster, "alpha");
    expect(ops).toHaveLength(6);
    expect(ops.map((o) => o.id)).toEqual(["a-lead", "a-anointed", "a-balefire", "a-butcher", "a-gunner", "a-warrior"]);

    const lead = ops[0]!;
    expect(lead.team).toBe("alpha");
    expect(lead.deployed).toBe(false);
    expect(lead.position).toEqual({ x: -100, y: -100 });
    // Stage 48（§53）：官方基座 32mm（[LG] p.1–3 数据卡右下角）→ 半径 16/25.4"
    expect(lead.baseRadius).toBeCloseTo(32 / 25.4 / 2, 9);
    expect(lead.aplBase).toBe(3);
    expect(lead.moveIn).toBe(6);
    expect(lead.save).toBe(3);
    expect(lead.woundsMax).toBe(15);
    expect(lead.woundsCurrent).toBe(15);
    expect(lead.weapons.map((w) => w.name)).toEqual([
      "Plasma pistol (standard)",
      "Plasma pistol (supercharge)",
      "Power fist",
    ]);
    expect(lead.keywords).toEqual(
      expect.arrayContaining(["LEGIONARY", "CHAOS", "HERETIC ASTARTES", "LEADER", "ASPIRING CHAMPION", "KHORNE"]),
    );
    expect(lead.repeatExceptions.size).toBe(0); // Astartes 尚未接入（§13）
    expect(lead.counteractAnyOrder).toBe(false);
    expect(lead.order).toBeNull();
    expect(lead.activationState).toBe("ready");
    expect(lead.activationStarted).toBe(false);
    expect(lead.aplSpent).toBe(0);
    expect(lead.actionsUsed.size).toBe(0);
    expect(lead.statuses.size).toBe(0);
    expect(lead.onGuard).toBe(false);

    const gunner = ops[4]!;
    expect(gunner.woundsMax).toBe(14);
    expect(gunner.weapons).toHaveLength(3); // bolt pistol + meltagun + fists
    expect(gunner.weapons.map((w) => w.id)).toEqual(["bolt_pistol", "meltagun", "fists"]);
    expect(gunner.keywords).toContain("UNDIVIDED");

    const balefire = ops[2]!;
    expect(balefire.weapons.map((w) => w.id)).toEqual(["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"]);
    expect(balefire.keywords).toEqual(expect.arrayContaining(["PSYKER", "BALEFIRE ACOLYTE", "TZEENTCH"]));
  });

  it("多档案武器全档案带入；装备顺序规范化；武器是独立副本", () => {
    const weapons = loadoutWeapons("gunner", ["fists", "plasma_gun", "bolt_pistol"]);
    expect(weapons.map((w) => w.id)).toEqual([
      "bolt_pistol",
      "plasma_gun_standard",
      "plasma_gun_supercharge",
      "fists",
    ]);
    expect(() => loadoutWeapons("gunner", ["bolt_pistol", "flamer"])).toThrow(RosterValidationError);

    const ops = rosterToOperatives(validAlpha(), "alpha", { baseRadiusIn: 0.75 });
    expect(ops.every((o) => o.baseRadius === 0.75)).toBe(true);
    ops[0]!.weapons[0]!.rules.push({ type: "stun" });
    expect(LEGIONARY_WEAPONS.plasma_pistol_standard!.rules).toEqual([{ type: "piercing", x: 1 }]);
  });

  it("转换入口先校验军表/基座半径", () => {
    const bad: Roster = { ...validAlpha(), operatives: [] };
    expect(() => rosterToOperatives(bad, "alpha")).toThrow(RosterValidationError);
    expect(() => rosterToOperatives(validAlpha(), "alpha", { baseRadiusIn: 0 })).toThrow(RangeError);
    expect(() => rosterToOperatives(validAlpha(), "alpha", { baseRadiusIn: -1 })).toThrow(RangeError);
    expect(() => rosterToOperatives(validAlpha(), "alpha", { baseRadiusIn: Number.NaN })).toThrow(RangeError);
    expect(() =>
      rosterOperativeToEngine(
        { id: "x", role: "terminator" as LegionaryRole, loadout: [], mark: "KHORNE" },
        "alpha",
      ),
    ).toThrow(RosterValidationError);
  });
});
