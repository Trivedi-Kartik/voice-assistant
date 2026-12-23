# Plan: Reusable Codex roles (2026-12-19)

## Goal
Make specialist assignments repeatable without changing the app or granting extra access.

## Facts checked
`ls -la .codex/agents; head -17 .codex/agents/*.toml` shows three existing reviewers with name, description and developer_instructions at lines 1–3. Codex CLI 0.177.4 and Python 3.12 are available. [Custom roles](https://developers.openai.com/codex/subagents/) support model and reasoning preferences.

## Cases
Missing or duplicate roles, invalid TOML, unsupported model, overlapping file ownership, untrusted project, unavailable provider, failed review and rollback. No service or tenant data needed.

## Options (at least 2, usually 3)
1. Document assignments only. One file, no calls, manual role recreation each session.
2. Add eleven project TOMLs and an index. More files, no migrations or automatic calls, needs compatible clients.

## Decision
Use option 2. Preserve reviewers. Delegate only useful scoped assignments. Revert by removing only new definitions and their index.

## Changes
Add named profiles and a guide with ownership, model and test expectations.

## Verification
Check the initial listing for absent names. Parse all role files, compare names to filenames, validate model fields, and check installed CLI discovery if available. Never run a paid prompt just to test loading.

## Risks and open questions
Roles inherit permissions. Client discovery and model availability can differ across sessions.
