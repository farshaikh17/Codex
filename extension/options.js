const FIELD_IDS = [
  'full_name',
  'email',
  'phone',
  'location',
  'linkedin_url',
  'portfolio_url',
  'current_company',
  'years_experience',
  'notice_period',
  'expected_salary',
  'work_authorization',
];

let activeCandidate = 'farhan_shaikh';
let profiles = {};
let pendingResume = null;

function showStatus(text) {
  const el = document.getElementById('status');
  el.textContent = text;
  el.classList.add('visible');
  window.setTimeout(() => {
    el.classList.remove('visible');
  }, 3000);
}

function renderResumeStatus(resume) {
  const statusEl = document.getElementById('resume_status');
  if (resume && resume.name && resume.dataUrl) {
    statusEl.textContent = `Saved PDF: ${resume.name}`;
  } else {
    statusEl.textContent = 'No PDF uploaded yet.';
  }
}

function populateForm(candidateId) {
  const profile = profiles[candidateId] || {};
  for (const field of FIELD_IDS) {
    const input = document.getElementById(field);
    if (input) {
      input.value = profile[field] || '';
    }
  }
  pendingResume = profile.resume || null;
  document.getElementById('resume_file').value = '';
  renderResumeStatus(pendingResume);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.candidate === candidateId);
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read PDF'));
    reader.readAsDataURL(file);
  });
}

async function init() {
  const stored = await chrome.storage.local.get(['cjeProfiles', 'cjeActiveCandidate']);
  profiles = stored.cjeProfiles || {};
  if (stored.cjeActiveCandidate) {
    activeCandidate = stored.cjeActiveCandidate;
  }
  populateForm(activeCandidate);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCandidate = btn.dataset.candidate;
      populateForm(activeCandidate);
    });
  });

  document.getElementById('resume_file').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showStatus('Please choose a PDF smaller than 4 MB.');
      event.target.value = '';
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    pendingResume = {
      name: file.name,
      type: file.type || 'application/pdf',
      dataUrl,
    };
    renderResumeStatus(pendingResume);
  });

  document.getElementById('clear-resume').addEventListener('click', async () => {
    pendingResume = null;
    document.getElementById('resume_file').value = '';
    renderResumeStatus(null);
    const existing = profiles[activeCandidate] || {};
    profiles[activeCandidate] = { ...existing, resume: null };
    await chrome.storage.local.set({ cjeProfiles: profiles });
    showStatus('Removed saved PDF for this candidate.');
  });

  document.getElementById('profile-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const nextProfile = { resume: pendingResume };
    for (const field of FIELD_IDS) {
      const input = document.getElementById(field);
      nextProfile[field] = input ? input.value.trim() : '';
    }
    profiles[activeCandidate] = nextProfile;
    await chrome.storage.local.set({
      cjeProfiles: profiles,
      cjeActiveCandidate: activeCandidate,
    });
    showStatus('Saved locally in browser storage.');
  });
}

document.addEventListener('DOMContentLoaded', init);
