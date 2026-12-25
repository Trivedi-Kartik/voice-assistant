import { useState } from "react";
import { Landscape } from "./Landscape";
import { KarvixMark } from "./KarvixMark";
import { signupSubtitle } from "../i18n/voiceCopy";
import { useAppStore } from "../state/store";
import { useDictionary } from "../i18n";

// Renderer never calls the auth API or holds tokens directly — it sends
// credentials over IPC to main, which does the HTTPS call and keeps tokens out of
// renderer memory/devtools entirely. See docs/ARCHITECTURE.md "Auth on the client".
export function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [slow, setSlow] = useState(false);
  const t = useDictionary();
  const language = useAppStore(s => s.language);

  function chooseMode(next: "login" | "signup") {
    if (mode === next || submitting) return;
    setPassword("");
    setError(null);
    setMode(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const slowTimer = setTimeout(() => setSlow(true), 3000);
    try {
      if (mode === "login") {
        await window.jarvis.auth.login(email, password);
      } else {
        await window.jarvis.auth.signup(email, password);
      }
    } catch (err) {
      setError(friendlyAuthError(err, t.login));
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      setSubmitting(false);
    }
  }

  return (
    <div className="login-screen">
      <Landscape />
      <div className="glass auth-card">
        <h1 className="wordmark"><KarvixMark />Karvix</h1>
        <p className="subtitle">{mode === "login" ? t.login.subtitle : signupSubtitle(language)}</p>

        <div className="tabs">
          <button type="button" disabled={submitting} aria-pressed={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => chooseMode("login")}>
            {t.login.logInTab}
          </button>
          <button type="button" disabled={submitting} aria-pressed={mode === "signup"} className={mode === "signup" ? "active" : ""} onClick={() => chooseMode("signup")}>
            {t.login.signUpTab}
          </button>
          <div className={`thumb${mode === "signup" ? " signup" : ""}`} />
        </div>

        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="account-email">{t.login.emailLabel}</label>
            <input
              id="account-email" autoComplete="email"
              type="email"
              placeholder={t.login.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="account-password">{t.login.passwordLabel}</label>
            <input
              id="account-password" autoComplete={mode === "login" ? "current-password" : "new-password"}
              type="password"
              placeholder={t.login.passwordPlaceholder}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </div>
          {error && <div className="error-banner" role="alert">{error}</div>}
          {slow && <p className="subtitle" role="status">{t.login.connecting}</p>}
          <button type="submit" className="cta" disabled={submitting}>
            {submitting ? t.login.pleaseWait : mode === "login" ? t.login.logInTab : t.login.signUpTab}
          </button>
        </form>
        <p className="switch-line">
          {mode === "login" ? t.login.needAccount : t.login.alreadyHaveAccount}
          <button
            type="button"
            className="link-button"
            disabled={submitting}
            onClick={() => chooseMode(mode === "login" ? "signup" : "login")}
          >
            {mode === "login" ? t.login.signUpTab : t.login.logInTab}
          </button>
        </p>
      </div>
    </div>
  );
}

// Server error codes come through as "...Error: invalid_credentials". Show the translated sentence, never the raw code.
function friendlyAuthError(err: unknown, t: { wrongCredentials: string; emailTaken: string; checkDetails: string; tooManyAttempts: string; genericError: string; unreachable: string }): string {
  const text = err instanceof Error ? err.message : String(err);
  if (text.includes("server_unreachable")) return t.unreachable;
  if (text.includes("too_many_requests")) return t.tooManyAttempts;
  if (text.includes("invalid_credentials")) return t.wrongCredentials;
  if (text.includes("email_already_registered")) return t.emailTaken;
  if (text.includes("invalid_request")) return t.checkDetails;
  return t.genericError;
}
