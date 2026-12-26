import { useEffect, useState } from "react";
import type { ActivityItem } from "../../shared/activity";
import { useAppStore } from "../state/store";
import { activityActionLabel, activityCopy } from "../i18n/activityCopy";
import { useDictionary } from "../i18n";
import { PanelDialog } from "./PanelDialog";

type LoadState =
  | { status: "loading" | "error" }
  | { status: "loaded"; items: ActivityItem[] };

export function ActivityPanel({ onClose }: { onClose: () => void }) {
  const language = useAppStore(s => s.language);
  const t = activityCopy(language);
  const { help } = useDictionary();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let current = true;
    async function fetchActivity() {
      try {
        const items = await window.jarvis.auth.getActivity();
        if (current) setState({ status: "loaded", items });
      } catch {
        if (current) setState({ status: "error" });
      }
    }
    void fetchActivity();
    return () => { current = false; };
  }, [attempt]);

  const dateFormat = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <PanelDialog className="help-panel activity-panel" title={t.title} onClose={onClose}>
      <div className="panel-scroll">
        <h2>{t.title}</h2>
        {state.status === "loading" && <p role="status">{t.loading}</p>}
        {state.status === "error" && <>
          <p role="alert">{t.unavailable}</p>
          <button type="button" className="link-button" onClick={() => {
            setState({ status: "loading" });
            setAttempt(value => value + 1);
          }}>{t.retry}</button>
        </>}
        {state.status === "loaded" && (state.items.length === 0
          ? <p role="status">{t.empty}</p>
          : <>
            {state.items.some(item => item.outcome !== "completed" && !item.answered) && <p className="hint">{t.recovery}</p>}
            <ol className="activity-list">
              {state.items.map(item => <li key={item.id} className="settings-card">
                <div className="activity-heading">
                  <h3 className="settings-card-title">{item.answered ? t.answered : t[item.outcome]}</h3>
                  <time dateTime={item.startedAt}>{dateFormat.format(new Date(item.startedAt))}</time>
                </div>
                {item.actions.length > 0 && <ul className="activity-actions">
                  {item.actions.map(({ name, ok }, index) => <li key={index}>
                    <span>{activityActionLabel(language, name)}</span>
                    <span>{ok === true ? t.reportedSuccess : ok === false ? t.reportedFailure : t.noResult}</span>
                  </li>)}
                </ul>}
                {item.truncated && <p className="hint">{t.truncated}</p>}
              </li>)}
            </ol>
          </>)}
      </div>
      <button className="link-button" type="button" onClick={onClose}>{help.close}</button>
    </PanelDialog>
  );
}
