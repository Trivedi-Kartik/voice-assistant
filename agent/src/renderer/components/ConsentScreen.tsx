import { useState } from "react";
import { Landscape } from "./Landscape";
import { KarvixMark } from "./KarvixMark";
import { useDictionary } from "../i18n";

// Explicit, affirmative first-run consent — separate from the OS mic-permission
// dialog. Required before this product goes live to real users. See
// docs/ARCHITECTURE.md "Security / privacy".
export function ConsentScreen({ onAccept }: { onAccept: () => void }) {
  const [accepting, setAccepting] = useState(false);
  const [allowScreen, setAllowScreen] = useState(false);
  const [error, setError] = useState("");
  const t = useDictionary();

  async function accept() {
    setAccepting(true);
    setError("");
    let recording = false;
    try {
      // A restart between writes must leave access off, even on a reset profile.
      const permission = window.jarvis.screenPermission;
      if (await permission.set(false) !== false) throw new Error();
      recording = true;
      await window.jarvis.consent.record();
      recording = false;
      if (allowScreen && await permission.set(true) !== true) throw new Error();
    } catch {
      setError(recording ? t.login.genericError : t.settings.permissionError);
      setAccepting(false);
      return;
    }
    onAccept();
  }

  return (
    <div className="consent-screen">
      <Landscape />
      <div className="glass">
        <div className="brand"><KarvixMark />Karvix</div>
        <h1>{t.consent.heading}</h1>
        <ul>
          {t.consent.bullets.map((bullet, i) => (
            <li key={i}>{bullet}</li>
          ))}
        </ul>
        <div className="screen-choice">
          <label>
            <input type="checkbox" checked={allowScreen} disabled={accepting}
              aria-describedby="screen-choice-hint" onChange={event => setAllowScreen(event.target.checked)} />
            {t.settings.screenPermOn}
          </label>
          <p id="screen-choice-hint">{t.settings.screenPermHint}</p>
        </div>
        {error && <p role="alert" className="error-banner">{error}</p>}
        <button onClick={accept} disabled={accepting} aria-busy={accepting}>
          {t.consent.accept}
        </button>
        <p className="hint">
          <button type="button" className="link-button" onClick={() => window.jarvis.shell.openPrivacyPolicy()}>
            {t.consent.privacyPolicyLink}
          </button>
        </p>
      </div>
    </div>
  );
}
