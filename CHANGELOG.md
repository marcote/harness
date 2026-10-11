# Changelog

## 0.2.0 (2026-10-11)

### Changed

- Gate figures are drawn by `harness render` from the spec and plan data, as inline SVG that follows the page theme. The
  spec page shows a traceability map (outcomes, scenarios, requirement areas) with an outcome no scenario reaches and a
  scenario without a requirement highlighted. The plan page shows the waves with the critical path highlighted.
- harness no longer needs interfig: `tools.interfig`, `schemas/figure.schema.json`, the figure step check in lint L3
  and the later rule P8 are gone. A `figures` field in an older spec is ignored.

### Fixed

- No gate page ever showed its figure: onboard never set the interfig path, the spec agent wrote figures with only step
  ids, and the harness's own spec sits outside `harness/specs`. `harness render` now takes the repo root from the CLI.

### Docs

- README rewritten for a public repo: why, quick start, a walk through one feature, what a run does, levels, learning
  loop. MIT LICENSE added.

## 0.1.0 (2026-10-11)

First version. Each decision behind it is in `specs/harness/` (intent rounds R1–R85, requirements up to R189, plan items
W1–W55).

### Pipeline

- `/harness:onboard`: constitution from the baseline, detected repo facts and the user's answers; allow rules for a run; `sync`
  adds the rules a newer harness needs to an onboarded repo.
- `/harness:spec`: grilling rounds, cited requirements, spec lint, a fidelity judge per requirement, a coverage critic, gate 1.
  A change to a delivered spec starts a new spec.
- `/harness:plan`: fresh-context planner, plan lint (P1–P14), `flags` for departures and gaps, gate 2.
- `/harness:run`: run workflow with waves by `depends_on`, a git worktree per item, review with refuters, fix rounds, breaker
  and adjudicator, merge into a spec branch, final review and fix wave, audit, finish onto trunk, retro and report. Resume from
  the ledger, including a stop the user allows.
- Learning loop: retro signals, proposer, proposals at the gates, backlog memory, harness dictations from accepted proposals.

### Validation

- Smoke 1 (headless lite run), smoke 2 (interactive spec and plan), smoke 3 (default permission mode, a change on a delivered
  spec), smoke 4 (auto mode, onboard sync): each passed end to end, and every defect found was fixed with a test.
- Reviews 1–4: general review, data loss and tokens, user-journey walkthrough, the smoke 3 fixes with an independent reviewer.
- Smoke 4 numbers: full cycle 8.5 min, planner 55 s, run 1 min 40 s.
- 96 tests (`npm test`).
