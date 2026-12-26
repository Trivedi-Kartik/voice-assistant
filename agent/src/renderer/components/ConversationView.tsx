import { useEffect, useRef } from "react";
import { KarvixMark } from "./KarvixMark";

interface Turn {
  role: "user" | "assistant";
  text: string;
}

export function ConversationView({ turns }: { turns: Turn[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Without this, the view stays scrolled wherever it was as new turns arrive —
  // in a growing conversation the latest message (and the orb's current state)
  // can end up below the fold with no indication anything new happened.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns]);

  return (
    <div className="conversation-view" role="log" tabIndex={0} ref={scrollRef}>
      {turns.map((turn, i) => {
        return (
          <div key={i} className={`turn-row turn-row-${turn.role}`}>
            {turn.role === "assistant" && <KarvixMark />}
            <div className={`turn turn-${turn.role}`}>{turn.text}</div>
          </div>
        );
      })}
    </div>
  );
}
