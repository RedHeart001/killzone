"use client";

import { useState } from "react";
import { EliminationShell } from "./EliminationShell";
import { ExpeditionShell } from "./ExpeditionShell";
import { useGameStore } from "./gameStore";

/** 主入口：保留自由 3D 全灭决斗，同时提供本地远征入口；两者共用同一官方 KT 引擎。 */
export function ExpeditionRoot() {
  const [mode, setMode] = useState<"duel" | "expedition">("duel");
  if (mode === "duel") return <EliminationShell onOpenExpedition={() => setMode("expedition")} />;
  return <ExpeditionShell onQuit={() => { useGameStore.getState().startEliminationDuel(); setMode("duel"); }} />;
}
