(function () {
  'use strict';

  // ═══ GearItemDetail — SHARED gear-item detail popover ═══════════════════
  // One dialog for every surface that hovers a gear item. The Gear Pack
  // renders it on row hover (inside its `.gp-detail-pop` container) and the
  // Gear Optimizer renders it on cell hover (inside its `.gop-chip-pop`
  // container), so both show the SAME dialog (user request: "make this
  // shareable — show the same dialog on the gear optimizer when we hover over
  // a cell").
  //
  // Why a window bridge: both consumers run on the legacy include pipeline —
  // the pack is an ESM side-effect import (`/js/widgets/GearPackWidget.mjs`)
  // and the optimizer is an inlined classic include — so the shared renderer
  // is attached to `window` (same contract as the GearTaxonomy / GearKit
  // bridges; recorded in scripts/window-namespace-repo-baseline.json). It is
  // a UI component, not a service.
  //
  // Contract:
  //   render(o) → popover BODY html (head / photo / link / tags / meta /
  //               full-details / actions). Each surface wraps the body in its
  //               OWN positioned container (`gp-detail-pop` in the pack,
  //               `gop-chip-pop` in the optimizer) and adds the shared
  //               `gid-pop` class so css() scopes cleanly. Each surface binds
  //               its own data-* actions and passes them in as HTML
  //               fragments.
  //   css()     → the shared popover styles (dh-*, gp-badge, dla actions).
  //               Consumers inject it once (the pack appends it to its style
  //               element, the optimizer creates a `<style id="gid-styles">`).
  //
  // Output-safety: every user-controlled value is escaped at the boundary
  // (AGENTS.md §3.6); URLs are protocol-guarded to http/https only. Fragments
  // the caller passes (badges, chips, actions) are built by the caller's own
  // escaping helpers.

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _safeUrl(u) {
    var s = String(u == null ? '' : u).trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) return '';
    return s;
  }

  // Stroke marks for the dialog's own chrome. The close control and the product
  // link were text glyphs (✕ / 🔗): an emoji ignores `currentColor`, so the
  // link could not take the accent that makes it read as a link, and the pair
  // changed shape between platforms. Drawn geometry instead, on the same
  // `ul-ico-svg` vocabulary the rest of the app ships.
  var _ICONS = {
    close: '<path d="M18 6 6 18"></path><path d="M6 6l12 12"></path>',
    link: '<path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1L11 4.8"></path><path d="M14 11a5 5 0 0 0-7.1 0l-3 3A5 5 0 0 0 11 21l1.9-1.9"></path>'
  };
  function _ico(name) {
    var p = _ICONS[name];
    if (!p) return '';
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }

  function render(o) {
    o = o || {};
    var name = _esc(o.name || '');
    var badge = o.badgeHtml || '';
    var close = o.closeHtml ||
      '<button type="button" class="dh-close gp-dp-close" data-gid-close aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('common.closeDetails')!=='common.closeDetails')?window.globalT('common.closeDetails'):'Close details') + '">' + _ico('close') + '</button>';
    var photo = o.photoHtml || '';
    var url = _safeUrl(o.url);
    var link = url
      ? '<a class="dh-link" href="' + _esc(url) + '" target="_blank" rel="noopener noreferrer">' + _ico('link') + ' View product</a>'
      : '';
    var tags = o.tagsHtml || '';
    var temp = o.tempHtml || '';
    var meta = o.metaHtml || '';
    // A PACK says what it holds (capacity + comfort load) in its own block
    // under the weight row — see GearKit.packSpecFor. Callers pass the whole
    // wrapped block, so this component owns no pack knowledge at all; a
    // non-pack simply passes nothing and the dialog is unchanged.
    var spec = o.specHtml || '';
    var full = o.fullHtml || '';
    var actions = o.actionsHtml || '';
    // Tier badges live in their own row BELOW the photo (user request) — the
    // title keeps just the name, and the badges sit directly under the item
    // thumbnail instead of crowding the header next to it.
    var badges = badge ? '<div class="dh-badges">' + badge + '</div>' : '';
    var tagsRow = tags ? '<div class="dh-tags">' + tags + '</div>' : '';
    // PHOTO + CHIPS ARE ONE BAND (user request 2026-12-13: "improve and reorder
    // the layout a bit, make better use of the space"). The photo used to be a
    // full-width 82px well with one 34px glyph floating in it — a quarter of
    // the panel spent on empty gradient — and every chip below it then took a
    // row of its own. The thumbnail is a 68px square now and the badges, the
    // product link and the tags sit in the column beside it, so the same facts
    // read in about half the height. A caller that passes no photo (a plan
    // line) keeps the column at full width.
    var topInfo = badges + link + tagsRow;
    var top = (photo || topInfo)
      ? '<div class="dh-top">' +
          (photo ? '<div class="dh-photo" aria-hidden="true">' + photo + '</div>' : '') +
          (topInfo ? '<div class="dh-top-info">' + topInfo + '</div>' : '') +
        '</div>'
      : '';
    var html =
      '<div class="dh-head">' +
        '<div class="dt">' + name + '</div>' +
        close +
      '</div>' +
      top +
      // Temperature range chip (user request: "item details, show the
      // temperature range for that item") — its own row under the tags so
      // the canonical gradient strip + label read at a glance.
      (temp ? '<div class="dh-temp">' + temp + '</div>' : '') +
      (meta ? '<div class="dh-meta dm gp-dp-meta">' + meta + '</div>' : '') +
      spec +
      full +
      (actions ? '<div class="dla gp-dp-actions">' + actions + '</div>' : '');
    return html;
  }

  // Shared popover styles. Scoped under `.gid-pop` (added by BOTH containers)
  // so the rules never leak onto other `.dt` / `.dm` / `.dla` usages and the
  // css() output works identically inside the pack's and the optimizer's
  // popover containers. Position/display of the container itself stays with
  // each surface (row-relative in the pack, fixed in the optimizer).
  function css() {
    return '' +
      '.gid-pop .dh-head { display:flex; align-items:flex-start; justify-content:space-between; gap:10px; margin-bottom:8px; } ' +
      // TWO LINES OF NAME, THEN AN ELLIPSIS. The title was clamped to one line,
      // so a real product name ("Grey Nike Dri-FIT ADV TechKnit Ultra
      // short-sleeve running shirt performance") was cut at the first few words
      // of a card that had the room for it.
      '.gid-pop .dt { font-family:Sora,sans-serif; font-weight:800; font-size:13.5px; color:var(--text-primary,#f8fafc); line-height:1.25; flex:1; min-width:0; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; } ' +
      // The photo + chips band (see render()): a square thumbnail beside a
      // column of chips, so neither the well nor the rows waste height.
      '.gid-pop .dh-top { display:flex; align-items:flex-start; gap:10px; margin-bottom:8px; } ' +
      '.gid-pop .dh-top-info { display:flex; flex-direction:column; align-items:flex-start; gap:6px; flex:1 1 auto; min-width:0; } ' +
      // `--text-tertiary` here measured 3.00:1 on the popover surface against
      // this ✕'s size — below WCAG 1.4.3's 4.5:1 for text. The
      // `--text-secondary` token is the one this stylesheet already uses a line
      // away and it clears it; the box is a shade lighter to keep the control
      // from shouting over the detail it closes.
      '.gid-pop .dh-close { margin:0; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.16); color:var(--text-secondary,#cbd5e1); width:28px; height:28px; border-radius:7px; cursor:pointer; font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; padding:0; line-height:1; font-family:inherit; } ' +
      // Tier badges row below the photo (user request): wraps so MUST + NOT
      // IN CLOSET + any stay on one line when they fit.
      '.gid-pop .dh-badges { display:flex; flex-wrap:wrap; gap:5px; margin-bottom:0; } ' +
      // A badge that carries a CSS-DRAWN mark (NOT IN CLOSET's wardrobe + ✕)
      // owns a box the text must clear. Left inline, the 7px mark and the label
      // collided "⊠FUERA DEL ARMARIO" (user report 2026-11-29: the popover's
      // elements were offset into each other). Flex + a real gap gives the mark
      // its own column and centres it on the label's line.
      '.gid-pop .dh-badges .gp-badge { display:inline-flex; align-items:center; gap:5px; line-height:1.3; } ' +
      '.gid-pop .dh-close:hover { background:rgba(239,68,68,0.25); border-color:rgba(239,68,68,0.45); color:#ff7675; } ' +
      '.gid-pop .dh-photo { width:68px; height:68px; flex:0 0 auto; border-radius:10px; background:linear-gradient(145deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.02) 100%); border:1px solid rgba(255,255,255,0.08); margin-bottom:0; display:flex; align-items:center; justify-content:center; font-size:32px; color:var(--text-tertiary,#64748b); box-shadow:inset 0 1px 0 rgba(255,255,255,0.08); overflow:hidden; } ' +
      // A real photo (the item's saved image) fills the well; the caller's
      // chip class carries only chip-sized dimensions, so the well sizes it
      // here — one rule for every surface that passes an <img> as photoHtml.
      '.gid-pop .dh-photo img { display:block; width:100%; height:100%; object-fit:cover; } ' +
      '.gid-pop .dh-link { display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:700; color:var(--accent,#06b6d4); text-decoration:none; margin-bottom:0; } ' +
      '.gid-pop .dh-link:hover { text-decoration:underline; } ' +
      '.gid-pop .dh-tags { display:flex; gap:4px; flex-wrap:wrap; margin-bottom:0; } ' +
      '.gid-pop .dh-tag { font-size:8px; font-weight:800; padding:2px 7px; border-radius:4px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); } ' +
      // Temperature range chip — the strip uses the canonical GearKit
      // gradient (the same palette as the matrix chips), label right of it.
      '.gid-pop .dh-temp { display:flex; align-items:center; gap:6px; margin-bottom:8px; padding:4px 8px; border-radius:6px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); } ' +
      '.gid-pop .dh-temp .dh-temp-bar { width:38px; height:6px; border-radius:99px; flex-shrink:0; } ' +
      '.gid-pop .dh-temp .dh-temp-lbl { font-size:9.5px; font-weight:800; color:var(--text-secondary,#cbd5e1); letter-spacing:0.2px; } ' +
      '.gid-pop .dm { font-size:10px; color:var(--text-secondary,#94a3b8); line-height:1.5; margin-bottom:6px; } ' +
      '.gid-pop .dm strong { color:#f8fafc; font-family:Sora,sans-serif; } ' +
      // Category + subcategory BADGES (user: "the ACTIVE could be a badge
      // with an icon (subcategory) we need the category (clothing) as well
      // before the active") — icon pills in a wrap row. The category badge
      // carries its canonical category color inline (caller-provided). The sub
      // badge is neutral by default; callers that know the category pass the
      // canonical graded shade (GearTaxonomy.subColor), so one subcategory is
      // the same shade of its category everywhere.
      '.gid-pop .gid-tax { display:flex; flex-wrap:wrap; gap:5px; margin-bottom:8px; } ' +
      '.gid-pop .gid-badge { display:inline-flex; align-items:center; gap:4px; font-size:8.5px; font-weight:800; letter-spacing:0.2px; padding:3px 8px; border-radius:99px; border:1px solid; white-space:nowrap; } ' +
      '.gid-pop .gid-badge-sub { background:rgba(255,255,255,0.06); color:var(--text-secondary,#cbd5e1); border-color:rgba(255,255,255,0.16); } ' +
      // Counts-As pill in the detail popover (user request: item detail popover
      // should show the item type: worn / carry / consumable). Same vocabulary as
      // the pack row's toggle, shared from countsAsPill so the two cannot drift.
      '.gid-pop .gid-badge-counts-as.is-worn { background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); } ' +
      '.gid-pop .gid-badge-counts-as.gp-worn-toggle--cons { background:rgba(245,158,11,0.14); color:#fcd34d; border:1px solid rgba(245,158,11,0.4); } ' +
      '.gid-pop .gid-badge-counts-as.gp-worn-toggle--carry { background:rgba(96,165,250,0.12); color:#93c5fd; border:1px solid rgba(96,165,250,0.35); } ' +
      // Meta row: activity/reason on the left, the WEIGHT right-aligned in a
      // bigger display font — fills the popover width instead of a
      // left-hugging text column (user: "all the details text seem to be
      // shown to the left, leaving a lot of empty space to the right").
      '.gid-pop .gid-meta-row { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:8px; min-width:0; padding:6px 8px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); } ' +
      '.gid-pop .gid-meta-left { flex:1; min-width:0; } ' +
      '.gid-pop .gid-wt { font-family:Sora,sans-serif; font-weight:850; font-size:16px; color:var(--text-primary,#f8fafc); line-height:1; white-space:nowrap; flex-shrink:0; text-shadow:0 1px 4px rgba(0,0,0,0.5); } ' +
      // PACK FACTS — capacity + comfort load, directly under the weight row so
      // the three physical figures read as one answer (user request
      // 2026-12-02: "include the capacity and confort weight if PACK"). The
      // grid wraps to one column on a narrow popover instead of clipping, and
      // the label is small caps with the value in the display face — the same
      // hierarchy the weight row already uses, one step quieter.
      '.gid-pop .gid-spec { display:grid; grid-template-columns:repeat(auto-fit,minmax(104px,1fr)); gap:6px; margin:-2px 0 8px; } ' +
      '.gid-pop .gid-spec-cell { display:flex; flex-direction:column; gap:3px; min-width:0; padding:7px 9px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); } ' +
      '.gid-pop .gid-spec-lbl { display:inline-flex; align-items:center; gap:4px; font-size:8px; font-weight:800; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-tertiary,#64748b); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gid-pop .gid-spec-lbl .ul-ico-svg { width:9px; height:9px; } ' +
      '.gid-pop .gid-spec-val { font-family:Sora,sans-serif; font-weight:800; font-size:13px; color:var(--text-primary,#f8fafc); line-height:1.15; white-space:nowrap; } ' +
      '.gid-pop .gid-spec-unit { font-family:inherit; font-size:9.5px; font-weight:700; color:var(--text-secondary,#94a3b8); margin-left:1px; } ' +
      // CLOSING LINE: closet state + the reason an item is required, side by
      // side on one row instead of a stack broken by a <br>. The reason keeps
      // its own red line when the two wrap.
      '.gid-pop .gp-dp-foot { display:flex; flex-wrap:wrap; align-items:center; gap:4px 6px; margin-top:2px; margin-bottom:2px; } ' +
      '.gid-pop .gp-dp-foot .dh-reason { margin-top:0; } ' +
      // A caption line (the brand) carries no box of its own: it sits under the
      // weight row quietly instead of repeating that row's chrome.
      '.gid-pop .gid-meta-row--plain { padding:0; border:0; background:none; margin-bottom:6px; } ' +
      // In-your-closet badge — green with a CSS-drawn wardrobe + ✓ (the
      // purple NOT-IN-CLOSET badge draws its wardrobe + ✕; emoji glyphs
      // ignore CSS color, so the icon is drawn like its sibling).
      '.gid-pop .gid-closet { display:inline-flex; align-items:center; gap:5px; font-size:8.5px; font-weight:800; letter-spacing:0.2px; padding:3px 9px; border-radius:99px; background:rgba(16,185,129,0.15); color:#6ee7b7; border:1px solid rgba(16,185,129,0.4); margin-bottom:4px; } ' +
      '.gid-pop .gid-closet-ico { position:relative; display:inline-block; vertical-align:middle; width:7px; height:8px; flex-shrink:0; } ' +
      '.gid-pop .gid-closet-ico::before { content:\'\'; position:absolute; inset:0; border:1px solid currentColor; border-radius:1.5px; background:linear-gradient(90deg, transparent 0 45%, currentColor 45% 55%, transparent 55%); } ' +
      '.gid-pop .gid-closet-ico::after { content:\'\'; position:absolute; left:50%; top:56%; width:5px; height:2.8px; border-left:1px solid currentColor; border-bottom:1px solid currentColor; transform:translate(-50%,-50%) rotate(-45deg); } ' +
      // MUST reason line (user: "if an item is a must we need to add to the
      // item details the reason") — soft red so it reads as essential but
      // stays quieter than the ⚠ MUST badge itself.
      '.gid-pop .dh-reason { display:block; margin-top:5px; font-size:9.5px; font-weight:700; line-height:1.4; color:#fca5a5; } ' +
      '.gid-pop .dh-detail-btn { width:100%; padding:8px 10px; border-radius:7px; font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; cursor:pointer; margin-top:8px; background:rgba(96,165,250,0.10); border:1px solid rgba(96,165,250,0.25); color:#93c5fd; font-family:inherit; transition:all 0.15s ease; } ' +
      '.gid-pop .dh-detail-btn:hover { background:rgba(96,165,250,0.22); border-color:rgba(96,165,250,0.50); color:#fff; transform:translateY(-1px); } ' +
      // THE ACTION ROW WRAPS INSTEAD OF RUNNING PAST THE PANEL (user report
      // 2026-11-29: the third action was cut off at the popover's right edge and
      // a long label stacked into a column). Three `flex:1` buttons can never
      // shrink below their longest word, so "+ Añadir al armario" set the row's
      // width and the last action was painted outside the panel. A wrapping row
      // with shrinkable, breakable labels puts every action inside the box, on
      // as many lines as the label needs.
      // …and the action row is a SEPARATE band from the facts above it: a
      // hairline + breathing room, so "what this item is" and "what you can do
      // with it" stop reading as one undifferentiated column.
      '.gid-pop .dla { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; padding-top:9px; border-top:1px solid rgba(255,255,255,0.08); } ' +
      '.gid-pop .dla button { flex:1 1 84px; min-width:0; margin:0; padding:8px 10px; border-radius:8px; font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.2px; cursor:pointer; border:none; transition:all 0.15s ease; font-family:inherit; white-space:normal; overflow-wrap:anywhere; line-height:1.2; } ' +
      // A row the plan owns states WHERE it is edited instead of offering the
      // action (user request: plan rows are readonly in the checklist). It is a
      // note, not a disabled button: there is nothing here to press.
      '.gid-pop .dla .gp-dpa-note { flex:1 1 84px; min-width:0; display:flex; align-items:center; justify-content:center; gap:5px; padding:8px 10px; border-radius:8px; font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; text-align:center; line-height:1.25; overflow-wrap:anywhere; color:#93c5fd; background:rgba(96,165,250,0.10); border:1px dashed rgba(96,165,250,0.40); } ' +
      '.gid-pop .dla button:hover { transform:translateY(-1px); } ' +
      '.gid-pop .dla .swap { background:rgba(6,182,212,0.14); color:var(--accent,#06b6d4); border:1px solid rgba(6,182,212,0.3); } ' +
      '.gid-pop .dla .swap:hover { filter:brightness(1.25); background:rgba(6,182,212,0.25); border-color:var(--accent,#06b6d4); color:#fff; } ' +
      '.gid-pop .dla .edit { background:rgba(96,165,250,0.12); color:#93c5fd; border:1px solid rgba(96,165,250,0.25); } ' +
      '.gid-pop .dla .edit:hover { filter:brightness(1.25); background:rgba(96,165,250,0.25); border-color:rgba(96,165,250,0.45); color:#fff; } ' +
      '.gid-pop .dla .unpin { background:rgba(239,68,68,0.10); color:#fca5a5; border:1px solid rgba(239,68,68,0.22); } ' +
      '.gid-pop .dla .unpin:hover { filter:brightness(1.25); background:rgba(239,68,68,0.22); border-color:rgba(239,68,68,0.45); color:#fff; } ' +
      '.gid-pop .dla .add { background:linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.35) 100%); color:#6ee7b7; border:1px solid rgba(52,211,153,0.45); box-shadow:0 2px 8px rgba(16,185,129,0.15); } ' +
      '.gid-pop .dla .add:hover { background:linear-gradient(135deg, rgba(16,185,129,0.38) 0%, rgba(5,150,105,0.50) 100%); color:#fff; border-color:#34d399; box-shadow:0 4px 12px rgba(16,185,129,0.3); } ' +
      '.gid-pop .dla .pack { background:rgba(16,185,129,0.12); color:#34d399; } ' +
      '.gid-pop .dla .pack:hover { filter:brightness(1.3); background:rgba(16,185,129,0.22); } ' +
      // Stroke icons across the dialog. Sizes are stated HERE rather than
      // inline so one rule covers every caller: the close box (28px control),
      // the icon+label action buttons, the small chips and the photo well's
      // category mark. `stroke-width` on the well is lighter because the mark
      // is drawn at 34px, where a 2px stroke reads heavy.
      '.gid-pop .ul-ico-svg { flex-shrink:0; } ' +
      '.gid-pop .dh-close .ul-ico-svg { width:13px; height:13px; } ' +
      '.gid-pop .dh-photo .gid-photo-ico { display:inline-flex; align-items:center; justify-content:center; } ' +
      '.gid-pop .dh-photo .gid-photo-ico .ul-ico-svg { width:34px; height:34px; stroke-width:1.6; } ' +
      '.gid-pop .dh-detail-btn, .gid-pop .dla button { display:inline-flex; align-items:center; justify-content:center; gap:5px; } ' +
      '.gid-pop .dh-detail-btn .ul-ico-svg, .gid-pop .dla button .ul-ico-svg { width:11px; height:11px; } ' +
      '.gid-pop .gid-badge .ul-ico-svg { width:10px; height:10px; } ' +
      '.gid-pop .gid-meta-left .ul-ico-svg, .gid-pop .dh-temp-lbl .ul-ico-svg { width:10px; height:10px; vertical-align:-1px; } ' +
      '.gid-pop .dh-reason .ul-ico-svg { width:9px; height:9px; vertical-align:-1px; } ' +
      // Unified tier badges (user request): MUST red, rec yellow, NOT IN
      // CLOSET purple, any-temp blue. Same classes in the pack rows, the
      // pack popover and the optimizer popover. (The ❄️ cold-relevant badge
      // was retired — user: "we don't use it"; cold relevance reads from the
      // chip temp-bar gradient.)
      '.gp-badge { font-size:8px; font-weight:800; letter-spacing:0.3px; padding:3px 7px; border-radius:5px; flex-shrink:0; } ' +
      '.gp-badge[title] { cursor:help; } ' +
      // ✨-only recommended chip (user: the word is a tooltip, the glyph is the badge). Its own
      // rule, because the base badge is padded for a WORD and the MUST / NOT IN CLOSET
      // chips beside it still carry one. Square-ish and centred so the glyph sits on the
      // same optical axis as the neighbouring badges.
      '.gp-badge-ico { padding:1px 5px; display:inline-flex; align-items:center; justify-content:center; line-height:1.3; font-size:11px; letter-spacing:0; } ' +
      // Badge palette comes from the canonical tokens (_tokens.css
      // --badge-*-color/bg/border) — the SAME palette the optimizer's
      // matrix chips use; the literals below are only pre-boot fallbacks.
      '.gp-badge-must { background:var(--badge-must-bg, rgba(239,68,68,0.12)); color:var(--badge-must-color, #fca5a5); border:1px solid var(--badge-must-border, rgba(239,68,68,0.25)); } ' +
      '.gp-badge-rec { background:var(--badge-rec-bg, rgba(245,158,11,0.12)); color:var(--badge-rec-color, #fbbf24); border:1px solid var(--badge-rec-border, rgba(245,158,11,0.3)); } ' +
      '.gp-badge-missing { background:var(--badge-missing-bg, rgba(168,85,247,0.15)); color:var(--badge-missing-color, #c4b5fd); border:1px solid var(--badge-missing-border, rgba(168,85,247,0.4)); } ' +
      '.gp-badge-any { background:var(--badge-any-bg, rgba(96,165,250,0.12)); color:var(--badge-any-color, #93c5fd); border:1px solid var(--badge-any-border, rgba(96,165,250,0.35)); } ' +
      // NOT-IN-CLOSET icon — CSS-drawn wardrobe + ✕ in currentColor (user:
      // the 🚫 emoji rendered RED — emoji glyphs ignore CSS color; drawing
      // it lets the icon take the badge purple). Shared here because BOTH
      // the pack and the optimizer popovers inject this stylesheet.
      '.gop-b-miss-ico { position:relative; display:inline-block; vertical-align:middle; width:7px; height:8px; flex-shrink:0; } ' +
      '.gop-b-miss-ico::before { content:\'\'; position:absolute; inset:0; border:1px solid currentColor; border-radius:1.5px; background:linear-gradient(90deg, transparent 0 45%, currentColor 45% 55%, transparent 55%); } ' +
      '.gop-b-miss-ico::after { content:\'\'; position:absolute; left:50%; top:50%; width:10px; height:10px; transform:translate(-50%,-50%); background:linear-gradient(45deg, transparent 47%, currentColor 47% 53%, transparent 53%), linear-gradient(-45deg, transparent 47%, currentColor 47% 53%, transparent 53%); } ' +
      '';
  }

  window.GearItemDetail = { render: render, css: css };
})();
