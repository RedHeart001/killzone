// Synthetic opening fixture for the Approved Ops 2026 rules kernel.
// Deliberately NOT a production mission/map registry entry, and NOT official map data.
import { createOpenPlayGame, type OpenPlaySetup } from "./openPlay";
import { getApprovedOp, TAC_OPS } from "./approvedOps2026";
import { TEAM_REGISTRY } from "./teams";
import type { TeamRegistry } from "./team";
import { KT3_PARAMS } from "../engine/params";
import type { RuleParams } from "../engine/params";
import type { GameState } from "../engine/types";
import { createApprovedOpsState, initializeApprovedOpsTokens, placeApprovedOpsObjectives, aoOwnObjectiveId, AO_CENTRE_OBJECTIVE_ID } from "../engine/approvedOps";

export interface ApprovedOpsGameSetup<R extends string = string> {
  seed: string;
  alpha: OpenPlaySetup<R>["alpha"];
  beta: OpenPlaySetup<R>["beta"];
  critOpId: string;
  alphaTacOpId: string;
  betaTacOpId: string;
  params?: RuleParams;
  baseRadiusIn?: OpenPlaySetup<R>["baseRadiusIn"];
  teams?: TeamRegistry;
  equipment?: OpenPlaySetup<R>["equipment"];
  legionaryAbilities?: boolean;
}

function normalizeArchetype(value: string): string { return value.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim(); }

/** Which implemented Tac Ops the two supplied rosters may legally choose. */
export function allowedApprovedOpsTacOpIds<R extends string>(alpha: OpenPlaySetup<R>["alpha"], beta: OpenPlaySetup<R>["beta"], teams: TeamRegistry = TEAM_REGISTRY): Record<"alpha" | "beta", string[]> {
  const result = {} as Record<"alpha" | "beta", string[]>;
  for (const [slot, roster] of [["alpha", alpha], ["beta", beta]] as const) {
    const def = teams[roster.team];
    if (!def) throw new Error("Unknown team for Approved Ops: " + roster.team);
    result[slot] = TAC_OPS.filter((op) => op.implemented && op.archetype && (def.archetypes ?? []).some((a) => normalizeArchetype(a) === normalizeArchetype(op.archetype ?? ""))).map((op) => op.id);
  }
  return result;
}

export function createApprovedOpsGame<R extends string = string>(setup: ApprovedOpsGameSetup<R>): GameState {
  const registry = setup.teams ?? TEAM_REGISTRY;
  const crit = getApprovedOp(setup.critOpId);
  if (!crit || crit.category !== "crit" || !crit.implemented) throw new Error("Approved Ops Crit Op is not implemented: " + setup.critOpId);
  const allowed = allowedApprovedOpsTacOpIds(setup.alpha, setup.beta, registry);
  const tacIds = [setup.alphaTacOpId, setup.betaTacOpId];
  (["alpha", "beta"] as const).forEach((slot, i) => {
    const tac = getApprovedOp(tacIds[i]!);
    if (!tac || tac.category !== "tac" || !tac.implemented) throw new Error("Approved Ops Tac Op is not implemented: " + tacIds[i]);
    if (!allowed[slot].includes(tac.id)) throw new Error("Approved Ops Tac Op " + tac.id + " is not available to " + slot + " roster archetypes");
  });
  const params = setup.params ?? KT3_PARAMS;
  const base = createOpenPlayGame({ seed: setup.seed, alpha: setup.alpha, beta: setup.beta, params: setup.params, baseRadiusIn: setup.baseRadiusIn, teams: registry, equipment: setup.equipment, legionaryAbilities: setup.legionaryAbilities });
  base.mode = "approved_ops";
  const emptyControlled = { alpha: 0, beta: 0 };
  base.objectives = [
    { id: aoOwnObjectiveId("alpha"), kind: "primary", zone: [], controller: null, controlledTps: { ...emptyControlled } },
    { id: AO_CENTRE_OBJECTIVE_ID, kind: "secondary", zone: [], controller: null, controlledTps: { ...emptyControlled } },
    { id: aoOwnObjectiveId("beta"), kind: "primary", zone: [], controller: null, controlledTps: { ...emptyControlled } },
  ];
  base.approvedOps = createApprovedOpsState(base, setup.critOpId, allowed);
  initializeApprovedOpsTokens(base.approvedOps, base.teams);
  placeApprovedOpsObjectives(base, params);
  return base;
}

/** Roster fixture only: six legal Legionaries with synthetic ids, injected by callers. */
export function syntheticApprovedOpsRoster(prefix: "alpha" | "beta") {
  const id = (suffix: string) => "ao-" + prefix + "-" + suffix;
  return { team: "legionaries", name: "Synthetic Approved Ops " + prefix, points: null, operatives: [
    { id: id("lead"), role: "aspiring_champion", loadout: ["plasma_pistol", "power_fist"], mark: "KHORNE" },
    { id: id("anointed"), role: "anointed", loadout: ["bolt_pistol", "daemonic_claw"], mark: "NURGLE" },
    { id: id("balefire"), role: "balefire_acolyte", loadout: ["bolt_pistol", "fireblast", "life_siphon", "fell_dagger"], mark: "TZEENTCH" },
    { id: id("butcher"), role: "butcher", loadout: ["bolt_pistol", "double_handed_chainaxe"], mark: "SLAANESH" },
    { id: id("gunner"), role: "gunner", loadout: ["bolt_pistol", "meltagun", "fists"], mark: "UNDIVIDED" },
    { id: id("warrior"), role: "warrior", loadout: ["boltgun", "fists"], mark: "KHORNE" },
  ] };
}
