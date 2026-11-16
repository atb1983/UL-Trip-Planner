/**
 * TrailTipsFullWidget.mjs — Extended Trail Tips inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  function _tt(key, fallback) {
    try { if (typeof window !== 'undefined' && window.globalT) { var v = window.globalT(key); if (v && v !== key) return v; } } catch (_) {}
    return fallback;
  }

  function _ttSlug(title){ return String(title||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
  function _ttTip(tip,field){ try{ if(typeof window!=='undefined'&&window.globalT&&tip&&tip.title){ var k='widget.trailTip.'+_ttSlug(tip.title)+'.'+field; var v=window.globalT(k); if(v&&v!==k) return v; } }catch(_){ } return tip ? (tip[field]||'') : ''; }
  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _ttSvg(name, fallback) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    if (name && icons[name]) return icons[name];
    return fallback || '';
  }

  function _ttTipIcon(tip) {
    if (!tip) return _ttSvg('svgSparkle', '');
    var key = tip.icon || '';
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    if (key && icons[key]) return icons[key];
    var byKey = {
      svgSun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>',
      svgDroplet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s6 6.4 6 10.3A6 6 0 0 1 6 13.8c0-3.9 6-10.3 6-10.3z"></path></svg>',
      svgLeaf: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-7 0-12 3-14 8 0 5 3 8 8 8 5-2 8-7 8-14 0-.7-.7-2-2-2z"></path><path d="M6 12c3 0 6 2 8 6"></path></svg>',
      svgSnowflake: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v18"></path><path d="M4.2 7.5 19.8 16.5"></path><path d="M19.8 7.5 4.2 16.5"></path><path d="m9 5 3 2 3-2"></path><path d="m9 19 3-2 3 2"></path><path d="m5 10.5 3.5.5L10 8"></path><path d="m14 16 1.5-3 3.5.5"></path></svg>',
      svgBolt: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"></path></svg>'
    };
    if (key && byKey[key]) return byKey[key];
    // Fallback by emoji for legacy/unknown tips
    var em = tip.emoji || '';
    if (em === '💧' || em === '🚰' || em === '🧴') return byKey.svgDroplet;
    if (em === '☀️' || em === '🥵') return byKey.svgSun || _ttSvg('svgCloudSun', '');
    if (em === '❄️' || em === '🧊') return byKey.svgSnowflake;
    if (em === '🌿' || em === '🌸' || em === '🍂') return byKey.svgLeaf;
    if (em === '🔋') return byKey.svgBolt;
    if (em === '🧭') return _ttSvg('svgCompass', '');
    if (em === '🌡️') return _ttSvg('svgThermometer', '');
    if (em === '🌙' || em === '🛌') return _ttSvg('svgMoon', '');
    if (em === '🌄') return _ttSvg('svgSunrise', '');
    if (em === '🌧️' || em === '☔' || em === '⛈️') return _ttSvg('svgCloudRain', '');
    if (em === '🌫️') return _ttSvg('svgCloudSun', '');
    if (em === '💨' || em === '🌬️') return _ttSvg('svgWind', '');
    if (em === '🔥' || em === '🧯') return _ttSvg('svgFlame', '');
    if (em === '🏕️') return _ttSvg('svgCamp', '');
    if (em === '⛰️' || em === '🏔️' || em === '🪨') return _ttSvg('svgMountain', '');
    if (em === '🧤') return _ttSvg('svgShirt', '');
    if (em === '💉' || em === '💊') return _ttSvg('svgBandage', '');
    if (em === '⏱️') return _ttSvg('svgClock', '');
    if (em === '📱') return _ttSvg('svgSignal', '');
    if (em === '🆘') return _ttSvg('svgAlert', '');
    if (em === '🎒') return _ttSvg('svgBox', '');
    if (em === '🍫' || em === '🍌') return _ttSvg('svgMeal', '');
    if (em === '🌍') return _ttSvg('svgRoute', '');
    if (em === '📏') return _ttSvg('svgRuler', '');
    if (em === '⚖️') return _ttSvg('svgScale', '');
    if (em === '🐕' || em === '🐻' || em === '🐕‍🦺') return _ttSvg('svgPaw', '');
    if (em === '🚴' || em === '🏃') return _ttSvg('svgActivity', '');
    if (em === '🧍') return _ttSvg('svgUser', '');
    if (em === '🥾') return _ttSvg('svgFootprints', '');
    return _ttSvg('svgSparkle', '') || _ttSvg('svgCompass', '');
  }

  function _ttCategory(tip) {
    var key = String((tip && tip.icon) || '').toLowerCase();
    var title = String((tip && tip.title) || '').toLowerCase();
    var em = String((tip && tip.emoji) || '');
    if (key === 'svgdroplet' || key === 'svgwater' || /water|hydrat|creek|drink|spf|sunscreen/.test(title) || em === '💧' || em === '🚰' || em === '🧴') return 'water';
    if (key === 'svgmeal' || /calor|food|nutrition|snack|eat|cramp|breakfast|cook|dinner/.test(title) || em === '🍫' || em === '🍌' || em === '🍽️') return 'food';
    if (key === 'svgcompass' || key === 'svgroute' || key === 'svgmap' || /route|navigat|map|compass|gps|waypoint|know your route/.test(title) || em === '🧭' || em === '🌍') return 'navigation';
    if (key === 'svgsun' || key === 'svgsunrise' || key === 'svgcloudsun' || key === 'svgcloudrain' || key === 'svgwind' || key === 'svgsnowflake' || key === 'svgthermometer' || /sun|heat|uv|cold|winter|snow|rain|storm|weather|wind|fog|layer|temperature|daylight/.test(title) || em === '☀️' || em === '🥵' || em === '❄️' || em === '🧊' || em === '🌧️' || em === '☔' || em === '⛈️' || em === '🌫️' || em === '💨' || em === '🌬️' || em === '🌡️' || em === '🌄' || em === '🧤') return 'weather';
    if (key === 'svgbandage' || key === 'svgalert' || key === 'svgsignal' || key === 'svgshield' || /first aid|emergency|safety|injur|medical|blister|communi|satellite|inreach|locator|wildlife|bear|fire/.test(title) || em === '💉' || em === '💊' || em === '🆘' || em === '📱' || em === '🐻' || em === '🔥' || em === '🧯') return 'safety';
    if (key === 'svgcamp' || key === 'svgmoon' || /camp|sleep|tent|overnight|shelter|pitch/.test(title) || em === '🏕️' || em === '🌙' || em === '🛌') return 'camp';
    if (key === 'svgleaf' || key === 'svgpaw' || key === 'svgmountain' || /leave no trace|wildlife|dog|creek|crossing|altitude|trail etiquette|nature/.test(title) || em === '🌿' || em === '🌸' || em === '🍂' || em === '🐕' || em === '🐕‍🦺' || em === '🪨' || em === '⛰️' || em === '🏔️') return 'nature';
    if (key === 'svgclock' || key === 'svgactivity' || key === 'svguser' || key === 'svgruler' || key === 'svgscale' || /pace|start early|structure|long day|solo|intensity|time|daylight|plan/.test(title) || em === '⏱️' || em === '🏃' || em === '🚴' || em === '🧍' || em === '📏' || em === '⚖️') return 'planning';
    if (key === 'svgbox' || key === 'svgbolt' || key === 'svgfootprints' || key === 'svgshirt' || key === 'svgflame' || /pack|gear|boot|power|battery|redundan|tool|weight|ultralight|clothing/.test(title) || em === '🎒' || em === '🔋' || em === '🥾') return 'gear';
    return 'default';
  }

  function _ttTint(cat) {
    var map = {
      water:     { fg: '#38bdf8', bg: 'rgba(56,189,248,0.14)', bd: 'rgba(56,189,248,0.28)' },
      food:      { fg: '#fb923c', bg: 'rgba(251,146,60,0.14)',  bd: 'rgba(251,146,60,0.28)' },
      navigation:{ fg: '#818cf8', bg: 'rgba(129,140,248,0.14)', bd: 'rgba(129,140,248,0.28)' },
      weather:   { fg: '#f59e0b', bg: 'rgba(245,158,11,0.14)',  bd: 'rgba(245,158,11,0.28)' },
      safety:    { fg: '#f87171', bg: 'rgba(248,113,113,0.14)', bd: 'rgba(248,113,113,0.28)' },
      camp:      { fg: '#a78bfa', bg: 'rgba(167,139,250,0.14)', bd: 'rgba(167,139,250,0.28)' },
      nature:    { fg: '#34d399', bg: 'rgba(52,211,153,0.14)',  bd: 'rgba(52,211,153,0.28)' },
      planning:  { fg: '#22d3ee', bg: 'rgba(34,211,238,0.14)',  bd: 'rgba(34,211,238,0.28)' },
      gear:      { fg: '#94a3b8', bg: 'rgba(148,163,184,0.14)', bd: 'rgba(148,163,184,0.28)' },
      default:   { fg: '#06b6d4', bg: 'rgba(6,182,212,0.14)',   bd: 'rgba(6,182,212,0.28)' }
    };
    return map[cat] || map.default;
  }

  function _ttIconWrap(svg, cls, style, tint) {
    if (!svg) return '';
    var fg = (tint && tint.fg) || 'var(--accent,#06b6d4)';
    var bg = (tint && tint.bg) || 'rgba(6,182,212,0.10)';
    var base = 'display:inline-flex;align-items:center;justify-content:center;color:' + fg + ';background:' + bg + ';';
    return '<span class="' + (cls || '') + '" aria-hidden="true" style="' + base + (style || '') + '">' + svg + '</span>';
  }

  // Audit D14 (PR-SEP-10): this panel mounts only when the user opens Trail
  // Tips, so the mount IS the engagement — unlike the dashboard widgets, which
  // render on their own. The rows carry no id, so the (unique) title is the
  // identity, namespaced so it cannot collide with the general tips pool.
  import { markTipViewed } from './trip-dialer-facts.mjs';
  import { resolveTripContext, relevantTips, shuffle } from './TrailTipsWidget.mjs';

  function mountTrailTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var ctx = resolveTripContext();
    var tips = shuffle(relevantTips(ctx));

    var title = _tt('shell.sheet.title.TrailTipsFull', _tt('dashboard.widget.missionTips.title', 'Trail Tips'));
    var countLabel = _tt('widget.trailTips.essentialCount', '{count} essential tips').replace('{count}', String(tips.length));
    var headerIcon = _ttSvg('svgSparkle', '') || _ttSvg('svgCompass', '');
    var headerTint = { fg: '#fbbf24', bg: 'rgba(251,191,36,0.14)' };
    var html =
      '<div class="tt-full-root" style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          _ttIconWrap(headerIcon, 'tt-full-head-icon', 'width:28px;height:28px;border-radius:8px;flex-shrink:0;', headerTint) +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(title) + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + _esc(countLabel) + '</div>' +
          '</div>' +
        '</div>' +
        '<style>.tt-full-root .tt-full-head-icon svg,.tt-full-root .tt-tip-icon svg{display:block;width:1em;height:1em}.tt-full-root .tt-full-head-icon svg{width:16px;height:16px}.tt-full-root .tt-tip-icon svg{width:18px;height:18px}</style>' +
        '<div style="display:flex;flex-direction:column;gap:6px;">';

    for (var i = 0; i < tips.length; i++) {
      var t = tips[i];
      var tint = _ttTint(_ttCategory(t));
      html +=
        '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid ' + tint.bd + ';border-left:3px solid ' + tint.fg + ';border-radius:10px;">' +
          _ttIconWrap(_ttTipIcon(t), 'tt-tip-icon', 'width:28px;height:28px;border-radius:8px;flex-shrink:0;', tint) +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;margin-bottom:2px;">' + _esc(_ttTip(t,'title')) + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + _esc(_ttTip(t,'body')) + '</div>' +
          '</div>' +
        '</div>';
    }

    html += '</div></div>';
    slotEl.innerHTML = html;

    // Audit D14: record what was actually shown.
    for (var k = 0; k < tips.length; k++) {
      if (tips[k] && tips[k].title) markTipViewed('trailFull:' + tips[k].title);
    }
  }

  function unmountTrailTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TrailTipsFullTemplate = null;
    window.mountTrailTipsFull = mountTrailTipsFull;
    window.unmountTrailTipsFull = unmountTrailTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TrailTipsFull', { mount: mountTrailTipsFull, unmount: unmountTrailTipsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTrailTipsFull, unmountTrailTipsFull };
