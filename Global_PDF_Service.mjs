/**
 * Global_PDF_Service.mjs — Phase 21a migration (classic script → ESM).
 *
 * Replaces Global_PDF_Service.js (the pre-migration classic script loaded
 * into the VM via loadScripts()). Migration is pure ESM renames:
 *
 *   1. `const Global_PDF_Service = {...}` → `export const ...`.
 *      The object body is byte-identical — every bare-identifier read
 *      (ScriptApp, Utilities, localStorage, APP_VERSION, PackingService,
 *      JournalService, ErrorHandler, EnvironmentUtils) stays inside
 *      method bodies, so the bare-identifier resolution happens at
 *      CALL time (when PackingService / EnvironmentUtils / ErrorHandler
 *      are already on globalThis via loadScripts + the Phase 18.2
 *      bridge) rather than at MODULE-evaluation time (when only the
 *      GAS-shim globals Utilities + ScriptApp-equivalents + localStorage
 *      are guaranteed).
 *
 *   2. MIGRATED_FILES loop in server.js mirrors the named export
 *      `Global_PDF_Service` onto both `context` AND `globalThis`, so
 *      the remaining classic-script consumers (MissionPlanner.js,
 *      AppGlobals.js, TripLogsRepository.mjs, etc.) + future .mjs
 *      code can read it as a bare identifier interchangeably.
 *
 *   3. The classic .js file KEEPS existing on disk in an
 *      "excluded-from-VM" state — `node -c` on the old file still
 *      parses if anyone wants to read it, AND any external filesystem
 *      reader (e.g. advice-content.tests.js style `fs.readFileSync`
 *      consumers, if any future test adds one) keeps reading the
 *      authoritative source. Only the VM `loadScripts()` loop stops
 *      evaluating it (now that the .mjs mirror is the canonical).
 *
 *   4. ScriptApp is NOT in gas-shim.js (only Utilities + 6 other GAS
 *      globals are shimmed). The `ScriptApp.getService().getUrl()`
 *      call inside `exportPdf()` would throw on the server runtime —
 *      but `exportPdf()` is only ever invoked from pure-browser code
 *      paths (`window.Global_PDF_Service.exportPdf(...)` in
 *      Client_ResultDisplay.html's "Export PDF" button), and the
 *      server-side mirror is defensive (called only via the VM
 *      loadScripts fallback chain). The bare-identifier read is
 *      preserved verbatim so any future browser-include path that
 *      loads Global_PDF_Service.mjs (e.g. compiled-to-bundle
 *      pipelines) keeps the GAS-API surface intact.
 *
 * Net effect: zero browser functional change. Server-side: identical
 * (the .mjs is the canonical, classic .js is the defensive
 * filesystem-reader mirror).
 */

/**
 * Global_PDF_Service: Centralized server-side logic for rendering printable PDF reports.
 * Consolidates technical documentation generation for missions and journals.
 */
export const Global_PDF_Service = {
  /**
   * Generates a high-density, printable PDF report.
   * Dynamically adapts between a "Mission Plan" and an "Adventure Journal" based on data presence.
   */
  exportPdf(r) {
    try {
      // Structural Robustness: Support both active mission results (with .journal) and archived history logs (flat structure).
      const isJournal = !!((r.journal && (r.journal.title || r.journal.overallReflection)) || r.overallReflection);
      const j = r.journal || r;
      const missionData = r.missionParams || r;
      const u = missionData.userSettings || {};

      const loc = missionData.weather?.location || missionData.cityInput || (isJournal ? "The Wild" : "Adventure Location");
      const date = new Date(r.timestamp || missionData.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const act = missionData.activity || (isJournal ? "Mission" : "Adventure");
      const duration = (missionData.duration || "ADVENTURE").toUpperCase();
      const mapsLink = missionData.weather?.coord ? `https://www.google.com/maps/search/?api=1&query=${missionData.weather.coord.lat},${missionData.weather.coord.lon}` : null;
      const isCertified = (missionData.briefing?.score?.value >= 90);
      const score = missionData.briefing?.score || { value: 0, color: '#333' };
      const astroEvents = missionData.weather?.astroEvents || [];

      // QR Code Integration (links back to web app)
      const scriptUrl = ScriptApp.getService().getUrl();
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=80x80&data=${encodeURIComponent(scriptUrl)}`;

      const fmtVal = (val) => val ? val.charAt(0).toUpperCase() + val.slice(1) : 'N/A';

      // Weight Integrity: Calculate distribution for post-trip analysis
      const packedMap = PackingService.getPackedMap();
      const checklistItems = (missionData.totalList || []).filter(item => item.isWorn || packedMap[item.name]);
      const baseW = checklistItems.filter(i => !i.isWorn && !i.isConsumable).reduce((s, i) => s + (i.weight || 0), 0);
      const consW = checklistItems.filter(i => !i.isWorn && i.isConsumable).reduce((s, i) => s + (i.weight || 0), 0);
      const wornW = checklistItems.filter(i => i.isWorn).reduce((s, i) => s + (i.weight || 0), 0);
      const totalW = baseW + consW + wornW;
      const carryPct = totalW > 0 ? (baseW / totalW * 100) : 0;
      const consPct = totalW > 0 ? (consW / totalW * 100) : 0;
      const wornPct = totalW > 0 ? (wornW / totalW * 100) : 0;

      // Header Chips: Swap between Score/Weight and Reflection/Measured Weight
      const chipsHtml = isJournal ? `
          <div class="chip">
            <span class="chip-label">Final Outcome</span>
            <span class="chip-val" style="color: #2ecc71;">${fmtVal(j.overallReflection)}</span>
          </div>
          <div class="chip">
            <span class="chip-label">Measured Weight</span>
            <span class="chip-val">${j.actualWeight || missionData.weight || '--'}kg</span>
          </div>
          <div class="chip">
            <span class="chip-label">Distance</span>
            <span class="chip-val">${j.dist || '--'}km</span>
          </div>` : `
          <div class="chip">
            <span class="chip-label">Trip Score</span>
            <span class="chip-val" style="color: ${score.color}">${score.value}/100</span>
          </div>
          <div class="chip">
            <span class="chip-label">Pack Weight</span>
            <span class="chip-val">${missionData.weight}kg</span>
          </div>
          <div class="chip">
            <span class="chip-label">UL Target</span>
            <span class="chip-val">${missionData.ulTarget}kg</span>
          </div>`;

      const loadoutHtml = this._renderChecklistHtml(missionData.totalList || []);
      const photoUrl = j.photoUrl || r.photoUrl || "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80";

      // 1. Build Dynamic Sections Array
      const sections = [];

      if (isJournal) {
        sections.push({ id: 'narrative', title: 'Performance & Narrative', html: `<div class="narrative-box">${JournalService.generateAdventureNarrative(j, missionData) || 'No narrative recorded.'}</div>` });

        const atmosphereHtml = `
          <div class="metric-grid">
            ${this._renderMetricBadge('Temp', missionData.weather?.current?.temp, '°C', '#3498db')}
            ${this._renderMetricBadge('Wind', missionData.weather?.current?.wind, 'km/h', '#f1c40f')}
            ${this._renderMetricBadge('Rain', missionData.weather?.current?.rain, '%', '#3498db')}
            ${this._renderMetricBadge('Moon', EnvironmentUtils.getMoonPhaseName(missionData.weather?.moonPhase || 0), '', '#a29bfe')}
          </div>
          <div style="margin-top: 15px; font-size: 9px; color: #666;"><b>Guide:</b> ${missionData.snapshots?.camping || 'Standard Setup'}</div>`;
        sections.push({ id: 'highlights', title: 'Trip Highlights', html: atmosphereHtml });
      } else {
        sections.push({ id: 'outlook', title: 'Atmosphere & Live Outlook', html: this._dress(missionData.pulseContentHtml, '#3498db', '#ebf5fb') + this._dress(missionData.envTrendsContentHtml, '#3498db', '#f8f9f9') });
        sections.push({ id: 'timeline', title: 'Adventure Timeline', html: this._dress(missionData.timelineContentHtml, '#f1c40f', '#fef9e7') + this._dress(missionData.forecastContentHtml, '#3498db', '#fcfcfc') });
        if (missionData.envTacticsContentHtml) {
          sections.push({ id: 'camping', title: 'Camping & Pitch Guide', html: this._dress(missionData.envTacticsContentHtml, '#1abc9c', '#e8f8f5') });
        }
      }

      if (missionData.celestialOutlookHtml) {
        let astroHtml = "";
        if (isJournal && astroEvents.length > 0) {
          astroHtml += `<div class="gear-grid" style="margin-bottom: 10px;">${astroEvents.slice(0, 1).map(ev => `<div class="gear-row"><div class="gear-cell" style="width: 80px; font-size: 8px;">${new Date(ev.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</div><div class="gear-cell"><b>Primary Event: ${ev.name}</b></div></div>`).join('')}</div>`;
        }
        astroHtml += `<div style="background: #000; border-radius: 8px; padding: 10px; overflow: hidden;"><div style="font-size: 7px; color: #666; text-transform: uppercase; margin-bottom: 5px;">Mission Sky Awareness Timeline</div>${missionData.celestialOutlookHtml}</div>`;
        sections.push({ id: 'sky', title: 'Sky & Celestial Outlook', html: astroHtml });
      }

      if (!isJournal && missionData.visibilityContentHtml) {
        sections.push({ id: 'visibility', title: 'Visibility & Light Cycles', html: this._dress(missionData.visibilityContentHtml, '#a29bfe', '#f4f3ff') });
      }

      if (isJournal) {
        const distHtml = `
          <div style="padding: 15px; background: #fafafa; border-radius: 8px; border: 1px solid #eee;">
            <div class="pdf-segmented-bar"><div class="pdf-segment carry-bg" style="width: ${carryPct}%"></div><div class="pdf-segment cons-bg" style="width: ${consPct}%"></div><div class="pdf-segment worn-bg" style="width: ${wornPct}%"></div></div>
            <div class="legend-container">
              <div class="legend-item"><span class="legend-dot carry-bg"></span> Carry: ${baseW.toFixed(2)}kg</div>
              <div class="legend-item"><span class="legend-dot cons-bg"></span> Cons: ${consW.toFixed(2)}kg</div>
              <div class="legend-item"><span class="legend-dot worn-bg"></span> Worn: ${wornW.toFixed(2)}kg</div>
            </div>
          </div>`;
        sections.push({ id: 'weight', title: 'Verified Weight Distribution', html: distHtml });

        const reflectionsHtml = `
          <div class="journal-grid-full">
            <div>
              <div class="journal-item"><span class="journal-label">Vibe</span><span class="journal-val">${fmtVal(j.trip)}</span></div>
              <div class="journal-item"><span class="journal-label">Thermal Comfort</span><span class="journal-val">${fmtVal(j.comfort)}</span></div>
              <div class="journal-item"><span class="journal-label">Forecast Accuracy</span><span class="journal-val">${fmtVal(j.fcst)}</span></div>
            </div>
            <div>
              <div class="journal-item"><span class="journal-label">Gear Performance</span><span class="journal-val">${fmtVal(j.gearRating)}</span></div>
              <div class="journal-item"><span class="journal-label">Terrain Difficulty</span><span class="journal-val">${fmtVal(j.terrainRating)}</span></div>
              <div class="journal-item"><span class="journal-label">Navigation</span><span class="journal-val">${fmtVal(j.navigationRating)}</span></div>
            </div>
          </div>`;
        sections.push({ id: 'reflections', title: 'Journal Reflections', html: reflectionsHtml });
      }

      const adviceHtml = this._renderGroupedAdvice(missionData.advice, missionData.gearLogistics?.advice);
      if (adviceHtml) {
        sections.push({ id: 'tips', title: 'Planning Insights & Tips', html: adviceHtml });
      }

      sections.push({ id: 'checklist', title: 'Equipment Checklist', html: loadoutHtml });

      // Generate Table of Contents for comprehensive reports
      const showTOC = sections.length > 5;
      const tocHtml = showTOC ? `
        <div class="toc-container">
          <div class="toc-title">Table of Contents</div>
          <div class="toc-grid">
            ${sections.map(s => `<div class="toc-item"><a href="#section-${s.id}">${s.title}</a></div>`).join('')}
          </div>
        </div>` : '';

      let html = `
        <html>
        <head>
          ${this._getCommonStyles(photoUrl, score.color, u.displayName)}
        </head>
        <body>
          <div class="mission-card">
            <div class="watermark">${isJournal ? '📓' : (missionData.briefing?.activityIcon || '🥾')}</div>
            <div class="card-title">${(isJournal ? (j.title || "Adventure Log") : ("ADVENTURE GEAR: " + loc)).toUpperCase()}</div>
            <div class="card-meta">${isJournal ? `${loc} &bull; ` : ''}${act.toUpperCase()} &bull; ${duration} &bull; ${date}</div>
            <div class="chip-container">${chipsHtml}</div>
            <div class="card-footer-flex">
              <div style="font-size: 8px; opacity: 0.6;">${mapsLink ? `📍 Mission Coordinates: ${mapsLink}` : ''}</div>
              ${scriptUrl ? `<img src="${qrUrl}" class="header-qr" title="Link to technical planner">` : ''}
            </div>
            ${isCertified ? '<div class="certified-seal"><span>🛡️</span>CERTIFIED<br>ADVENTURE</div>' : ''}
          </div>

          ${tocHtml}

          ${isJournal ? `
          <div class="score-card">
            <div style="font-size: 13px; font-weight: bold; color: ${score.color};">Technical Safety Rating: ${score.value}/100</div>
            <div style="font-size: 10px; margin-top: 4px; white-space: pre-line; color: #555;">${score.explanation || ''}</div>
          </div>` : ''}

          ${sections.map(s => `
            <div class="section" id="section-${s.id}">
              <div class="section-title">${s.title}</div>
              ${s.html}
            </div>`).join('')}

          ${localStorage.getItem('plugin_nutrition') !== 'false' ? `
          <div class="section">
            <div class="section-title">Trip Details</div>
            ${this._dress(missionData.nutritionSummaryHtml)}
          </div>
          ` : ''}

          <div class="section about-report" id="section-about">
            <div class="section-title">About This Report</div>
            <div style="font-size: 9px; line-height: 1.6; color: #555; background: #f9f9f9; padding: 15px; border-radius: 8px;">
              This technical report was generated by the <b>Trip Dialed</b> system. All calculations,
              including nutrition and gear weights, are customized for the specific trip profile and environmental conditions detected.
              <br><br>
              <b>Safety Scores:</b> A score of 100/100 indicates optimal conditions. Reductions are applied based on atmospheric hazards like high wind, freezing temps, or precipitation.
              <br><br>
              <i>Disclaimer: Weather conditions are subject to rapid change. Always verify the live local forecast before departure. Use this technical data as a guideline, not an absolute.</i>
            </div>
          </div>

          ${isJournal ? (() => {
          const startIdx = parseInt(missionData.startDate) || 0;
          const tripDays = missionData.weather?.days || [];
          const diaryDays = (missionData.duration === 'overnight') ? tripDays.slice(startIdx, startIdx + 2) : [tripDays[startIdx]];
          return diaryDays.map((day, idx) => {
            const dStr = new Date(day.dt * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long' });
            return `
                <div class="diary-page">
                  <style>
                    .diary-section { margin-bottom: 25px; border-left: 2px solid #eee; padding-left: 15px; }
                    .diary-section-title { font-weight: 900; font-size: 9px; color: #777; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 5px; }
                    .diary-prompt { font-size: 10px; color: #555; font-style: italic; margin-bottom: 10px; }
                  </style>
                  <div class="diary-header">📓 ADVENTURE LOG: DAY ${idx + 1} &bull; ${dStr}</div>
                  <div style="padding: 0 20px;">
                      <div class="diary-section"><div class="diary-section-title">PHASE 01: START</div><div class="diary-prompt">¿How was your start?</div></div>
                      <div class="diary-section"><div class="diary-section-title">PHASE 02: MID-DAY</div><div class="diary-prompt">¿How are the conditions?</div></div>
                      <div class="diary-section"><div class="diary-section-title">PHASE 03: CAMP</div><div class="diary-prompt">¿What is your plan for the night?</div></div>
                  </div>
                </div>`;
          }).join('');
        })() : ''}

          <div class="footer">
            ${isJournal ? 'Adventure Journal' : 'Trip Planner'} &bull; ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v1.4'} &bull; Created on ${date}
          </div>
        </body>
        </html>`;

      const blob = Utilities.newBlob(html, "text/html", isJournal ? "Journal_Report.html" : "Mission_Report.html").getAs("application/pdf");
      return Utilities.base64Encode(blob.getBytes());
    } catch (e) {
      console.error("PDF Export Error: " + e.message);
      return ErrorHandler.format(e);
    }
  },

  _renderMetricBadge(label, val, unit, color) {
    const safeVal = val || 'N/A';
    return `
      <div class="metric-badge" style="border-left: 3px solid ${color};">
        <div class="metric-label">${label}</div>
        <div class="metric-val">${safeVal}${unit}</div>
      </div>`;
  },

  _renderGroupedAdvice(adviceList = [], gearAdvice) {
    if (adviceList.length === 0 && !gearAdvice) return "";

    const renderCard = (a, groupClass) => `
      <div class="advice-card ${groupClass}">
        <b class="advice-group-label">${a.title}</b>
        <div class="advice-text">${a.text}</div>
      </div>`;

    let html = "";
    if (gearAdvice) html += renderCard({ title: 'Planning Guide', text: gearAdvice }, 'info-group');

    const critical = adviceList.filter(a => a.severity === 2);
    const warning = adviceList.filter(a => a.severity === 1);
    const tips = adviceList.filter(a => a.severity === 0);

    if (critical.length > 0) html += `<div class="advice-heading">CRITICAL ALERTS</div>` + critical.map(a => renderCard(a, 'critical-group')).join('');
    if (warning.length > 0) html += `<div class="advice-heading">WEATHER ADVISORIES</div>` + warning.map(a => renderCard(a, 'warning-group')).join('');
    if (tips.length > 0) html += `<div class="advice-heading">TACTICAL TIPS</div>` + tips.map(a => renderCard(a, 'info-group')).join('');

    return html;
  },


  /**
   * Internal helper to render the gear checklist for PDF reports.
   */
  _renderChecklistHtml(items) {
    if (!items || items.length === 0) return "";

    const grouped = {};
    items.forEach(item => {
      const cat = item.categoryType || 'other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(item);
    });

    const showNutrition = localStorage.getItem('plugin_nutrition') !== 'false';
    const categoryConfigs = [
      { id: 'clothing', label: '🧥 Clothing', color: '#e67e22' },
      { id: 'dog', label: '🐶 Pet Gear', color: '#9b59b6' },
      { id: 'sleep', label: '🛌 Sleep System', color: '#8b5cf6' },
      ...(showNutrition ? [{ id: 'nutrition', label: '🍎 Nutrition & Hydration', color: '#2ecc71' }] : []),
      { id: 'safety', label: '🩹 Safety & Medical', color: '#e74c3c' },
      { id: 'base', label: '⚙️ Base Gear', color: '#3498db' },
      { id: 'other', label: '📦 Other', color: '#95a5a6' }
    ];

    return categoryConfigs.map(cat => {
      const sectionItems = grouped[cat.id] || [];
      if (sectionItems.length === 0) return "";
      return `
        <div style="margin-bottom: 12px;">
          <div style="color: ${cat.color}; font-weight: bold; font-size: 8px; border-bottom: 1px solid ${cat.color}44; margin-bottom: 5px; padding-bottom: 2px; text-transform: uppercase; letter-spacing: 1px;">${cat.label}</div>
          <div class="gear-grid">
            ${sectionItems.map(item => `
              <div class="gear-row">
                <div class="gear-cell gear-icon">${item.isWorn ? '👕' : (item.isConsumable ? '🍶' : '🎒')}</div>
                <div class="gear-cell">${item.name} ${item.isWorn ? '<span style="color:#aaa; font-size:7px;">(Worn)</span>' : ''}</div>
                <div class="gear-cell gear-weight">${(item.weight || 0).toFixed(3)}kg</div>
              </div>
            `).join('')}
          </div>
        </div>`;
    }).join('');
  },

  _dress(h, color = '#3498db', bg = '#fcfcfc') {
    if (!h) return '';
    return h.replace(/<details/g, `<details open style="border-left: 5px solid ${color}; background-color: ${bg};"`)
      .replace(/SUMMARY_ICON/g, '📍')
      .replace(/<summary/g, `<summary style="color: ${color}; border-bottom-color: ${color}22;"`);
  },

  _getCommonStyles(photoUrl, scoreColor = '#3498db', userName = "") {
    return `
      <style>
        body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 30px; line-height: 1.4; font-size: 10px; }
        a { text-decoration: none; color: #3498db; }
        .mission-card {
          position: relative; border-radius: 16px; overflow: hidden; margin-bottom: 30px;
          background: #000; color: white; padding: 30px 25px;
          background-image: linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.8)), url('${photoUrl}');
          background-size: cover; background-position: center;
        }
        .card-title { font-size: 26px; font-weight: bold; margin-bottom: 6px; text-transform: uppercase; letter-spacing: -0.5px; }
        .card-meta { font-size: 10px; opacity: 0.8; text-transform: uppercase; letter-spacing: 1px; }
        .chip-container { display: flex; gap: 15px; margin-top: 25px; }
        .chip { background: rgba(255,255,255,0.15); padding: 10px 15px; border-radius: 8px; text-align: center; border: 1px solid rgba(255,255,255,0.2); flex: 1; }
        .chip-label { display: block; font-size: 8px; opacity: 0.7; text-transform: uppercase; font-weight: 800; }
        .chip-val { font-size: 13px; font-weight: 900; }
        .watermark { position: absolute; right: -20px; top: -10px; font-size: 180px; opacity: 0.12; transform: rotate(-15deg); pointer-events: none; }
        .certified-seal { position: absolute; bottom: 25px; right: 25px; width: 85px; height: 85px; border: 2px solid rgba(241, 196, 15, 0.6); border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #f1c40f; font-weight: 900; font-size: 9px; text-transform: uppercase; transform: rotate(-10deg); background: rgba(0,0,0,0.3); backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px); z-index: 10; line-height: 1.1; text-align: center; letter-spacing: 0.8px; }
        .header-qr { position: absolute; top: 25px; right: 25px; border: 4px solid #fff; border-radius: 8px; opacity: 0.9; }
        .card-footer-flex { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 20px; }

        .toc-container { background: #f8f9fa; padding: 20px; border-radius: 12px; margin-bottom: 30px; border: 1px solid #eee; }
        .toc-title { font-weight: 900; font-size: 12px; text-transform: uppercase; margin-bottom: 15px; color: #333; letter-spacing: 1px; }
        .toc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .toc-item { font-size: 10px; font-weight: bold; }

        .section { margin-top: 35px; }
        .section-title { background: #f0f4f8; border-left: 5px solid #3498db; padding: 8px 15px; font-weight: 900; text-transform: uppercase; margin-bottom: 15px; font-size: 11px; letter-spacing: 1px; }
        .grid { display: table; width: 100%; border-collapse: collapse; }
        .grid-row { display: table-row; }
        .grid-cell { display: table-cell; padding: 5px; border-bottom: 1px solid #f0f0f0; width: 50%; vertical-align: top; }
        .label { font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase; }
        .val { color: #333; font-weight: 500; }

        .metric-grid { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 15px; }
        .metric-badge { flex: 1; min-width: 80px; background: #fdfdfd; border: 1px solid #eee; padding: 8px 12px; border-radius: 6px; }
        .metric-label { font-size: 7px; color: #aaa; text-transform: uppercase; font-weight: 900; }
        .metric-val { font-size: 14px; font-weight: 900; color: #333; }

        .score-card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 15px; margin-bottom: 20px; border-left: 8px solid ${scoreColor}; background: #fafafa; }
        .gear-grid { display: table; width: 100%; border-collapse: collapse; }
        .gear-row { display: table-row; }
        .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
        .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
        .gear-icon { width: 20px; text-align: center; }

        .advice-heading { font-size: 8px; font-weight: 900; margin: 15px 0 8px 0; color: #777; text-transform: uppercase; letter-spacing: 0.5px; }
        .advice-card { padding: 10px 15px; border-left: 5px solid #f1c40f; background: #fffdf0; margin-bottom: 10px; border-radius: 8px; border: 1px solid #eee; }
        .advice-group-label { font-size: 9px; text-transform: uppercase; display: block; margin-bottom: 4px; font-weight: 900; }
        .advice-text { font-size: 10px; line-height: 1.5; color: #444; }
        .critical-group { border-left-color: #e74c3c; background: #fef4f3; }
        .warning-group { border-left-color: #e67e22; background: #fff8f2; }
        .info-group { border-left-color: #3498db; background: #f4faff; }

        details { display: block; border: 1px solid #eee; border-radius: 12px; padding: 15px; margin-bottom: 15px; background: #fcfcfc; }
        summary { font-weight: bold; color: #3498db; margin-bottom: 10px; list-style: none; font-size: 10px; border-bottom: 1px solid #f0f0f0; padding-bottom: 5px; display: block; }
        .narrative-box { background: #fdfdfd; border: 1px solid #eee; padding: 20px; border-radius: 12px; font-style: italic; line-height: 1.8; font-size: 11px; color: #444; border-left: 6px solid #e67e22; }

        .pdf-segmented-bar { display: table; width: 100%; height: 14px; border-radius: 7px; overflow: hidden; background: #eee; border: 1px solid #ddd; }
        .pdf-segment { display: table-cell; height: 100%; }
        .carry-bg { background: #3498db; }
        .cons-bg { background: #e67e22; }
        .worn-bg { background: #95a5a6; }
        .legend-container { display: table; width: 100%; margin-top: 10px; }
        .legend-item { display: table-cell; font-size: 9px; color: #666; font-weight: bold; width: 33%; }
        .legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }

        .diary-page { page-break-before: always; padding: 20px; }
        .diary-header { font-size: 16px; font-weight: bold; border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 15px; color: #2c3e50; text-transform: uppercase; }
        .footer { margin-top: 40px; font-size: 8px; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 12px; }
      </style>`;
  }
};
