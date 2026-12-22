# Career Job Engine — Auto-Fill & Safe Assisted-Submit Extension

A lightweight Manifest V3 Chrome / Microsoft Edge extension that fills job application forms (Greenhouse, Lever, Ashby, Zoho Recruit, Workday, and standard employer forms) using locally stored candidate profiles and PDF resumes, safely stops on CAPTCHAs or missing required answers, and syncs applied jobs back to the Career Job Engine dashboard.

## Setup (4 Steps)

1. Open `chrome://extensions` (or `edge://extensions`) in your browser.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this `extension/` folder.
4. Click the extension icon → **Profile & Resume Settings**, enter Farhan's and Sana's details + upload their PDF resumes, and click **Save Local Profile**.

## Signing in

The job queue and **Mark applied** use the dashboard sign-in of the same browser: open your personal link there and enter your PIN once. The extension stores no key or PIN, and works only for the person signed in. Filling forms works without signing in.

## Privacy & Safety

- All personal details and PDFs are stored strictly in your browser's `chrome.storage.local` — never in GitHub or public Workers.
- **Auto-Fill & Submit (if ready)** submits **only** when zero CAPTCHAs/bot checks and zero empty `required` fields are detected; otherwise it pauses so you can review and finish manually.
