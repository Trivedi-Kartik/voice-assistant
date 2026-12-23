import { useEffect, useRef, useState } from "react";
import type { VoiceStatus } from "../../shared/voiceStatus";
import { createTtsEngine } from "../audio/ttsPlayback";
import { voiceLabels } from "../i18n/voiceLabels";
import { useAppStore } from "../state/store";

export function useVoiceStatus(language: string): VoiceStatus {
  const [snapshot, setSnapshot] = useState<{ language: string; status: VoiceStatus }>();
  useEffect(() => {
    const voice = window.jarvis?.voice;
    if (!voice?.onStatusChanged) return;
    let version = 0;
    async function refresh() {
      const current = ++version;
      const status = await voice.status(language).catch(() => "unavailable" as const);
      if (current === version) setSnapshot({ language, status });
    }
    const unsubscribe = voice.onStatusChanged(() => void refresh());
    void refresh();
    return () => { version++; unsubscribe(); };
  }, [language]);
  return snapshot?.language === language ? snapshot.status : "preparing";
}

// Reuse a single local audio context across Settings visits.
const engine = createTtsEngine();
export function stopVoicePreview() { engine.stop(); }

export function VoicePreview({ language }: { language: string }) {
  const voice = voiceLabels(language);
  const status = useVoiceStatus(language);
  const idle = useAppStore(state => state.micState === "idle");
  const [state, setState] = useState<"idle" | "playing" | "failed">("idle");
  const generation = useRef(0);

  useEffect(() => {
    setState("idle");
    return () => {
      generation.current++;
      stopVoicePreview();
    };
  }, [language, status, idle]);

  async function toggle() {
    const ticket = ++generation.current;
    if (state === "playing") {
      stopVoicePreview();
      setState("idle");
      return;
    }
    setState("playing");
    try {
      await engine.speak(voice.phrase, language);
      if (generation.current === ticket) setState("idle");
    } catch {
      if (generation.current === ticket) setState("failed");
    }
  }

  return (
    <section className="settings-card voice-preview">
      <h3 className="settings-card-title" id="settings-voice" tabIndex={-1}>{voice.title}</h3>
      {state === "failed"
        ? <p className="error-banner" role="alert">{voice.status.unavailable}</p>
        : <p className="hint" role="status">{voice.status[status]}</p>}
      <button className="cta" type="button" onClick={toggle} disabled={!idle || status !== "ready"}>
        {state === "playing" ? voice.stop : voice.preview}
      </button>
    </section>
  );
}
