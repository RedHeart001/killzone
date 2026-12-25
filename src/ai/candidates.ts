import {
  circleFitsInZone,
  distance,
} from "../geometry";
import { approvedOpsCandidates } from "./approvedOpsCandidates";
import {
  breach,
  charge,
  chooseDropZone,
  chooseInitiative,
  counteract,
  dash,
  declineTiltingShields,
  deploy,
  effectiveMoveIn,
  endActivation,
  fallBack,
  fight,
  finishMove,
  guard,
  hatchwayFight,
  initiateTransmission,
  onGuardInterrupt,
  onslaughtCharge,
  operateHatch,
  opticsAction,
  passCommandReroll,
  unleashDaemon,
  passGambit,
  reposition,
  rollInitiative,
  setOrder,
  shoot,
  skipCounteract,
  skipDevastatingOnslaught,
  skipGuard,
  skipUnendingBloodshed,
  skipWrathOfVengeance,
  startDeployment,
} from "../engine/actions";
import { hasAodAbility, hasLegionaryAbility, opticsActiveFor } from "../engine/abilities";
import {
  DEVASTATING_ONSLAUGHT_RANGE_IN,
  findOperative,
  inControlRange,
  isCounteractWindow,
  isDevastatingOnslaughtTarget,
  otherTeam,
  overlapsAt,
} from "../engine/engine";
import { BOARD_EDGES, type BoardEdge } from "../engine/dropZone";
import type { RuleParams } from "../engine/params";
import { eliminationPathClear, eliminationPlacementValid } from "../engine/eliminationArena";
import type { Action, EliminationArenaState, GameState, Operative, Point, TeamId } from "../engine/types";

/**
 * 候选动作枚举器（M4，v4 §4.5「引擎枚举，AI 只能从这里选」）。
 *
 * 职责边界：
 * - 本文件只负责「把当前状态下可能合法的动作尽量列全」；是否真的合法仍由
 *   `engine.legalActions` 过滤（AI 造不出非法动作的唯一保证在引擎闸门）。
 * - 候选全部来自 actions.ts 的正式工厂，因此都带可序列化 ActionSpec，可进回放。
 * - 不产生 `unique`（无工厂）与 `spend_cp` / `strategic_gambit`（本地无 ploy 数据，
 *   且 spend_cp 当前只消耗随机数、没有结算效果）。
 */

interface Enumerator {
  push(action: Action): void;
}

function nextIdFactory(): (prefix: string) => string {
  let n = 0;
  return (prefix) => `${prefix}#${n++}`;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function insideBoard(p: Point, radius: number, params: RuleParams): boolean {
  return (
    p.x >= radius &&
    p.x <= params.board.widthIn - radius &&
    p.y >= radius &&
    p.y <= params.board.depthIn - radius
  );
}

/** 只有显式启用 v1 全灭决斗才走实心障碍几何；旧对局完全沿用原采样。 */
function arenaOf(state: GameState): EliminationArenaState | undefined {
  return state.eliminationRules?.version === 1 ? state.eliminationArena : undefined;
}

function dedupePoints(points: Point[]): Point[] {
  const seen = new Set<string>();
  const out: Point[] = [];
  for (const p of points) {
    const rounded = { x: round2(p.x), y: round2(p.y) };
    const key = `${rounded.x.toFixed(2)},${rounded.y.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rounded);
  }
  return out;
}

function ring(center: Point, radius: number, count = 8): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    out.push({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    });
  }
  return out;
}

/** 部署落点：部署区内、基座完全放入、且不与已部署干员重叠的网格点。 */
export function deploymentPositions(state: GameState, op: Operative, params: RuleParams): Point[] {
  const zone = state.dropZones[op.team];
  if (!zone || zone.length < 3) return [];
  const xs = zone.map((p) => p.x);
  const ys = zone.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const r = op.baseRadius;
  const inset = r + 0.1;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const stepX = spanX <= 3.5 ? 1.0 : 2.5;
  const stepY = spanY <= 3.5 ? 1.0 : 2.5;
  const out: Point[] = [];
  for (let y = minY + inset; y <= maxY - inset + 1e-9; y += stepY) {
    for (let x = minX + inset; x <= maxX - inset + 1e-9; x += stepX) {
      const p = { x: round2(x), y: round2(y) };
      if (!insideBoard(p, r, params)) continue;
      if (!circleFitsInZone({ position: p, baseRadius: r }, zone, params.deployEdgeBufferIn)) continue;
      if (overlapsAt(state, op.id, p, r)) continue;
      out.push(p);
    }
  }
  const points = dedupePoints(out);
  const arena = arenaOf(state);
  return arena ? points.filter((p) => eliminationPlacementValid(arena, p, r)) : points;
}

/** 移动落点采样：围绕当前位置的环 + 朝/离最近敌人的方向 + 粗网格。 */
export function movementPositions(state: GameState, op: Operative, maxIn: number, params: RuleParams): Point[] {
  if (!(maxIn > 0)) return [];
  const raw: Point[] = [];
  const add = (p: Point): void => {
    if (insideBoard(p, op.baseRadius, params)) raw.push(p);
  };
  const radii = maxIn >= 4 ? [maxIn * 0.5, maxIn] : [maxIn * 0.5, maxIn];
  for (const r of radii) {
    for (const p of ring(op.position, r)) add(p);
  }
  const enemies = state.operatives
    .filter((o) => o.team !== op.team && o.deployed && o.woundsCurrent > 0)
    .map((o) => ({ o, d: distance(op.position, o.position) }))
    .sort((a, b) => a.d - b.d || (a.o.id < b.o.id ? -1 : 1))
    .slice(0, 3);
  for (const { o } of enemies) {
    const dx = o.position.x - op.position.x;
    const dy = o.position.y - op.position.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    for (const r of radii) {
      add({ x: op.position.x + ux * r, y: op.position.y + uy * r });
      add({ x: op.position.x - ux * r, y: op.position.y - uy * r });
    }
  }
  const gridStep = Math.max(1.5, maxIn / 3);
  for (let dx = -maxIn; dx <= maxIn + 1e-9; dx += gridStep) {
    for (let dy = -maxIn; dy <= maxIn + 1e-9; dy += gridStep) {
      if (Math.hypot(dx, dy) > maxIn + 1e-9) continue;
      add({ x: op.position.x + dx, y: op.position.y + dy });
    }
  }
  const points = dedupePoints(raw);
  const arena = arenaOf(state);
  return arena ? points.filter((p) => eliminationPathClear(arena, op.position, p, op.baseRadius)) : points;
}

/** Charge 落点：普通移动采样 + 每名敌方 control range 边缘的落点。 */
export function chargePositions(
  state: GameState,
  op: Operative,
  maxIn: number,
  params: RuleParams,
): Point[] {
  const raw = movementPositions(state, op, maxIn, params);
  const enemies = state.operatives.filter((o) => o.team !== op.team && o.deployed && o.woundsCurrent > 0);
  for (const enemy of enemies) {
    const edgeDistance = enemy.baseRadius + op.baseRadius + Math.min(0.9, params.controlRangeIn * 0.5);
    for (const p of ring(enemy.position, edgeDistance)) {
      if (distance(op.position, p) > maxIn + 1e-9) continue;
      if (insideBoard(p, op.baseRadius, params)) raw.push(p);
    }
  }
  const points = dedupePoints(raw).filter((p) => distance(op.position, p) <= maxIn + 1e-9);
  const arena = arenaOf(state);
  return arena ? points.filter((p) => eliminationPathClear(arena, op.position, p, op.baseRadius)) : points;
}

/** 嵌入 Operate Hatch 后剩余移动的落点（含原地放弃剩余距离）。 */
export function finishMovePositions(
  state: GameState,
  op: Operative,
  remainingIn: number,
  params: RuleParams,
): Point[] {
  const raw: Point[] = [{ ...op.position }];
  for (const p of movementPositions(state, op, remainingIn, params)) raw.push(p);
  const points = dedupePoints(raw);
  const arena = arenaOf(state);
  return arena ? points.filter((p) => eliminationPathClear(arena, op.position, p, op.baseRadius)) : points;
}

function addOperativeActions(
  state: GameState,
  op: Operative,
  params: RuleParams,
  out: Enumerator,
  counteracting: boolean,
): void {
  const id = nextIdFactory();
  const enemies = state.operatives.filter(
    (o) => o.team !== op.team && o.deployed && o.woundsCurrent > 0,
  );
  const ranged = op.weapons.filter((w) => w.kind === "ranged");
  const melee = op.weapons.filter((w) => w.kind === "melee");

  for (const target of enemies) {
    for (const weapon of ranged) {
      out.push(shoot(op.id, target.id, params, id(`shoot:${op.id}:${target.id}:${weapon.id}`), { weaponId: weapon.id }));
    }
    const defenderMelee = target.weapons.filter((w) => w.kind === "melee");
    for (const attackerWeapon of melee) {
      for (const defenderWeapon of defenderMelee) {
        out.push(
          fight(op.id, target.id, params, id(`fight:${op.id}:${target.id}:${attackerWeapon.id}:${defenderWeapon.id}`), {
            weaponId: attackerWeapon.id,
            defenderWeaponId: defenderWeapon.id,
          }),
        );
      }
    }
  }

  for (const ap of state.accessPoints) {
    if (ap.status !== "open") continue;
    for (const target of enemies) {
      const defenderMelee = target.weapons.filter((w) => w.kind === "melee");
      for (const attackerWeapon of melee) {
        for (const defenderWeapon of defenderMelee) {
          out.push(
            hatchwayFight(
              op.id,
              ap.id,
              target.id,
              params,
              id(`hatchFight:${op.id}:${ap.id}:${target.id}:${attackerWeapon.id}:${defenderWeapon.id}`),
              { weaponId: attackerWeapon.id, defenderWeaponId: defenderWeapon.id },
            ),
          );
        }
      }
    }
  }

  const move = effectiveMoveIn(op, params, state);
  const arena = arenaOf(state);
  const moveCapIn = counteracting ? Math.min(move, params.counteract.moveCapIn) : move;
  const dashIn = counteracting
    ? Math.min(Math.min(move, params.dashCapIn), params.counteract.moveCapIn)
    : Math.min(move, params.dashCapIn);
  const chargeIn = counteracting
    ? Math.min(move + params.chargeBonusIn, params.counteract.moveCapIn)
    : move + params.chargeBonusIn;

  let i = 0;
  for (const p of movementPositions(state, op, moveCapIn, params)) {
    out.push(reposition(op.id, p, params, id(`reposition:${op.id}:${i++}`)));
  }
  i = 0;
  for (const p of movementPositions(state, op, dashIn, params)) {
    out.push(dash(op.id, p, params, id(`dash:${op.id}:${i++}`)));
  }
  i = 0;
  for (const p of movementPositions(state, op, moveCapIn, params)) {
    out.push(fallBack(op.id, p, params, id(`fallBack:${op.id}:${i++}`)));
  }
  i = 0;
  for (const p of chargePositions(state, op, chargeIn, params)) {
    out.push(charge(op.id, p, params, id(`charge:${op.id}:${i++}`)));
  }

  if (!arena && state.teleportPads.length === 2) {
    out.push(reposition(op.id, op.position, params, id(`repositionTeleport:${op.id}`), { teleport: true }));
    out.push(dash(op.id, op.position, params, id(`dashTeleport:${op.id}`), { teleport: true }));
    out.push(fallBack(op.id, op.position, params, id(`fallBackTeleport:${op.id}`), { teleport: true }));
    out.push(charge(op.id, op.position, params, id(`chargeTeleport:${op.id}`), { teleport: true }));
  }

  out.push(guard(op.id, params, id(`guard:${op.id}`)));
  // OPTICS（[AOD] p.3，Stage 67）：ELIMINATOR SNIPER 的 1AP 专属动作；合法性（不在敌方 control range、
  // 尚未生效等）交给引擎闸门过滤。AI 候选与界面共用本枚举器。
  if (hasAodAbility(op, "optics") && !opticsActiveFor(state, op.id)) {
    out.push(opticsAction(op.id, id(`optics:${op.id}`)));
  }
  // UNLEASH DAEMON（[LG] 数据卡，Stage 68 §75）：ANOINTED 每场一次的 0AP 激活规则；
  // 合法性（当前激活、Firefight 等）交给引擎闸门与 canExecute 过滤。
  if (hasLegionaryAbility(op, "unleash_daemon") && !state.unleashDaemonUsed?.[op.id]) {
    out.push(unleashDaemon(op.id, id(`unleashDaemon:${op.id}`)));
  }

  for (const ap of state.accessPoints) {
    if (ap.kind === "hatchway") {
      out.push(operateHatch(op.id, ap.id, params, id(`operateHatch:${op.id}:${ap.id}`)));
    }
    if (ap.kind === "breach" && ap.status === "closed") {
      out.push(breach(op.id, ap.id, params, id(`breach:${op.id}:${ap.id}`)));
    }
  }

  const transmissionRule =
    state.mode === "mission"
      ? state.missionRules?.missionActions?.find(
          (rule) =>
            rule.id === "initiate_transmission" &&
            rule.effect === "objective_transmitting_until_next_tp",
        )
      : undefined;
  if (!arena && transmissionRule) {
    for (const objective of state.objectives) {
      if (objective.controller === op.team && objective.transmitting !== true) {
        out.push(
          initiateTransmission(
            op.id,
            objective.id,
            params,
            id(`initiateTransmission:${op.id}:${objective.id}`),
          ),
        );
      }
    }
  }
}

function guardWindowCandidates(state: GameState, out: Enumerator, params: RuleParams): void {
  const team = state.guardWindow;
  if (team === null) return;
  const id = nextIdFactory();
  const enemies = state.operatives.filter(
    (o) => o.team !== team && o.deployed && o.woundsCurrent > 0,
  );
  const guards = state.operatives.filter(
    (o) => o.team === team && o.deployed && o.woundsCurrent > 0 && o.onGuard,
  );
  for (const op of guards) {
    const ranged = op.weapons.filter((w) => w.kind === "ranged");
    const melee = op.weapons.filter((w) => w.kind === "melee");
    for (const target of enemies) {
      for (const weapon of ranged) {
        out.push(
          onGuardInterrupt(
            op.id,
            { kind: "shoot", targetId: target.id, weaponId: weapon.id },
            params,
            id(`onGuardShoot:${op.id}:${target.id}:${weapon.id}`),
          ),
        );
      }
      const defenderMelee = target.weapons.filter((w) => w.kind === "melee");
      for (const attackerWeapon of melee) {
        for (const defenderWeapon of defenderMelee) {
          out.push(
            onGuardInterrupt(
              op.id,
              {
                kind: "fight",
                targetId: target.id,
                weaponId: attackerWeapon.id,
                defenderWeaponId: defenderWeapon.id,
              },
              params,
              id(`onGuardFight:${op.id}:${target.id}:${attackerWeapon.id}:${defenderWeapon.id}`),
            ),
          );
        }
      }
    }
    for (const ap of state.accessPoints) {
      if (ap.status !== "open") continue;
      for (const target of enemies) {
        const defenderMelee = target.weapons.filter((w) => w.kind === "melee");
        for (const attackerWeapon of melee) {
          for (const defenderWeapon of defenderMelee) {
            out.push(
              onGuardInterrupt(
                op.id,
                {
                  kind: "hatchway_fight",
                  accessPointId: ap.id,
                  targetId: target.id,
                  weaponId: attackerWeapon.id,
                  defenderWeaponId: defenderWeapon.id,
                },
                params,
                id(`onGuardHatchFight:${op.id}:${ap.id}:${target.id}:${attackerWeapon.id}:${defenderWeapon.id}`),
              ),
            );
          }
        }
      }
    }
  }
  out.push(skipGuard(team, id(`skipGuard:${team}`)));
}

function pendingMoveCandidates(state: GameState, out: Enumerator, params: RuleParams): void {
  const pending = state.pendingMove;
  if (!pending) return;
  const op = findOperative(state, pending.actorId);
  if (!op) return;
  const remaining = Math.max(0, pending.allowanceIn - pending.movedIn);
  const id = nextIdFactory();
  let i = 0;
  for (const p of finishMovePositions(state, op, remaining, params)) {
    out.push(finishMove(op.id, p, id(`finishMove:${op.id}:${i++}`)));
  }
}

function counteractWindowCandidates(state: GameState, out: Enumerator): void {
  const team = state.activeTeam;
  if (team === null) return;
  const id = nextIdFactory();
  for (const op of state.operatives) {
    if (op.team !== team) continue;
    if (!op.deployed || op.activationState !== "expended") continue;
    if (op.counteractedThisTp || op.cannotCounteractThisTp) continue;
    if (op.order !== "engage" && !op.counteractAnyOrder) continue;
    out.push(counteract(op.id, id(`counteract:${op.id}`)));
  }
  out.push(skipCounteract(team, id(`skipCounteract:${team}`)));
}

function strategyCandidates(state: GameState, out: Enumerator, params: RuleParams): void {
  if (state.phase !== "turning_point" || state.subPhase !== "strategy") return;
  if (state.strategyStep === "roll") {
    out.push(rollInitiative());
    return;
  }
  if (state.strategyStep === "decide") {
    const decider = state.initiativeDecider;
    if (!decider) return;
    out.push(chooseInitiative(decider, decider, params, `flow:chooseInitiative:${decider}:self`));
    const other = otherTeam(state, decider);
    if (other) {
      out.push(chooseInitiative(decider, other, params, `flow:chooseInitiative:${decider}:${other}`));
    }
    return;
  }
  if (state.strategyStep === "gambits") {
    const team = state.activeTeam;
    if (team) out.push(passGambit(team));
  }
}

function deployCandidates(state: GameState, out: Enumerator, params: RuleParams): void {
  if (state.phase !== "deploy") return;
  const id = nextIdFactory();
  if (Object.keys(state.dropZones).length === 0) {
    const initiative = state.initiative;
    if (!initiative) return;
    for (const edge of BOARD_EDGES) {
      out.push(chooseDropZone(initiative, edge as BoardEdge, params, `flow:chooseDropZone:${initiative}:${edge}`));
    }
    return;
  }
  const team = state.activeTeam;
  if (!team) return;
  for (const op of state.operatives) {
    if (op.team !== team || op.deployed) continue;
    let i = 0;
    for (const p of deploymentPositions(state, op, params)) {
      out.push(deploy(op.id, p, id(`deploy:${op.id}:${i++}`)));
    }
  }
}

function devastatingOnslaughtCandidates(
  state: GameState,
  out: Enumerator,
  params: RuleParams,
): void {
  const window = state.pendingDevastatingOnslaught;
  if (!window) return;
  // 候选只交真正可执行的动作：起点在敌方 CR、传送 pad 缺失/被占用等由引擎统一判定。
  const addLegal = (action: Action): void => {
    if (action.canExecute(state, { params })) out.push(action);
  };
  out.push(
    skipDevastatingOnslaught(
      window.team,
      `skipDevastatingOnslaught:${window.team}`,
    ),
  );
  const butcher = findOperative(state, window.operativeId);
  if (!butcher) return;
  const targets = state.operatives.filter((op) => isDevastatingOnslaughtTarget(butcher, op));
  if (targets.length === 0) return;
  const points = chargePositions(state, butcher, DEVASTATING_ONSLAUGHT_RANGE_IN, params);
  for (const target of targets) {
    let i = 0;
    for (const p of points) {
      const moved = { ...butcher, position: p };
      if (!inControlRange(state, moved, target, params.controlRangeIn)) continue;
      addLegal(
        onslaughtCharge(
          butcher.id,
          target.id,
          p,
          params,
          `onslaught:${butcher.id}:${target.id}:${i++}`,
        ),
      );
    }
    if (!arenaOf(state) && state.teleportPads.length === 2) {
      addLegal(
        onslaughtCharge(
          butcher.id,
          target.id,
          butcher.position,
          params,
          `onslaughtTeleport:${butcher.id}:${target.id}`,
          { teleport: true },
        ),
      );
    }
  }
}

function firefightCandidates(
  state: GameState,
  out: Enumerator,
  params: RuleParams,
  team: TeamId | null,
): void {
  if (state.phase !== "turning_point" || state.subPhase !== "firefight") return;
  if (state.pendingDevastatingOnslaught !== undefined) {
    devastatingOnslaughtCandidates(state, out, params);
    return;
  }
  if (state.pendingTiltingShields !== undefined) {
    // AI 不主动使用一次性装备响应；确定性放弃 TILTING SHIELDS 窗口，由人类经 UI/动作入口使用。
    out.push(
      declineTiltingShields(
        state.pendingTiltingShields.turn,
        `declineTilting:${state.pendingTiltingShields.turn}`,
      ),
    );
    return;
  }
  if (state.pendingRollWindow !== undefined) {
    // Command Re-roll：AI 不主动花费 CP，只确定性放弃掷骰窗口；人类经 UI/动作入口使用。
    out.push(
      passCommandReroll(
        state.pendingRollWindow.turn,
        `passReroll:${state.pendingRollWindow.turn}`,
      ),
    );
    return;
  }
  if (state.pendingWrathOfVengeance !== undefined) {
    // Wrath of Vengeance：AI 不主动花费 CP，只确定性放弃额外动作窗口。
    out.push(
      skipWrathOfVengeance(
        state.pendingWrathOfVengeance.team,
        `skipWrath:${state.pendingWrathOfVengeance.team}`,
      ),
    );
    return;
  }
  if (state.pendingUnendingBloodshed !== undefined) {
    // AI 不主动购买 ploy，只确定性放弃该响应窗口；人类经 UI/动作入口使用。
    out.push(
      skipUnendingBloodshed(
        state.pendingUnendingBloodshed.team,
        `skipUnending:${state.pendingUnendingBloodshed.team}`,
      ),
    );
    return;
  }
  if (state.guardWindow !== null) {
    guardWindowCandidates(state, out, params);
    return;
  }
  if (state.pendingMove !== null) {
    pendingMoveCandidates(state, out, params);
    return;
  }
  const active = state.activeOperativeId ? findOperative(state, state.activeOperativeId) : undefined;
  if (state.counteracting && active) {
    addOperativeActions(state, active, params, out, true);
    out.push(skipCounteract(active.team, `skipCounteract:${active.team}`));
    return;
  }
  if (active && active.activationStarted) {
    addOperativeActions(state, active, params, out, false);
    out.push(endActivation(active.id));
    return;
  }
  if (team !== null && isCounteractWindow(state, team)) {
    counteractWindowCandidates(state, out);
    return;
  }
  if (team === null) return;
  const id = nextIdFactory();
  for (const op of state.operatives) {
    if (op.team !== team) continue;
    if (!op.deployed || op.activationState !== "ready" || op.woundsCurrent <= 0) continue;
    out.push(setOrder(op.id, "engage", id(`order:${op.id}:engage`)));
    out.push(setOrder(op.id, "conceal", id(`order:${op.id}:conceal`)));
  }
  // 若处于 counteract 窗口但上面没有 ready 干员（防御性兜底），允许放弃窗口。
  out.push(skipCounteract(team, id(`skipCounteract:${team}`)));
}

/** 当前状态下所有候选动作（未经过引擎合法性过滤）。 */
export function enumerateCandidates(state: GameState, params: RuleParams): Action[] {
  const actions: Action[] = [];
  const out: Enumerator = {
    push(action) {
      actions.push(action);
    },
  };
  if (state.mode === "approved_ops" && state.approvedOps) {
    if (state.phase === "deploy" && state.approvedOps.flow === "deploy") {
      deployCandidates(state, out, params);
      return actions;
    }
    if (state.phase === "turning_point" && state.subPhase === "firefight" && state.approvedOps.flow === "firefight") {
      firefightCandidates(state, out, params, state.activeTeam);
      for (const action of approvedOpsCandidates(state, params)) out.push(action);
      return actions;
    }
    for (const action of approvedOpsCandidates(state, params)) out.push(action);
    return actions;
  }
  if (state.phase === "setup") {
    out.push(startDeployment());
    return actions;
  }
  if (state.phase === "deploy") {
    deployCandidates(state, out, params);
    return actions;
  }
  if (state.phase === "turning_point") {
    if (state.subPhase === "strategy") {
      strategyCandidates(state, out, params);
      return actions;
    }
    if (state.subPhase === "firefight") {
      firefightCandidates(state, out, params, state.activeTeam);
      return actions;
    }
  }
  return actions;
}
