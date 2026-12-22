# Privacy and sign-in

Everyone's page is private: Farhan's, Sana's and any new person's, by the same rules. Code: `worker/sessions.ts`, the gate in `Router.handle`
(`worker/index.ts`), migration 0031; Claude's sign-in: `worker/oauth.ts`, migration 0032;
a person's own workspace: `worker/workspace.ts`, migration 0033. Tests: `test/workspace.test.mjs`, `test/sessions.test.mjs`, `test/oauth.test.mjs`,
`test/e2e/tester.e2e.mjs`.

## Who can open what

| Who | How | What |
|---|---|---|
| Anyone | nothing | The website, `/api/health`, `/api/version`. Every read about a person answers the same 401, whether or not that person exists. |
| A person | personal link + PIN, then a session cookie | Their own page: read, save, apply, notes, follow-ups, what they look for, their CV and answers, drafts, their data as a file. |
| Claude, for a person | that person's link + PIN on our page (OAuth) | That one person's jobs through `/mcp`: read (their CV and answers too), change an application's stage and notes, save drafts, queue a job. No page and no other API. |
| A guest | a read-only link the operator made | One person's page without notes; no changes. |
| The operator | the operator key | Everything. |

## The layers

1. **Private by default.** `PUBLIC_PEOPLE` and `OPEN_TRACKER` are `"off"`; missing means off. The `public` value migration 0011 stored for the two
   built-in people is ignored. Private answers are `no-store` and never go to Cloudflare's shared cache or the backup copy.
2. **Personal link.** 192 random bits, stored only as a hash, carried after `#` so it is not sent in a page address. Alone it grants nothing.
3. **PIN.** The person chooses 6 to 12 digits on first opening; simple ones are refused. Its hash is keyed with the link, which the database does not
   hold. Five wrong tries lock the link for 15 minutes.
4. **Session.** An `HttpOnly`, `Secure`, `SameSite=Strict` cookie; only its hash is stored. Changes must come from the site itself. It ends 30 days after
   the last use, on signing out, on a PIN reset and when the link is revoked.
5. **In the browser.** A Content-Security-Policy (no foreign scripts), HTTPS only, no framing.
6. **Claude's connector.** `/mcp` answers 401 without a sign-in. The sign-in code goes only to Claude's own return address or to a program on the
   person's own computer, works once within 5 minutes and only with its PKCE secret. Access lasts an hour and renews itself; the renewal token changes at
   every use and an old copy used later ends the connection. Only hashes are stored. It ends 30 days after its last use, from the person's Privacy page,
   on "sign out everywhere", on a PIN reset and when the link is revoked.
7. **In the open repository.** New people get random ids (`p_...`); the summary of a daily run
   says "person 1", not who; undo statements are not printed. A workflow started by hand for one person still shows the name that was picked.

8. **CV, answers and drafts.** Only a signed-in person, or the app they connected, can read them (`/api/me/*`). The operator key does not open them, a
   share link does not either, and no log or run summary holds them. They are plain text in the database, in "Download my data", and removed with the person.

## For the operator (`/app?operator=1`, Clients)

* **New person:** add them, then **New personal link**, and send it to that person only. Whoever opens it first chooses the PIN, so ask them to open it
  soon; the Links list shows "not opened yet" until they do. If someone else got there first, revoke it and make a new one.
* **Forgotten PIN:** Links, **Reset PIN**. The same link asks for a new one.
* **Lost phone:** Sign-ins, **Sign out everywhere**. If the link may be known to others too, revoke it and send a new one.

* **Messages:** what people sent from "Something wrong? Tell us" on their page.

## Limits

* What Claude reads for a person goes to that person's Claude account and follows their settings there.
* The operator can read everything on the pages, notes included, and whoever manages the Cloudflare database can also read the CVs and drafts in it; the
  privacy page says so.
* A device keeps the link after signing in (it asks for the PIN alone next time). On a shared computer, sign out.
* The Git history of this public repository still holds the early search profiles of the two built-in people.
* Fonts load from Google Fonts, which sees a visitor's IP address.
