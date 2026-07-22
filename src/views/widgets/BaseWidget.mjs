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
 *   window.BaseWidget.header('🗺️', 'Interactive Map', 'Live') →
 *     '<div class="w-h">...'
 *
 *   window.BaseWidget.container(content, 'map-widget') →
 *     '<div class="widget map-widget">...'
 *
 *   window.BaseWidget.create('🗺️', 'Map', 'Live', bodyHtml, 'map-widget') →
 *     full widget HTML with header + body
 *
 * Conventions:
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; loaded BEFORE any widget file that uses it.
 *
 * Tests: none needed — logic is trivial HTML concatenation.
 */

(function () {
  'use strict';

  var BaseWidget = {};

  /**
   * Generate a standardized widget header (.w-h) with emoji, title, and
   * optional meta badge.
   * @param {string} emoji — icon/emoji for the w-emoji span
   * @param {string} title — text for the w-title span
   * @param {string} [meta] — optional HTML for the w-meta badge
   * @param {object} [opts]
   * @param {string} [opts.titleId] — optional id for the w-title span
   * @param {string} [opts.extraClass] — optional extra class for .w-h
   * @param {string} [opts.metaHtml] — raw HTML for meta area (bypasses .w-meta wrapping). Use when
   *                            you need data-bind or custom styling on the meta span.
   * @returns {string} HTML string
   */
  BaseWidget.header = function (emoji, title, meta, opts) {
    opts = opts || {};
    var cls = 'w-h' + (opts.extraClass ? ' ' + opts.extraClass : '');
    var titleId = opts.titleId ? ' id="' + opts.titleId + '"' : '';
    var html = '<div class="' + cls + '">' +
      '<span class="w-emoji" aria-hidden="true">' + emoji + '</span>' +
      '<span class="w-title"' + titleId + '>' + title + '</span>';
    if (opts.metaHtml) {
      // Raw meta HTML (caller provides full <span class="w-meta" ...> tag)
      html += opts.metaHtml;
    } else if (meta != null && meta !== '') {
      html += '<span class="w-meta">' + meta + '</span>';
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
})();
