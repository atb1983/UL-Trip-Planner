/**
 * PillPicker.mjs — Canonical Interactive Pill Button & Dropdown Picker Component.
 * ==============================================================================
 * A reusable, compact UI primitive for interactive parameter pills that expand
 * into focused, dark-glassmorphism floating pickers (options lists, range sliders,
 * or custom content).
 *
 * Component contract:
 *   window.PillPicker = {
 *     create(options)               → instance api
 *     renderHtml(options)           → HTML string for static markup
 *     init(elementOrId, options)    → mounts and returns instance api
 *   }
 *
 * Config Options:
 *   - id: string (unique identifier)
 *   - label: string (e.g. 'Temp', 'Weather', 'Activity')
 *   - icon: string (e.g. '🌡️', '☀️', '⛺')
 *   - value: any (initial selected value)
 *   - displayValue: string (optional formatted string for pill display)
 *   - type: 'options' | 'slider' | 'custom'
 *   - options: Array<{ value, label, icon?, desc?, badge? }>
 *   - slider: { min, max, step, unit, presets: Array<{ value, label }> }
 *   - onChange: function(newValue, selectedItem?)
 *
 * Instance API:
 *   - getValue() → current value
 *   - setValue(val, displayVal?) → updates pill and popover state
 *   - open() / close() / toggle() → controls popover visibility
 *   - destroy() → cleans up event listeners
 *
 * Conventions (AGENTS.md §1.3 / §4.1): Browser module, IIFE + global export.
 */
(function () {
  'use strict';

  function escapeHtml(str) {
    if (str === undefined || str === null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Render the static HTML string for a PillPicker.
   */
  function renderHtml(opts) {
    opts = opts || {};
    var id = opts.id || ('pill-picker-' + Math.random().toString(36).substring(2, 9));
    var label = opts.label ? '<span class="td-pill-lbl">' + escapeHtml(opts.label) + ':</span>' : '';
    var icon = opts.icon ? '<span class="td-pill-ico">' + escapeHtml(opts.icon) + '</span>' : '';
    var displayVal = opts.displayValue || opts.value || '';
    var type = opts.type || 'options';

    var html = '<div class="td-pill-picker-wrap" id="' + escapeHtml(id) + '-wrap">';
    html += '<button type="button" class="td-pill-btn" id="' + escapeHtml(id) + '-btn" aria-haspopup="dialog" aria-expanded="false">';
    html += icon;
    html += label;
    html += '<span class="td-pill-val" id="' + escapeHtml(id) + '-val">' + escapeHtml(displayVal) + '</span>';
    html += '<span class="td-pill-caret">▾</span>';
    html += '</button>';

    html += '<div class="td-pill-popover" id="' + escapeHtml(id) + '-popover" role="dialog" aria-modal="false">';

    if (opts.title || opts.label) {
      html += '<div class="td-pill-pop-head">';
      html += '<span>' + escapeHtml(opts.title || opts.label) + '</span>';
      if (type === 'slider') {
        html += '<span class="td-pill-slider-display" id="' + escapeHtml(id) + '-slider-val">' + escapeHtml(displayVal) + '</span>';
      }
      html += '</div>';
    }

    if (type === 'slider' && opts.slider) {
      var s = opts.slider;
      html += '<div class="td-pill-slider-wrap">';
      html += '<span class="td-pill-slider-bound">' + escapeHtml(s.min + (s.unit || '')) + '</span>';
      html += '<input type="range" class="td-pill-slider-input" id="' + escapeHtml(id) + '-slider" ';
      html += 'min="' + s.min + '" max="' + s.max + '" step="' + (s.step || 1) + '" value="' + opts.value + '" />';
      html += '<span class="td-pill-slider-bound">' + escapeHtml(s.max + (s.unit || '')) + '</span>';
      html += '</div>';

      if (s.presets && s.presets.length > 0) {
        html += '<div class="td-pill-presets-grid">';
        for (var p = 0; p < s.presets.length; p++) {
          var pr = s.presets[p];
          html += '<button type="button" class="td-pill-preset-btn" data-preset-val="' + escapeHtml(pr.value) + '">';
          html += escapeHtml(pr.label);
          html += '</button>';
        }
        html += '</div>';
      }
    } else if (type === 'options' && opts.options) {
      html += '<div class="td-pill-options-list">';
      for (var i = 0; i < opts.options.length; i++) {
        var opt = opts.options[i];
        var isAct = String(opt.value) === String(opts.value) ? ' active' : '';
        html += '<button type="button" class="td-pill-opt-card' + isAct + '" data-opt-val="' + escapeHtml(opt.value) + '">';
        if (opt.icon) {
          html += '<span class="td-pill-opt-ico">' + escapeHtml(opt.icon) + '</span>';
        }
        html += '<div class="td-pill-opt-text">';
        html += '<strong class="td-pill-opt-title">' + escapeHtml(opt.label) + '</strong>';
        if (opt.desc) {
          html += '<div class="td-pill-opt-desc">' + escapeHtml(opt.desc) + '</div>';
        }
        html += '</div>';
        if (opt.badge) {
          html += '<span class="td-pill-opt-badge">' + escapeHtml(opt.badge) + '</span>';
        }
        html += '</button>';
      }
      html += '</div>';
    } else if (type === 'custom' && opts.customHtml) {
      html += opts.customHtml;
    }

    html += '</div>'; // popover
    html += '</div>'; // wrap
    return html;
  }

  /**
   * Mount and wire interactive behavior for a PillPicker instance.
   */
  function init(elementOrId, opts) {
    opts = opts || {};
    var wrap = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
    if (!wrap) return null;

    var id = opts.id || wrap.id.replace(/-wrap$/, '');
    var btn = wrap.querySelector('.td-pill-btn') || document.getElementById(id + '-btn');
    var popover = wrap.querySelector('.td-pill-popover') || document.getElementById(id + '-popover');
    var valDisplay = wrap.querySelector('.td-pill-val') || document.getElementById(id + '-val');
    var iconDisplay = wrap.querySelector('.td-pill-ico');
    var sliderValDisplay = wrap.querySelector('.td-pill-slider-display');
    var sliderInput = wrap.querySelector('.td-pill-slider-input');

    var currentValue = opts.value;
    var isOpen = false;

    function open() {
      if (isOpen) return;
      // Close any other open PillPickers in the document
      document.querySelectorAll('.td-pill-popover.td-open').forEach(function (p) {
        p.classList.remove('td-open');
        var b = p.parentElement ? p.parentElement.querySelector('.td-pill-btn') : null;
        if (b) {
          b.classList.remove('active');
          b.setAttribute('aria-expanded', 'false');
        }
      });

      isOpen = true;
      popover.classList.add('td-open');
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      popover.classList.remove('td-open');
      btn.classList.remove('active');
      btn.setAttribute('aria-expanded', 'false');
    }

    function toggle() {
      if (isOpen) close(); else open();
    }

    function setValue(newVal, newDisplayVal, itemObj) {
      currentValue = newVal;
      var strDisplay = newDisplayVal || String(newVal);
      if (valDisplay) valDisplay.textContent = strDisplay;
      if (sliderValDisplay) sliderValDisplay.textContent = strDisplay;
      if (sliderInput) sliderInput.value = newVal;

      if (itemObj && itemObj.icon && iconDisplay) {
        iconDisplay.textContent = itemObj.icon;
      }

      // Update active card states
      wrap.querySelectorAll('.td-pill-opt-card').forEach(function (card) {
        var cVal = card.getAttribute('data-opt-val');
        card.classList.toggle('active', String(cVal) === String(newVal));
      });

      if (typeof opts.onChange === 'function') {
        opts.onChange(newVal, itemObj);
      }
    }

    function onBtnClick(e) {
      e.stopPropagation();
      toggle();
    }

    function onOptionClick(e) {
      var card = e.target.closest('.td-pill-opt-card');
      if (!card) return;
      e.stopPropagation();
      var optVal = card.getAttribute('data-opt-val');
      var optObj = (opts.options || []).find(function (o) { return String(o.value) === String(optVal); }) || {
        value: optVal,
        label: card.querySelector('.td-pill-opt-title')?.textContent || optVal,
        icon: card.querySelector('.td-pill-opt-ico')?.textContent
      };

      setValue(optVal, optObj.label, optObj);
      close();
    }

    function onPresetClick(e) {
      var preset = e.target.closest('.td-pill-preset-btn');
      if (!preset) return;
      e.stopPropagation();
      var pVal = preset.getAttribute('data-preset-val');
      var unit = (opts.slider && opts.slider.unit) || '';
      setValue(pVal, pVal + unit);
      close();
    }

    function onSliderChange(e) {
      var sVal = e.target.value;
      var unit = (opts.slider && opts.slider.unit) || '';
      var disp = opts.slider && typeof opts.slider.format === 'function'
        ? opts.slider.format(sVal)
        : (sVal + unit);
      setValue(sVal, disp);
    }

    function onDocClick(e) {
      if (!wrap.contains(e.target)) {
        close();
      }
    }

    function onDocKeyDown(e) {
      if (e.key === 'Escape' && isOpen) {
        close();
        btn.focus();
      }
    }

    btn.addEventListener('click', onBtnClick);
    wrap.addEventListener('click', onOptionClick);
    wrap.addEventListener('click', onPresetClick);
    if (sliderInput) {
      sliderInput.addEventListener('input', onSliderChange);
    }
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKeyDown);

    function destroy() {
      btn.removeEventListener('click', onBtnClick);
      wrap.removeEventListener('click', onOptionClick);
      wrap.removeEventListener('click', onPresetClick);
      if (sliderInput) {
        sliderInput.removeEventListener('input', onSliderChange);
      }
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKeyDown);
    }

    return {
      id: id,
      open: open,
      close: close,
      toggle: toggle,
      getValue: function () { return currentValue; },
      setValue: setValue,
      destroy: destroy
    };
  }

  function create(opts) {
    var html = renderHtml(opts);
    return {
      html: html,
      mount: function (targetContainer) {
        var container = typeof targetContainer === 'string' ? document.getElementById(targetContainer) : targetContainer;
        if (!container) return null;
        container.innerHTML = html;
        var wrap = container.querySelector('.td-pill-picker-wrap') || container.firstElementChild;
        return init(wrap, opts);
      }
    };
  }

  window.PillPicker = {
    renderHtml: renderHtml,
    init: init,
    create: create
  };
})();
