import { approvedOpsAction, approvedOpsAvailableGambit, approvedOpsCanExecute, approvedOpsSequenceChoice, aoLegalRitualPositions, aoOwnObjectiveId, AO_CENTRE_OBJECTIVE_ID, AO_TAC_RITUAL, AO_TAC_TARGETED, AO_TAC_SEEKERS, AO_CRIT_UNLOCK } from "../engine/approvedOps";
import { BOARD_EDGES, type BoardEdge } from "../engine/dropZone";
import type { RuleParams } from "../engine/params";
import type { Action, GameState, TeamId } from "../engine/types";
import type { ApprovedOpsActionSpec } from "../engine/approvedOps";

/** All flow and mission candidates of the synthetic Approved Ops kernel. Gate remains authoritative. */
export function approvedOpsCandidates(state: GameState, params: RuleParams): Action[] {
  const ao = state.approvedOps; const out: Action[] = []; let n = 0;
  if (!ao || state.mode !== "approved_ops") return out;
  const emit = (spec: Omit<ApprovedOpsActionSpec, "id" | "kind">) => {
    const full: ApprovedOpsActionSpec = { id: "ao-candidate:" + (n++), kind: "approved_ops", ...spec };
    if (approvedOpsCanExecute(state, full, params) === null) out.push(approvedOpsAction(full, params));
  };
  const teams = state.teams; const others = (team: TeamId) => teams.find((t) => t !== team)!;
  const combos = (arr: string[], choose: number): string[][] => {
    const all: string[][] = []; const walk = (start: number, cur: string[]) => {
      if (cur.length === choose) { all.push([...cur]); return; }
      for (let i = start; i <= arr.length - (choose - cur.length); i++) { cur.push(arr[i]!); walk(i + 1, cur); cur.pop(); }
    }; walk(0, []); return all;
  };
  if (ao.flow === "setup_tac") {
    for (const team of teams) if (ao.teams[team]!.tacOpId === null) for (const tacOpId of ao.allowedTacOpIds[team] ?? []) emit({ actorId: team, op: "setup_choose_tac", tacOpId });
    return out;
  }
  if (ao.flow === "setup_roll") { emit({ actorId: teams[0]!, op: "setup_roll" }); return out; }
  if (ao.flow === "setup_decide") { const actorId = state.initiativeDecider; if (actorId) for (const chosenTeam of teams) emit({ actorId, op: "setup_decide", chosenTeam }); return out; }
  if (ao.flow === "setup_drop_zone") { const actorId = state.initiative; if (actorId) for (const edge of BOARD_EDGES as BoardEdge[]) emit({ actorId, op: "setup_drop_zone", edge }); return out; }
  if (ao.flow === "deploy") return out;
  if (ao.flow === "initiative_roll") { emit({ actorId: teams[0]!, op: "tp_roll" }); return out; }
  if (ao.flow === "initiative_cards") {
    const actorId = state.activeTeam; if (!actorId) return out;
    for (const card of ao.initiative.hands[actorId] ?? []) {
      if (card.kind === "reroll") emit({ actorId, op: "tp_initiative_card", card: "reroll" });
      else if (card.magnitude) { emit({ actorId, op: "tp_initiative_card", card: "modify", delta: card.magnitude }); emit({ actorId, op: "tp_initiative_card", card: "modify", delta: -card.magnitude }); }
    }
    emit({ actorId, op: "tp_initiative_pass" }); return out;
  }
  if (ao.flow === "initiative_decide") { const actorId = state.initiativeDecider; if (actorId) for (const chosenTeam of teams) emit({ actorId, op: "tp_decide", chosenTeam }); return out; }
  if (ao.flow === "primary") { for (const team of teams) if (ao.teams[team]!.primary === null) for (const category of ["crit", "kill", "tac"] as const) emit({ actorId: team, op: "primary_choose", category }); return out; }
  if (ao.flow === "sequence") {
    const need = approvedOpsSequenceChoice(state); if (!need) return out;
    for (let code = 1; code <= 6; code++) emit({ actorId: need.actor, op: "sequence_choose", objectiveId: need.objectiveId, code }); return out;
  }
  if (ao.flow === "gambit") {
    const actorId = state.activeTeam; if (!actorId) return out;
    const available = approvedOpsAvailableGambit(state, actorId);
    if (available) {
      if (available === AO_TAC_SEEKERS || available === AO_TAC_TARGETED) {
        const side = available === AO_TAC_SEEKERS ? actorId : others(actorId);
        const alive = state.operatives.filter((o) => o.team === side && o.deployed && o.woundsCurrent > 0).map((o) => o.id);
        if (alive.length > 2) for (const operativeIds of combos(alive, 3)) emit({ actorId, op: "gambit_use", operativeIds });
        else if (alive.length > 0) emit({ actorId, op: "gambit_use", operativeIds: [] });
      } else if (available === AO_TAC_RITUAL) for (const point of aoLegalRitualPositions(state, actorId, params)) emit({ actorId, op: "gambit_use", point });
      else emit({ actorId, op: "gambit_use" });
    }
    emit({ actorId, op: "gambit_pass" }); return out;
  }
  if (ao.flow === "gambit_respond") {
    const p = ao.pendingGambit; if (!p) return out;
    for (const operativeIds of combos(p.options, Math.min(2, p.options.length))) emit({ actorId: p.responder, op: "gambit_resolve", operativeIds }); return out;
  }
  if (ao.flow === "firefight") {
    const opId = state.activeOperativeId; if (!opId) return out;
    const op = state.operatives.find((o) => o.id === opId); if (!op) return out;
    const crit = ao.critOpId;
    const objectives = state.objectives.map((o) => o.id);
    const baseActions: Array<["secure"|"loot"|"transmit"|"convert"|"desecrate"|"extract_key"|"direct_signal", string]> = [
      ["secure", "OP-CRIT-2026-01"], ["loot", "OP-CRIT-2026-02"], ["transmit", "OP-CRIT-2026-03"], ["convert", "OP-CRIT-2026-04"],
      ["desecrate", "OP-CRIT-2026-05"], ["extract_key", "OP-CRIT-2026-06"], ["direct_signal", "OP-CRIT-2026-07"],
    ];
    for (const [opName, critId] of baseActions) if (crit === critId) for (const objectiveId of objectives) emit({ actorId: opId, op: opName, objectiveId });
    if (crit === AO_CRIT_UNLOCK) for (const objectiveId of objectives) for (const destinationId of [AO_CENTRE_OBJECTIVE_ID, aoOwnObjectiveId(others(op.team))]) emit({ actorId: opId, op: "input_code", objectiveId, destinationId });
    const st = ao.teams[op.team]!;
    if (st.tacOpId === "OP-TAC-2026-SEEKANDDESTROY-03") for (const marker of st.trophyMarkers) emit({ actorId: opId, op: "claim_trophy", trophyId: marker.id });
    return out;
  }
  return out;
}
