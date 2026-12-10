const WORKER_BASE_URL = 'https://career-job-engine.farshaikh17.workers.dev';

let activeCandidate = 'farhan_shaikh';
let profiles = {};

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

function updateCandidateUI() {
  document.querySelectorAll('.pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.candidate === activeCandidate);
  });
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function sendAutofillMessage(tabId, profile, autoSubmit) {
  const payload = { type: 'CJE_AUTOFILL', profile, autoSubmit };
  try {
    return await chrome.tabs.sendMessage(tabId, payload);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['fieldMatcher.js', 'content.js'],
    });
    return await chrome.tabs.sendMessage(tabId, payload);
  }
}

async function runAutofill(autoSubmit) {
  const profile = profiles[activeCandidate];
  if (!profile || (!profile.full_name && !profile.email)) {
    setStatus('No local profile saved for this candidate yet. Open Profile & Resume Settings first.');
    return;
  }

  const tab = await getActiveTab();
  if (!tab || !tab.id) {
    setStatus('No active browser tab found.');
    return;
  }

  setStatus(autoSubmit ? 'Filling form and checking readiness...' : 'Filling form...');
  try {
    const res = await sendAutofillMessage(tab.id, profile, autoSubmit);
    if (!res || !res.ok) {
      setStatus((res && res.error) || 'Could not fill this page.');
      return;
    }
    setStatus(res.message || `Filled ${res.filled || 0} field(s).`);
  } catch (err) {
    setStatus(`Unable to access this tab: ${err && err.message ? err.message : 'restricted page'}`);
  }
}

function normalizeUrlForMatch(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

function findMatchingJob(jobs, tabUrl) {
  const target = normalizeUrlForMatch(tabUrl);
  if (!target) return null;
  return (
    jobs.find((job) => {
      const candidateUrls = [job.postingUrl, job.original_posting_url, job.source_url].filter(Boolean);
      return candidateUrls.some((u) => {
        const norm = normalizeUrlForMatch(u);
        return norm && (norm === target || target.startsWith(norm) || norm.startsWith(target));
      });
    }) || null
  );
}

async function markAppliedInDashboard() {
  const tab = await getActiveTab();
  if (!tab || !tab.url) {
    setStatus('No active tab URL to match.');
    return;
  }

  setStatus('Matching this tab against your dashboard shortlist...');
  try {
    const todayRes = await fetch(
      `${WORKER_BASE_URL}/api/today?candidate_id=${encodeURIComponent(activeCandidate)}`
    );
    let matchedJob = null;
    if (todayRes.ok) {
      const todayData = await todayRes.json();
      const pool = [
        ...(todayData.best || []),
        ...(todayData.worth_a_try || []),
        ...(todayData.recent || []),
      ];
      matchedJob = findMatchingJob(pool, tab.url);
    }

    if (!matchedJob) {
      const host = new URL(tab.url).hostname.replace(/^www\./, '');
      const jobsRes = await fetch(
        `${WORKER_BASE_URL}/api/jobs?candidate_id=${encodeURIComponent(activeCandidate)}&exclude_applied=true&limit=25&compact=1&search=${encodeURIComponent(host)}`
      );
      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        matchedJob = findMatchingJob(jobsData.jobs || [], tab.url);
      }
    }

    if (!matchedJob) {
      setStatus('No matching shortlisted job found for this URL in the dashboard.');
      return;
    }

    const jobId = matchedJob.id || matchedJob.job_id;
    const applyRes = await fetch(`${WORKER_BASE_URL}/api/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        candidate_id: activeCandidate,
        job_id: jobId,
        status: 'APPLIED',
      }),
    });

    if (!applyRes.ok) {
      setStatus(`Dashboard update failed (HTTP ${applyRes.status}).`);
      return;
    }

    setStatus(`Marked "${matchedJob.title || jobId}" as APPLIED in dashboard.`);
  } catch (err) {
    setStatus(`Sync error: ${err && err.message ? err.message : 'network error'}`);
  }
}

async function init() {
  const stored = await chrome.storage.local.get(['cjeProfiles', 'cjeActiveCandidate']);
  profiles = stored.cjeProfiles || {};
  if (stored.cjeActiveCandidate) {
    activeCandidate = stored.cjeActiveCandidate;
  }
  updateCandidateUI();

  document.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', async () => {
      activeCandidate = btn.dataset.candidate;
      updateCandidateUI();
      await chrome.storage.local.set({ cjeActiveCandidate: activeCandidate });
      setStatus(`Switched candidate to ${btn.textContent}.`);
    });
  });

  document.getElementById('btn-autofill').addEventListener('click', () => runAutofill(false));
  document.getElementById('btn-submit').addEventListener('click', () => runAutofill(true));
  document.getElementById('btn-mark-applied').addEventListener('click', markAppliedInDashboard);
  document.getElementById('btn-options').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
}

document.addEventListener('DOMContentLoaded', init);
