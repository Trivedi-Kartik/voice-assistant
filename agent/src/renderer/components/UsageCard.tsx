import { useState } from "react";
import type { DailyUsage } from "../../shared/dailyUsage";
import type { LanguageCode } from "../i18n/languages";

type Copy = [title: string, view: string, refresh: string, turns: string, seconds: string, input: string, output: string, hint: string, error: string];
const copy: Record<LanguageCode, Copy> = {
  en: ["Daily usage", "View usage", "Refresh", "Voice turns", "Audio seconds", "Input tokens", "Output tokens", "Recorded today in UTC. Groq counts may lag behind recent activity.", "Usage unavailable. Try again."],
  hi: ["दैनिक उपयोग", "उपयोग देखें", "ताज़ा करें", "आवाज़ से अनुरोध", "ऑडियो सेकंड", "इनपुट टोकन", "आउटपुट टोकन", "आज का रिकॉर्ड UTC में है। Groq के आँकड़े अपडेट होने में समय लग सकता है।", "उपयोग उपलब्ध नहीं है। फिर कोशिश करें।"],
  es: ["Uso diario", "Ver uso", "Actualizar", "Turnos de voz", "Segundos de audio", "Tokens de entrada", "Tokens de salida", "Registro de hoy en UTC. Los datos de Groq pueden tardar en aparecer.", "Uso no disponible. Inténtalo de nuevo."],
  fr: ["Utilisation du jour", "Voir les données", "Actualiser", "Tours de parole", "Secondes audio", "Tokens en entrée", "Tokens en sortie", "Données du jour en UTC. Les chiffres de Groq peuvent apparaître avec un délai.", "Données indisponibles. Réessayez."],
  de: ["Tägliche Nutzung", "Nutzung anzeigen", "Aktualisieren", "Sprachanfragen", "Audiosekunden", "Eingabetokens", "Ausgabetokens", "Heutige Nutzung in UTC. Groq-Werte können verzögert erscheinen.", "Nutzung nicht verfügbar. Bitte erneut versuchen."],
  it: ["Utilizzo giornaliero", "Mostra utilizzo", "Aggiorna", "Turni vocali", "Secondi di audio", "Token in ingresso", "Token in uscita", "Dati odierni in UTC. I dati di Groq possono apparire in ritardo.", "Dati non disponibili. Riprova."],
  pt: ["Uso diário", "Ver uso", "Atualizar", "Turnos de voz", "Segundos de áudio", "Tokens de entrada", "Tokens de saída", "Registros de hoje em UTC. Os dados da Groq podem demorar a aparecer.", "Uso indisponível. Tente novamente."],
  th: ["การใช้งานรายวัน", "ดูการใช้งาน", "รีเฟรช", "รอบการพูด", "วินาทีของเสียง", "โทเคนขาเข้า", "โทเคนขาออก", "บันทึกวันนี้ตามเวลา UTC ข้อมูล Groq อาจล่าช้า", "ดูข้อมูลไม่ได้ โปรดลองอีกครั้ง"],
};

export function usageLabels(language: string): Copy {
  return Object.hasOwn(copy, language) ? copy[language as LanguageCode] : copy.en;
}

export function UsageCard({ language }: { language: string }) {
  const [title, view, refresh, turns, seconds, input, output, hint, error] = usageLabels(language);
  const [state, setState] = useState<"idle" | "busy" | "error" | DailyUsage>("idle");

  async function load() {
    setState("busy");
    try {
      setState(await window.jarvis.auth.getUsage());
    } catch {
      setState("error");
    }
  }

  const data = typeof state === "object" ? state : null;
  const format = new Intl.NumberFormat(Object.hasOwn(copy, language) ? language : "en");
  return (
    <section className="settings-card usage-card">
      <h3 className="settings-card-title" id="settings-usage" tabIndex={-1}>{title}</h3>
      <p className="hint">{hint}</p>
      <div aria-live="polite" aria-busy={state === "busy"}>
        {data && <>
          <time dateTime={data.day}>{data.day} UTC</time>
          <dl>
            <div><dt>{turns}</dt><dd>{format.format(data.turnCount)}</dd></div>
            <div><dt>{seconds}</dt><dd>{format.format(data.groqSttSeconds)}</dd></div>
            <div><dt>{input}</dt><dd>{format.format(data.groqTokensIn)}</dd></div>
            <div><dt>{output}</dt><dd>{format.format(data.groqTokensOut)}</dd></div>
          </dl>
        </>}
      </div>
      {state === "error" && <p className="error-banner" role="alert">{error}</p>}
      <button type="button" className="cta" onClick={load} disabled={state === "busy"}>
        {state === "busy" ? "…" : data ? refresh : view}
      </button>
    </section>
  );
}
