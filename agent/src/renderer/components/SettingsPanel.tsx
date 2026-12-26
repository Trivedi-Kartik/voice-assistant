import { useEffect, useState } from "react";
import { KarvixMark } from "./KarvixMark";
import { PanelDialog } from "./PanelDialog";
import { UsageCard, usageLabels } from "./UsageCard";
import { MemoryCard } from "./MemoryCard";
import { memoryLabels } from "../../shared/memoryLabels";
import { VoicePreview } from "./VoicePreview";
import { voiceLabels } from "../i18n/voiceLabels";
import { settingsJump, themeLabels } from "../i18n/voiceCopy";
import { chooseTheme, theme } from "../theme";
import { useAppStore } from "../state/store";
import { SUPPORTED_LANGUAGES, LANGUAGE_NATIVE_NAMES } from "../i18n/languages";
import { useDictionary } from "../i18n";

interface CustomApp {
  name: string;
  openCommand: string;
  processName?: string;
}

// BYOK escape valve: lets a user who's hit the shared daily cap add their own Groq
// key instead — no billing/Stripe needed in v1. See docs/ARCHITECTURE.md "Cost
// control".
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [apiKey, setApiKey] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [customApps, setCustomApps] = useState<CustomApp[]>([]);
  const { language, setLanguage } = useAppStore();
  const [languageStatus, setLanguageStatus] = useState<"idle" | "saving" | "error">("idle");
  const t = useDictionary();
  // Optional: the user's own model for computer tasks (server keeps the key; Karvix never switches models by itself).
  const [providers, setProviders] = useState<{ id: string; label: string }[]>([]);
  const [current, setCurrent] = useState<{ provider: string; model: string } | null>(null);
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [plannerKey, setPlannerKey] = useState("");
  const [plannerStatus, setPlannerStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // The beta and screenshot permission are independent.
  const [pcAgentOn, setPcAgentOn] = useState(false);
  const [browserLinked, setBrowserLinked] = useState(false);
  useEffect(() => {
    // The extension connects by itself after it is added, so keep looking while Settings is open.
    const check = () => window.jarvis.browserLink.connected().then(setBrowserLinked).catch(() => setBrowserLinked(false));
    void check();
    const timer = setInterval(check, 2000);
    return () => clearInterval(timer);
  }, []);
  const [screenOn, setScreenOn] = useState<boolean | null>(null);
  const [screenStatus, setScreenStatus] = useState<"busy" | "ready" | "error">("busy");

  async function syncScreen(next?: boolean) {
    setScreenStatus("busy");
    try {
      const permission = window.jarvis.screenPermission;
      const actual = next === undefined ? await permission.get() : await permission.set(next);
      if (typeof actual !== "boolean" || (next !== undefined && actual !== next)) throw new Error();
      setScreenOn(actual);
      setScreenStatus("ready");
    } catch {
      // A write may have reached storage before IPC failed. Re-read on retry.
      setScreenOn(null);
      setScreenStatus("error");
    }
  }
  // Computer control setup: Chrome always starts ready to be controlled (a per-user launcher), and keyboard/mouse approval.
  const [chromeOn, setChromeOn] = useState(false);
  const [chromeMsg, setChromeMsg] = useState("");
  const [inputMsg, setInputMsg] = useState("");

  useEffect(() => {
    window.jarvis.customApps.list().then(setCustomApps);
    window.jarvis.pcAgent.get().then(setPcAgentOn).catch(() => setPcAgentOn(false));
    void syncScreen();
    window.jarvis.chromeControl.get().then(setChromeOn).catch(() => setChromeOn(false));
    window.jarvis.planner
      .get()
      .then((p) => {
        setProviders(p.providers);
        setCurrent(p.current);
        setProvider(p.current?.provider ?? p.providers[0]?.id ?? "");
        setModel(p.current?.model ?? "");
      })
      .catch(() => undefined); // an older server without this setting simply hides the section
  }, []);

  async function savePlanner() {
    setPlannerStatus("saving");
    try {
      await window.jarvis.planner.set(provider, model.trim(), plannerKey.trim());
      setCurrent({ provider, model: model.trim() });
      setPlannerKey("");
      setPlannerStatus("saved");
    } catch {
      setPlannerStatus("error");
    }
  }

  async function resetPlanner() {
    setPlannerStatus("saving");
    try {
      await window.jarvis.planner.clear();
      setCurrent(null);
      setModel("");
      setPlannerKey("");
      setPlannerStatus("idle");
    } catch {
      setPlannerStatus("error");
    }
  }

  async function save() {
    setStatus("saving");
    try {
      await window.jarvis.auth.setGroqKey(apiKey);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  async function changeLanguage(next: string) {
    const previous = language;
    setLanguage(next); // optimistic — matches this component's other save() patterns' feel
    setLanguageStatus("saving");
    try {
      await window.jarvis.settings.setLanguage(next);
      setLanguageStatus("idle");
    } catch {
      setLanguage(previous);
      setLanguageStatus("error");
    }
  }

  async function removeApp(name: string) {
    await window.jarvis.customApps.remove(name);
    setCustomApps((apps) => apps.filter((a) => a.name !== name));
  }

  const sections = [
    "languageTitle", "groqKeyTitle", "inputPermTitle", "chromeControlTitle",
    "screenPermTitle", "pcAgentTitle", "plannerTitle", "myAppsTitle",
  ] as const;
  const jumpLabel = settingsJump(language);
  const [themeLabel, light, dark, system] = themeLabels(language);
  return (
    <PanelDialog className="settings-panel" title={t.settings.heading} onClose={onClose}>
      <div className="help-hero">
        <KarvixMark />
        <h2 className="wordmark">{t.settings.heading}</h2>
      </div>
      <div className="field settings-jump">
        <select aria-label={jumpLabel} value="" onChange={(event) => {
          const heading = document.getElementById("settings-" + event.target.value);
          heading?.focus({ preventScroll: true });
          heading?.scrollIntoView({ block: "start" });
        }}>
          <option value="" disabled>{jumpLabel}</option>
          <option value="theme">{themeLabel}</option>
          <option value="voice">{voiceLabels(language).title}</option>
          <option value="memories">{memoryLabels(language).title}</option>
          <option value="usage">{usageLabels(language)[0]}</option>
          {sections.map(key => key === "plannerTitle" && !providers.length ? null : (
            <option key={key} value={key}>{t.settings[key]}</option>
          ))}
        </select>
      </div>
      <div className="panel-scroll">
      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-theme" tabIndex={-1}>{themeLabel}</h3>
        <div className="field">
          <select aria-labelledby="settings-theme" defaultValue={theme} onChange={e => chooseTheme(e.target.value)}>
            <option value="light">{light}</option>
            <option value="dark">{dark}</option>
            <option value="system">{system}</option>
          </select>
        </div>
      </section>

      <VoicePreview language={language} />
      <MemoryCard language={language} />
      <UsageCard language={language} />

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-languageTitle" tabIndex={-1}>{t.settings.languageTitle}</h3>
        <p className="hint">{t.settings.languageHint}</p>
        <div className="field">
          <label htmlFor="language">{t.settings.languageLabel}</label>
          <select id="language" value={language} onChange={(e) => changeLanguage(e.target.value)}>
            {SUPPORTED_LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_NATIVE_NAMES[code]}
              </option>
            ))}
          </select>
        </div>
        {languageStatus === "error" && <div className="error-banner">{t.settings.languageError}</div>}
      </section>

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-groqKeyTitle" tabIndex={-1}>{t.settings.groqKeyTitle}</h3>
        <p className="hint">{t.settings.groqKeyHint}</p>
        <div className="field">
          <label htmlFor="groqKey">{t.settings.groqKeyLabel}</label>
          <input
            id="groqKey" autoComplete="off"
            type="password"
            placeholder="gsk_..."
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </div>
        <button className="cta" onClick={save} disabled={!apiKey || status === "saving"}>
          {status === "saving" ? t.settings.saving : t.settings.saveKey}
        </button>
        {status === "saved" && <div className="success-banner">{t.settings.groqKeySaved}</div>}
        {status === "error" && <div className="error-banner">{t.settings.groqKeyError}</div>}
      </section>

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-inputPermTitle" tabIndex={-1}>{t.settings.inputPermTitle}</h3>
        <p className="hint">{t.settings.inputPermHint}</p>
        <button
          className="cta"
          onClick={async () => {
            setInputMsg("…");
            try {
              setInputMsg((await window.jarvis.inputPermission.request()).message);
            } catch {
              setInputMsg(t.login.genericError);
            }
          }}
        >
          {t.settings.inputPermButton}
        </button>
        {inputMsg && <p className="hint" data-testid="input-permission-message">{inputMsg}</p>}
      </section>

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-chromeControlTitle" tabIndex={-1}>{t.settings.chromeControlTitle}</h3>
        <p className="hint">{t.settings.chromeControlHint}</p>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={chromeOn}
            onChange={async (e) => {
              const next = e.target.checked;
              setChromeOn(next);
              try {
                const r = await window.jarvis.chromeControl.set(next);
                setChromeOn(r.enabled);
                setChromeMsg(r.ok ? "" : r.message);
              } catch {
                setChromeOn(!next);
              }
            }}
          />
          {t.settings.chromeControlOn}
        </label>
        {chromeMsg && <p className="hint">{chromeMsg}</p>}
      </section>

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-screenPermTitle" tabIndex={-1}>{t.settings.screenPermTitle}</h3>
        <p className="hint" id="screen-hint">{t.settings.screenPermHint}</p>
        <label className="checkbox-row">
          <input
            type="checkbox"
            aria-describedby="screen-hint"
            ref={el => { if (el) el.indeterminate = screenOn === null; }}
            checked={screenOn === true}
            disabled={screenStatus !== "ready"}
            onChange={e => void syncScreen(e.target.checked)}
          />
          {t.settings.screenPermOn}
        </label>
        {screenStatus === "error" && (
          <div className="error-banner" role="alert">
            {t.settings.permissionError}
            <button type="button" className="link-button" onClick={() => void syncScreen()}>
              {t.settings.retryPermission}
            </button>
          </div>
        )}
      </section>

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-pcAgentTitle" tabIndex={-1}>{t.settings.pcAgentTitle}</h3>
        <p className="hint">{t.settings.pcAgentHint}</p>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={pcAgentOn}
            onChange={async (e) => {
              const next = e.target.checked;
              setPcAgentOn(next);
              try {
                setPcAgentOn(await window.jarvis.pcAgent.set(next));
              } catch {
                setPcAgentOn(!next);
              }
            }}
          />
          {t.settings.pcAgentOn}
        </label>
        <p className="hint" role="status">{browserLinked ? t.settings.browserLinked : t.settings.browserNotLinked}</p>
        {!browserLinked && (
          <button type="button" className="link-button" onClick={() => void window.jarvis.browserLink.showFolder()}>
            {t.settings.browserFolder}
          </button>
        )}
      </section>

      {providers.length > 0 && (
        <section className="settings-card">
          <h3 className="settings-card-title" id="settings-plannerTitle" tabIndex={-1}>{t.settings.plannerTitle}</h3>
          <p className="hint">{t.settings.plannerHint}</p>
          <p className="hint">
            {current ? `${t.settings.plannerUsing} ${providers.find((p) => p.id === current.provider)?.label ?? current.provider} · ${current.model}` : t.settings.plannerDefault}
          </p>
          <div className="field">
            <label htmlFor="plannerProvider">{t.settings.plannerProviderLabel}</label>
            <select
              id="plannerProvider"
              value={provider}
              disabled={plannerStatus === "saving"}
              onChange={(e) => {
                // Real bug, caught by the Chrome settings test. The previous provider's
                // draft key could be saved for a different provider.
                setPlannerKey("");
                setModel("");
                setPlannerStatus("idle");
                setProvider(e.target.value);
              }}
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="plannerModel">{t.settings.plannerModelLabel}</label>
            <input
              type="text" id="plannerModel"
              placeholder={provider === "groq" ? "openai/gpt-oss-20b" : undefined}
              disabled={plannerStatus === "saving"} value={model}
              onChange={(e) => { setModel(e.target.value); setPlannerStatus("idle"); }}
            />
          </div>
          <div className="field">
            <label htmlFor="plannerKey">{t.settings.plannerKeyLabel}</label>
            <input
              type="password" id="plannerKey"
              autoComplete="off" disabled={plannerStatus === "saving"} value={plannerKey}
              onChange={(e) => { setPlannerKey(e.target.value); setPlannerStatus("idle"); }}
            />
          </div>
          <button className="cta" onClick={savePlanner} disabled={!provider || !model.trim() || plannerKey.trim().length < 10 || plannerStatus === "saving"}>
            {plannerStatus === "saving" ? t.settings.saving : t.settings.plannerSave}
          </button>
          {current && (
            <button type="button" className="link-button" onClick={resetPlanner} disabled={plannerStatus === "saving"}>
              {t.settings.plannerReset}
            </button>
          )}
          {plannerStatus === "saved" && <div className="success-banner">{t.settings.plannerSaved}</div>}
          {plannerStatus === "error" && <div className="error-banner">{t.settings.plannerError}</div>}
        </section>
      )}

      <section className="settings-card">
        <h3 className="settings-card-title" id="settings-myAppsTitle" tabIndex={-1}>{t.settings.myAppsTitle}</h3>
        <p className="hint">{t.settings.myAppsHint}</p>
        {customApps.length === 0 ? (
          <p className="hint">{t.settings.noneAddedYet}</p>
        ) : (
          <ul className="settings-app-list">
            {customApps.map((app) => (
              <li key={app.name} className="settings-app-item">
                <span className="settings-app-name">{app.name}</span>
                <button className="link-button" onClick={() => removeApp(app.name)}>
                  {t.settings.remove}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <button type="button" className="link-button" onClick={() => window.jarvis.shell.openPrivacyPolicy()}>
        {t.settings.privacyPolicyLink}
      </button>
      </div>
      <button className="link-button" onClick={onClose}>
        {t.settings.close}
      </button>
    </PanelDialog>
  );
}
