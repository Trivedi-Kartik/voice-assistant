import { useState } from "react";
import type { MemoryPage } from "../../shared/memories";
import { memoryLabels } from "../../shared/memoryLabels";

export function MemoryCard({ language }: { language: string }) {
  const t = memoryLabels(language);
  const [page, setPage] = useState<MemoryPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  function hide() {
    setPage(null);
  }

  async function load() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await window.jarvis.auth.getMemories(page?.next ?? undefined);
      setPage({ items: [...(page?.items ?? []), ...result.items], next: result.next });
    } catch {
      hide();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function forget(id: string) {
    if (busy || !page) return;
    setBusy(true);
    try {
      if (await window.jarvis.auth.forgetMemory(id)) {
        setPage({ ...page, items: page.items.filter(item => item.id !== id) });
      }
    } catch {
      // A lost response may follow a successful delete. Reload before another attempt.
      hide();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card memory-card">
      <h3 className="settings-card-title" id="settings-memories" tabIndex={-1}>{t.title}</h3>
      <p className="hint">{t.hint}</p>
      {failed && <p className="error-banner" role="alert">{t.error}</p>}
      <div aria-busy={busy}>
        {page && <>
          <button className="link-button" type="button" disabled={busy} onClick={hide}>{t.hide}</button>
          {page.items.length === 0 && !page.next && <p className="hint" role="status">{t.empty}</p>}
          <ul>
            {page.items.map(item => (
              <li key={item.id}>
                <p dir="auto">{item.factText}</p>
                <button type="button" className="link-button" disabled={busy}
                  onClick={() => forget(item.id)}>{t.forget}</button>
              </li>
            ))}
          </ul>
        </>}
        {(!page || page.next) && <button type="button" className="cta" disabled={busy}
          onClick={load}>{page ? t.more : t.view}</button>}
      </div>
    </section>
  );
}
