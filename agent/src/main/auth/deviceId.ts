import Store from "electron-store";
import { randomUUID } from "node:crypto";
import os from "node:os";

const store = new Store<{ deviceId: string }>({ name: "device" });

export function getDeviceId(): string {
  let id = store.get("deviceId");
  if (!id) {
    id = randomUUID();
    store.set("deviceId", id);
  }
  return id;
}

// A fresh id for this PC, used after the server reports the old one belongs to another account.
export function rotateDeviceId(): string {
  const id = randomUUID();
  store.set("deviceId", id);
  return id;
}

export function getDeviceName(): string {
  return os.hostname();
}
