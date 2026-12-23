export interface MemoryItem {
  id: string;
  factText: string;
}

export interface MemoryPage {
  items: MemoryItem[];
  next: string | null;
}

export function memoryId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new Error("invalid_memory_id");
  }
  return value;
}

export function parseMemoryPage(raw: unknown): MemoryPage {
  if (!raw || typeof raw !== "object" || !("items" in raw) || !("next" in raw)
    || !Array.isArray(raw.items) || raw.items.length > 20) throw new Error("invalid_memories");
  const items = raw.items.map(item => {
    if (typeof item?.factText !== "string") throw new Error("invalid_memory");
    return {id: memoryId(item.id), factText: item.factText};
  });
  const next = raw.next === null ? null : memoryId(raw.next);
  if (next && items.at(-1)?.id !== next) throw new Error("invalid_cursor");
  return {items, next};
}
