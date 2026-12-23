import { describe, expect, it } from "vitest";
import { enumerateCandidates } from "../src/ai/candidates";
import { legalActions } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { exportSnapshot, SnapshotError } from "../src/engine/snapshot";
import { buildReport } from "../src/engine/report";
import { applyAction, createApprovedOpsUiGame, createUiGame, exportSessionSnapshot, reportForSession, restoreSessionSnapshot, type UiGameSession } from "../src/ui/engineBridge";

/** 推进同一个 UI 会话（保留真实回放），用于验证 AO 快照、重放战报和旧模式隔离。 */
function advance(session: UiGameSession, limit: number): UiGameSession {
  let current = session;
  for (let i = 0; i < limit; i += 1) {
    const legal = legalActions(enumerateCandidates(current.state, KT3_PARAMS), current.state, { params: KT3_PARAMS });
    if (!legal.length) break;
    const result = applyAction(current.state, current.replay, legal[0]!, KT3_PARAMS);
    if (!result.ok) throw new Error("AO snapshot fixture action rejected: " + result.reason + " " + result.detail);
    current = { ...current, state: result.state, replay: result.replay };
  }
  return current;
}

describe("Approved Ops snapshot, replay and report integration", () => {
  it("round-trips a seeded AO snapshot and rebuilds replay-backed report data", () => {
    const original = advance(createApprovedOpsUiGame({ seed: "ao-snapshot-seed-8", critOpId: "OP-CRIT-2026-04", alphaTacOpId: "OP-TAC-2026-SECURITY-03", betaTacOpId: "OP-TAC-2026-SEEKANDDESTROY-01" }), 38);
    expect(original.state.mode).toBe("approved_ops");
    expect(original.state.tp).toBe(1);
    expect(original.replay.steps.length).toBe(38);
    const raw = exportSessionSnapshot(original);
    const restored = restoreSessionSnapshot(raw);
    expect(restored.initial).toBeDefined();
    expect(restored.state).toEqual(original.state);
    expect(restored.replay).toEqual(original.replay);
    expect(exportSessionSnapshot(restored)).toBe(raw);
    const report = reportForSession(restored);
    expect(report.replayed).toBe(true);
    expect(report.error).toBeNull();
    expect(report.report.approvedOps).toEqual(original.state.approvedOps);
    expect(report.report.approvedOps?.critOpId).toBe("OP-CRIT-2026-04");
  });
  it("keeps the legacy report shape untouched and still round-trips legacy snapshots", () => {
    const legacy = createUiGame({ seed: "ao-snapshot-legacy-isolation" });
    const report = buildReport(legacy.state);
    expect(report).not.toHaveProperty("approvedOps");
    expect(reportForSession(legacy).replayed).toBe(true);
    const raw = exportSessionSnapshot(legacy);
    const restored = restoreSessionSnapshot(raw);
    expect(restored.initial).toBeDefined();
    expect(restored.state).toEqual(legacy.state);
    expect(exportSessionSnapshot(restored)).toBe(raw);
  });
  it("rejects an invalid AO score before writing a snapshot", () => {
    const session = advance(createApprovedOpsUiGame({ seed: "ao-snapshot-invalid" }), 33);
    const bad = structuredClone(session.state);
    bad.approvedOps!.teams.alpha.scores.crit = 6;
    bad.vp.alpha += 6;
    expect(() => exportSnapshot(bad, session.replay, KT3_PARAMS)).toThrow(SnapshotError);
  });
});
