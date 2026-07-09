/**
 * Component_Inspiration.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Encapsulates all logic for the dashboard's inspiration card: data
 * selection, rendering, and preparing the final HTML.
 *
 * The file's name (Component_Inspiration) and the exported const
 * (InspirationComponent) are different — by design. server.js's
 * import loop assigns `mod.InspirationComponent` to both
 * `context.InspirationComponent` and `globalThis.InspirationComponent`,
 * which is the name AppGlobals.js (still classic-script) reads.
 *
 * The function calls into `getFavoritePlaces()`, `SessionService.get
 * RecentLocations()`, and `globalEnrichLocationMetadata()` are all
 * bare-identifier reads that resolve to the AppGlobals.js classic-
 * script globals via the VM context + globalThis mirror. No changes
 * needed in the call sites.
 */
export const InspirationComponent = {
  /**
   * Logic to select a suggested location for the inspiration feature.
   * It prioritizes user favorites, then recent locations, and finally a curated list of fallbacks.
   * @param {Object} context - The current mission context, containing user's location.
   * @returns {Object|null} A location object or null if selection fails.
   */
  async selectLocation(context = {}) {
    const { cityInput, weatherObj } = context || {};
    try {
      const favorites = await getFavoritePlaces();
      const currentLocName = (cityInput || weatherObj?.location || "").toLowerCase();
      const candidates = (favorites || []).filter(f => (f.name || "").toLowerCase() !== currentLocName && f.lat && f.lon);

      if (candidates.length > 0) {
        const place = candidates[Math.floor(Math.random() * candidates.length)];
        // Ensure we return a simple, clean object for the client-side renderer.
        // This prevents issues if 'place' is a complex object from the database.
        return {
          name: place.name,
          lat: place.lat,
          lon: place.lon,
          img: place.img,
          details: place.details,
          wiki: place.wiki
        };
      }

      const recents = SessionService.getRecentLocations();
      const recentCandidates = (recents || []).filter(r => (r.name || "").toLowerCase() !== currentLocName);
      if (recentCandidates.length > 0) {
        const pick = recentCandidates[Math.floor(Math.random() * recentCandidates.length)];
        return { ...pick, ...globalEnrichLocationMetadata(pick.name) };
      }

      // Fallback: Iconic hand-picked destinations for new users
      const fallbacks = [
        { name: "Chamonix, FR", details: "The heart of the French Alps. Iconic trails and high-alpine views.", img: "https://images.unsplash.com/photo-1535443274868-756b0f070b6e?w=600", lat: 45.9237, lon: 6.8694 },
        { name: "Yosemite, US", details: "Vast wilderness and granite monoliths. A must-do for any hiker.", img: "https://images.unsplash.com/photo-1533094689290-30a24b1e4524?w=600", lat: 37.8651, lon: -119.5383 },
        { name: "Dolomites, IT", details: "Sharp limestone peaks and perfect alpine meadows.", img: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=600", lat: 46.41, lon: 11.84 }
      ];
      return fallbacks[Math.floor(Math.random() * fallbacks.length)];
    } catch (e) {
      console.warn("> [INSPIRATION] Location selection failed:", e.message);
    }
    return null;
  },

  /**
   * Renders a Striking Featured Inspiration Card.
   * @param {Object} choice - The selected inspiration data object.
   * @returns {string} HTML string for the card.
   */
  render(choice) {
    if (!choice) return "";
    const isTip = choice.type === 'TIP';
    // Safety guard: if a non-TIP idea has no usable place (null object,
    // empty name, or the "Current Base" placeholder when the user has
    // no real basecamp yet), skip rendering entirely so we don't show a
    // card with a broken location or a PLAN button that targets nowhere.
    // TIP items are always rendered because they don't depend on a place.
    if (!isTip && (!choice.place || !choice.place.name || !String(choice.place.name).trim() || choice.place.name === 'Current Base' || choice.place.name === 'null' || choice.place.name === 'undefined')) {
      return "";
    }
    const navColor = THEME.GEAR_CATEGORIES['navigation'].color;
    const placeName = isTip ? '' : choice.place.name;
    // Normalize activity name: remove emojis and trim, as the activity selector likely uses clean values.
    const activityName = isTip ? '' : (choice.activity || '').replace(/([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g, '').trim();

    const escapedName = placeName.replace(/'/g, "\\'");
    const escapedAct = activityName.replace(/'/g, "\\'");
    const travelHtml = choice.travelLabel || "";

    // Sentinel chosen: JS `null` (not the string 'null') so isActionable
    // can lean on the standard `!= null` idiom without an indirect
    // string-vs-string comparison. `${lat}` in the template literal
    // renders JS `null` as the string "null" anyway, so the observable
    // HTML output is identical to earlier revisions. `??` (nullish
    // coalescing) preserves a legitimate coordinate of 0; the `||`
    // form would silently coerce 0 to the sentinel and lose it.
    const lat = isTip ? null : (choice.place.lat ?? null);
    const lon = isTip ? null : (choice.place.lon ?? null);

    // isActionable drives every "does this card have a clickable Plan
    // target?" decision: the Plan button, the card's click/keyboard
    // handlers, the tooltip, and the a11y role. Centralizing the check
    // keeps three behaviors in lockstep so a future refactor can't
    // accidentally enable the Plan button on a card whose location has
    // no real coordinates (e.g. the fallback `{ name: 'Dark Sky Area' }`
    // that slips past __isUsablePlace in Component_Inspiration.html
    // when the user has zero favorites + zero discovery places).
    //
    // The three "no Plan button" branches are:
    //   1. TIP cards — had no click semantics to begin with
    //   2. Non-tip cards missing lat OR lon — the bug fix the user just
    //      asked for ("if we are suggesting activities with a null
    //      location, do not show the plan button"). Without this guard,
    //      `window.globalSelectLocation('Dark Sky Area', null, null, ...)`
    //      fires and silently corrupts the user's next selection state.
    //   3. Non-tip cards with lat=0/lon=0 — preserved by `??`;
    //      isActionable stays TRUE here because the values are numbers.
    const isActionable = !isTip && lat != null && lon != null;

    // Create a detailed tooltip for verification, escaping quotes for the HTML attribute.
    const tooltipText = isActionable ? `📍 Location: ${placeName}\n🗺️ Coords: ${lat}, ${lon}\n🏃 Activity: ${activityName}` : (isTip ? 'This is an insight card with no specific location.' : '');
    const tooltipAttr = isActionable ? `title="${tooltipText.replace(/"/g, '&quot;')}"` : '';

    // Disable click-to-select for non-actionable cards (TIPs OR
    // coords-missing). Earlier revisions used `!isTip` which let
    // coords-missing cards keep their click handler AND a "null"
    // tooltip — broken on click AND broken on hover.
    // Card is keyboard-accessible: role=button + tabindex + onkeydown handles Enter/Space.
    const a11yAttrs = isActionable ? `role="button" tabindex="0" aria-label="Plan trip at ${placeName}"` : '';
    const keydownAttr = isActionable ? `onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.globalSelectLocation('${escapedName}', ${lat}, ${lon}, '${escapedAct}', '${choice.time}', true);}"` : '';
    const clickAttr = isActionable ? `onclick="window.globalSelectLocation('${escapedName}', ${lat}, ${lon}, '${escapedAct}', '${choice.time}', true)"` : '';

    // Always-on location subtitle: a small "📍 <place>" line that lives
    // INSIDE the insp-text-container so non-actionable cards still
    // surface where the suggestion is. Without it, the `sep-by-name`
    // short-circuit at the start of render() means a non-actionable card
    // shows ONLY the suggestion text + the UPPERCASE label + the badge,
    // never the place name itself — defeating the user's intent of
    // "the user still sees what the idea is, just can't Plan it."
    // Gated only by placeName truthiness (which already implies !isTip
    // because placeName='' for TIPs and is the real place name otherwise).
    // We split on the first comma to keep the line short, matching the
    // style of choice.text's highlight-loc spans elsewhere in the file.
    const placeNameBadge = placeName
      ? `<div style="font-size: 11px; color: rgba(255,255,255,0.75); font-weight: 700; margin-top: 2px; display: flex; align-items: center; gap: 4px;">📍 ${placeName.split(',')[0]}</div>`
      : '';

    return `
      <div class="featured-inspiration-card"
           style="background-image: url('${choice.img}');"
           ${clickAttr} ${keydownAttr} ${tooltipAttr} ${a11yAttrs}>
        <div class="insp-badge">${choice.badge}</div>
        <div class="insp-text-container">
          <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
            <div style="font-size: 8px; color: rgba(255,255,255,0.5); font-weight: 800; letter-spacing: 1px; text-transform: uppercase;">
              ${choice.fromTo || (isTip ? 'ULTRALIGHT INSIGHT' : 'ADVENTURE OPPORTUNITY')}
            </div>
            <div style="font-size: 18px; font-weight: 900; color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,0.8); line-height: 1.2;">
              ${choice.icon} ${choice.text}
            </div>
            ${placeNameBadge}
            <div style="display: flex; gap: 8px; align-items: center; margin-top: 2px;">
              ${travelHtml}
            </div>
          </div>
          ${isActionable ? '<div class="insp-cta-btn">PLAN ⮕</div>' : ''}
        </div>
        <div onclick="if(window.globalOpenPreferencesModal)window.globalOpenPreferencesModal('inspiration'); event.stopPropagation();" role="button" tabindex="0" aria-label="Open inspiration settings" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();if(window.globalOpenPreferencesModal)window.globalOpenPreferencesModal('inspiration');}" class="refresh-btn-small" style="position: absolute; top: 15px; right: 15px; z-index: 10; width:28px; height:28px; background:rgba(0,0,0,0.4); border-radius:50%; display:flex; align-items:center; justify-content:center; border:1px solid rgba(255,255,255,0.15); cursor: pointer;" title="Settings (opens Preferences → Inspiration)">⚙️</div>
        <div onclick="window.globalRefreshInspiration(event); event.stopPropagation();" role="button" tabindex="0" aria-label="Refresh inspiration" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();window.globalRefreshInspiration(event);}" class="refresh-btn-small" style="position: absolute; top: 15px; right: 50px; z-index: 10; width:28px; height:28px; background:rgba(0,0,0,0.4); border-radius:50%; display:flex; align-items:center; justify-content:center; border:1px solid rgba(255,255,255,0.15); cursor: pointer;" title="Refresh">🔄</div>
      </div>
    `;
  },

  /**
   * Prepares the full inspiration card HTML, including data fetching and rendering.
   */
  async prepareCard(context) {
    const loc = await this.selectLocation(context);
    if (!loc) return "";
    const choice = {
      badge: '🌲 ADVENTURE IDEA', icon: '🥾',
      text: `Exploration near <span class="insp-highlight-loc">${loc.name.split(',')[0]}</span>`,
      img: loc.img || 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600',
      place: loc, activity: 'Hiking 🏔️', time: '2', fromTo: 'ADVENTURE OPPORTUNITY'
    };
    return this.render(choice);
  }
};
