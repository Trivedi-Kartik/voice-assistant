# Plan: V1 verified file changes (2026-12-20)

## Goal
Only report a successful PC file write after the device reads back the intended UTF-8 range. Stop on uncertainty without repeating the write or sending private bytes to a model.

## Facts checked
`head -75 agent/src/main/agent/skills.ts` lines 39–64 return success immediately after writeFile or appendFile. Append reads the entire previous document. `sed -n '280,327p' server/src/agent/runner.ts` only verifies planner-supplied expectations and can continue on a negative check. `sed -n '225,265p' server/src/toolLoop.ts` sends results to an outer model. The existing action response carries opaque data scoped to a task and request.

## Cases
Create, approved overwrite including truncation, append with and without LF or prior file, identical prior text, Unicode, empty string, malformed content, unsupported paths and modes, no approval, simultaneous changes, missing, truncated, replaced, wrong or unreadable output, lost reply, Stop, optional verification failure, legacy client, multiple tool calls and resumed approval. Check the changed range and exact final length. No claim of crash durability or detecting edits after the check.

## Options
1. Add a separate server verify call. Extra round trip and duplicated content. A substring already in the file can pass even after a dropped append.
2. Read back locally and return only a verified flag in existing request-scoped result data. No migration or extra model calls. Old clients without proof get an uncertainty notice even after a successful write. Choose this for privacy and bounded reads.

## Decision and changes
Device returns data.writeVerified === true only after matching the range and size. Use exclusive creation for absent targets. Preserve existing safety guards. Server ends uncertain file writes deterministically at both planner levels and closes any outstanding batch IDs. Deploy desktop first. Rollback server removes enforcement.

## Verification
Red first on real temporary files and injected failures, missing and invalid proof, false extra check, lost reply, cancelled work and outer-loop retries. Exercise actual disk and both packages, verify suites, safety mutation, contract and safety review. No personal files, production services or secrets.

## Review adjustment
The first version compared file identity only within the confirmed invocation. Bind the overwrite prompt to the original task, document, version and content in desktop memory, consume once and fail closed on replacement or deletion. Reject contradictory confirmation requests and strip extra device fields before planner use. Test changed files between prompt and answer and a malicious successful reply. Keep the wire format unchanged.
