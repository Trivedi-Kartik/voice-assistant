import { useState } from "react";
import { useDictionary } from "../i18n";
import { useAppStore, type MicState } from "../state/store";
import { voiceCopy } from "../i18n/voiceCopy";
import { MicButton } from "./MicButton";
import { ConversationView } from "./ConversationView";

import { Landscape } from "./Landscape";
import { useVoiceStatus } from "./VoicePreview";
import { voiceLabels } from "../i18n/voiceLabels";

const icons = [
  "M4 5h16v14H4zM4 9h16M7 7h.2",
  "M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20q2 2 4 0",
  "M19 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM17 15l4 5",
];

export function VoiceHome({ micState, turns, stepLabel, onToggle }: {
  micState: MicState;
  turns: { role: "user" | "assistant"; text: string }[];
  stepLabel?: string;
  onToggle: () => void;
}) {
  const t = useDictionary();
  const language = useAppStore(s => s.language);
  const voice = useVoiceStatus(language);
  const [title, tryLabel, refresh, ...examples] = voiceCopy(language);
  const [alternate, setAlternate] = useState(false);
  const active = micState !== "idle";
  const chat = turns.length > 0;
  const stateText = micState === "thinking" && stepLabel ? stepLabel : t.orbLabels[micState];
  return <main className={`voice-home${chat ? " has-turns" : ""}`} data-state={micState}>
    {chat ? <ConversationView turns={turns}/> : <Landscape/>}
    <div className="voice-controls">
      <MicButton micState={micState} onClick={onToggle}/>
      <div className={`orb-label${active ? " active" : ""}`} role="status" aria-live="polite">
        <strong>{active ? stateText : chat ? t.micButton.startTalking : title}</strong>
        {!active && !chat && voice !== "ready" && <span>{voiceLabels(language).status[voice]}</span>}
        <span>{active ? t.micButton.stopTalking : !chat && t.micButton.startTalking} <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>Space</kbd></span>
      </div>
    </div>
    {!chat && <section className="voice-ideas">
      <div className="ideas-heading">
        <h2>{tryLabel}</h2>
        <button type="button" className="refresh-examples" aria-label={refresh} title={refresh} onClick={() => setAlternate(v => !v)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 9a8.5 8.5 0 1 0 0 6M20 4v5h-5"/></svg>
        </button>
      </div>
      <ul aria-live="polite">{examples.slice(alternate ? 3 : 0, alternate ? 6 : 3).map((example, i) =>
        <li className="voice-example" key={example}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[i]}/></svg>
          <span>“{example}”</span>
        </li>)}</ul>
    </section>}
  </main>;
}
