import { describe, expect, it } from "vitest";

import {
  ACTION_DEFINITIONS,
  APPROVED_OPS_2026_SOURCE_URL,
  CRIT_OPS,
  KILL_OP,
  KILL_THRESHOLDS,
  OPERATIONS,
  RULES,
  TAC_OPS,
  getActionDef,
  getApprovedOp,
  killThresholdsFor,
} from "../src/data/approvedOps2026";

const SOURCE_URL =
  "https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026";

const CRIT_IDS = [
  "OP-CRIT-2026-01",
  "OP-CRIT-2026-02",
  "OP-CRIT-2026-03",
  "OP-CRIT-2026-04",
  "OP-CRIT-2026-05",
  "OP-CRIT-2026-06",
  "OP-CRIT-2026-07",
  "OP-CRIT-2026-08",
  "OP-CRIT-2026-09",
];

const TAC_IDS = [
  "OP-TAC-2026-INFILTRATION-01",
  "OP-TAC-2026-INFILTRATION-02",
  "OP-TAC-2026-INFILTRATION-03",
  "OP-TAC-2026-RECON-01",
  "OP-TAC-2026-RECON-02",
  "OP-TAC-2026-RECON-03",
  "OP-TAC-2026-SECURITY-01",
  "OP-TAC-2026-SECURITY-02",
  "OP-TAC-2026-SECURITY-03",
  "OP-TAC-2026-SEEKANDDESTROY-01",
  "OP-TAC-2026-SEEKANDDESTROY-02",
  "OP-TAC-2026-SEEKANDDESTROY-03",
];

// Lead correction: exactly five Tac Ops are wired: Security (3) plus two Seek & Destroy ops.
// Blood Rites remains data-only while the Ceremony/Ritual wording issue is unresolved.
const IMPLEMENTED_TAC_IDS = [
  "OP-TAC-2026-SECURITY-01",
  "OP-TAC-2026-SECURITY-02",
  "OP-TAC-2026-SECURITY-03",
  "OP-TAC-2026-SEEKANDDESTROY-01",
  "OP-TAC-2026-SEEKANDDESTROY-03",
];

const ACTION_IDS = [
  "ACTION-CRIT-2026-SECURE",
  "ACTION-CRIT-2026-LOOT",
  "ACTION-CRIT-2026-INITIATE-TRANSMISSION",
  "ACTION-CRIT-2026-CONVERT-DATA-SPIRIT",
  "ACTION-CRIT-2026-DESECRATE",
  "ACTION-CRIT-2026-EXTRACT-KEY",
  "ACTION-CRIT-2026-DIRECT-SIGNAL",
  "ACTION-CRIT-2026-INPUT-CODE",
  "ACTION-TAC-2026-SABOTAGE",
  "ACTION-TAC-2026-PLACE-DEVICE",
  "ACTION-TAC-2026-INTERCEPT-ENEMY-PLANS",
  "ACTION-TAC-2026-FLARE",
  "ACTION-TAC-2026-SCAN-ENEMIES",
  "ACTION-TAC-2026-BLOOD-RITUAL",
  "ACTION-TAC-2026-CLAIM-TROPHY",
];

// Eight Crit actions plus Claim Trophy. No Security, other Seek & Destroy, Infiltration or Recon action is wired.
const IMPLEMENTED_ACTION_IDS = [
  ...ACTION_IDS.filter((id) => id.startsWith("ACTION-CRIT-")),
  "ACTION-TAC-2026-CLAIM-TROPHY",
];

// Exact rows from the approved plan: [grade 1, grade 2, grade 3, grade 4, grade 5] thresholds.
const EXPECTED_KILL_THRESHOLDS: Record<number, readonly [number, number, number, number, number]> = {
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 5, 6],
  7: [1, 3, 4, 6, 7],
  8: [2, 3, 5, 6, 8],
  9: [2, 4, 5, 7, 9],
  10: [2, 4, 6, 8, 10],
  11: [2, 4, 7, 9, 11],
  12: [2, 5, 7, 10, 12],
  13: [3, 5, 8, 10, 13],
  14: [3, 6, 8, 11, 14],
};

describe("Approved Ops 2026 secondary-source catalogue", () => {
  it("exposes secondary-source metadata without official certification", () => {
    expect(RULES).toEqual({
      version: "approved-ops-2026-secondary-v1",
      sourceStatus: "secondary-unverified",
      official: false,
    });
    expect(APPROVED_OPS_2026_SOURCE_URL).toBe(SOURCE_URL);
  });

  it("has 9 Crit Ops, 12 Tac Ops, 22 operations and 15 action definitions", () => {
    expect(CRIT_OPS).toHaveLength(9);
    expect(TAC_OPS).toHaveLength(12);
    expect(OPERATIONS).toHaveLength(22);
    expect(ACTION_DEFINITIONS).toHaveLength(15);
    expect(OPERATIONS.filter((op) => op.category === "crit")).toHaveLength(9);
    expect(OPERATIONS.filter((op) => op.category === "kill")).toHaveLength(1);
    expect(OPERATIONS.filter((op) => op.category === "tac")).toHaveLength(12);
  });

  it("has unique ids across all ops and actions", () => {
    const ids = [...OPERATIONS.map((op) => op.id), ...ACTION_DEFINITIONS.map((action) => action.id)];
    expect(ids).toHaveLength(37);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CRIT_OPS.map((op) => op.id)).toEqual(CRIT_IDS);
    expect(TAC_OPS.map((op) => op.id)).toEqual(TAC_IDS);
  });

  it("keeps Crit Ops in 01–09 order with their source titles", () => {
    expect(CRIT_OPS.map((op) => [op.id, op.title, op.category])).toEqual([
      ["OP-CRIT-2026-01", "Secure", "crit"],
      ["OP-CRIT-2026-02", "Loot", "crit"],
      ["OP-CRIT-2026-03", "Transmission", "crit"],
      ["OP-CRIT-2026-04", "Align Data-Spirits", "crit"],
      ["OP-CRIT-2026-05", "Sacred Ground", "crit"],
      ["OP-CRIT-2026-06", "Key Extraction", "crit"],
      ["OP-CRIT-2026-07", "Signal Pulse", "crit"],
      ["OP-CRIT-2026-08", "Unlock Archeotech", "crit"],
      ["OP-CRIT-2026-09", "Sequence Code", "crit"],
    ]);
    for (const op of CRIT_OPS) expect(op.archetype).toBeUndefined();
  });

  it("keeps Tac Ops in exact source order with their archetypes and titles", () => {
    expect(TAC_OPS.map((op) => [op.id, op.title, op.archetype, op.category])).toEqual([
      ["OP-TAC-2026-INFILTRATION-01", "Sabotage", "Infiltration", "tac"],
      ["OP-TAC-2026-INFILTRATION-02", "Place Devices", "Infiltration", "tac"],
      ["OP-TAC-2026-INFILTRATION-03", "Intercept Enemy Plans", "Infiltration", "tac"],
      ["OP-TAC-2026-RECON-01", "Scout Ahead", "Recon", "tac"],
      ["OP-TAC-2026-RECON-02", "Flare Signal", "Recon", "tac"],
      ["OP-TAC-2026-RECON-03", "Scan Enemy Position", "Recon", "tac"],
      ["OP-TAC-2026-SECURITY-01", "Seekers", "Security", "tac"],
      ["OP-TAC-2026-SECURITY-02", "Secure Perimeter", "Security", "tac"],
      ["OP-TAC-2026-SECURITY-03", "Ritual", "Security", "tac"],
      ["OP-TAC-2026-SEEKANDDESTROY-01", "Targeted for Elimination", "Seek & Destroy", "tac"],
      ["OP-TAC-2026-SEEKANDDESTROY-02", "Blood Rites", "Seek & Destroy", "tac"],
      ["OP-TAC-2026-SEEKANDDESTROY-03", "Trophies", "Seek & Destroy", "tac"],
    ]);
  });

  it("defines the universal Kill Op between Crit and Tac Ops with no mission action", () => {
    expect(KILL_OP.id).toBe("OP-KILL-2026-01");
    expect(KILL_OP.title).toBe("Kill Op");
    expect(KILL_OP.category).toBe("kill");
    expect(KILL_OP.archetype).toBeUndefined();
    expect(KILL_OP.implemented).toBe(true);
    expect(KILL_OP.actionIds).toEqual([]);
    expect(KILL_OP.summary.length).toBeGreaterThan(0);
    expect(OPERATIONS.map((op) => op.id)).toEqual([...CRIT_IDS, "OP-KILL-2026-01", ...TAC_IDS]);
    expect(OPERATIONS.slice(0, 9)).toEqual(CRIT_OPS);
    expect(OPERATIONS[9]).toBe(KILL_OP);
    expect(OPERATIONS.slice(10)).toEqual(TAC_OPS);
  });

  it("labels every op and action as secondary-unverified and not official", () => {
    for (const op of OPERATIONS) {
      expect(op.sourceUrl, op.id).toBe(SOURCE_URL);
      expect(op.sourceStatus, op.id).toBe("secondary-unverified");
      expect(op.official, op.id).toBe(false);
      expect(op.summary.trim().length, op.id).toBeGreaterThan(0);
    }
    for (const action of ACTION_DEFINITIONS) {
      expect(action.sourceUrl, action.id).toBe(APPROVED_OPS_2026_SOURCE_URL);
      expect(action.sourceStatus, action.id).toBe("secondary-unverified");
      expect(action.official, action.id).toBe(false);
      expect(action.title.trim().length, action.id).toBeGreaterThan(0);
      expect(action.summary.trim().length, action.id).toBeGreaterThan(0);
      expect(action.criteria.trim().length, action.id).toBeGreaterThan(0);
    }
  });

  it("marks all Crit Ops implemented and exactly five Tac Ops implemented", () => {
    for (const op of CRIT_OPS) expect(op.implemented, op.id).toBe(true);
    expect(TAC_OPS.filter((op) => op.implemented).map((op) => op.id)).toEqual(IMPLEMENTED_TAC_IDS);
    expect(IMPLEMENTED_TAC_IDS).toHaveLength(5);
    for (const op of TAC_OPS) {
      expect(op.implemented, op.id).toBe(IMPLEMENTED_TAC_IDS.includes(op.id));
    }
    expect(OPERATIONS.filter((op) => op.implemented)).toHaveLength(15);
    expect(OPERATIONS.filter((op) => !op.implemented).map((op) => op.id)).toEqual(
      TAC_IDS.filter((id) => !IMPLEMENTED_TAC_IDS.includes(id)),
    );
  });

  it("leaves Blood Rites data-only because the Ceremony/Ritual wording is unresolved", () => {
    const bloodRites = getApprovedOp("OP-TAC-2026-SEEKANDDESTROY-02");
    expect(bloodRites).not.toBeNull();
    if (!bloodRites) throw new Error("Blood Rites must exist");
    expect(bloodRites.title).toBe("Blood Rites");
    expect(bloodRites.implemented).toBe(false);
    expect(bloodRites.actionIds).toEqual(["ACTION-TAC-2026-BLOOD-RITUAL"]);
    expect(bloodRites.summary).toContain("Ceremony");
    expect(bloodRites.summary).toContain("Ritual");
    expect(bloodRites.summary).toMatch(/unresolved/i);
    const bloodRitual = getActionDef("ACTION-TAC-2026-BLOOD-RITUAL");
    expect(bloodRitual).not.toBeNull();
    expect(bloodRitual?.implemented).toBe(false);
  });

  it("lists all 15 source actions in source order and marks only the engine-supported nine", () => {
    expect(ACTION_DEFINITIONS.map((action) => action.id)).toEqual(ACTION_IDS);
    expect(ACTION_DEFINITIONS.map((action) => action.title)).toEqual([
      "Secure",
      "Loot",
      "Initiate Transmission",
      "Convert Data-Spirit",
      "Desecrate",
      "Extract Key",
      "Direct Signal",
      "Input Code",
      "Sabotage",
      "Place Device",
      "Intercept Enemy Plans",
      "Flare",
      "Scan Enemies",
      "Blood Ritual",
      "Claim Trophy",
    ]);
    expect(ACTION_DEFINITIONS.filter((action) => action.implemented).map((action) => action.id)).toEqual(
      IMPLEMENTED_ACTION_IDS,
    );
    expect(IMPLEMENTED_ACTION_IDS).toHaveLength(9);
    for (const action of ACTION_DEFINITIONS) {
      expect(action.implemented, action.id).toBe(IMPLEMENTED_ACTION_IDS.includes(action.id));
    }
  });

  it("links every actionId to a definition, aligns implemented flags and has no orphan actions", () => {
    const referenceCounts = new Map<string, number>();
    for (const op of OPERATIONS) {
      expect(new Set(op.actionIds).size, op.id).toBe(op.actionIds.length);
      for (const actionId of op.actionIds) {
        const action = getActionDef(actionId);
        expect(action, `${op.id} -> ${actionId}`).not.toBeNull();
        if (!action) continue;
        expect(action.implemented, `${op.id} -> ${actionId}`).toBe(op.implemented);
        referenceCounts.set(actionId, (referenceCounts.get(actionId) ?? 0) + 1);
      }
    }
    for (const action of ACTION_DEFINITIONS) {
      expect(referenceCounts.get(action.id), action.id).toBe(1);
    }
    expect(
      OPERATIONS.flatMap((op) => op.actionIds)
        .slice()
        .sort(),
    ).toEqual(ACTION_IDS.slice().sort());
  });

  it("returns exact op and action objects by id and null for unknown or prototype names", () => {
    for (const op of OPERATIONS) expect(getApprovedOp(op.id)).toBe(op);
    for (const action of ACTION_DEFINITIONS) expect(getActionDef(action.id)).toBe(action);
    for (const id of ["", "missing", "OP-TAC-2026-UNKNOWN", "toString", "constructor", "__proto__"]) {
      expect(getApprovedOp(id), id).toBeNull();
    }
    for (const id of ["", "missing", "ACTION-TAC-2026-UNKNOWN", "toString", "constructor", "__proto__"]) {
      expect(getActionDef(id), id).toBeNull();
    }
  });

  it("has exactly the approved plan threshold rows for starting enemy counts 5 through 14", () => {
    expect(KILL_THRESHOLDS).toEqual(EXPECTED_KILL_THRESHOLDS);
    expect(Object.keys(KILL_THRESHOLDS)).toEqual(["5", "6", "7", "8", "9", "10", "11", "12", "13", "14"]);
    for (let count = 5; count <= 14; count++) {
      const row = KILL_THRESHOLDS[count as keyof typeof KILL_THRESHOLDS];
      expect(row).toHaveLength(5);
      expect(row).toEqual(EXPECTED_KILL_THRESHOLDS[count]);
      for (let grade = 1; grade < row.length; grade++) {
        expect(row[grade], `${count}: grade ${grade + 1} threshold`).toBeGreaterThan(row[grade - 1] as number);
      }
    }
  });

  it("returns the threshold row for integer starting counts 5–14 and null outside the table", () => {
    for (let count = 5; count <= 14; count++) {
      const row = killThresholdsFor(count);
      expect(row, String(count)).toBe(KILL_THRESHOLDS[count as keyof typeof KILL_THRESHOLDS]);
      expect(row).toEqual(EXPECTED_KILL_THRESHOLDS[count]);
    }
    for (const count of [
      Number.NEGATIVE_INFINITY,
      -100,
      -1,
      0,
      1,
      2,
      3,
      4,
      15,
      16,
      100,
      Number.POSITIVE_INFINITY,
      4.999,
      5.5,
      13.5,
      14.001,
      Number.NaN,
    ]) {
      expect(killThresholdsFor(count), String(count)).toBeNull();
    }
  });
});
