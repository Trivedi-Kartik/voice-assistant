# Plan: hands-free computer by voice - use cases by user type  (2026-12-12)

## Goal
The end state: the user works on their own PC by voice alone. Keyboard and mouse stay available but are not needed for
the everyday tasks below. Every row is a real request a person would say, marked with its status.

Status key: NOW = works in code today, needs live test; BUILD = needs new work; POLICY = needs a decision on safety
before it is built; NO = refused on purpose (and the bot says so).

## Developer
| Request | Status | What it needs |
|---|---|---|
| "Open Chrome" / "Open Cursor" / "Open VS Code" | NOW | open_app; test live |
| "Search for X in Chrome" | BUILD | type into the address bar (type_text/hotkey), test live |
| "Open the second result" | BUILD | read results on the page (web_read), click by element id |
| "Scroll down" / "go back" / "next tab" | NOW | web_scroll, web_back; hotkey for tabs; test live |
| "Open a terminal" | POLICY | opening is fine; typing commands into a terminal is blocked by design (safety) |
| "Run the tests" / "type this command" | NO | never types into terminals (safety invariant) |
| "Open this file in Cursor" | BUILD | file path + open_app with argument |

## Researcher / student
| Request | Status | What it needs |
|---|---|---|
| "Research X" -> search, open top results, read | BUILD | multi-step web plan; read and summarise pages |
| "Read this page to me" | BUILD | web_read + speak in chunks; stop on "stop" |
| "Scroll while I read" / "next paragraph" | BUILD | web_scroll on voice command, no timeout while the user reads |
| "Open YouTube and play lo-fi" | BUILD | web route to youtube.com, click play by element |
| "Take a note: X" / "save this to my notes file" | BUILD | file append in the home folder |
| "Set a timer for 25 minutes" | NOW | reminders exist (set_reminder); test live |

## Sales / support
| Request | Status | What it needs |
|---|---|---|
| "Open the CRM and find customer X" | BUILD | web route, login by the user (bot never types passwords) |
| "Copy this email address" / "paste it into the form" | NOW | clipboard + type; test live |
| "Draft a reply to this email" | BUILD | read the open email (web_read), draft text, do NOT send |
| "Send the email" | NO until POLICY | sending messages is refused now; needs a confirmation design |
| "Fill the form with the customer's details" | POLICY | never types passwords or payment details; name/address only, confirmed |

## Everyday (any user)
| Request | Status | What it needs |
|---|---|---|
| "Turn the volume down" / "dark mode on" | NOW | system_setting; test live |
| "Play my music" / "pause" | BUILD | media control (Windows exists, Linux needs work) |
| "Open my downloads folder" | NOW | open folder in home; test live |
| "Shop for a blue mug and add it to the cart" | BUILD | web route on a speakable test store; checkout always asks yes |
| "Pay for it" / "transfer money" | NO | money movement is refused; the bot says so |
| "WhatsApp mum I'm late" | NO until POLICY | messaging is refused now (safety and privacy) |

## What "voice only" means and the honest limits
- Typing and mouse are replaced for everyday commands. Some actions stay with the human by design: passwords, payments,
  sending messages, and anything in a terminal. Those are refused or need a spoken confirmation, never silent.
- Speech recognition gets numbers, ports and dots wrong. Addresses must be read back before any action.

## Phases (each phase: build, live test in the window, fix, rerun)
1. Browsing core: open a site, read its title, scroll, back, next tab, search and open a result.
2. Developer core: open apps, open a folder or file in an app, hotkeys, clipboard.
3. Reading and research: read a page aloud, read in chunks, stop, notes file.
4. Media: YouTube search and play, music control on Linux.
5. Sales core: CRM read-only, draft replies, copy and paste into forms.
6. Everyday: shopping on a test store with confirmation, timers, settings.
7. Policy decisions (needs your answer): terminal typing, sending messages, form filling with personal data.

## Next step
Phase 1 starts with the live browsing test already running (example.com in the window). Each later phase gets its own
test list before any code is written.
