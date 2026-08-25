/* i18n.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdApplyI18n = function tdApplyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
  const dict = window.i18nDict;
  return rootHtml.replace(
    /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_match, tag, attrsBefore, key, attrsAfter, inner) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
      return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
    }
  );
};;

globalThis.tdI18nText = function tdI18nText(key, fallback) {
  if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
    var locale = (typeof window.__tripDesignerLocale !== 'undefined') ? window.__tripDesignerLocale : 'en';
    var entry = window.i18nDict[key];
    return (entry[locale] || entry.en) || fallback;
  }
  return fallback;
};;

globalThis.tdI18nFmt = function tdI18nFmt(key, fallback, vars) {
  var s = tdI18nText(key, fallback);
  for (var k in vars) {
    if (Object.prototype.hasOwnProperty.call(vars, k)) {
      s = s.split('{' + k + '}').join(String(vars[k]));
    }
  }
  return s;
};;
