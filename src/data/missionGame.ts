import { KT3_PARAMS, assertComplete, type RuleParams } from "../engine/params";
import type { GameState } from "../engine/types";
import {
  checkMissionDropZonesOnBoard,
  missionRulesToRuntime,
  missionToSetupData,
  validateMissionDefinition,
  type MissionDefinition,
} from "./mission";
import { createOpenPlayGame } from "./openPlay";
import type { Roster } from "./roster";
import type { TeamRegistry } from "./team";

/**
 * 任务模式开局（M9：任务包数据驱动，§24）。
 *
 * 与 `createOpenPlayGame`（无任务开放对战，[LR] p.1）并列：
 * - 状态仍是同一个 `GameState` 形状（**不新增字段** ⇒ 旧回放与状态哈希不变）；
 * - `mode: "mission"`：部署区由任务数据给定（`dropZones` 预置 ⇒ `choose_drop_zone` 不再可用）；
 * - `objectives` / `terrain` 来自任务定义；
 * - 若任务定义带 `rules`，只把运行时子集写进 `state.missionRules` 供引擎按数据结算
 *   （VP、Move/Dash/Ready step、任务动作、objective 控制）；不写入该键的旧任务/开放对战
 *   状态哈希不变（§32/§37）。
 * - 终局仍按 `vp_comparison`（§14）；objective 控制由 `refreshObjectiveControl` 写入，
 *   transmitting 由 `initiate_transmission` 动作写入（§37）。
 *
 * 纪律：官方任务包坐标 / 任务图缺失时只接受调用方提供完整 `MissionDefinition`（校验 + 搬运），
 * 不内置任何任务坐标数据。
 */
export interface MissionGameSetup<R extends string = string> {
  seed: string;
  alpha: Roster<R>;
  beta: Roster<R>;
  /** 任务定义（需通过 validateMissionDefinition；部署区必须在棋盘内）。 */
  mission: MissionDefinition;
  /** 默认 KT3_PARAMS。 */
  params?: RuleParams;
  /** 基座半径覆盖（缺省按数据卡 baseMm 换算，Stage 48 §53；见 openPlay.ts）。 */
  baseRadiusIn?: number;
  /** 队伍注册表覆盖（默认内置 TEAM_REGISTRY）。 */
  teams?: TeamRegistry;
}

export function createMissionGame<R extends string = string>(setup: MissionGameSetup<R>): GameState {
  const params = setup.params ?? KT3_PARAMS;
  assertComplete(params);
  const missionErrors = validateMissionDefinition(setup.mission);
  if (missionErrors.length > 0) {
    throw new Error(`任务定义不合法：\n- ${missionErrors.join("\n- ")}`);
  }
  const offBoard = checkMissionDropZonesOnBoard(setup.mission, params);
  if (offBoard !== null) throw new Error(offBoard);

  const base = createOpenPlayGame({
    seed: setup.seed,
    alpha: setup.alpha,
    beta: setup.beta,
    ...(setup.params !== undefined ? { params: setup.params } : {}),
    ...(setup.baseRadiusIn !== undefined ? { baseRadiusIn: setup.baseRadiusIn } : {}),
    ...(setup.teams !== undefined ? { teams: setup.teams } : {}),
  });
  const data = missionToSetupData(setup.mission);
  const runtimeRules = setup.mission.rules ? missionRulesToRuntime(setup.mission.rules) : null;
  return {
    ...base,
    mode: "mission",
    ...(runtimeRules !== null ? { missionRules: runtimeRules } : {}),
    dropZones: data.dropZones,
    objectives: data.objectives,
    terrain: data.terrain,
  };
}
