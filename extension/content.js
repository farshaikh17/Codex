// Content script: auto-fills ATS fields using local profile settings and assists submission safely.
(() => {
  if (window.__cjeLoaded) return;
  window.__cjeLoaded = true;

  const { matchFieldKey, buildProfileValues } = globalThis.CJEFieldMatcher || {};

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function fieldDescriptor(el) {
    const parts = [
      el.getAttribute('aria-label'),
      el.getAttribute('placeholder'),
      el.getAttribute('name'),
      el.getAttribute('id'),
    ];
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) parts.push(lbl.textContent);
    }
    const parentLabel = el.closest('label');
    if (parentLabel) parts.push(parentLabel.textContent);
    const fieldWrap = el.closest('.field, .application-question, [data-testid], .form-group');
    if (fieldWrap) {
      const heading = fieldWrap.querySelector('label, .label, legend');
      if (heading) parts.push(heading.textContent);
    }
    return parts.filter(Boolean).join(' ');
  }

  function isVisible(el) {
    if (!el || el.disabled || el.type === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function detectVerificationChallenge() {
    const selectors = [
      'iframe[src*="recaptcha"]',
      'iframe[src*="hcaptcha"]',
      'iframe[src*="turnstile"]',
      '.g-recaptcha',
      '.h-captcha',
      '.cf-turnstile',
      '[data-sitekey]',
    ];
    return selectors.some((sel) => {
      const node = document.querySelector(sel);
      return node && node.getBoundingClientRect().width > 0;
    });
  }

  async function attachResume(fileInput, resume) {
    if (!resume?.dataUrl || !resume?.name || fileInput.files?.length) return false;
    try {
      const res = await fetch(resume.dataUrl);
      const blob = await res.blob();
      const file = new File([blob], resume.name, { type: resume.type || 'application/pdf' });
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  }

  function matchCustomAnswer(descriptor, customAnswers) {
    if (!customAnswers || typeof customAnswers !== 'object') return null;
    const desc = String(descriptor || '').toLowerCase();
    if (!desc.trim()) return null;
    for (const [k, v] of Object.entries(customAnswers)) {
      const needle = String(k || '').toLowerCase().trim();
      if (needle && desc.includes(needle) && String(v || '').trim()) {
        return String(v).trim();
      }
    }
    return null;
  }

  async function runAutoFill(profile, autoSubmit = false, customAnswers = {}) {
    if (!matchFieldKey || !buildProfileValues) return { ok: false, error: 'Field matcher unavailable' };
    const vals = buildProfileValues(profile);
    let filled = 0;
    let resumeAttached = false;

    const inputs = [...document.querySelectorAll('input, textarea, select')];
    for (const el of inputs) {
      if (el.type === 'file') {
        const desc = fieldDescriptor(el).toLowerCase();
        if (!desc || /resume|cv|attach/.test(desc)) {
          if (await attachResume(el, profile?.resume)) resumeAttached = true;
        }
        continue;
      }
      if (!isVisible(el) || ['checkbox', 'radio', 'submit', 'button'].includes(el.type)) continue;
      if (String(el.value || '').trim()) continue;
      const desc = fieldDescriptor(el);
      const key = matchFieldKey(desc);
      const valueToSet = (key && vals[key]) || matchCustomAnswer(desc, customAnswers);
      if (!valueToSet) continue;
      setNativeValue(el, valueToSet);
      filled++;
    }

    const missingRequired = inputs.filter((el) => {
      if (!isVisible(el) || !el.required) return false;
      if (el.type === 'file') return !(el.files && el.files.length);
      if (el.type === 'checkbox' || el.type === 'radio') return false;
      return !String(el.value || '').trim();
    });

    const hasChallenge = detectVerificationChallenge();
    let submitted = false;
    let message = `Filled ${filled} field${filled === 1 ? '' : 's'}${resumeAttached ? ' and attached resume' : ''}.`;

    if (hasChallenge) {
      message += ' Verification check detected — please complete it and submit manually.';
    } else if (missingRequired.length > 0) {
      missingRequired[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      missingRequired[0].focus();
      message += ` ${missingRequired.length} required field${missingRequired.length === 1 ? '' : 's'} still need your review.`;
    } else if (autoSubmit) {
      const submitBtn = document.querySelector('button[type="submit"], input[type="submit"], [data-testid*="submit" i]');
      if (submitBtn && isVisible(submitBtn) && !submitBtn.disabled) {
        submitBtn.click();
        submitted = true;
        message += ' Submitted application!';
      } else {
        message += ' Ready to submit (click the Submit button on the page).';
      }
    }

    return { ok: true, filled, resumeAttached, missingRequired: missingRequired.length, hasChallenge, submitted, message };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'CJE_AUTOFILL') {
      runAutoFill(msg.profile, Boolean(msg.autoSubmit), msg.customAnswers || {})
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
  });
})();
