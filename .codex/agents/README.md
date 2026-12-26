# Karvix development roles

These project profiles are available for delegation in Codex sessions that load this trusted workspace. They do not run continuously. The main session owns architecture decisions, task assignment, integration and the final evidence record.

| Role | Preferred model | Assignment |
|---|---|---|
| [architect](architect.toml) | gpt-6.3-astra (high) | Review cross-package designs and tradeoffs before implementation. |
| [project-manager](project-manager.toml) | gpt-6-luna (medium) | Break the approved roadmap into testable tasks and identify blockers. |
| [backend-developer](backend-developer.toml) | gpt-6.2-sol (medium) | Implement scoped backend changes in server/src. |
| [frontend-developer](frontend-developer.toml) | gpt-6.2-sol (medium) | Implement desktop UX and accessibility in agent/src/renderer. |
| [voice-engineer](voice-engineer.toml) | gpt-6.2-sol (high) | Implement microphone, speech recognition, playback and interruption changes. |
| [ai-engineer](ai-engineer.toml) | gpt-6.2-sol (high) | Implement planner, inference and model usage changes. |
| [database-engineer](database-engineer.toml) | gpt-6.2-sol (high) | Implement scoped database and persistence changes with disposable stores. |
| [qa-engineer](qa-engineer.toml) | gpt-6.1-terra (high) | Independently reproduce defects and design outcome-based tests. |
| [security-reviewer](security-reviewer.toml) | gpt-6.3-astra (high) | Audit identity, sensitive data, permissions and application boundaries. |
| [performance-reviewer](performance-reviewer.toml) | gpt-6.2-sol (medium) | Review latency, resource use and inference costs against comparable baselines. |
| [release-manager](release-manager.toml) | gpt-6-luna (medium) | Check release readiness against evidence and outstanding risks. |

## Existing specialist reviews

- [contract-sync-checker](contract-sync-checker.toml) compares the server and desktop contracts.
- [tool-safety-reviewer](tool-safety-reviewer.toml) checks action and confirmation boundaries.
- [migration-reviewer](migration-reviewer.toml) reviews schema migrations.

## Example assignment

> Have voice-engineer fix delayed Stop in the playback module. Assign qa-engineer the interruption tests independently. Ask performance-reviewer to compare first-audio and Stop latency. Keep integration and the evidence log with the lead.

Use only the roles the task needs. Give each writer a separate set of files. Run shared fixtures serially. Keep independent tests tied to observable outcomes. Record the model and scope of any review and distinguish checks of excerpts from full repository reviews. The reviewers' read-only instructions do not change sandbox permissions.

Inspect active threads with `/subagents` in Codex CLI. If a preferred model is unavailable, use an available model and disclose the substitution. Model preferences here apply to development work only and do not change Karvix's inference providers.
