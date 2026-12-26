import { describe, expect, it } from 'vitest';
import { directCommand } from './directCommand.js';

describe('directCommand', () => {
  it.each([
    ['Open Chrome!', 'chrome'],
    ['please launch Firefox', 'firefox'],
    ['  open calculator  ', 'calculator'],
    ['open VS Code', 'vscode'],
  ])('opens an allowlisted app for %j', (text, app) => {
    expect(directCommand(text)).toEqual({ name: 'open_app', args: { app } });
  });

  it.each([
    ['volume up', 'volume_up'],
    ['turn the volume down.', 'volume_down'],
  ])('maps %j to a volume action', (text, action) => {
    expect(directCommand(text)).toEqual({ name: 'control_media', args: { action } });
  });

  it.each([
    ['Remind me in one minute to check the practice notes.', 1, 'check the practice notes'],
    ['Remind me in 2 hours to Call Maya about the Q3 Review!', 120, 'Call Maya about the Q3 Review'],
    ['Remind me in 10080 minutes to check the schedule', 10080, 'check the schedule'],
  ])('converts the delay and preserves the message case for %j', (command, delayMinutes, text) => {
    expect(directCommand(command)).toEqual({ name: 'set_reminder', args: { delayMinutes, text } });
  });

  it.each([
    '',
    '  ',
    'Can you tell me how to open Chrome?',
    'open Chrome and turn the volume down',
    'open Firefox, then open Calculator',
    'open Chrome from the terminal',
    'open /tmp/unknown-app',
    'open my custom app',
    'Remind me in 0 minutes to check the schedule',
    'Remind me in 10081 minutes to check the schedule',
    'Remind me in one minute to ',
    'Remind me at 9 PM to check the schedule',
  ])('leaves %j for the normal language model path', (text) => {
    expect(directCommand(text)).toBeNull();
  });
});
