/**
 * BaseWidget.mjs — shared helper for standardized widget chrome.
 * =============================================================
 *
 * Provides reusable helpers that generate consistent widget header +
 * container HTML. All dashboard/overview widgets use the same .widget /
 * .w-h / .w-emoji / .w-title / .w-meta CSS pattern, so this helper
 * eliminates repetitive inline styles and gives a single point of
 * change for the widget chrome.
 *
 * Usage:
 *   window.BaseWidget.header('🌍', 'Interactive Map', 'Live') →
 *     '<div class="w-h">...'
 *
 *   window.BaseWidget.container(content, 'map-widget') →
 *     '<div class="widget map-widget">...'
 *
 *   window.BaseWidget.create('🌍', 'Map', 'Live', bodyHtml, 'map-widget') →
 *     full widget HTML with header + body
 *
 * Conventions:
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; loaded BEFORE any widget file that uses it.
 *
 * Tests: none needed — logic is trivial HTML concatenation.
 */

  'use strict';

  var BaseWidget = {};

  /**
   * Generate a standardized widget header (.w-h) with emoji, title, and
   * optional meta badge.
   * @param {string} emoji — icon/emoji for the w-emoji span
   * @param {string} title — text for the w-title span (English fallback)
   * @param {string} [meta] — optional HTML for the w-meta badge
   * @param {object} [opts]
   * @param {string} [opts.titleId] — optional id for the w-title span
   * @param {string} [opts.i18nKey] — i18n dict key for translating the title.
   *   When provided, the title is looked up in window.i18nDict[i18nKey][locale]
   *   and falls back to the `title` argument when no translation exists.
   * @param {string} [opts.extraClass] — optional extra class for .w-h
   * @param {string} [opts.metaHtml] — raw HTML for meta area
   * @param {string} [opts.actionsHtml] — optional right-aligned header actions
   *   HTML (rendered in a .widget-actions slot after the meta badge, e.g. the
   *   canonical ⚠️ Demo data badge). Trusted chrome slot — pass widget-built
   *   HTML only, never user input.
   * @returns {string} HTML string
   */
  BaseWidget.header = function (emoji, title, meta, opts) {
    opts = opts || {};
    // Auto-translate title via i18n dict when an i18nKey is provided.
    var displayTitle = title;
    if (opts.i18nKey && typeof window !== 'undefined' && window.i18nDict) {
      try {
        var locale = (window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        var entry = window.i18nDict[opts.i18nKey];
        if (entry && entry[locale]) displayTitle = entry[locale];
      } catch (_) { /* keep English fallback */ }
    }
    var cls = 'w-h' + (opts.extraClass ? ' ' + opts.extraClass : '');
    var titleId = opts.titleId ? ' id="' + opts.titleId + '"' : '';
    var html = '<div class="' + cls + '">' +
      '<span class="w-emoji" aria-hidden="true">' + emoji + '</span>' +
      '<span class="w-title"' + titleId + '>' + displayTitle + '</span>';
    if (opts.metaHtml) {
      html += opts.metaHtml;
    } else if (meta != null && meta !== '') {
      html += '<span class="w-meta">' + meta + '</span>';
    }
    // Right-aligned header actions (e.g. demo badge). Reuses the shared
    // .widget-actions chrome: `.widget .w-meta + .widget-actions` keeps the
    // slot flush against the meta badge, which itself is pushed right by
    // `margin-left: auto`, so the actions land at the header's top-right.
    if (opts.actionsHtml) {
      html += '<span class="widget-actions">' + opts.actionsHtml + '</span>';
    }
    html += '</div>';
    return html;
  };

  /**
   * Wrap body content in a standardized widget container.
   * @param {string} body — inner HTML (header + content)
   * @param {string} [extraClass] — extra class(es) for the .widget div
   * @param {object} [opts]
   * @param {string} [opts.role] — aria role (default: 'region')
   * @param {string} [opts.labelledBy] — aria-labelledby value
   * @returns {string} HTML string
   */
  BaseWidget.container = function (body, extraClass, opts) {
    opts = opts || {};
    var cls = 'widget' + (extraClass ? ' ' + extraClass : '');
    var attrs = ' role="' + (opts.role || 'region') + '"';
    if (opts.labelledBy) attrs += ' aria-labelledby="' + opts.labelledBy + '"';
    if (opts.style) attrs += ' style="' + opts.style + '"';
    if (opts.onclick) attrs += ' onclick="' + opts.onclick + '"';
    if (opts.id) attrs += ' id="' + opts.id + '"';
    return '<div class="' + cls + '"' + attrs + '>' +
      body +
    '</div>';
  };

  /**
   * Create a complete widget in one call.
   * @param {string} emoji
   * @param {string} title
   * @param {string} [meta]
   * @param {string} body — content BELOW the header row
   * @param {string} [extraClass] — extra class for .widget
   * @param {object} [opts]
   * @param {string} [opts.titleId]
   * @param {string} [opts.labelledBy]
   * @returns {string} HTML string
   */
  BaseWidget.create = function (emoji, title, meta, body, extraClass, opts) {
    opts = opts || {};
    var h = this.header(emoji, title, meta, {
      titleId: opts.titleId,
    });
    var fullBody = h + (body || '');
    return this.container(fullBody, extraClass, {
      role: opts.role || 'region',
      labelledBy: opts.labelledBy || opts.titleId || undefined,
    });
  };

  if (typeof window !== 'undefined') {
    window.BaseWidget = BaseWidget;
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { BaseWidget };
