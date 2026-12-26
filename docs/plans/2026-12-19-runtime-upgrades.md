# Plan: Node 24 and Electron 45 runtime validation (2026-12-19)

## Goal
Upgrade supported runtimes without changing model, data or release settings. Establish comparable isolated Linux workflow results before and after.

## Facts checked
- `cat server/Dockerfile` lines 1 and 25 use Node 20 Alpine and install OpenSSL before Prisma. `head -23 server/package.json` line 7 permits Node 20.
- `head -52 agent/package.json` devDependencies include Electron 32. `head -44 .github/workflows/desktop.yml` sets Node 20. [Electron 45.8.0](https://releases.electronjs.org/release/v45.8.0) is stable. Compatibility with native voice modules unverified.
- `tail -54 agent/eval/ui-local-fixture.sh` uses disposable services and scripted inference. Local Node is 24.23.0.

## Cases
Existing and clean installs, missing binary or registry, Linux and Windows CI, native voice, auth, disconnected or busy fixture, old clients, concurrent tests, failed builds and rollback. No schema, tenancy or network contract changes. Run fixtures serially with synthetic input. Never publish during testing.

## Options (at least 2, usually 3)
1. Change server alone, two lines, leaves desktop on unsupported runtime.
2. Upgrade both independently, lock installs, retain renderer and voice APIs. Tens of source lines plus npm lock updates, no new inference charges or migration. Risk of native module or packaging incompatibility.
3. Rewrite desktop, thousands of lines and platform regressions without resolving backend runtime.

## Decision
Choose 2, validate a staged install first. Restore package manifests and existing installed dependencies if the candidate cannot run. Leave upgrades to unrelated libraries for separate tests.

## Changes
- [x] Candidate typecheck caught asynchronous clipboard reads in both tools. Await reads and writes, retain existing consent and truncation, test with a synthetic clipboard and rejected writes. No real clipboard access.
- [x] Node 24 Alpine, deterministic installs and matching CI runtime.
- [x] Pin Electron 45.8.0 after testing, update setup notes and lockfiles.

## Verification
- [x] Docker regression tests and Electron version check failed before the upgrade. Both package checks passed. See [evidence](../testing/EVIDENCE.md) for Linux and container runs. CI configuration was inspected locally, hosted CI was not run.
- [ ] Installed Windows and Linux release builds and live microphones remain separate gates.

## Risks and open questions

### Review and test ownership

The lead owns cross-package design, staging and integration. A separate coding model authored the container tests. Safety and contract reviewers assessed the clipboard changes independently. Use a separate model for review when useful, but require executable assertions and independently observed outcomes. A second model agreeing with the author is insufficient evidence.

Keep the renderer behind the existing preload boundary. Desktop tools own local effects and the backend owns per-user policy and orchestration. Neither a test model nor an additional provider gets credentials or access to production services for routine verification.
Do not infer live model quality from local fixtures. Provider keys are unnecessary. Roll back by reverting the runtime change and rebuilding from the previous lock, never auto-release.
