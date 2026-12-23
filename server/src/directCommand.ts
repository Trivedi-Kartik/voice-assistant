type DirectCommand =
  | { name: "open_app"; args: { app: string } }
  | { name: "control_media"; args: { action: "volume_up" | "volume_down" } }
  | { name: "set_reminder"; args: { delayMinutes: number; text: string } };

// Real bug, caught by the WS test: echoing a device message put arbitrary
// instructions into assistant history. Only use the matched command and status.
export function directReply(command: DirectCommand, ok: boolean): string {
  switch (command.name) {
    case "open_app":
      return ok ? `Opening ${command.args.app === "vscode" ? "VS Code" : command.args.app}.`
        : "I couldn't confirm the app opened. Please check before trying again.";
    case "control_media":
      if (!ok) return "I couldn't confirm the volume change.";
      return command.args.action === "volume_up" ? "Sent volume up." : "Sent volume down.";
    case "set_reminder": {
      if (!ok) return "I couldn't confirm the reminder was saved. Please check before trying again.";
      const minutes = command.args.delayMinutes;
      return `Reminder set for ${minutes} minute${minutes === 1 ? "" : "s"} from now.`;
    }
  }
}

// Only one whole, explicit command. Leave arbitrary app names, questions,
// corrections and multi-step instructions to the existing planner.
export function directCommand(text: string): DirectCommand | null {
  if (text.length > 400 || /[\r\n]/.test(text)) return null;
  const command = text.trim().replace(/[.!]$/, "").replace(/^please,? +/i, "");
  const app = /^(?:open|launch) +(chrome|firefox|calculator|vs ?code)$/i.exec(command);
  if (app) return { name: "open_app", args: { app: app[1].toLowerCase().replace(" ", "") } };

  const volume = /^(?:turn (?:the )?)?volume (up|down)$/i.exec(command);
  if (volume) return { name: "control_media", args: { action: volume[1].toLowerCase() === "up" ? "volume_up" : "volume_down" } };

  const reminder = /^remind me in (one|[1-9]\d{0,4}) (minutes?|hours?) to ([a-z0-9][a-z0-9 '’-]{0,239})$/i.exec(command);
  if (!reminder) return null;
  const [, amount, unit, message] = reminder;
  if (/\b(?:and|then|or|instead|actually|also|but)\b/i.test(message)) return null;
  const count = amount.toLowerCase() === "one" ? 1 : Number(amount);
  const delayMinutes = count * (/^hour/i.test(unit) ? 60 : 1);
  if (delayMinutes > 10_080) return null;
  return { name: "set_reminder", args: { delayMinutes, text: message.trim() } };
}
