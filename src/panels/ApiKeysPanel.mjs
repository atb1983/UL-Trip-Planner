/**
 * ApiKeysPanel — shared right-inspector configuration for all API providers.
 * ========================================================================
 *
 * The Preferences page keeps a compact provider overview. This panel owns
 * entry, validation, persistence, copy, visibility, and verification actions.
 * Provider rules and server behavior remain in the Preferences API bridge.
 *
 * NO import statements — GAS include-pipeline requirement.
 */


function _apiKeysSvg(name, fallback) {
  var paths = {
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z"></path><path d="M9.5 12.5 11 14l3.5-4"></path>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 1 1 8 0v3"></path>',
    warn: '<path d="M12 4 3 20h18L12 4z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path>',
    check: '<path d="M5 12.5 9.5 17 19 7.5"></path>',
    plus: '<path d="M12 5v14"></path><path d="M5 12h14"></path>',
    spinner: '<circle cx="12" cy="12" r="8" opacity=".25"></circle><path d="M12 4a8 8 0 0 1 8 8"></path>'
  };
  var p = paths[name];
  if (!p) return fallback || '';
  return '<svg class="api-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
}


function _apiKeysBridge() {
  return (typeof window !== 'undefined' && window.__preferencesApiKeys) || null;
}

// Locale lookup through the shell's globalT bridge (js/i18n-dict.mjs EN/ES
// catalog). globalT returns the raw key when missing — treat that as a miss
// and fall back to the English default so an absent key never renders as a
// bare key string in the panel.
function _apiKeysT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* bridge unavailable — use the fallback */ }
  return fallback || key;
}

function _apiKeysTF(key, fallback, vars) {
  var out = _apiKeysT(key, fallback);
  if (vars && typeof out === 'string') {
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        out = out.split('{' + k + '}').join(String(vars[k]));
      }
    }
  }
  return out;
}

var _API_KEYS_WHY_BANNER_KEY = 'td_apikeys_why_banner_dismissed';

function _apiKeysWhyBannerDismissed() {
  try { return window.localStorage.getItem(_API_KEYS_WHY_BANNER_KEY) === '1'; }
  catch (_) { return false; }
}

function _apiKeysDismissWhyBanner(slotEl) {
  try { window.localStorage.setItem(_API_KEYS_WHY_BANNER_KEY, '1'); } catch (_) {}
  if (!slotEl || !slotEl.querySelector) return;
  var banner = slotEl.querySelector('[data-api-why-banner]');
  if (banner) banner.remove();
}

function _apiKeysCategoryLabel(cat) {
  var map = {
    'Weather & Sky': ['panel.apiKeys.category.weatherSky', 'Weather & Sky'],
    'Maps & Location': ['panel.apiKeys.category.mapsLocation', 'Maps & Location'],
    'Integrations': ['panel.apiKeys.category.integrations', 'Integrations']
  };
  var entry = map[cat];
  return entry ? _apiKeysT(entry[0], entry[1]) : String(cat || 'Other');
}

function _apiKeysEscape(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
  });
}

function _apiKeysCurrentValue(_keyName) {
  // Raw values are never hydrated into the panel. Inputs are intentionally
  // empty and show only the server-provided masked status placeholder.
  return '';
}

function _apiKeysGroupByCategory(infos) {
  var groups = {};
  infos.forEach(function (info) {
    var cat = info.category || 'Other';
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(info);
  });
  return groups;
}

// TODO list: provider cards are hidden when ALL of their owning plugins are
// disabled — a disabled extension shouldn't surface its key config.
function _apiKeyProviderEnabled(info) {
  var ids = (info && info.pluginIds) || [];
  if (!ids.length) return true;
  return ids.some(function (pid) {
    try { return window.localStorage.getItem('plugin_' + pid) !== 'false'; } catch (_) { return true; }
  });
}

function _apiKeysBuildHtml(props) {
  var bridge = _apiKeysBridge();
  var infos = (bridge && typeof bridge.getInfo === 'function' ? bridge.getInfo() : [])
    .filter(_apiKeyProviderEnabled);
  var focusKey = props && props.focusKey ? String(props.focusKey) : '';
  var statusMap = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
  var groups = _apiKeysGroupByCategory(infos);
  var groupOrder = Object.keys(groups);
  var configuredCount = infos.filter(function (info) {
    return !!(statusMap[info.keyName] && statusMap[info.keyName].configured);
  }).length;

  var cardsHtml = groupOrder.map(function (cat) {
    var catCards = groups[cat].map(function (info) {
      var currentValue = _apiKeysCurrentValue(info.keyName);
      var status = statusMap[info.keyName] || { configured: false, masked: '' };
      var hasKey = !!status.configured;
      var pasteLabel = _apiKeysT('panel.apiKeys.pasteKey', 'Paste your API key…');
      var maskedTail = hasKey ? (status.masked || '••••••••') : pasteLabel;
      var message = bridge && typeof bridge.validationMessage === 'function'
        ? bridge.validationMessage(info, currentValue, hasKey)
        : { tone: 'neutral', text: '' };
      var isFocused = focusKey === info.keyName;
      var cardCls = 'api-cfg-card' + (hasKey ? ' is-configured' : ' is-missing') + (isFocused ? ' is-focused' : '');
      var usedByLabel = _apiKeysT('panel.apiKeys.usedBy.' + info.keyName, info.usedBy || 'App services');
      var formatLabel = _apiKeysT('panel.apiKeys.format.' + info.keyName, (info.validation && info.validation.formatLabel) || '');
      var formatText = _apiKeysTF('panel.apiKeys.expectedFormat', 'Expected format: {format}', { format: formatLabel });
      var getKeyLabel = _apiKeysT('panel.apiKeys.getKey', 'Get key');
      return ''
        + '<article class="' + cardCls + '" data-api-config-card="' + _apiKeysEscape(info.keyName) + '">'
        +   '<div class="api-cfg-card-head">'
        +     '<div class="api-cfg-identity">'
        +       '<span class="api-cfg-icon" aria-hidden="true">' + info.icon + '</span>'
        +       '<div class="api-cfg-copy"><strong>' + _apiKeysEscape(info.displayName) + '</strong><span>' + _apiKeysEscape(usedByLabel) + '</span></div>'
        +     '</div>'
        +     (hasKey ? '' : '<span class="api-cfg-status-badge is-missing" data-api-config-status="' + _apiKeysEscape(info.keyName) + '" title="' + _apiKeysEscape(_apiKeysT('panel.apiKeys.noKeySaved', 'No key saved')) + '" aria-label="' + _apiKeysEscape(_apiKeysT('panel.apiKeys.missing', 'API key missing')) + '">' + _apiKeysEscape(_apiKeysT('panel.apiKeys.missingBadge', 'Missing')) + '</span>')
        +   '</div>'
        +   '<div class="api-cfg-field">'
        +     '<div class="api-cfg-input-wrap is-' + message.tone + '">'
        +       '<input id="api-cfg-input-' + _apiKeysEscape(info.keyName) + '" type="password" class="api-cfg-input" data-api-config-input="' + _apiKeysEscape(info.keyName) + '" data-current-value="" placeholder="' + _apiKeysEscape(maskedTail) + '" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="' + _apiKeysEscape(info.displayName) + ' ' + _apiKeysEscape(_apiKeysT('panel.apiKeys.inputLabel', 'API key')) + '" />'
        +       '<button type="button" class="api-cfg-visibility" data-api-config-visibility="' + _apiKeysEscape(info.keyName) + '" aria-label="' + _apiKeysEscape(_apiKeysT('panel.apiKeys.toggleVisibility', 'Toggle API key visibility')) + '" title="' + _apiKeysEscape(_apiKeysT('panel.apiKeys.toggleVisibility', 'Toggle API key visibility')) + '">' + ((window.UL_ICONS || {}).svgEye || '') + '</button>'
        +     '</div>'
        +     '<div class="api-cfg-validation ' + message.tone + '" data-api-config-validation="' + _apiKeysEscape(info.keyName) + '" aria-live="polite">' + message.text + '</div>'
        +     '<div class="api-cfg-hint">' + _apiKeysEscape(formatText) + '</div>'
        +     (status.demo ? _apiKeysDemoWarning() : '')
        +   '</div>'
        +   '<div class="api-cfg-actions">'
        +     '<button type="button" class="api-cfg-btn api-cfg-btn-verify" data-api-config-verify="' + _apiKeysEscape(info.keyName) + '"' + (hasKey ? ' disabled aria-disabled="true"' : ' hidden') + '>' + _apiKeysSvg('check','✓') + ' ' + _apiKeysEscape(hasKey ? _apiKeysT('panel.apiKeys.verified', 'Verified') : _apiKeysT('panel.apiKeys.verifyKey', 'Verify key')) + '</button>'
        +     '<a class="api-cfg-btn api-cfg-btn-link" href="' + _apiKeysEscape(info.signUpUrl) + '" target="_blank" rel="noopener noreferrer">' + _apiKeysSvg('plus','＋') + ' ' + _apiKeysEscape(getKeyLabel) + '</a>'
        +   '</div>'
        +   '<div class="api-cfg-feedback neutral" data-api-config-feedback="' + _apiKeysEscape(info.keyName) + '" aria-live="polite"></div>'
        + '</article>';
    }).join('');

    return ''
      + '<div class="api-cfg-group">'
      +   '<div class="api-cfg-group-label"><span>' + _apiKeysEscape(_apiKeysCategoryLabel(cat)) + '</span></div>'
      +   catCards
      + '</div>';
  }).join('');

  var summaryText = _apiKeysTF('panel.apiKeys.summaryConfigured', '{configured} of {total} providers configured', {
    configured: configuredCount,
    total: infos.length
  });
  var whyBanner = '';
  if (!_apiKeysWhyBannerDismissed()) {
    whyBanner = ''
      + '<div class="api-cfg-why-banner" data-api-why-banner role="note">'
      +   '<span class="api-cfg-why-icon" aria-hidden="true">' + _apiKeysSvg('shield', '🔐') + '</span>'
      +   '<div class="api-cfg-why-copy">'
      +     '<strong class="api-cfg-why-title">' + _apiKeysEscape(_apiKeysT('panel.apiKeys.whyBanner.title', 'Why API keys are needed')) + '</strong>'
      +     '<p class="api-cfg-why-body">' + _apiKeysEscape(_apiKeysT('panel.apiKeys.whyBanner.body', 'Some features use external weather, sky, and routing services. Adding your own free keys lets Trip Dialed fetch live data for you while keeping usage under your account.')) + '</p>'
      +   '</div>'
      +   '<button type="button" class="api-cfg-why-dismiss" data-api-why-dismiss aria-label="' + _apiKeysEscape(_apiKeysT('panel.apiKeys.whyBanner.dismiss', 'Dismiss API key info')) + '" title="' + _apiKeysEscape(_apiKeysT('panel.apiKeys.whyBanner.dismiss', 'Dismiss API key info')) + '">'
      +     '<svg class="api-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg>'
      +   '</button>'
      + '</div>';
  }

  return ''
    + '<div class="api-cfg-panel">'
    +   whyBanner
    +   '<div class="api-cfg-summary-bar" role="status" aria-live="polite" data-api-config-summary>'
    +     '<span class="api-cfg-summary-icon" aria-hidden="true">' + _apiKeysSvg('shield','🔐') + '</span>'
    +     '<span class="api-cfg-summary-text">' + _apiKeysEscape(summaryText) + '</span>'
    +     '<span class="api-cfg-summary-count">' + _apiKeysEscape(_apiKeysT('panel.apiKeys.encrypted', 'Encrypted')) + '</span>'
    +   '</div>'
    +   cardsHtml
    +   '<div class="api-cfg-security-notice">'
    +     '<span class="api-cfg-security-icon" aria-hidden="true">' + _apiKeysSvg('lock','🔒') + '</span>'
    +     '<span>' + _apiKeysEscape(_apiKeysT('panel.apiKeys.securityNotice', 'Keys are encrypted with AES-256-GCM and never exposed in plaintext. Only masked status is shown when a key is saved.')) + '</span>'
    +   '</div>'
    + '</div>';
}

// DEMO_KEY limitation notice — shown on the NASA card while the effective
// key is NASA's public demo fallback (new accounts are pre-seeded with it).
// Warns about the shared rate limits and points to the free personal key.
function _apiKeysDemoWarning() {
  return ''
    + '<div class="api-cfg-demo-warning" role="note" data-api-config-demo-warning>'
    +   '<span class="api-cfg-demo-ico" aria-hidden="true">' + _apiKeysSvg('warn','⚠️') + '</span>'
    +   '<div class="api-cfg-demo-body">'
    +     '<strong>' + _apiKeysEscape(_apiKeysT('preferences.apiKey.nasaDemoTitle', 'Demo key active')) + '</strong>'
    +     '<span>' + _apiKeysEscape(_apiKeysT('preferences.apiKey.nasaDemoBody', 'The public DEMO_KEY is shared and rate-limited to 30 requests/hour and 50 requests/day per IP — enough to explore, not to plan actively. Get your free personal key at api.nasa.gov to raise this to 1,000 requests/hour.')) + '</span>'
    +   '</div>'
    + '</div>';
}

function _apiKeysRefreshOverview() {
  if (typeof window.globalRefreshApiKeyOverview === 'function') {
    window.globalRefreshApiKeyOverview();
  }
}

function _apiKeysGetValue(input) {
  if (!input) return '';
  return input.value.trim() || input.getAttribute('data-current-value') || '';
}

function _apiKeysSetValidation(slotEl, keyName, value) {
  var bridge = _apiKeysBridge();
  var info = bridge && typeof bridge.getInfo === 'function'
    ? bridge.getInfo().find(function (item) { return item.keyName === keyName; })
    : null;
  if (!info || !bridge) return;
  var message = bridge.validationMessage(info, value);
  var hint = slotEl.querySelector('[data-api-config-validation="' + keyName + '"]');
  var wrap = slotEl.querySelector('[data-api-config-input="' + keyName + '"]')
    && slotEl.querySelector('[data-api-config-input="' + keyName + '"]').closest('.api-cfg-input-wrap');
  if (hint) {
    hint.textContent = message.text;
    hint.classList.remove('neutral', 'ok', 'warn', 'error');
    hint.classList.add(message.tone);
  }
  if (wrap) {
    wrap.classList.remove('is-neutral', 'is-ok', 'is-warn', 'is-error');
    wrap.classList.add('is-' + message.tone);
  }
}

function _apiKeysUpdateSummary(slotEl) {
  var bridge = _apiKeysBridge();
  var infos = bridge && typeof bridge.getInfo === 'function' ? bridge.getInfo() : [];
  var statusMap = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
  var configured = infos.filter(function (info) {
    return !!(statusMap[info.keyName] && statusMap[info.keyName].configured);
  }).length;
  var summaryText = slotEl.querySelector('.api-cfg-summary-text');
  if (summaryText) summaryText.textContent = _apiKeysTF('panel.apiKeys.summaryConfigured', '{configured} of {total} providers configured', { configured: configured, total: infos.length });
}

function _apiKeysSetVerifyState(slotEl, keyName, verified) {
  var btn = slotEl.querySelector('[data-api-config-verify="' + keyName + '"]');
  if (!btn) return;
  // Verify key only makes sense when there is something to verify: a typed
  // value, a saved key (shows as Verified), or a successful probe result.
  // With an empty input and no saved key, hide the button entirely.
  var input = slotEl.querySelector('[data-api-config-input="' + keyName + '"]');
  var statusMap = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
  var configured = !!(statusMap[keyName] && statusMap[keyName].configured);
  var hasValue = !!_apiKeysGetValue(input);
  var show = !!verified || configured || hasValue;
  btn.hidden = !show;
  if (show) btn.removeAttribute('hidden');
  else btn.setAttribute('hidden', '');
  btn.disabled = !!verified;
  if (verified) btn.setAttribute('aria-disabled', 'true');
  else btn.removeAttribute('aria-disabled');
  btn.innerHTML = _apiKeysSvg('check','✓') + ' ' + _apiKeysEscape(verified ? _apiKeysT('panel.apiKeys.verified', 'Verified') : _apiKeysT('panel.apiKeys.verifyKey', 'Verify key'));
}

function _apiKeysUpdateCardStatus(slotEl, keyName) {
  var statusMap = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
  var configured = !!(statusMap[keyName] && statusMap[keyName].configured);
  var card = slotEl.querySelector('[data-api-config-card="' + keyName + '"]');
  if (card) {
    card.classList.toggle('is-configured', configured);
    card.classList.toggle('is-missing', !configured);
  }
  var status = slotEl.querySelector('[data-api-config-status="' + keyName + '"]');
  if (status) {
    if (configured) {
      status.remove();
    } else {
      status.className = 'api-cfg-status-badge is-missing';
      status.innerHTML = _apiKeysEscape(_apiKeysT('panel.apiKeys.missingBadge', 'Missing'));
      status.setAttribute('title', _apiKeysT('panel.apiKeys.noKeySaved', 'No key saved'));
      status.setAttribute('aria-label', _apiKeysT('panel.apiKeys.missing', 'API key missing'));
    }
  } else if (!configured && card) {
    var head = card.querySelector('.api-cfg-card-head');
    if (head) {
      var badge = document.createElement('span');
      badge.className = 'api-cfg-status-badge is-missing';
      badge.setAttribute('data-api-config-status', keyName);
      badge.setAttribute('title', _apiKeysT('panel.apiKeys.noKeySaved', 'No key saved'));
      badge.setAttribute('aria-label', _apiKeysT('panel.apiKeys.missing', 'API key missing'));
      badge.textContent = _apiKeysT('panel.apiKeys.missingBadge', 'Missing');
      head.appendChild(badge);
    }
  }
  _apiKeysSetVerifyState(slotEl, keyName, configured);
}

function _apiKeysRunVerify(slotEl, bridge, keyName, value, opts) {
  opts = opts || {};
  var feedback = slotEl.querySelector('[data-api-config-feedback="' + keyName + '"]');
  if (!opts.silent && feedback) {
    feedback.innerHTML = _apiKeysSvg('spinner','⏳') + ' ' + _apiKeysEscape(_apiKeysT('panel.apiKeys.testing', 'Testing…'));
    feedback.className = 'api-cfg-feedback warn';
  }
  return Promise.resolve(bridge.test(keyName, value)).then(function (result) {
    if (feedback) {
      feedback.textContent = result.msg;
      var warn = !result.ok && /^⚠️/.test(String(result.msg || ''));
      feedback.className = 'api-cfg-feedback ' + (result.ok ? 'ok' : (warn ? 'warn' : 'error'));
    }
    // The CTA reports SAVED state, not the last probe. The card is built from
    // the status DTO, where any configured key already reads "Verified", so a
    // probe that fails for a key the server does have must not flip the button
    // back to an enabled "Verify key" — that is exactly what happened to a
    // long Garmin personal key whose probe 400'd on a payload cap the save path
    // accepted (user report: verified and saved still read "Verify key"). The
    // feedback line still tells the truth about the probe.
    var configured = !!((window.__apiKeyStatus || {})[keyName] && (window.__apiKeyStatus || {})[keyName].configured);
    _apiKeysSetVerifyState(slotEl, keyName, !!(result && result.ok) || configured);
    return result;
  }).catch(function () {
    return null;
  });
}

function _apiKeysPersistAndRefresh(slotEl, bridge, keyName, value) {
  return Promise.resolve(bridge.persist(slotEl, keyName, value)).then(function () {
    _apiKeysUpdateCardStatus(slotEl, keyName);
    _apiKeysRefreshOverview();
    _apiKeysUpdateSummary(slotEl);
    var info = bridge && typeof bridge.getInfo === 'function'
      ? bridge.getInfo().find(function (item) { return item.keyName === keyName; })
      : null;
    var trimmed = String(value == null ? '' : value).trim();
    var validFormat = !!(trimmed && info && typeof bridge.validationMessage === 'function' && bridge.validationMessage(info, trimmed).tone === 'ok');
    if (validFormat) {
      return _apiKeysRunVerify(slotEl, bridge, keyName, trimmed, { silent: false });
    }
    return null;
  }).catch(function () {
    // Persist errors are surfaced by the bridge/toast; keep UI consistent.
    _apiKeysUpdateCardStatus(slotEl, keyName);
    return null;
  });
}

function _apiKeysMount(slotEl, props) {
  if (!slotEl) return;
  var bridge = _apiKeysBridge();
  if (!bridge) {
    slotEl.innerHTML = '<div class="api-cfg-empty">' + _apiKeysEscape(_apiKeysT('panel.apiKeys.loading', 'API configuration is still loading. Reopen this panel in a moment.')) + '</div>';
    return;
  }
  slotEl.innerHTML = _apiKeysBuildHtml(props || {});
  _apiKeysUpdateSummary(slotEl);

  var whyDismiss = slotEl.querySelector('[data-api-why-dismiss]');
  if (whyDismiss) {
    whyDismiss.addEventListener('click', function () {
      _apiKeysDismissWhyBanner(slotEl);
    });
  }

  // Opening from a plugin key cell (e.g. ⚠️) passes focusKey. The matching
  // card already carries .is-focused — bring it into view so the user lands
  // on the relevant key instead of the top of the panel.
  if (props && props.focusKey) {
    var focusCard = slotEl.querySelector('[data-api-config-card="' + String(props.focusKey) + '"]');
    if (focusCard && typeof focusCard.scrollIntoView === 'function') {
      try { focusCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      catch (_e) { try { focusCard.scrollIntoView(); } catch (_e2) {} }
    }
  }

  // Clear any pending auto-save timers from a previous mount/re-render so
  // stale callbacks cannot persist old values after the panel refreshes.
  if (slotEl.__apiKeysTimers) {
    Object.keys(slotEl.__apiKeysTimers).forEach(function (k) {
      try { clearTimeout(slotEl.__apiKeysTimers[k]); } catch (_) {}
    });
  }
  var timers = slotEl.__apiKeysTimers = {};

  // Self-heal the status cache: the panel decides Configured/Missing from
  // window.__apiKeyStatus, which can be empty when the boot-time fetch
  // 302'd before auth resolved (saved keys would falsely read "Missing"
  // after a reload — user report). Fire the shared status fetch and
  // re-render once it resolves; it's promise-coalesced + idempotent, so
  // this is cheap and never duplicates an in-flight request.
  var statusEmpty = !window.__apiKeyStatus || Object.keys(window.__apiKeyStatus).length === 0;
  if (statusEmpty && typeof window.globalFetchDeveloperEnvApiKeys === 'function') {
    try {
      Promise.resolve(window.globalFetchDeveloperEnvApiKeys()).then(function () {
        // Re-render only if the panel is still mounted AND the user hasn't
        // started typing a key (a re-mount would wipe the in-progress edit).
        var beingEdited = false;
        var inputs = (slotEl && typeof slotEl.querySelectorAll === 'function')
          ? slotEl.querySelectorAll('[data-api-config-input]') : [];
        for (var i = 0; i < inputs.length; i++) {
          if (inputs[i] && inputs[i].dataset && inputs[i].dataset.userEdited === 'true') { beingEdited = true; break; }
        }
        if (!beingEdited && slotEl && typeof slotEl.querySelector === 'function' && slotEl.innerHTML) {
          _apiKeysMount(slotEl, props || {});
        }
      });
    } catch (_) { /* best-effort — status fetch must never break the panel */ }
  }
  slotEl.querySelectorAll('[data-api-config-input]').forEach(function (input) {
    var keyName = input.getAttribute('data-api-config-input');
    input.addEventListener('input', function () {
      input.dataset.userEdited = 'true';
      _apiKeysSetValidation(slotEl, keyName, input.value);
      _apiKeysSetVerifyState(slotEl, keyName, false);
      if (timers[keyName]) clearTimeout(timers[keyName]);
      timers[keyName] = setTimeout(function () {
        _apiKeysPersistAndRefresh(slotEl, bridge, keyName, input.value);
      }, 600);
    });
    input.addEventListener('blur', function () {
      if (timers[keyName]) clearTimeout(timers[keyName]);
      // A user can tab through an untouched masked field without intending
      // to clear its saved value. Only persist on blur after an actual edit.
      if (input.dataset.userEdited !== 'true') return;
      _apiKeysPersistAndRefresh(slotEl, bridge, keyName, input.value);
    });
  });

  slotEl.querySelectorAll('[data-api-config-visibility]').forEach(function (button) {
    button.addEventListener('click', function () {
      var input = slotEl.querySelector('[data-api-config-input="' + button.getAttribute('data-api-config-visibility') + '"]');
      if (!input) return;
      var visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      // Eye-off when the value is hidden, eye when it is revealed — inline SVG
      // from the registry, never a font glyph (see UiKit UL_ICONS).
      button.innerHTML = (visible ? (window.UL_ICONS || {}).svgEyeOff : (window.UL_ICONS || {}).svgEye) || '';
    });
  });

  // (Copy button removed — raw keys are never hydrated into the input, so
  // the field is empty unless the user is mid-edit and copying a key they
  // just typed is pointless.)

  slotEl.querySelectorAll('[data-api-config-verify]').forEach(function (button) {
    button.addEventListener('click', async function () {
      if (button.disabled) return;
      var keyName = button.getAttribute('data-api-config-verify');
      var value = _apiKeysGetValue(slotEl.querySelector('[data-api-config-input="' + keyName + '"]'));
      await _apiKeysRunVerify(slotEl, bridge, keyName, value, { silent: false });
    });
  });
}

function apiKeysPanelMount(slotEl, props) { _apiKeysMount(slotEl, props || {}); }
function apiKeysPanelUnmount() { /* no-op */ }
function apiKeysPanelRefresh(slotEl, props) { _apiKeysMount(slotEl, props || {}); }

var ApiKeysPanel = {
  mount: apiKeysPanelMount,
  unmount: apiKeysPanelUnmount,
  refresh: apiKeysPanelRefresh,
  getContent: function (props) { return _apiKeysBuildHtml(props || {}); }
};

if (typeof window !== 'undefined') window.ApiKeysPanel = ApiKeysPanel;
