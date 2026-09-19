/* i18n.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdApplyI18n = function tdApplyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
  const dict = window.i18nDict;
  const localized = function (key) {
    return (dict[key] && (dict[key][locale] || dict[key].en)) || '';
  };
  const out = rootHtml.replace(
    /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_match, tag, attrsBefore, key, attrsAfter, inner) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
      return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
    }
  );
  // Attribute hooks (data-i18n-aria-label / -title / -placeholder) on this
  // view's OWN markup. The shell's applyI18nBridge owns the document-wide
  // attribute pass, but it runs on a locale switch / panel open — a designer
  // mounted AFTER that last walk (every host mounts it via a deferred
  // globalMountTripDesignerView call) would otherwise keep the English
  // attribute until the user switched language again. Resolving them in the
  // template pass makes the view's markup self-contained. The hook attribute
  // stays in place (the shell walker resolves the same key to the same value).
  return out.replace(/<[a-z0-9]+[^>]*data-i18n-(?:aria-label|title|placeholder)="[^"]+"[^>]*>/gi,
    function (tag) {
      const hook = /data-i18n-(aria-label|title|placeholder)="([^"]+)"/i.exec(tag);
      if (!hook) return tag;
      const value = localized(hook[2]);
      if (!value) return tag;
      // Target the REAL attribute, never the hook's own tail. `\b` also matches
      // between the `-` and the `aria-label` INSIDE `data-i18n-aria-label`, so an
      // unanchored name rewrote the hook's value into the translated sentence
      // and left the English fallback sitting on the element: the attribute
      // stayed untranslated, and the key was destroyed for the shell's own
      // walker (it looks the sentence up, finds nothing, and keeps the English
      // attr). The name must therefore start at a boundary that is not a `-` or
      // a word character — which is also what makes the markup order
      // (hook-first vs attribute-first) irrelevant.
      const attrRe = new RegExp('(^|[\\s"\'])(' + hook[1] + ')="[^"]*"', 'i');
      if (!attrRe.test(tag)) return tag;
      return tag.replace(attrRe, function (_m, pre) {
        return pre + hook[1] + '="' + value.replace(/"/g, '&quot;') + '"';
      });
    });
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
