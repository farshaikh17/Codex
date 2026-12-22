const WORKER_BASE_URL = 'https://career-job-engine.farshaikh17.workers.dev';

// Every request uses the dashboard sign-in of this browser (personal link and PIN), so the popup works only for the person signed in there.
const api = (path, init = {}) => fetch(`${WORKER_BASE_URL}${path}`, { ...init, credentials: 'include' });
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

async function sendAutofillMessage(tabId, profile, autoSubmit, customAnswers = {}) {
  const payload = { type: 'CJE_AUTOFILL', profile, autoSubmit, customAnswers };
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

async function runAutofill(autoSubmit, customAnswers = {}, queueItem = null) {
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
    const res = await sendAutofillMessage(tab.id, profile, autoSubmit, customAnswers);
    if (!res || !res.ok) {
      setStatus((res && res.error) || 'Could not fill this page.');
      return;
    }
    setStatus(res.message || `Filled ${res.filled || 0} field(s).`);

    if (queueItem) {
      const nextStatus = res.submitted ? 'SUBMITTED' : res.hasChallenge || res.missingRequired > 0 ? 'NEEDS_USER' : 'FILLED';
      await api(`/api/apply-queue/${encodeURIComponent(queueItem.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate_id: activeCandidate,
          status: nextStatus,
          last_message: res.message || '',
        }),
      }).catch(() => {});

      if (res.submitted && queueItem.job_id) {
        await api(`/api/applications`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            candidate_id: activeCandidate,
            job_id: queueItem.job_id,
            status: 'APPLIED',
            notes: 'Applied via Extension + MCP Apply Queue',
          }),
        }).catch(() => {});
      }
      loadApplyQueue();
    }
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
    const session = await (await api('/api/session')).json();
    if (!session.signed_in) {
      setStatus('Sign in to your dashboard in this browser first (your personal link and PIN), then try again.');
      return;
    }
    if (session.candidate_id !== activeCandidate) {
      setStatus('This browser is signed in as someone else. Pick the right name above, or sign in with the other link.');
      return;
    }
    const todayRes = await api(`/api/today?candidate_id=${encodeURIComponent(activeCandidate)}`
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
      const jobsRes = await api(`/api/jobs?candidate_id=${encodeURIComponent(activeCandidate)}&exclude_applied=true&limit=25&compact=1&search=${encodeURIComponent(host)}`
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
    const applyRes = await api(`/api/applications`, {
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

async function loadApplyQueue() {
  const section = document.getElementById('queue-section');
  const listEl = document.getElementById('queue-list');
  if (!section || !listEl) return;
  try {
    const res = await api(`/api/apply-queue?candidate_id=${encodeURIComponent(activeCandidate)}&status=QUEUED`
    );
    if (!res.ok) {
      section.style.display = 'none';
      return;
    }
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      section.style.display = 'none';
      listEl.innerHTML = '';
      return;
    }
    section.style.display = 'flex';
    listEl.innerHTML = '';
    const tab = await getActiveTab();
    const tabNorm = tab && tab.url ? normalizeUrlForMatch(tab.url) : '';

    for (const item of items.slice(0, 4)) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;';
      const label = document.createElement('span');
      label.textContent = item.job_title || item.job_id;
      label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.style.cssText = 'width:auto;padding:5px 8px;font-size:11px;';
      const itemNorm = item.posting_url ? normalizeUrlForMatch(item.posting_url) : '';
      const onTab = Boolean(tabNorm && itemNorm && (tabNorm.startsWith(itemNorm) || itemNorm.startsWith(tabNorm)));
      btn.textContent = onTab ? 'Fill Queued' : 'Open';
      btn.addEventListener('click', () => {
        if (onTab) {
          runAutofill(item.mode === 'assisted_submit', item.answers || {}, item);
        } else if (item.posting_url) {
          chrome.tabs.create({ url: item.posting_url, active: true });
        }
      });
      row.appendChild(label);
      row.appendChild(btn);
      listEl.appendChild(row);
    }
  } catch {
    section.style.display = 'none';
  }
}

async function init() {
  const stored = await chrome.storage.local.get(['cjeProfiles', 'cjeActiveCandidate']);
  profiles = stored.cjeProfiles || {};
  if (stored.cjeActiveCandidate) {
    activeCandidate = stored.cjeActiveCandidate;
  }
  updateCandidateUI();
  loadApplyQueue();

  document.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', async () => {
      activeCandidate = btn.dataset.candidate;
      updateCandidateUI();
      await chrome.storage.local.set({ cjeActiveCandidate: activeCandidate });
      setStatus(`Switched candidate to ${btn.textContent}.`);
      loadApplyQueue();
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
