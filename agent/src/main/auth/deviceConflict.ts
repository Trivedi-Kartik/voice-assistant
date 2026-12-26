// The server refuses a device id that already belongs to another account (409). That is a normal situation on a
// shared PC, so the caller gets a fresh device id and retries. Pure, so it can be tested under plain node.
export function isDeviceTakenResponse(status: number, body: unknown): boolean {
  return status === 409 && typeof body === "object" && body !== null && (body as { error?: unknown }).error === "device_belongs_to_another_account";
}
