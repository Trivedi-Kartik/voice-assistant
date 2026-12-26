# Plan: slow answers, spoken "Stop", misheard words as addresses  (2026-12-25)

## Goal
The owner asked for these three before installing the app. Each showed up in the 24 December real-app runs.

## Facts checked
- `llm.ts` builds `new Groq({ apiKey })`. SDK default: 2 retries, waiting for `retry-after` up to 60 s each (`groq-sdk/core.js` 390-420), before our own loop or the key pool sees the 429. `stt.ts` allows 1 such retry.
- `groqPool.ts` marks a key exhausted for one hour after any 429, also a per-minute one.
- In the slow run the chat model started a second `pc_task` after a 28 s one; no reply after 90 s.
- `stopKeywordModel.ts` tries the download 3 times at launch, then never again; a crashed worker is not restarted either.
- "blue kettle price" heard as "prize" became `localhost:8888/blue-kettle-prize`: the model builds a path from spoken words.

## Options
1. Slow: (a) buy a higher tier: not the owner's wish; (b) **chosen**: no SDK waiting, switch key at once, remember the real wait, and no second long task in one turn.
2. Stop: (a) ship the model in the installer (about 17 MB archive, new packaging); (b) **chosen**: keep trying in the background with growing pauses.
3. Addresses: (a) refuse every path the user did not say: breaks `/wiki/...`, `/cart`; (b) **chosen**: only a single made-up segment of two or more of the user's own words, without "slash" said. The chat model is sent to `pc_task` to look on the site; the first `web_open` of a task opens the front page.

## Cases
All keys limited; one key; own key; unknown wait; connection drop and 5xx (one retry); STT stall. Download fails for hours; worker crash; download disabled. "slash order"; `/cart`; `/wiki/Albert_Einstein`; a listed link later in a task; other languages.

## Added while testing
- Voice: 20 s limit too short on a busy PC, a stuck sentence blocked later ones, no second try after a crash, crash count never reset.
- Sign-in: the hosted server sleeps; first answer took 29 s and was a 503. Options: retry the sign-in (a sign-up could be sent twice) or **chosen**: wait on `/ready`, then send it once.
- A test window was taken for the real app: test windows now carry a label.

- 26 December: a Spanish answer said "1499 rublos" for "1499 rupees". Not seen again in 25 direct tries, so a prompt rule could not be shown to help. **Chosen**: compare equal numbers in the answer and its source, and put the source's currency back, in the PC task's result and the final reply. Review showed weights, decoy prices and conversions could be changed wrongly, so it acts only with one currency on each side, and never on a question.

## Verification
Tests red first, mutations on the pool and the address rule, `npm run verify`, all personas on the real app.
