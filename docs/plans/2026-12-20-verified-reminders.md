# Plan for verified reminders

Check the saved reminder ID, message and due time before confirming scheduling.

## Facts

`agent/src/main/reminders/reminderStore.ts` returns the proposed object immediately after setting the array. `agent/src/main/tools/setReminder.ts` treats that return as success. `server/src/toolLoop.ts` uses generic device success for direct commands and lets the model interpret failures in the regular loop. The scheduler already reads pending entries from the same local store.

## Options and decision

Local readback uses the real scheduler store and adds one disk read. A separate server check adds a round trip and duplicates data in transit. Choose local readback and return a literal verification flag in existing result data. Keep the existing relative delay and disk format.

## Cases and tests

Cover good writes, duplicate reminder text with different IDs, a missing or changed row, duplicate IDs, I/O failure, lost reply, missing evidence from an older client, and both reasoning and direct command paths. Use a disposable real store and fault injection. On missing proof, stop the current turn and suppress remaining calls to avoid automatic retries. Successful modeled calls can continue a multi-step request. Update desktop before enforcing proof on the server. Combining file and reminder steps and retrying just one from Activity remain later workflow work.

Run red tests first, both verify suites, the WebSocket test, a scratch mutation and the contract and safety reviews. Check scheduler input from the real persisted file. Record delivery limitations separately.

Review adjustment. Use the same receipt check for the invocation audit status and the user reply. Refuse modeled reminder calls on devices that did not offer the tool. Add a regression for each.
