# Phase 7 decisions and follow-up scopes

Decisions recorded on December 14, 2026. Each follow-up has its own implementation review and acceptance criteria.

## Terminal input design review

Terminal typing stays blocked. The review should document supported user needs, which ones existing file and app actions cover, and what can be represented as a bounded task with known inputs and outcomes. Keep the terminal guards in place during that review. Approval of a design would be a separate decision.

## Sending a confirmed message

Start with one supported service and synthetic accounts. A draft remains local to the task until the user asks to send it. The confirmation identifies the sending account, recipient, destination and exact message. Any edit or newly resolved recipient requires a new confirmation. Declining, stopping, disconnecting or letting confirmation expire clears the pending send. A retry after a timeout must check the service's result before attempting another send. The acceptance run checks the recipient's synthetic inbox, including exactly one delivery after a clear yes and zero deliveries after a no, cancellation, or target change. Unsupported channels and attachments stay outside the initial scope.

## Filling confirmed contact details

Start with the user's ordinary contact details on a synthetic form. The confirmation identifies the site, account if applicable, fields and exact values. Apply that approval only to the same form and field identities. Pause again if the site, form or values change. Treat form submission as a separate action. Keep credentials, government identifiers, financial and payment data outside the scope. The acceptance run checks the actual field values, absence of a form submission, and no changes after a refusal, cancellation or navigation to another form.
