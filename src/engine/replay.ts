import type { ReplayLog, ReplayStep, Weights } from "./types";

/**
 * 回放日志（v4 §4.7）。三样东西缺一不可：
 * 种子决定骰点，动作序列决定状态迁移，llmWeights 决定 AI 每次挑了哪个动作。
 * 少了第三样，同种子重放会走出另一局棋——N2 就在 LLM 层破掉。
 */

export function createReplay(seed: string, edition: string): ReplayLog {
  return { seed, edition, steps: [], llmWeights: {} };
}

export function appendStep(log: ReplayLog, step: ReplayStep): ReplayLog {
  log.steps.push({ ...step, seq: log.steps.length });
  return log;
}

export function recordWeights(log: ReplayLog, tp: number, weights: Weights): ReplayLog {
  log.llmWeights[tp] = { ...weights };
  return log;
}

export function serialize(log: ReplayLog): string {
  return JSON.stringify(log, null, 2);
}

/**
 * N6：跨版本一律拒绝，不尝试兼容。
 * 旧回放在新引擎下「勉强能播」是最坏结果——它会安静地给出错误结论。
 */
export function parse(raw: string, expectedEdition: string): ReplayLog {
  const log = JSON.parse(raw) as ReplayLog;
  if (log.edition !== expectedEdition) {
    throw new Error(`回放版本不符：文件是 ${log.edition}，当前引擎是 ${expectedEdition}。拒绝重放。`);
  }
  if (!log.seed || !Array.isArray(log.steps)) throw new Error("回放日志缺 seed 或 steps");
  return { ...log, llmWeights: log.llmWeights ?? {} };
}
