// 类型契约，对应方案 v4 §3.2 / §4.3 / §4.7。
//
// 纪律：本文件只定义**形状**，不含任何规则取值。凡标「待 M0 复核」的枚举，
// 必须在读完第 3 版核心规则 PDF 后回填；在那之前不得按第 2 版假设写死进引擎逻辑。

import type { RuleParams } from "./params";

export type TeamId = string;

export interface Point {
  x: number;
  y: number;
}

/** 对局阶段骨架（v4 §3.2）。子阶段顺序与每阶段禁令待 M0 复核。 */
export type Phase = "setup" | "deploy" | "scout" | "turning_point" | "game_end";

/** 待 M0 复核：第 3 版对「本 TP 是否已激活」的命名与取值。 */
export type ActivationState = "ready" | "expended";

/** 待 M0 复核：第 3 版的 order 种类。 */
export type Order = "engage" | "conceal";

export type ObjectiveKind = "primary" | "secondary";

export interface Operative {
  id: string;
  team: TeamId;
  /** 英寸坐标；渲染时才换算像素（v4 §4.4）。 */
  position: Point;
  /** 基座半径，所有几何判定都要用它，不能用点。 */
  baseRadius: number;
  woundsCurrent: number;
  /** 待 M0 复核：数据卡上的 APL 上限。 */
  aplBase: number;
  /** 本次激活已花费；由引擎在 commit 成功时累加，不是动作自己扣。 */
  aplSpent: number;
  /** 本次激活已执行过的动作类型，用于「同动作限次」类约束。 */
  actionsUsed: Set<string>;
  activationState: ActivationState;
  /**
   * null = 本 TP 尚未被分配 order。
   * 与 activationState 正交，绝不能合并成一个枚举（v4 §4.3）。
   */
  order: Order | null;
  /** 待 M0 复核：眩晕、灼烧等状态标记的集合。 */
  statuses: Set<string>;
}

export interface ObjectiveState {
  id: string;
  kind: ObjectiveKind;
  /** 英寸坐标多边形，来自任务包（人工转译，v4 §4.1）。 */
  zone: Point[];
  controller: TeamId | null;
  /** 累计被各方控制的 TP 数，战报的 objective 控制时长由此聚合。 */
  controlledTps: Record<TeamId, number>;
}

/** 待 M0 复核：第 3 版实际的 CP 收支项。 */
export type CpReason =
  | "tp_gain"
  | "objective"
  | "reroll"
  | "stratagem"
  | "mission_action";

export interface CpEvent {
  tp: number;
  team: TeamId;
  delta: number;
  reason: CpReason;
}

export interface RngState {
  seed: string;
  /** 已消耗的随机数个数。随机数是 (seed, index) 的纯函数，见 rng.ts。 */
  drawn: number;
}

export interface GameState {
  /** 规则版本戳：第 3 版 + 官方更新批次号（N6）。 */
  edition: string;
  phase: Phase;
  /** 当前 Turning Point 序号；setup 阶段为 0。 */
  tp: number;
  operatives: Operative[];
  objectives: ObjectiveState[];
  vp: Record<TeamId, number>;
  cp: Record<TeamId, number>;
  cpLedger: CpEvent[];
  rng: RngState;
}

/**
 * v4 的修订点：cost 从单个数字变成对象。
 * 没有 cp 字段，重掷与战略诡计在类型层无处安放。
 */
export interface ActionCost {
  ap: number;
  cp?: number;
}

/**
 * v4 在 Action 签名里引用了 Context 却没定义它。此处补上：
 * 动作需要、但不属于对局状态的东西——目前是规则参数。
 */
export interface Context {
  readonly params: RuleParams;
}

export type ActionKind =
  | "deploy"
  | "move"
  | "shoot"
  | "charge"
  | "spend_cp"
  | "end_activation";

/**
 * 动作中途做不完时返回它。引擎据此**丢弃新状态、保留旧状态**，
 * AP 与 CP 自然没扣——这就是「动作无法完成则回滚」的代码形态（v4 §3.1）。
 */
export interface ActionAborted {
  readonly aborted: true;
  readonly reason: string;
}

export interface Action {
  readonly id: string;
  readonly kind: ActionKind;
  readonly actorId: string;
  readonly cost: ActionCost;
  /** 仅在 cost.cp 存在时必填：扣 CP 的理由，进 cpLedger 用。 */
  readonly cpReason?: CpReason;
  canExecute(state: GameState, ctx: Context): boolean;
  apply(state: GameState, ctx: Context): GameState | ActionAborted;
}

export interface ReplayStep {
  seq: number;
  /** 部署与侦察阶段的动作也要记，不能只记 TP 内的（v4 §4.7）。 */
  phase: Phase;
  actorId: string;
  actionId: string;
  actionKind: ActionKind;
  cost: ActionCost;
  /** 本次结算消耗了几个随机数。 */
  rngDraws: number;
}

/** 效用评分的分数项权重（v4 §4.5）。 */
export type Weights = Record<string, number>;

export interface ReplayLog {
  seed: string;
  /** 跨版本拒绝重放（N6）。 */
  edition: string;
  steps: ReplayStep[];
  /** 按 TP 序号存 LLM 返回的权重；无 LLM 时为 {}。缺了它 N2 在 LLM 层失效（v4 §4.5）。 */
  llmWeights: Record<number, Weights>;
}
