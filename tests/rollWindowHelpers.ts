import { passCommandReroll } from "../src/engine/actions";
import { stateHash } from "../src/engine/canonical";
import { commit, type Committed, type Rejected } from "../src/engine/engine";
import type { Action, Context, GameState, ReplayStep } from "../src/engine/types";

/**
 * 测试辅助：提交一个动作，并在出现 Command Re-roll 掷骰响应窗口时自动 pass 到窗口关闭。
 * 返回首次动作的 Committed（step 仍是原动作步），state/hash 为窗口全部关闭后的终态。
 * 非 shoot/fight 动作不会打开窗口，行为与直接 commit 相同。
 */
export function commitSettled(state: GameState, action: Action, ctx: Context): Committed | Rejected {
  const first = commit(state, action, ctx);
  if (!first.ok) return first;
  let current = first.state;
  let passIndex = 0;
  let rngDraws = first.step.rngDraws;
  while (current.pendingRollWindow !== undefined) {
    const turn = current.pendingRollWindow.turn;
    const res = commit(
      current,
      passCommandReroll(turn, `test:passReroll:${turn}:${passIndex}`),
      ctx,
    );
    if (!res.ok) throw new Error(`自动 pass 掷骰窗口失败：${res.reason} / ${res.detail}`);
    rngDraws += res.step.rngDraws;
    current = res.state;
    passIndex += 1;
  }
  // 测试断言口径：step 仍代表原动作，但 rngDraws 汇总到窗口关闭后的总消耗。
  return {
    ...first,
    state: current,
    step: { ...first.step, rngDraws },
    hash: stateHash(current),
  };
}

export interface SettledWithSteps {
  ok: true;
  state: GameState;
  hash: string;
  firstStep: ReplayStep;
  steps: ReplayStep[];
}

/** 同 commitSettled，但收集全部步骤（含自动 pass），供构造完整 ReplayLog 的测试使用。 */
export function commitSettledWithSteps(
  state: GameState,
  action: Action,
  ctx: Context,
): SettledWithSteps | Rejected {
  const first = commit(state, action, ctx);
  if (!first.ok) return first;
  const steps: ReplayStep[] = [first.step];
  let current = first.state;
  let passIndex = 0;
  while (current.pendingRollWindow !== undefined) {
    const window = current.pendingRollWindow;
    const turn = window.turn;
    const res = commit(
      current,
      passCommandReroll(turn, `test:passReroll:${turn}:${passIndex}`),
      ctx,
    );
    if (!res.ok) throw new Error(`自动 pass 掷骰窗口失败：${res.reason} / ${res.detail}`);
    steps.push(res.step);
    current = res.state;
    passIndex += 1;
  }
  return { ok: true, state: current, hash: stateHash(current), firstStep: first.step, steps };
}
