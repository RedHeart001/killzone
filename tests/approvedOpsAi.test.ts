import { describe, expect, it } from "vitest";
import { createApprovedOpsGame, syntheticApprovedOpsRoster } from "../src/data/approvedOpsGame";
import { chooseAiAction } from "../src/ai/driver";
import { commit } from "../src/engine/engine";
import { KT3_PARAMS } from "../src/engine/params";
import { stateHash } from "../src/engine/canonical";

/** P4 acceptance: the existing utility AI can finish an AO game through legal candidates only. */
function play(seed: string): { steps: string[]; hash: string; phase: string; vp: number } {
  let state = createApprovedOpsGame({
    seed, alpha: syntheticApprovedOpsRoster("alpha"), beta: syntheticApprovedOpsRoster("beta"),
    critOpId: "OP-CRIT-2026-01", alphaTacOpId: "OP-TAC-2026-SECURITY-01", betaTacOpId: "OP-TAC-2026-SECURITY-02",
  });
  const steps: string[] = [];
  for (let i = 0; i < 3000 && state.phase !== "game_end"; i += 1) {
    const pick = chooseAiAction(state, KT3_PARAMS);
    steps.push(pick.action.kind + ":" + pick.action.id);
    const result = commit(state, pick.action, { params: KT3_PARAMS });
    if (!result.ok) throw new Error(`AI commit rejected at ${i}, flow=${state.approvedOps?.flow}, kind=${pick.action.kind}: ${result.reason} ${result.detail}`);
    state = result.state;
  }
  return { steps, hash: stateHash(state), phase: state.phase, vp: state.vp.alpha + state.vp.beta };
}

describe("Approved Ops 2026 simple legal AI flow", () => {
  it("finishes four TPs with default utility AI, collects VP, and repeats deterministically", () => {
    const a = play("ao-lead-ai-probe");
    const b = play("ao-lead-ai-probe");
    expect(a.phase).toBe("game_end");
    expect(a.vp).toBeGreaterThan(0);
    expect(a.steps).toHaveLength(274);
    expect(a.hash).toBe("9d698ad8c0ecd34769b229c4ac0f248cba2ecb8358c7ef7a7e38d4fd3e717df2");
    expect(a.hash).toBe(b.hash);
    expect(b.steps).toEqual(a.steps);
  });
});