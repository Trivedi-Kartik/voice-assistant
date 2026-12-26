#!/usr/bin/env bash
# Real voice path against REAL Groq (Whisper STT + chat model), with a disposable Postgres and Redis. Nothing durable is touched.
# Requires an isolated test Groq credential supplied by the environment and a local Kokoro model.
# Postgres and Redis run in disposable containers. The launcher never loads repository environment files.
set -euo pipefail
: "${KOKORO_DIR:?Set KOKORO_DIR to the installed Kokoro model directory}"
: "${KARVIX_TEST_GROQ_API_KEY:?Set an isolated test Groq key in the process environment}"
which_test=${1:-matrix}
case "$which_test" in matrix|basic|personas|routinesui|routinespersona|browsing|activity) ;; *) echo "Expected matrix, basic, personas, routinesui routinespersona, browsing or activity" >&2; exit 2 ;; esac
agent=$(cd -- "$(dirname -- "$0")/.." && pwd)
server="$agent/../server"
artifacts=$(mktemp -d /tmp/karvix-voice-groq.XXXXXX)
db="karvix-vg-pg-$$"; cache="karvix-vg-redis-$$"; pids=()
cleanup() { for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done; docker stop "$db" "$cache" >/dev/null 2>&1 || true; }
trap cleanup EXIT
mkdir -p "$artifacts/prisma"; cp "$server/prisma/schema.prisma" "$artifacts/prisma/"; cp -r "$server/prisma/migrations" "$artifacts/prisma/"
docker run --rm -d --name "$db" -e POSTGRES_USER=fixture -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=karvix_test -p 127.0.0.1::5432 pgvector/pgvector:pg16 >/dev/null
docker run --rm -d --name "$cache" -p 127.0.0.1::6379 redis:7-alpine >/dev/null
export DATABASE_URL="postgresql://fixture:fixture@$(docker port "$db" 5432)/karvix_test"
export REDIS_URL="redis://$(docker port "$cache" 6379)"
export SENTRY_DSN= GOOGLE_TTS_API_KEY= DEBUG_DUMP_FAILED_AUDIO= VISION_CLICK_ENABLED=
export JWT_SECRET=fixture-only BYOK_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
export DAILY_TURN_CAP=500 PC_TASK_DAILY_CAP=60
export PORT=18090 BIND_HOST=127.0.0.1
unset GROQ_BASE_URL
export DOTENV_CONFIG_PATH=/dev/null
export GROQ_API_KEY="$KARVIX_TEST_GROQ_API_KEY" GROQ_API_KEY_2="${KARVIX_TEST_GROQ_API_KEY_2:-}" GROQ_API_KEY_3="${KARVIX_TEST_GROQ_API_KEY_3:-}"
for _ in {1..25}; do docker exec "$db" pg_isready -U fixture -d karvix_test >/dev/null && break; sleep 1; done
(cd "$artifacts" && "$server/node_modules/.bin/prisma" migrate deploy --schema prisma/schema.prisma >/dev/null)
if (exec 3<>/dev/tcp/127.0.0.1/18090) 2>/dev/null; then echo "port 18090 is already in use (a stale server?). Stop it first."; exit 1; fi
(cd "$server" && npm run build >/dev/null)
(cd "$server" && exec node dist/index.js > "$artifacts/server.log" 2>&1) &   # exec: the pid we kill IS the server
pids+=("$!")
for _ in {1..30}; do curl -fsS --max-time 3 http://127.0.0.1:18090/ready >/dev/null 2>&1 && break; sleep 1; done
curl -fsS --max-time 3 http://127.0.0.1:18090/ready >/dev/null || { echo "server did not become ready"; tail -5 "$artifacts/server.log"; exit 1; }
echo "Run artifacts: $artifacts"
cd "$agent" && npm run build:main >/dev/null
script="e2e-voice-$which_test.js"
[[ "$which_test" != basic ]] || script=e2e-voice.js
[[ "$which_test" != routinesui ]] || script=ui-routines-live.js
[[ "$which_test" != routinespersona ]] || script=ui-routines-personas.js
[[ "$which_test" != browsing ]] || script=ui-browsing-personas.js
[[ "$which_test" != activity ]] || script=ui-activity-personas.js
set +e
if [[ "$which_test" == routinesui || "$which_test" == routinespersona || "$which_test" == browsing || "$which_test" == activity ]]; then
  # The REAL app window, driven by Playwright (it starts Electron itself), against the same disposable real-Groq server.
  E2E_DISPOSABLE=1 E2E_OUT="$artifacts" E2E_SERVER=http://127.0.0.1:18090 timeout 2700s node "eval/$script" 2>&1 | tee "$artifacts/voice.log"
else
E2E_DISPOSABLE=1 E2E_OUT="$artifacts" E2E_SERVER=http://127.0.0.1:18090 E2E_MODE=${E2E_MODE:-beta} timeout 240s node_modules/electron/dist/electron --no-sandbox "eval/$script" 2>&1 | tee "$artifacts/voice.log"
fi
statuses=("${PIPESTATUS[@]}")
result=${statuses[0]}
if (( result == 0 )); then result=${statuses[1]}; fi
if (( result == 0 )) && [[ "$which_test" == personas ]]; then
  # Electron can close early. Require an explicit, nonempty passing summary.
  node - "$artifacts/voice.log" <<'NODE'
const fs = require("node:fs");
const summaries = fs.readFileSync(process.argv[2], "utf8").split("\n").flatMap(line => {
  try {
    const item = JSON.parse(line);
    return typeof item.persona === "string" && Number.isInteger(item.passed) ? [item] : [];
  } catch { return []; }
});
const summary = summaries.at(-1);
process.exit(summary && summary.passed > 0 && summary.failed === 0 && summary.outOfScope === 0 ? 0 : 1);
NODE
  result=$?
fi
echo "RUNEXIT=$result"
exit "$result"
