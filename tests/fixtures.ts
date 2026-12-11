import { TEST_PARAMS, type RuleParams } from "../src/engine/params";
import type { Context, GameState, ObjectiveState, Operative, Point } from "../src/engine/types";

/**
 * 测试夹具。这里的坐标、半径、APL 全是**为了让断言成立而编的数**，
 * 不是 Kill Team 的规则值。真实数值走 M0 → data/hand/*.json。
 */

export const TEST_ZONE: Point[] = [
  { x: 0, y: 0 },
  { x: 12, y: 0 },
  { x: 12, y: 12 },
  { x: 0, y: 12 },
];

export const TEST_PARAMS_WITH_ZONE: RuleParams = TEST_PARAMS;

export const ctx: Context = { params: TEST_PARAMS };

function op(id: string, team: string, x: number, y: number, over: Partial<Operative> = {}): Operative {
  return {
    id,
    team,
    position: { x, y },
    baseRadius: 1,
    woundsCurrent: 2,
    aplBase: 2,
    aplSpent: 0,
    actionsUsed: new Set<string>(),
    activationState: "ready",
    order: null,
    statuses: new Set<string>(),
    ...over,
  };
}

function objective(id: string, zone: Point[], over: Partial<ObjectiveState> = {}): ObjectiveState {
  return { id, kind: "primary", zone, controller: null, controlledTps: {}, ...over };
}

export function makeState(over: Partial<GameState> = {}): GameState {
  return {
    edition: TEST_PARAMS.edition,
    phase: "deploy",
    tp: 0,
    operatives: [
      op("a1", "alpha", 3, 3),
      op("a2", "alpha", 6, 6),
      op("b1", "beta", 30, 30),
      op("b2", "beta", 34, 30),
    ],
    objectives: [objective("center", TEST_ZONE)],
    vp: { alpha: 0, beta: 0 },
    cp: { alpha: 2, beta: 2 },
    cpLedger: [],
    rng: { seed: "seed-for-tests", drawn: 0 },
    ...over,
  };
}
