// Structural and score-ledger checks for the optional Approved Ops namespace.
// Kept separate from snapshot.ts so legacy open-play/mission serialization stays unchanged.
import { AO_CRIT_IDS, AO_TAC_IMPLEMENTED, AO_TAC_DATA_ONLY } from "./approvedOps";

type Raw = Record<string, unknown>;
const FLOWS = ["setup_tac", "setup_roll", "setup_decide", "setup_drop_zone", "deploy", "initiative_roll", "initiative_cards", "initiative_decide", "primary", "sequence", "gambit", "gambit_respond", "firefight"] as const;
const EDGES = ["top", "bottom", "left", "right"] as const;
const CATEGORIES = ["crit", "kill", "tac"] as const;
const SETUP_FLOWS = new Set(["setup_tac", "setup_roll", "setup_decide", "setup_drop_zone"]);
const MODES = new Set(["reroll", "modify"]);

function fail(path: string, message: string): never { throw new Error(`快照字段 ${path} ${message}`); }
function rec(v: unknown, p: string): Raw { if (typeof v !== "object" || v === null || Array.isArray(v) || v instanceof Set || v instanceof Map) fail(p, "应为对象"); return v as Raw; }
function arr(v: unknown, p: string): unknown[] { if (!Array.isArray(v)) fail(p, "应为数组"); return v; }
function str(v: unknown, p: string): string { if (typeof v !== "string") fail(p, "应为字符串"); return v; }
function text(v: unknown, p: string): string { const s = str(v, p); if (s.trim() === "") fail(p, "不能为空"); return s; }
function bool(v: unknown, p: string): boolean { if (typeof v !== "boolean") fail(p, "应为布尔值"); return v; }
function int(v: unknown, p: string, lo?: number, hi?: number): number { if (typeof v !== "number" || !Number.isInteger(v)) fail(p, "应为整数"); if ((lo !== undefined && v < lo) || (hi !== undefined && v > hi)) fail(p, `应在 ${lo}..${hi}`); return v; }
function finite(v: unknown, p: string): number { if (typeof v !== "number" || !Number.isFinite(v)) fail(p, "应为有限数值"); return v; }
function one(v: unknown, allowed: readonly string[], p: string): string { const s = str(v, p); if (!allowed.includes(s)) fail(p, `取值非法：${s}`); return s; }
function point(v: unknown, p: string): void { const r = rec(v, p); finite(r.x, p + ".x"); finite(r.y, p + ".y"); }
function team(v: unknown, teams: readonly string[], p: string): string { return one(v, teams, p); }
function nullableTeam(v: unknown, teams: readonly string[], p: string): string | null { return v === null ? null : team(v, teams, p); }
function exactTeamKeys(v: unknown, teams: readonly string[], p: string): Raw { const r = rec(v, p); for (const t of teams) if (!(t in r)) fail(p, `缺少阵营 ${t}`); for (const k of Object.keys(r)) if (!teams.includes(k)) fail(p, `含未知阵营 ${k}`); return r; }
function cardArray(v: unknown, p: string): void {
  const seen = new Set<string>();
  arr(v, p).forEach((raw, i) => { const q = `${p}[${i}]`, c = rec(raw, q); const id = text(c.id, q + ".id"); if (seen.has(id)) fail(q + ".id", "重复"); seen.add(id); one(c.kind, [...MODES], q + ".kind"); if (c.magnitude !== undefined) int(c.magnitude, q + ".magnitude", 1, 4); });
}
function knownDistinctStrings(v: unknown, p: string, known?: ReadonlySet<string>): string[] {
  const list = arr(v, p).map((x, i) => text(x, `${p}[${i}]`));
  if (new Set(list).size !== list.length) fail(p, "含重复 id");
  if (known) for (const id of list) if (!known.has(id)) fail(p, `引用未知 id ${id}`);
  return list;
}

export interface ApprovedOpsSnapshotContext {
  teams: readonly string[];
  operativeTeams: ReadonlyMap<string, string>;
  objectiveIds: ReadonlySet<string>;
  phase: string;
  tp: number;
  vp: Raw;
}

/** Decoded state is already type/team checked. Stop with a readable error before it enters audit/replay. */
export function validateApprovedOpsSnapshot(raw: unknown, actual: Raw, ctx: ApprovedOpsSnapshotContext): void {
  const ao = rec(raw, "state.approvedOps");
  const teams = ctx.teams;
  if (teams.length !== 2) fail("state.approvedOps", "需要恰好两个阵营");
  if (ao.version !== 1) fail("state.approvedOps.version", "应为 1");
  if (!(AO_CRIT_IDS as readonly string[]).includes(str(ao.critOpId, "state.approvedOps.critOpId") as never)) fail("state.approvedOps.critOpId", "不是已实现的 Crit Op");
  const allowed = exactTeamKeys(ao.allowedTacOpIds, teams, "state.approvedOps.allowedTacOpIds");
  for (const t of teams) { const list = knownDistinctStrings(allowed[t], `state.approvedOps.allowedTacOpIds.${t}`); for (const id of list) if (!(AO_TAC_IMPLEMENTED as readonly string[]).includes(id)) fail(`state.approvedOps.allowedTacOpIds.${t}`, `Tac Op 未实现或不存在：${id}`); }
  const counts = exactTeamKeys(ao.startingEnemyCounts, teams, "state.approvedOps.startingEnemyCounts");
  for (const t of teams) int(counts[t], `state.approvedOps.startingEnemyCounts.${t}`, 5, 14);
  const flow = one(ao.flow, FLOWS, "state.approvedOps.flow");
  const edges = exactTeamKeys(ao.dropEdges, teams, "state.approvedOps.dropEdges");
  for (const t of teams) { if (edges[t] !== null) one(edges[t], EDGES, `state.approvedOps.dropEdges.${t}`); }
  const ini = rec(ao.initiative, "state.approvedOps.initiative");
  for (const key of ["raw", "modifier"] as const) { const r = exactTeamKeys(ini[key], teams, `state.approvedOps.initiative.${key}`); for (const t of teams) int(r[t], `state.approvedOps.initiative.${key}.${t}`); }
  const passed = exactTeamKeys(ini.passed, teams, "state.approvedOps.initiative.passed");
  for (const t of teams) bool(passed[t], `state.approvedOps.initiative.passed.${t}`);
  nullableTeam(ini.rollLoser, teams, "state.approvedOps.initiative.rollLoser");
  const hands = exactTeamKeys(ini.hands, teams, "state.approvedOps.initiative.hands");
  for (const t of teams) cardArray(hands[t], `state.approvedOps.initiative.hands.${t}`);
  nullableTeam(ao.initiativeWinner, teams, "state.approvedOps.initiativeWinner");
  bool(ao.primaryRevealed, "state.approvedOps.primaryRevealed");
  let hasValidPrimary = false;
  const teamStates = exactTeamKeys(ao.teams, teams, "state.approvedOps.teams");
  const ids = new Set(ctx.operativeTeams.keys());
  // Eliminated operatives leave `state.operatives` but remain valid historical references
  // for kill credit/seekers/targets. Current-only ids must still gate ownership and choices.
  const referencedIds = new Set([...ids, ...arr(actual.casualties, "state.casualties").map((id, i) => text(id, `state.casualties[${i}]`))]);
  const ledgerByTeam = Object.fromEntries(teams.map((t) => [t, { crit: 0, kill: 0, tac: 0, primary_bonus: 0 }])) as Record<string, Record<string, number>>;
  const scored: Record<string, Record<string, number>> = {};
  for (const t of teams) {
    const p = `state.approvedOps.teams.${t}`, st = rec(teamStates[t], p);
    const tacOpId = st.tacOpId === null ? null : str(st.tacOpId, p + ".tacOpId");
    if (tacOpId !== null) { const all = [...AO_TAC_IMPLEMENTED, ...AO_TAC_DATA_ONLY] as string[]; if (!all.includes(tacOpId)) fail(p + ".tacOpId", `未知 Tac Op ${tacOpId}`); }
    if (tacOpId !== null) { const choices = allowed[t] as unknown[]; if (!Array.isArray(choices) || !choices.includes(tacOpId)) fail(p + ".tacOpId", "不在本阵营允许的 Tac Op 中"); }
    bool(st.tacRevealed, p + ".tacRevealed");
    if (st.primary !== null) { one(st.primary, CATEGORIES, p + ".primary"); hasValidPrimary = true; }
    const scores = rec(st.scores, p + ".scores");
    for (const k of Object.keys(scores)) if (!(CATEGORIES as readonly string[]).includes(k)) fail(p + ".scores", `含未知类别 ${k}`);
    for (const c of CATEGORIES) int(scores[c], `${p}.scores.${c}`, 0, 6);
    scored[t] = { crit: scores.crit as number, kill: scores.kill as number, tac: scores.tac as number };
    int(st.primaryBonus, p + ".primaryBonus", 0);
    int(st.kills, p + ".kills", 0, 14); int(st.killGrade, p + ".killGrade", 0, 5);
    int(st.lootScoredThisTp, p + ".lootScoredThisTp", 0, 2);
    if (st.directSignalTp !== null) int(st.directSignalTp, p + ".directSignalTp", 1, ctx.tp);
    knownDistinctStrings(st.usedGambits, p + ".usedGambits");
    knownDistinctStrings(st.seekers, p + ".seekers", referencedIds); knownDistinctStrings(st.targets, p + ".targets", referencedIds);
    if (st.ritualSite !== null) point(st.ritualSite, p + ".ritualSite");
    const markerIds = new Set<string>(); let markerCount = 0;
    arr(st.trophyMarkers, p + ".trophyMarkers").forEach((rawMarker, i) => { const q = `${p}.trophyMarkers[${i}]`, m = rec(rawMarker, q); const id = text(m.id, q + ".id"); if (!markerIds.has(id)) { markerIds.add(id); markerCount += 1; } point(m.position, q + ".position"); });
    const placed = int(st.trophiesPlaced, p + ".trophiesPlaced", 0, 6);
    if (markerCount > placed) fail(p + ".trophyMarkers", "数量超过已放置次数");
    int(st.trophiesClaimedTp, p + ".trophiesClaimedTp", 0, 2);
    const codes = arr(st.sequenceCodes, p + ".sequenceCodes").map((x, i) => int(x, `${p}.sequenceCodes[${i}]`, 1, 6)); if (new Set(codes).size !== codes.length) fail(p + ".sequenceCodes", "含重复编号");
    knownDistinctStrings(st.creditedKillIds, p + ".creditedKillIds", referencedIds);
  }
  const objectives = rec(ao.objectives, "state.approvedOps.objectives");
  for (const id of Object.keys(objectives)) if (!ctx.objectiveIds.has(id)) fail("state.approvedOps.objectives", `含未知目标 ${id}`);
  for (const id of ctx.objectiveIds) if (!(id in objectives)) fail("state.approvedOps.objectives", `缺少目标 ${id}`);
  const usedCodes = new Set<number>();
  for (const id of ctx.objectiveIds) { const p = `state.approvedOps.objectives.${id}`, o = rec(objectives[id], p); if (o.id !== id) fail(p + ".id", "必须与键一致"); for (const k of ["securedBy", "transmittingBy", "alignedBy", "consecratedBy", "activatedBy"] as const) nullableTeam(o[k], teams, p + "." + k); if (o.taintedBy !== undefined) team(o.taintedBy, teams, p + ".taintedBy"); if (o.lootedTp !== null) int(o.lootedTp, p + ".lootedTp", 1, ctx.tp); if (o.sequenceCode !== null) { const n = int(o.sequenceCode, p + ".sequenceCode", 1, 6); if (usedCodes.has(n)) fail(p + ".sequenceCode", "本 TP 内编号重复"); usedCodes.add(n); } }
  const tokens = exactTeamKeys(ao.unlockTokenAt, teams, "state.approvedOps.unlockTokenAt");
  for (const t of teams) { const token = str(tokens[t], `state.approvedOps.unlockTokenAt.${t}`); if (!ctx.objectiveIds.has(token)) fail(`state.approvedOps.unlockTokenAt.${t}`, "引用未知目标"); }
  const keys = exactTeamKeys(ao.keyMarkers, teams, "state.approvedOps.keyMarkers");
  for (const t of teams) { const p = `state.approvedOps.keyMarkers.${t}`, k = rec(keys[t], p); const extracted = bool(k.extracted, p + ".extracted"); if (k.position !== null) point(k.position, p + ".position"); const carrier = k.carrierId === null ? null : text(k.carrierId, p + ".carrierId"); if (carrier !== null) { if (!ids.has(carrier)) fail(p + ".carrierId", "引用未知干员"); if (ctx.operativeTeams.get(carrier) !== t) fail(p + ".carrierId", "必须属于持有方"); } if (extracted) { if (k.position === null) fail(p + ".position", "已取出的 Key 标记必须有位置"); } else if (k.position !== null || carrier !== null) fail(p, "未取出的 Key 标记不能有载体或位置"); }
  const pending = ao.pendingGambit;
  if (pending !== null) { const p = "state.approvedOps.pendingGambit", g = rec(pending, p); one(g.kind, ["seekers", "targeted"], p + ".kind"); const actor = team(g.actor, teams, p + ".actor"), responder = team(g.responder, teams, p + ".responder"); if (actor === responder) fail(p, "行动方与响应方必须不同"); knownDistinctStrings(g.options, p + ".options", ids); }
  const ledger = arr(ao.ledger, "state.approvedOps.ledger"); let prevTp = 0;
  ledger.forEach((rawEntry, i) => { const p = `state.approvedOps.ledger[${i}]`, e = rec(rawEntry, p); if (int(e.seq, p + ".seq", 0) !== i) fail(p + ".seq", `应为 ${i}`); const tp = int(e.tp, p + ".tp", 1, ctx.tp); if (tp < prevTp) fail(p + ".tp", "违反时间顺序"); prevTp = tp; const t = team(e.team, teams, p + ".team"); const cat = one(e.category, [...CATEGORIES, "primary_bonus"], p + ".category"); const delta = int(e.delta, p + ".delta", 1); bool(e.capped, p + ".capped"); text(e.source, p + ".source"); ledgerByTeam[t]![cat]! += delta; });
  for (const t of teams) {
    const st = rec(teamStates[t], `state.approvedOps.teams.${t}`);
    let total = 0; for (const c of CATEGORIES) { if (ledgerByTeam[t]![c] !== scored[t]![c]) fail(`state.approvedOps.teams.${t}.scores.${c}`, "与 approvedOps 计分台账不符"); total += scored[t]![c]!; }
    if (ledgerByTeam[t]!.primary_bonus !== st.primaryBonus) fail(`state.approvedOps.teams.${t}.primaryBonus`, "与 approvedOps 台账不符");
    total += st.primaryBonus as number; if (ctx.vp[t] !== total) fail(`state.vp.${t}`, "与 Approved Ops 各类别得分及 Primary 奖励不符");
  }
  // Mode/phase coupling. At game_end engine clears the common phase payload but keeps ao.flow as last flow.
  if (ctx.phase === "game_end") { if (!ao.primaryRevealed) fail("state.approvedOps.primaryRevealed", "终局必须已公开 Primary"); }
  else { if (ao.primaryRevealed) fail("state.approvedOps.primaryRevealed", "仅终局可为 true"); if (SETUP_FLOWS.has(flow)) { if (ctx.phase !== "setup") fail("state.approvedOps.flow", "setup 流程只能处于 setup 阶段"); } else if (flow === "deploy") { if (ctx.phase !== "deploy") fail("state.approvedOps.flow", "deploy 流程只能处于 deploy 阶段"); } else if (ctx.phase !== "turning_point") fail("state.approvedOps.flow", "仅能在 turning_point 阶段进行"); }
  if (flow !== "setup_tac") for (const t of teams) if (teamStates[t] && (teamStates[t] as Raw).tacOpId === null) fail(`state.approvedOps.teams.${t}.tacOpId`, "完成 Tac Op 选择前不能离开 setup_tac");
  if (ao.primaryRevealed) { if (!hasValidPrimary) fail("state.approvedOps.teams", "终局缺少已秘密选择的 Primary 记录"); for (const t of teams) { const st = rec(teamStates[t], `state.approvedOps.teams.${t}`); const cat = st.primary as string; const expected = Math.ceil((scored[t]![cat] ?? 0) / 2); if (st.primaryBonus !== expected) fail(`state.approvedOps.teams.${t}.primaryBonus`, `终局应等于所选轨最终常规 VP 的一半向上取整（期望 ${expected}）`); } }
  void actual;
}
