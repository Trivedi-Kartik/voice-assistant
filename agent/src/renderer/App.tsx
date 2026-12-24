import { useEffect, useRef, useState } from "react";
import { useAppStore } from "./state/store";
import { MicCapture, isMicPermissionGranted } from "./audio/micCapture";
import { createTtsEngine } from "./audio/ttsPlayback";
import { voiceUnavailable } from "./i18n/voiceCopy";
import { voiceLabels } from "./i18n/voiceLabels";
import { SilenceDetector } from "./audio/silenceDetector";
import { SpokenStop } from "./audio/spokenStop";
import { ConsentScreen } from "./components/ConsentScreen";
import { LoginScreen } from "./components/LoginScreen";
import { StatusIndicator } from "./components/StatusIndicator";
import { VoiceHome } from "./components/VoiceHome";
import { stopVoicePreview } from "./components/VoicePreview";
import { KarvixMark } from "./components/KarvixMark";
import { SettingsPanel } from "./components/SettingsPanel";
import { HelpPanel } from "./components/HelpPanel";
import { ActivityPanel } from "./components/ActivityPanel";
import { activityCopy } from "./i18n/activityCopy";
import { AutomationPanel, type AutomationStepView } from "./components/AutomationPanel";
import { useDictionary } from "./i18n";

// Hard guard against continuous mode quietly becoming always-on listening:
// if the mic sits in a silence-resumed "listening" state this long with
// zero speech at all (never even arming the per-utterance silence timer),
// the whole session ends and the mic is released. See docs/ARCHITECTURE.md
// "Security / privacy" — this is the boundary that keeps this feature from
// being the always-on listening this project has deliberately avoided.
const SESSION_INACTIVITY_TIMEOUT_MS = 30_000;

export function App() {
  const t = useDictionary();
  const [consented, setConsented] = useState<boolean | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const activityTitle = useAppStore(s => activityCopy(s.language).title);
  const [micPermissionWarning, setMicPermissionWarning] = useState(false);
  const [automationActive, setAutomationActive] = useState(false);
  const [automationGoal, setAutomationGoal] = useState("");
  const [automationSteps, setAutomationSteps] = useState<AutomationStepView[]>([]);
  // Phase 1 slice 5: the most recent tool result's message, shown in place of
  // the generic "Thinking…" orb caption while a multi-step turn is running.
  // Ephemeral only — never pushed into `turns`/conversation history, so it
  // can never become the per-tool-call "chips" this project already tried
  // and removed for being noise (see docs/CHANGELOG.md).
  const [currentStepLabel, setCurrentStepLabel] = useState<string | undefined>(undefined);

  const {
    loggedIn,
    connectionStatus,
    micState,
    turns,
    lastError,
    setLoggedIn,
    setLanguage,
    setConnectionStatus,
    setMicState,
    pushTurn,
    setError,
  } = useAppStore();

  const micCapture = useRef(new MicCapture());
  const ttsEngine = useRef(createTtsEngine());
  const silenceDetector = useRef(new SilenceDetector());
  const spokenStop = useRef(new SpokenStop());
  const replyGeneration = useRef(0);
  // Whether a session is currently in flight — guards the race where the
  // user (or a connection/error event) ends the session while a reply is
  // still being spoken, so that callback doesn't resume listening into a
  // session that's already been stopped. Not store state — read inside
  // async closures (the TTS-then callback below) the same way this file
  // always reads useAppStore.getState() directly instead of a destructured
  // value in a handler, to avoid stale-closure/re-render races.
  const sessionActive = useRef(false);
  // Incremented every time a session starts. A TTS promise from an earlier session can resolve late
  // (e.g. after the last sentence ends) once a NEW session is already active — without this it would
  // start a second recorder/stream on top of the new one.
  const sessionGeneration = useRef(0);
  const sessionInactivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Same stale-closure hazard as sessionActive above, and it actually bit
  // here: toggleMic is handed to hotkey.onPress inside a mount-only effect,
  // so a plain `automationActive` read there is frozen at its initial
  // (false) value forever — the hotkey could never actually cancel a running
  // automation. Mirrored into a ref on every change instead.
  const automationActiveRef = useRef(false);

  const KEPT_TASK_MS = 60_000; // as long as the server keeps an approval open
  function armSessionInactivityTimer() {
    if (sessionInactivityTimer.current !== null) clearTimeout(sessionInactivityTimer.current);
    sessionInactivityTimer.current = setTimeout(endSession, SESSION_INACTIVITY_TIMEOUT_MS);
  }

  // Starts recording — used both for the initial hotkey press and to resume
  // listening after each reply, so a multi-step task never needs the hotkey
  // pressed again mid-task. Every session is continuous; there is no
  // single-shot mode.
  async function startListening() {
    const generation = sessionGeneration.current;
    stopVoicePreview();
    setMicState("listening");
    window.jarvis.conversation.setActive(true);
    try {
      await micCapture.current.start(() => {
        setMicPermissionWarning(true);
        endSession();
      });
    } catch (err) {
      // Previously an unhandled rejection: micState stayed "listening", sessionActive stayed true and
      // main's conversationActive stayed true (blocking auto-update) until the app was restarted.
      console.error("[mic] couldn't start recording", err);
      setError({ code: "internal", message: "Couldn't start recording — check your microphone and try again." });
      endSession();
      return;
    }

    if (!sessionActive.current || generation !== sessionGeneration.current) return;

    const stream = micCapture.current.getStream();
    if (stream) {
      silenceDetector.current.start(stream, () => micCapture.current.stop());
    }
    armSessionInactivityTimer();
  }

  // End the session without submitting a partial utterance. Also send task_cancel
  // to drop audio already buffered by the server and cancel any in-flight work.
  function endSession(options?: { keepTask?: boolean }) {
    if (sessionInactivityTimer.current !== null) {
      clearTimeout(sessionInactivityTimer.current);
      sessionInactivityTimer.current = null;
    }
    sessionActive.current = false;
    spokenStop.current.stop();
    silenceDetector.current.stop();
    micCapture.current.discard();
    ttsEngine.current.stop();
    if (automationActiveRef.current) window.jarvis.conversation.cancelAutomation();
    // keepTask: only the voice failed. The question is on screen and the task still waits for the user's yes.
    if (!options?.keepTask) window.jarvis.conversation.cancelTask();
    // Not for ever: an old question must not take a later, unrelated request as its answer.
    else sessionInactivityTimer.current = setTimeout(endSession, KEPT_TASK_MS);
    setMicState("idle");
    setCurrentStepLabel(undefined);
    window.jarvis.conversation.setActive(false);
  }

  // Single toggle used by BOTH the hotkey and the mic button, so there is one
  // source of truth for "are we currently recording" — reads the store directly
  // (not the destructured `micState` above) since this is called from an event
  // handler registered once on mount, where a closed-over value would go stale.
  function toggleMic() {
    // A computer-use task runs independently of mic state (it's driven by
    // spoken risk-confirmations between server-side steps, not by active
    // recording) — pressing the hotkey/mic button while one is running
    // always means "stop the automation," same "one control, one meaning"
    // precedent as endSession() below.
    if (automationActiveRef.current) {
      endSession();
      return;
    }

    const current = useAppStore.getState().micState;

    if (current === "idle") {
      if (useAppStore.getState().lastError?.code === "voice_unavailable") setError(null);
      sessionActive.current = true;
      sessionGeneration.current += 1;
      startListening();
      return;
    }

    // Pressing at ANY point (listening/thinking/speaking) always means
    // "stop everything" — one control, one meaning.
    endSession();
  }

  useEffect(() => {
    window.jarvis.consent.hasConsented().then(setConsented);
    window.jarvis.auth.getSession().then((s) => {
      setLoggedIn(s.loggedIn);
      setLanguage(s.language);
    });

    isMicPermissionGranted().then((granted) => setMicPermissionWarning(!granted));

    window.jarvis.auth.onSessionChanged((s) => {
      setShowActivity(false);
      setLoggedIn(s.loggedIn);
      if (!s.loggedIn) {
        // Logout mid-session used to leave the recorder running and the old transcript on screen.
        endSession();
        useAppStore.getState().resetConversation();
      }
    });
    window.jarvis.connection.onStatus((status) => {
      setConnectionStatus(status);
      // If the connection itself is the problem, no server response
      // (transcript/assistant_text/error) is ever coming to reset micState —
      // without this, an in-flight turn gets stuck showing "listening"/
      // "thinking" forever, and audio_chunk/audio_end silently no-op into a
      // dead socket with zero feedback to the user.
      if (status === "reconnecting" || status === "error") {
        if (useAppStore.getState().micState !== "idle") {
          endSession();
        }
      }
    });

    window.jarvis.conversation.onTranscript((text) => {
      pushTurn({ role: "user", text });
      setMicState("thinking");
      setCurrentStepLabel(undefined);
      // A real utterance made it all the way to a transcript — the
      // inactivity timer (armed in startListening for "nothing said at
      // all") is no longer the relevant risk for this listening period.
      // It gets re-armed on the next resumed startListening() call anyway.
      if (sessionInactivityTimer.current !== null) {
        clearTimeout(sessionInactivityTimer.current);
        sessionInactivityTimer.current = null;
      }
    });

    // Ignore optional server audio. Replies always use the installed local voice.
    window.jarvis.conversation.onAssistantText((text) => {
      pushTurn({ role: "assistant", text });
      setCurrentStepLabel(undefined);
      // A reply that was already in flight when the user pressed stop is still shown, but not spoken
      // (and doesn't flip the orb to "speaking" after the user ended the session).
      if (!sessionActive.current) {
        setMicState("idle");
        window.jarvis.conversation.setActive(false);
        return;
      }
      setMicState("speaking");
      const generation = sessionGeneration.current;
      const reply = ++replyGeneration.current;
      const language = useAppStore.getState().language;
      spokenStop.current.stop();
      if (language === "en" && !/\bstop\b/i.test(text)) void spokenStop.current.listen(endSession);
      const playback = ttsEngine.current.speak(text, language);
      playback.then(() => {
        if (generation !== sessionGeneration.current || reply !== replyGeneration.current) return;
        spokenStop.current.stop();
        // Guards the race where the user manually ended the session (or it
        // was ended by a connection/error event) while this reply was still
        // being spoken — without this check, this callback would resume
        // listening right after a session the user already stopped.
        if (sessionActive.current) {
          startListening();
          return;
        }
        setMicState("idle");
        window.jarvis.conversation.setActive(false);
      }).catch(() => {
        if (sessionActive.current && generation === sessionGeneration.current && reply === replyGeneration.current) {
          // Still downloading is not a fault, so say that instead.
          void window.jarvis.voice.status(language).catch(() => "unavailable" as const).then((status) =>
            setError({ code: "voice_unavailable", message: status === "preparing" || status === "unsupported" ? voiceLabels(language).status[status] : voiceUnavailable(language) }));
          endSession({ keepTask: true });
        }
      });
    });

    window.jarvis.conversation.onError((payload) => {
      setError(payload);
      endSession();
    });

    window.jarvis.conversation.onAutomationStart((payload) => {
      automationActiveRef.current = true;
      setAutomationActive(true);
      setAutomationGoal(payload.goal);
      setAutomationSteps([]);
    });
    window.jarvis.conversation.onAutomationStep((payload) => {
      setAutomationSteps((steps) => [...steps, { description: payload.message, risk: payload.action.risk, ok: payload.ok }]);
    });
    window.jarvis.conversation.onAutomationStop(() => {
      automationActiveRef.current = false;
      setAutomationActive(false);
    });

    // Phase 1 slice 5: this event already existed and was already being sent
    // from main/index.ts after every client-dispatched tool call resolves —
    // it just had zero listeners since the old activity-chips UI that used
    // it was removed. Reconnecting it here, to the ephemeral orb caption
    // only, not to conversation history.
    window.jarvis.conversation.onToolActivity(({ result }) => {
      setCurrentStepLabel(result.message);
    });

    window.jarvis.hotkey.onPress(toggleMic);
    const stopCapture = spokenStop.current;
    return () => stopCapture.stop();
    // Registered once on mount — main process is the single source of truth for
    // these events for the lifetime of the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (consented === null || loggedIn === null) {
    return <div className="app-loading" role="status"><KarvixMark />{t.app.loading}</div>;
  }

  if (!consented) {
    return <ConsentScreen onAccept={() => setConsented(true)} />;
  }

  if (!loggedIn) {
    return <LoginScreen />;
  }

  return (
    <>
      <div className="app-shell workspace">
        <header>
          <div className="brand"><KarvixMark />Karvix</div>
          <StatusIndicator
            connectionStatus={connectionStatus}
            onRetry={() => window.jarvis.connection.retryNow()}
          />
          <div className="header-links">
            <button type="button" aria-label={activityTitle} title={activityTitle} onClick={() => setShowActivity(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            </button>
            <button type="button" aria-label={t.app.whatCanIAsk} title={t.app.whatCanIAsk} onClick={() => setShowHelp(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2.2c-1.3 1-2 1.2-2 2.8M12 17h.01"/></svg>
            </button>
            <button type="button" aria-label={t.app.settingsLink} title={t.app.settingsLink} onClick={() => setShowSettings(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m5 0h9M3 17h9m5 0h4"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/></svg>
            </button>
          </div>
        </header>

        {micPermissionWarning && (
          <div className="warning-banner">
            {t.app.micBlocked}{" "}
            <button className="link-button" onClick={() => window.jarvis.shell.openMicSettings()}>
              {t.app.openMicSettings}
            </button>
          </div>
        )}

        {lastError && <div className="error-banner">{lastError.message}</div>}

        <VoiceHome micState={micState} turns={turns} stepLabel={currentStepLabel} onToggle={toggleMic} />

        {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
        {showHelp && <HelpPanel onClose={() => setShowHelp(false)} />}
        {showActivity && <ActivityPanel onClose={() => setShowActivity(false)} />}
        {automationActive && (
          <AutomationPanel
            goal={automationGoal}
            steps={automationSteps}
            onStop={endSession}
          />
        )}
      </div>
    </>
  );
}
