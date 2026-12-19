"use client";

import type { PhaseIndicatorVM, ScoreBarVM } from "./viewModel";

export function PhaseBar({ phase }: { phase: PhaseIndicatorVM }) {
  return (
    <section className="phase-bar" aria-label="阶段指示器">
      <div className="phase-topline">
        <div>
          <h2 className="phase-title">{phase.title}</h2>
          <p className="phase-subtitle">{phase.subtitle}</p>
        </div>
      </div>
      <ol className="phase-steps" data-testid="phase-steps">
        {phase.steps.map((step) => (
          <li
            key={step.key}
            className={`phase-step${step.active ? " is-active" : ""}${step.done ? " is-done" : ""}`}
            aria-current={step.active ? "step" : undefined}
            data-step={step.key}
            data-active={step.active ? "true" : "false"}
          >
            <span className="phase-step-dot" aria-hidden="true" />
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
      {phase.notes.length > 0 && (
        <ul className="phase-notes">
          {phase.notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ScoreBar({ score }: { score: ScoreBarVM }) {
  return (
    <section className="score-bar" aria-label="VP 比分条与 CP 计数器" data-testid="score-bar">
      <div className="score-tp">
        <span className="score-tp-label">Turning Point</span>
        <strong>
          {score.tp > 0 ? score.tp : "—"} / {score.turningPoints}
        </strong>
        <span className="score-tp-sub">剩余 {score.remainingTps} TP</span>
      </div>
      <div className="score-teams">
        {score.teams.map((team) => (
          <div
            key={team.team}
            className={`score-team score-team-${team.team}${team.isActive ? " is-active" : ""}`}
            style={{ borderColor: team.color }}
            data-testid={`score-team-${team.team}`}
          >
            <div className="score-team-head">
              <span className="team-dot" style={{ background: team.color }} aria-hidden="true" />
              <strong>{team.label}</strong>
              <div className="score-badges">
                {team.hasInitiative && <span className="chip chip-gold">先手</span>}
                {team.isDecider && <span className="chip chip-purple">决定权</span>}
                {team.isActive && <span className="chip chip-active">行动方</span>}
              </div>
            </div>
            <div className="score-values">
              <div className="score-value">
                <span className="score-label">VP</span>
                <strong data-testid={`vp-${team.team}`}>{team.vp}</strong>
              </div>
              <div className="score-value">
                <span className="score-label">CP</span>
                <strong data-testid={`cp-${team.team}`}>{team.cp}</strong>
              </div>
              <div className="score-meta">
                <span>Ready {team.readyCount}</span>
                <span>未部署 {team.undeployedCount}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
