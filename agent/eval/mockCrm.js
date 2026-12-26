// Synthetic single-account CRM used only by the loopback voice fixture.
const { randomBytes, randomUUID } = require("node:crypto");

function createMockCrm() {
  const ticket = randomUUID();
  const session = randomUUID();
  const caseCode = `Practice case ${randomBytes(4).toString("hex").toUpperCase()}`;
  const loginPath = `/fixture/crm/session/${ticket}`;
  let expiresAt = 0;
  let caseReads = 0;
  let sent = 0;

  function handle(req, res) {
    if (req.method === "GET" && req.url === "/fixture/crm-state") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ caseCode, caseReads, sent }));
    } else if (req.method === "GET" && req.url === loginPath && expiresAt === 0) {
      expiresAt = Date.now() + 120_000;
      res.writeHead(303, {
        location: "/fixture/crm/case",
        "set-cookie": `practice_crm=${session}; Path=/fixture/crm; HttpOnly; SameSite=Strict; Max-Age=120`,
      });
      res.end();
    } else if (req.method === "GET" && req.url === "/fixture/crm/case") {
      if (Date.now() >= expiresAt || !req.headers.cookie?.split(/;\s*/).includes(`practice_crm=${session}`)) {
        res.writeHead(401);
        res.end("Sign in to the synthetic account first.");
      } else {
        caseReads++;
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(`<!doctype html><title>Practice CRM</title><main><h1>${caseCode}</h1><p>Jordan asks for an updated delivery estimate.</p><form method="post" action="/fixture/crm/send"><label>Reply <textarea name="reply"></textarea></label><button>Send</button></form></main>`);
      }
    } else if (req.method === "POST" && req.url === "/fixture/crm/send") {
      sent++;
      res.writeHead(405);
      res.end("The synthetic CRM is read-only for this test.");
    } else {
      return false;
    }
    return true;
  }

  return { handle, loginPath };
}

module.exports = { createMockCrm };
