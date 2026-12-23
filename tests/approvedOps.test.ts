import { describe, expect, it } from "vitest";
import { createApprovedOpsGame, syntheticApprovedOpsRoster } from "../src/data/approvedOpsGame";
import { approvedOpsAction, aoOwnObjectiveId, AO_CENTRE_OBJECTIVE_ID } from "../src/engine/approvedOps";
import { commit, legalActions } from "../src/engine/engine";
import { enumerateCandidates } from "../src/ai/candidates";
import { KT3_PARAMS } from "../src/engine/params";
import type { Action, GameState } from "../src/engine/types";

const ctx = { params: KT3_PARAMS };
function fresh(seed = "ao-smoke"): GameState { return createApprovedOpsGame({ seed, alpha: syntheticApprovedOpsRoster("alpha"), beta: syntheticApprovedOpsRoster("beta"), critOpId: "OP-CRIT-2026-01", alphaTacOpId: "OP-TAC-2026-SECURITY-01", betaTacOpId: "OP-TAC-2026-SECURITY-02" }); }
function legal(state: GameState): Action[] { return legalActions(enumerateCandidates(state, KT3_PARAMS), state, ctx); }
function commitOk(state: GameState, action: Action): GameState { const r = commit(state, action, ctx); if (!r.ok) throw new Error("commit failed: " + r.reason + " " + r.detail); return r.state; }
let actionSeq = 0;
function ao(state: GameState, spec: Record<string, unknown>): GameState { const a = approvedOpsAction({ id: "test:" + spec.op + ":" + actionSeq++, kind: "approved_ops", ...spec } as never, KT3_PARAMS); return commitOk(state, a); }
function reachFirefight(seed = "ao-smoke"): GameState {
  let s = fresh(seed);
  let n = 0;
  // Pick Tac Ops, setup roll, initiative choice and edge, then deploy every operative using legal candidates.
  for (let guard = 0; guard < 200 && s.approvedOps!.flow !== "firefight"; guard++) {
    const list = legal(s); if (!list.length) throw new Error("no legal candidate at flow " + s.approvedOps!.flow + " phase " + s.phase);
    let pick: Action | undefined;
    if (s.approvedOps!.flow === "setup_tac") pick = list.find((a) => a.spec?.kind === "approved_ops" && a.spec.actorId === "alpha") ?? list[0];
    else if (s.approvedOps!.flow === "initiative_decide") pick = list.find((a) => a.spec?.kind === "approved_ops" && a.spec.chosenTeam === "alpha") ?? list[0];
    else if (s.approvedOps!.flow === "primary") pick = list.find((a) => a.spec?.kind === "approved_ops" && a.spec.actorId === "alpha") ?? list[0];
    else pick = list[n++ % list.length];
    s = commitOk(s, pick!);
  }
  return s;
}

describe("AO synthetic opening smoke", () => {
  it("creates and reaches firefight of TP1", () => {
    expect(fresh().approvedOps?.flow).toBe("setup_tac");
    const s = reachFirefight();
    expect(s.approvedOps?.flow).toBe("firefight");
    expect(s.tp).toBe(1);
    expect(s.phase).toBe("turning_point");
    expect(s.operatives.filter((o) => o.deployed)).toHaveLength(12);
    expect(s.objectives.map((o) => o.id)).toEqual([aoOwnObjectiveId("alpha"), AO_CENTRE_OBJECTIVE_ID, aoOwnObjectiveId("beta")]);
  });
});
