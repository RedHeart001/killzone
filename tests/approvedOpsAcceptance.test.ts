import { describe, expect, it } from "vitest";
import { createApprovedOpsGame, syntheticApprovedOpsRoster } from "../src/data/approvedOpsGame";
import {
  aoOwnObjectiveId,
  aoWithinMarkerControl,
  objectiveCenterOnState,
  type ApprovedOpsActionSpec,
} from "../src/engine/approvedOps";
import { commit, legalActions } from "../src/engine/engine";
import { enumerateCandidates } from "../src/ai/candidates";
import { KT3_PARAMS } from "../src/engine/params";
import { stateHash } from "../src/engine/canonical";
import { appendStep, createReplay, parse, replayGame, serialize } from "../src/engine/replay";
import { buildReport } from "../src/engine/report";
import { exportSnapshot, importSnapshot } from "../src/engine/snapshot";
import type { Action, Context, GameState, ReplayLog, ReplayStep, TeamId } from "../src/engine/types";

// ---------------------------------------------------------------------------
// Seeded synthetic-board Approved Ops acceptance, driven ONLY through the
// public engine path: createApprovedOpsGame -> enumerateCandidates ->
// legalActions -> commit -> appendStep. No state is fabricated or mutated by
// hand; every step below is one of the candidates the engine itself offered.
// ---------------------------------------------------------------------------

const CTX: Context = { params: KT3_PARAMS };
const SEED = "ao-acceptance-full4";
const CRIT_OP = "OP-CRIT-2026-01"; // Secure
const ALPHA_TAC = "OP-TAC-2026-SECURITY-01";
const BETA_TAC = "OP-TAC-2026-SECURITY-02";
const TEAMS: readonly TeamId[] = ["alpha", "beta"];
const MAX_STEPS = 600;

interface StepNote {
  index: number;
  /** TP before the step was committed. */
  tp: number;
  /** Phase before the step was committed. */
  phase: string;
  flow: string | null;
  actionKind: string;
  /** spec.kind (activate / end_activation / deploy / reposition / approved_ops ...). */
  specKind: string | null;
  /** Approved Ops op name when spec.kind === "approved_ops". */
  aoOp: string | null;
  actorId: string;
  actorTeam: TeamId | null;
}

interface PlayedGame {
  initial: GameState;
  log: ReplayLog;
  finalState: GameState;
  hashes: string[];
  notes: StepNote[];
  /** First state at a turning-point boundary after TP2 completed: TP3 initiative_roll. */
  midGame: { index: number; state: GameState; hash: string };
}

function fresh(seed: string): GameState {
  return createApprovedOpsGame({
    seed,
    alpha: syntheticApprovedOpsRoster("alpha"),
    beta: syntheticApprovedOpsRoster("beta"),
    critOpId: CRIT_OP,
    alphaTacOpId: ALPHA_TAC,
    betaTacOpId: BETA_TAC,
  });
}

function legal(state: GameState): Action[] {
  return legalActions(enumerateCandidates(state, KT3_PARAMS), state, CTX);
}

function stateSummary(state: GameState): string {
  return `phase=${state.phase} tp=${state.tp} flow=${state.approvedOps?.flow} activeTeam=${state.activeTeam} activeOp=${state.activeOperativeId}`;
}

function fatal(state: GameState, message: string): never {
  throw new Error(`${message} [${stateSummary(state)}]`);
}

function aoSpec(action: Action): ApprovedOpsActionSpec | null {
  const s = action.spec;
  return s && s.kind === "approved_ops" ? s : null;
}

/** Destination of deploy/reposition/dash specs (duck-typed so the helper works across spec variants). */
function destinationOf(action: Action): { x: number; y: number } | null {
  const s = action.spec as { to?: { x: number; y: number } } | undefined;
  return s?.to ?? null;
}

function teamOfActor(state: GameState, actorId: string): TeamId | null {
  const op = state.operatives.find((o) => o.id === actorId);
  if (op) return op.team;
  return actorId === "alpha" || actorId === "beta" ? actorId : null;
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Deployment: for the active team's undeployed operatives, pick the legal deploy spot nearest the own objective centre. */
function pickDeployment(state: GameState, actions: Action[]): Action {
  const candidates = actions.filter((a) => a.spec?.kind === "deploy");
  if (candidates.length === 0) fatal(state, "no legal deploy candidate");
  const scored = candidates.map((a) => {
    const to = destinationOf(a);
    if (!to) fatal(state, "deploy candidate without destination");
    const op = state.operatives.find((o) => o.id === a.actorId);
    if (!op) fatal(state, `deploy candidate for unknown operative ${a.actorId}`);
    const center = objectiveCenterOnState(state, aoOwnObjectiveId(op.team));
    if (!center) fatal(state, "own objective centre missing");
    return { action: a, d: distance(to, center), id: a.id };
  });
  scored.sort((x, y) => x.d - y.d || x.id.localeCompare(y.id));
  return scored[0]!.action;
}

/** Strategy/initiative/primary/gambit steps: choose the first legal candidate for a small, explicit deterministic policy. */
function pickStrategy(state: GameState, actions: Action[], flow: string): Action {
  const specs = actions
    .map((action) => ({ action, spec: aoSpec(action) }))
    .filter((x): x is { action: Action; spec: ApprovedOpsActionSpec } => x.spec !== null);
  const withOp = (op: string) => specs.filter((x) => x.spec.op === op);
  const first = (pool: typeof specs, why: string): Action => {
    if (pool.length === 0) fatal(state, why);
    return pool[0]!.action;
  };
  switch (flow) {
    case "setup_tac": {
      for (const [team, tac] of [["alpha", ALPHA_TAC], ["beta", BETA_TAC]] as const) {
        const match = withOp("setup_choose_tac").find((x) => x.spec.actorId === team && x.spec.tacOpId === tac);
        if (match) return match.action;
      }
      return first(withOp("setup_choose_tac"), "no setup_choose_tac candidate");
    }
    case "setup_roll":
      return first(withOp("setup_roll"), "no setup_roll candidate");
    case "setup_decide": {
      const all = withOp("setup_decide");
      return first(all.filter((x) => x.spec.chosenTeam === "alpha"), "no setup_decide for alpha");
    }
    case "setup_drop_zone": {
      const all = withOp("setup_drop_zone");
      return first(all.filter((x) => x.spec.edge === "top"), "no setup_drop_zone top candidate");
    }
    case "initiative_roll":
      return first(withOp("tp_roll"), "no tp_roll candidate");
    case "initiative_cards":
      // Pass every initiative card window; we keep the deterministic roll as-is.
      return first(withOp("tp_initiative_pass"), "no tp_initiative_pass candidate");
    case "initiative_decide": {
      const all = withOp("tp_decide");
      return first(all.filter((x) => x.spec.chosenTeam === "alpha"), "no tp_decide for alpha");
    }
    case "primary": {
      const all = withOp("primary_choose");
      const pick =
        all.find((x) => x.spec.actorId === "alpha" && x.spec.category === "crit") ??
        all.find((x) => x.spec.actorId === "beta" && x.spec.category === "crit") ??
        all[0];
      if (!pick) fatal(state, "no primary_choose candidate");
      return pick.action;
    }
    case "gambit":
      return first(withOp("gambit_pass"), "no gambit_pass candidate");
    case "gambit_respond":
      return first(withOp("gambit_resolve"), "no gambit_resolve candidate");
    case "sequence":
      return first(withOp("sequence_choose"), "no sequence_choose candidate");
    default:
      fatal(state, `unhandled strategy flow "${flow}"`);
  }
}

/**
 * Firefight policy.
 * - No active operative: activate the first ready operative in deterministic id order (engage).
 * - Active operative: at TP2+ take the legal "secure" candidate on the own objective when offered;
 *   otherwise, if not yet within marker control of the own objective, perform the legal
 *   reposition/dash landing nearest to the own objective centre; then end the activation.
 */
function pickFirefight(state: GameState, actions: Action[]): Action {
  const ao = state.approvedOps;
  if (!ao) fatal(state, "approvedOps missing");
  if (!state.activeOperativeId) {
    const activates = actions.filter((a) => a.spec?.kind === "activate");
    if (activates.length === 0) fatal(state, "no activate candidate with no active operative");
    const engages = activates.filter((a) => (a.spec as { order?: string }).order === "engage");
    const pool = engages.length > 0 ? engages : activates;
    return [...pool].sort((x, y) => x.id.localeCompare(y.id))[0]!;
  }
  const opId = state.activeOperativeId;
  const op = state.operatives.find((o) => o.id === opId);
  if (!op) fatal(state, `active operative ${opId} not found`);
  const ownObjectiveId = aoOwnObjectiveId(op.team);
  const center = objectiveCenterOnState(state, ownObjectiveId);
  if (!center) fatal(state, "own objective centre missing");
  const inControl = aoWithinMarkerControl(op, center, KT3_PARAMS);

  if (state.tp >= 2) {
    const secure = actions.find((a) => {
      const s = aoSpec(a);
      return s !== null && s.op === "secure" && s.actorId === opId && s.objectiveId === ownObjectiveId;
    });
    if (secure) return secure;
  }

  if (!inControl) {
    const moves = actions.filter(
      (a) => a.actorId === opId && (a.spec?.kind === "reposition" || a.spec?.kind === "dash") && destinationOf(a) !== null,
    );
    if (moves.length > 0) {
      const scored = moves.map((a) => {
        const to = destinationOf(a)!;
        return { action: a, d: distance(to, center), id: a.id };
      });
      scored.sort((x, y) => x.d - y.d || x.id.localeCompare(y.id));
      return scored[0]!.action;
    }
  }

  const ends = actions.filter((a) => a.spec?.kind === "end_activation" && a.actorId === opId);
  if (ends.length > 0) return ends[0]!;
  fatal(state, `no policy action for active operative ${opId} (inControl=${inControl}, tp=${state.tp})`);
}

function pickAction(state: GameState, actions: Action[]): Action {
  if (!state.approvedOps) fatal(state, "not an approved_ops state");
  if (state.phase === "deploy") return pickDeployment(state, actions);
  if (state.phase !== "setup" && state.phase !== "turning_point") fatal(state, "unexpected phase during play");
  const flow = state.approvedOps.flow;
  if (state.phase === "turning_point" && flow === "firefight") return pickFirefight(state, actions);
  return pickStrategy(state, actions, flow);
}

function playSeededGame(seed: string): PlayedGame {
  const initial = fresh(seed);
  let state = initial;
  const log = createReplay(seed, KT3_PARAMS.edition);
  const hashes: string[] = [];
  const notes: StepNote[] = [];
  let midGame: PlayedGame["midGame"] | null = null;

  while (state.phase !== "game_end") {
    if (log.steps.length >= MAX_STEPS) fatal(state, `did not reach game_end within ${MAX_STEPS} legal candidate steps`);
    const actions = legal(state);
    if (actions.length === 0) fatal(state, "no legal candidate");
    const action = pickAction(state, actions);
    if (!actions.includes(action)) fatal(state, "policy picked an action outside the legal candidate set");

    const beforeTp = state.tp;
    const beforePhase = state.phase;
    const beforeFlow = state.approvedOps?.flow ?? null;
    const result = commit(state, action, CTX);
    if (!result.ok) {
      throw new Error(
        `commit rejected at step ${log.steps.length}: ${result.reason} ${result.detail} [${stateSummary(state)}] spec=${JSON.stringify(action.spec)}`,
      );
    }
    appendStep(log, result.step);
    state = result.state;
    hashes.push(stateHash(state));

    const spec = action.spec;
    notes.push({
      // appendStep assigns the canonical 0-based seq for the log; commit's own step.seq may be 0.
      index: log.steps.length - 1,
      tp: beforeTp,
      phase: beforePhase,
      flow: beforeFlow,
      actionKind: result.step.actionKind,
      specKind: spec?.kind ?? null,
      aoOp: spec && spec.kind === "approved_ops" ? spec.op : null,
      actorId: result.step.actorId,
      actorTeam: teamOfActor(state, result.step.actorId),
    });

    // First turning-point boundary after TP2 has fully completed (TP3 strategy start).
    if (!midGame && state.phase === "turning_point" && state.tp === 3 && state.approvedOps?.flow === "initiative_roll") {
      midGame = { index: log.steps.length, state, hash: stateHash(state) };
    }
  }

  if (midGame === null) fatal(state, "never observed the TP3 initiative_roll midgame boundary");
  return { initial, log, finalState: state, hashes, notes, midGame };
}

const gameCache = new Map<string, PlayedGame>();
function played(seed: string): PlayedGame {
  const cached = gameCache.get(seed);
  if (cached) return cached;
  const game = playSeededGame(seed);
  gameCache.set(seed, game);
  return game;
}

function notesAt(game: PlayedGame, tp: number) {
  return game.notes.filter((n) => n.tp === tp);
}

describe("Approved Ops acceptance: seeded synthetic-board full game via public candidates", () => {
  it("reaches a natural game_end after four Turning Points, with both teams finishing every TP and TP2+ Secure scoring from legal flows", () => {
    const game = played(SEED);
    const finalState = game.finalState;
    const ao = finalState.approvedOps;
    expect(ao).toBeDefined();
    if (!ao) return;

    // --- Natural termination: phase game_end only after the fourth TP is fully played. ---
    expect(finalState.mode).toBe("approved_ops");
    expect(finalState.phase).toBe("game_end");
    expect(finalState.tp).toBe(4);
    expect(finalState.result).not.toBeNull();
    expect(finalState.result?.tp).toBe(4);
    expect(finalState.result?.basis).toBe("vp_comparison");
    expect(finalState.result?.vp).toEqual(finalState.vp);
    expect(finalState.activeOperativeId).toBeNull();
    expect(finalState.activeTeam).toBeNull();
    // The last committed action is an ordinary end_activation: game_end arises from the turn/tp flow.
    expect(game.notes[game.notes.length - 1]?.specKind).toBe("end_activation");
    expect(game.notes[game.notes.length - 1]?.tp).toBe(4);

    // --- Every TP: both teams activated all 6 operatives and ended all 6 activations. ---
    for (const tp of [1, 2, 3, 4]) {
      const notes = notesAt(game, tp);
      for (const team of TEAMS) {
        const activated = new Set(notes.filter((n) => n.specKind === "activate" && n.actorTeam === team).map((n) => n.actorId));
        const ended = new Set(notes.filter((n) => n.specKind === "end_activation" && n.actorTeam === team).map((n) => n.actorId));
        expect(activated.size, `TP${tp} ${team} activations`).toBe(6);
        expect(ended.size, `TP${tp} ${team} ended activations`).toBe(6);
        expect([...ended].sort()).toEqual([...activated].sort());
      }
      expect(notes.filter((n) => n.specKind === "activate")).toHaveLength(12);
      expect(notes.filter((n) => n.specKind === "end_activation")).toHaveLength(12);
    }

    // --- TP2+ mission actions really happen through the candidate flow (not just "pass"). ---
    for (const tp of [2, 3, 4]) {
      const secureNotes = notesAt(game, tp).filter((n) => n.aoOp === "secure");
      expect(secureNotes, `TP${tp} secure actions`).toHaveLength(12);
      for (const team of TEAMS) {
        const actors = secureNotes.filter((n) => n.actorTeam === team);
        expect(actors).toHaveLength(6);
        for (const note of actors) {
          const spec = game.log.steps[note.index]?.action;
          expect(spec?.kind).toBe("approved_ops");
          const aoSpecRecord = spec as ApprovedOpsActionSpec;
          expect(aoSpecRecord.op).toBe("secure");
          expect(aoSpecRecord.objectiveId).toBe(aoOwnObjectiveId(team));
        }
      }
    }
    // TP1 offers no Secure mission action (scoring opens at TP2).
    expect(notesAt(game, 1).filter((n) => n.aoOp === "secure")).toHaveLength(0);

    // --- The secure actions left per-team marks in engine state and in the scoring ledger. ---
    for (const team of TEAMS) {
      expect(ao.objectives[aoOwnObjectiveId(team)]?.securedBy, `${team} own objective securedBy`).toBe(team);
    }
    for (const tp of [2, 3, 4]) {
      const entries = ao.ledger.filter((e) => e.tp === tp);
      for (const team of TEAMS) {
        const teamEntries = entries.filter((e) => e.team === team);
        expect(teamEntries.length, `TP${tp} ${team} ledger entries`).toBeGreaterThan(0);
        expect(teamEntries.some((e) => e.category === "crit" && e.delta > 0 && e.source.includes("secure"))).toBe(true);
      }
    }
    expect(ao.teams.alpha.scores.crit).toBeGreaterThan(0);
    expect(ao.teams.beta.scores.crit).toBeGreaterThan(0);

    // --- End-of-game primary reveal + bonus is present for both teams; VP totals are positive. ---
    expect(ao.primaryRevealed).toBe(true);
    for (const team of TEAMS) {
      expect(ao.teams[team].primary).toBe("crit");
      const bonus = ao.ledger.filter((e) => e.tp === 4 && e.team === team && e.category === "primary_bonus");
      expect(bonus.length, `${team} primary bonus entries`).toBeGreaterThan(0);
      expect(bonus.every((e) => e.delta === ao.teams[team].primaryBonus)).toBe(true);
      expect(ao.teams[team].primaryBonus).toBeGreaterThan(0);
      expect(finalState.vp[team]).toBeGreaterThan(0);
    }
    // Final result mirrors final VP and declares a coherent winner/draw.
    const result = finalState.result!;
    if (result.outcome === "win") {
      expect(result.winner).not.toBeNull();
      expect(result.vp[result.winner as TeamId]).toBeGreaterThanOrEqual(Math.max(...TEAMS.map((t) => result.vp[t] ?? 0)));
    } else {
      expect(result.winner).toBeNull();
      expect(result.vp.alpha).toBe(result.vp.beta);
    }

    // --- The whole game happened inside the engine's own legal envelope. ---
    for (const note of game.notes) {
      expect(["setup", "deploy", "turning_point"]).toContain(note.phase);
    }
    expect(game.log.steps).toHaveLength(game.hashes.length);
    expect(game.log.steps.every((s) => s.action !== undefined)).toBe(true);
    expect(game.log.steps.every((s, i) => s.seq === i)).toBe(true);
    expect(game.midGame.index).toBeGreaterThan(0);
    expect(game.midGame.index).toBeLessThan(game.hashes.length);
  });

  it("is deterministic: same seed and candidate choices give identical hashes, replay, log roundtrip and report", () => {
    const first = playSeededGame(SEED);
    const second = playSeededGame(SEED);
    expect(second.log.steps.length).toBe(first.log.steps.length);
    expect(second.hashes).toEqual(first.hashes);
    expect(stateHash(second.finalState)).toBe(stateHash(first.finalState));
    expect(second.log).toEqual(first.log);
    expect(second.notes).toEqual(first.notes);

    // Replay from the initial state through the replay engine.
    const replay = replayGame(first.initial, first.log, KT3_PARAMS);
    expect(replay.steps).toHaveLength(first.log.steps.length);
    expect(replay.hashes).toEqual(first.hashes);
    expect(stateHash(replay.state)).toBe(stateHash(first.finalState));
    expect(replay.state.phase).toBe("game_end");
    expect(replay.state.tp).toBe(4);

    // serialize -> parse roundtrip then replay again: identical terminal hash.
    const roundtripped = parse(serialize(first.log), first.initial.edition);
    expect(roundtripped).toEqual(first.log);
    const replayAgain = replayGame(first.initial, roundtripped, KT3_PARAMS);
    expect(replayAgain.hashes).toEqual(first.hashes);
    expect(stateHash(replayAgain.state)).toBe(stateHash(first.finalState));

    // Report: exact equality for same seed/choices, and content pinned to replay-derived stats.
    const reportA = buildReport(first.finalState, { initial: first.initial, log: first.log, params: KT3_PARAMS });
    const reportB = buildReport(second.finalState, { initial: second.initial, log: second.log, params: KT3_PARAMS });
    expect(reportA).toEqual(reportB);
    expect(JSON.stringify(reportA)).toBe(JSON.stringify(reportB));
    expect(reportA.seed).toBe(SEED);
    expect(reportA.mode).toBe("approved_ops");
    expect(reportA.phase).toBe("game_end");
    expect(reportA.tp).toBe(4);
    expect(reportA.steps).toBe(first.log.steps.length);
    expect(reportA.survivalSource).toBe("replay");
    expect(reportA.damageSource).toBe("replay");
    expect(reportA.result).toEqual(first.finalState.result);
    expect(reportA.vp).toEqual(first.finalState.vp);
    expect(reportA.approvedOps).toEqual(first.finalState.approvedOps);

    // Same report is stable on repeated builds from the same inputs.
    expect(buildReport(first.finalState, { initial: first.initial, log: first.log, params: KT3_PARAMS })).toEqual(reportA);
  });

  it("round-trips a TP3-start snapshot and deterministically replays the re-numbered tail to the same terminal hash", () => {
    const game = played(SEED);
    const mid = game.midGame;
    expect(mid.index).toBeGreaterThan(0);
    expect(mid.index).toBeLessThan(game.log.steps.length);

    // Snapshot requires the replay prefix that produced the midgame state.
    const prefix = createReplay(SEED, game.log.edition);
    for (const step of game.log.steps.slice(0, mid.index)) appendStep(prefix, JSON.parse(JSON.stringify(step)) as ReplayStep);
    expect(prefix.steps).toHaveLength(mid.index);

    const raw = exportSnapshot(mid.state, prefix, KT3_PARAMS);
    expect(typeof raw).toBe("string");
    expect(raw.length).toBeGreaterThan(0);

    const restored = importSnapshot(raw, game.initial.edition, KT3_PARAMS);
    expect(restored.stateHash).toBe(mid.hash);
    expect(stateHash(restored.state)).toBe(mid.hash);
    expect(restored.state.phase).toBe("turning_point");
    expect(restored.state.tp).toBe(3);
    expect(restored.state.approvedOps?.flow).toBe("initiative_roll");
    expect(restored.replay.steps).toHaveLength(mid.index);

    // The restored prefix replays from the original initial state to the same midgame hash.
    const prefixReplay = replayGame(game.initial, restored.replay, KT3_PARAMS);
    expect(prefixReplay.hashes).toEqual(game.hashes.slice(0, mid.index));
    expect(stateHash(prefixReplay.state)).toBe(mid.hash);

    // Tail from the restored midgame state: re-number seq 0..n-1 (replayGame expects seq === index).
    const tailSteps: ReplayStep[] = JSON.parse(JSON.stringify(game.log.steps.slice(mid.index))) as ReplayStep[];
    tailSteps.forEach((step, i) => {
      step.seq = i;
    });
    const tailLog: ReplayLog = {
      seed: game.log.seed,
      edition: game.log.edition,
      llmWeights: JSON.parse(JSON.stringify(game.log.llmWeights)) as ReplayLog["llmWeights"],
      steps: tailSteps,
    };

    const tail = replayGame(restored.state, tailLog, KT3_PARAMS);
    expect(tail.steps).toHaveLength(tailSteps.length);
    expect(tail.steps.length).toBeGreaterThan(0);
    expect(tail.hashes).toEqual(game.hashes.slice(mid.index));
    expect(stateHash(tail.state)).toBe(stateHash(game.finalState));
    expect(tail.state.phase).toBe("game_end");
    expect(tail.state.tp).toBe(4);

    // Same restored state + same tail replayed again: identical hash sequence and terminal state.
    const restoredAgain = importSnapshot(raw, game.initial.edition, KT3_PARAMS);
    const tailAgain = replayGame(restoredAgain.state, tailLog, KT3_PARAMS);
    expect(tailAgain.hashes).toEqual(tail.hashes);
    expect(stateHash(tailAgain.state)).toBe(stateHash(tail.state));
    expect(tailAgain.state.phase).toBe("game_end");
    expect(tailAgain.state.approvedOps?.ledger).toEqual(game.finalState.approvedOps?.ledger);

    // A report built from the restored terminal state + tail log is replay-sourced and has full-game TP count.
    const tailReport = buildReport(tail.state, { initial: restored.state, log: tailLog, params: KT3_PARAMS });
    expect(tailReport.survivalSource).toBe("replay");
    expect(tailReport.steps).toBe(tailSteps.length);
    expect(tailReport.phase).toBe("game_end");
    expect(tailReport.tp).toBe(4);
    expect(tailReport.result).toEqual(game.finalState.result);
    expect(tailReport.approvedOps).toEqual(game.finalState.approvedOps);
  });
});
