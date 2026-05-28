/**
 * PdfService: Centralized server-side logic for rendering printable PDF reports.
 * Consolidates technical documentation generation for missions and journals.
 */
const PdfService = {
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

      const loc = missionData.weather?.location || missionData.cityInput || (isJournal ? "The Wild" : "Adventure Location");
      const date = new Date(r.timestamp || missionData.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const act = missionData.activity || (isJournal ? "Mission" : "Adventure");
      const duration = (missionData.duration || "ADVENTURE").toUpperCase();
      const mapsLink = missionData.weather?.coord ? `https://www.google.com/maps/search/?api=1&query=${missionData.weather.coord.lat},${missionData.weather.coord.lon}` : null;
      const isCertified = (missionData.briefing?.score?.value >= 90);
      const score = missionData.briefing?.score || { value: 0, color: '#333' };
      const astroEvents = missionData.weather?.astroEvents || [];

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
      const photoUrl = r.photoUrl || "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80";

      let html = `
        <html>
        <head>
          ${this._getCommonStyles(photoUrl, score.color)}
        </head>
        <body>
          <div class="mission-card">
            <div class="watermark">${isJournal ? '📓' : (missionData.briefing?.activityIcon || '🥾')}</div>
            <div class="card-title">${(isJournal ? (j.title || "Adventure Log") : ("ADVENTURE GEAR: " + loc)).toUpperCase()}</div>
            <div class="card-meta">${isJournal ? `${loc} &bull; ` : ''}${act.toUpperCase()} &bull; ${duration} &bull; ${date}</div>
            
            <div class="chip-container">
              ${chipsHtml}
            </div>
            <div style="margin-top: 15px; font-size: 8px; opacity: 0.6;">
              ${mapsLink ? `📍 Trip Link: ${mapsLink}` : ''}
            </div>
            ${isCertified ? '<div class="certified-seal"><span>🛡️</span>CERTIFIED<br>ADVENTURE</div>' : ''}
          </div>

          ${isJournal ? `
          <div class="score-card"> 
            <div style="font-size: 13px; font-weight: bold; color: ${score.color};">Safety Score: ${score.value}/100</div>
            <div style="font-size: 10px; margin-top: 4px; white-space: pre-line; color: #555;">${score.explanation || ''}</div>
          </div>
          
          <div class="section">
            <div class="section-title">Trip Performance & Narrative</div>
            <div class="narrative-box">${JournalService.generateAdventureNarrative(j, missionData) || 'No journal narrative recorded.'}</div>
          </div>` : ''}

          ${!isJournal ? `
          <div class="section">
            <div class="section-title">Atmosphere & Live Outlook</div>
            ${this._dress(missionData.pulseContentHtml, '#3498db', '#ebf5fb')}
            ${this._dress(missionData.envTrendsContentHtml, '#3498db', '#f8f9f9')}
          </div>

          <div class="section">
            <div class="section-title">Adventure Timeline</div>
            ${this._dress(missionData.timelineContentHtml, '#f1c40f', '#fef9e7')}
            ${this._dress(missionData.forecastContentHtml, '#3498db', '#fcfcfc')}
          </div>` : ''}

          ${isJournal ? `
          <div class="section">
            <div class="section-title">Trip Highlights</div>
            <div class="grid">
              <div class="grid-row"> 
                <div class="grid-cell"><span class="label">Atmosphere</span><span class="val">${missionData.weather?.current?.condition || 'N/A'} (${missionData.weather?.current?.temp}°C, feels ${missionData.weather?.current?.feel}°C)</span></div>
                <div class="grid-cell"><span class="label">Peak Window</span><span class="val">🚩 ${missionData.weather?.current?.wind || '0'} km/h | 🌧️ ${missionData.weather?.current?.rain || '0'}%</span></div>
              </div>
              <div class="grid-row"> 
                <div class="grid-cell"><span class="label">Celestial</span><span class="val">🌙 ${EnvironmentUtils.getMoonPhaseName(missionData.weather?.moonPhase || 0)} | ✨ ${missionData.primaryAstroEventSummary || 'Stable'}</span></div>
                <div class="grid-cell"><span class="label">Camping Guide</span><span class="val">${missionData.snapshots?.camping || 'Standard Setup'}</span></div>
              </div>
            </div>
          </div>` : `
          <div class="section">
            <div class="section-title">Camping & Pitch Guide</div>
            ${this._dress(missionData.envTacticsContentHtml, '#1abc9c', '#e8f8f5')}
          </div>`}

          <div class="section">
            <div class="section-title">Sky & Celestial Outlook</div>
            ${isJournal && astroEvents.length > 0 ? `
              <div class="gear-grid" style="margin-bottom: 10px;"> 
                ${astroEvents.slice(0, 1).map(ev => {
                  const dObj = new Date(ev.date);
                  const iso = dObj.toISOString();
                  const skyUrl = missionData.weather?.coord ? `https://theskylive.com/planetarium?lat=${missionData.weather.coord.lat}&lon=${missionData.weather.coord.lon}&date=${iso.slice(0, 10)}&time=${iso.slice(11, 16)}` : null;
                  return ` 
                  <div class="gear-row">
                    <div class="gear-cell" style="width: 80px; font-size: 8px;">${new Date(ev.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</div>
                    <div class="gear-cell"><b>Primary Event: ${ev.name}</b> ${skyUrl ? `<a href="${skyUrl}" style="color: #3498db; text-decoration: none; font-size: 8px; margin-left: 5px;">[VIEW SKY MAP]</a>` : ''}</div>
                  </div>`;
                }).join('')}
              </div>` : ''}
            ${isJournal ? `<div style="background: #000; border-radius: 8px; padding: 10px; overflow: hidden;">
              <div style="font-size: 7px; color: #666; text-transform: uppercase; margin-bottom: 5px;">Mission Sky Awareness Timeline</div> 
              ${missionData.celestialOutlookHtml || ''}
            </div>` : this._dress(missionData.celestialOutlookHtml, '#9b59b6', '#f5eef8')}
          </div>

          ${!isJournal ? `
          <div class="section">
            <div class="section-title">Visibility & Light Cycles</div>
            ${this._dress(missionData.visibilityContentHtml, '#a29bfe', '#f4f3ff')}
          </div>

          <div class="section">
            <div class="section-title">Adventure Insights & Log</div>
            ${this._dress(missionData.techSummaryHtml, '#34495e', '#f4f6f7')}
          </div>

          <div class="section">
            <div class="section-title">Planning Logic</div>
            ${this._dress(missionData.gearLogicContentHtml, '#e67e22', '#fdf2e9')}
          </div>` : ''}

          ${isJournal ? `
          <div class="section">
            <div class="section-title">Verified Weight Distribution</div>
            <div style="padding: 10px; background: #fafafa; border-radius: 8px; border: 1px solid #eee;">
              <div class="pdf-segmented-bar">
                <div class="pdf-segment carry-bg" style="width: ${carryPct}%"></div>
                <div class="pdf-segment cons-bg" style="width: ${consPct}%"></div>
                <div class="pdf-segment worn-bg" style="width: ${wornPct}%"></div>
              </div>
              <div class="legend-container">
                <div class="legend-item"><span class="legend-dot carry-bg"></span> Carry: ${baseW.toFixed(2)}kg (${carryPct.toFixed(0)}%)</div>
                <div class="legend-item"><span class="legend-dot cons-bg"></span> Cons: ${consW.toFixed(2)}kg (${consPct.toFixed(0)}%)</div>
                <div class="legend-item"><span class="legend-dot worn-bg"></span> Worn: ${wornW.toFixed(2)}kg (${wornPct.toFixed(0)}%)</div>
              </div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">Journal Reflections</div>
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
            </div>
          </div>` : ''}

          ${(missionData.advice && missionData.advice.length > 0) || missionData.gearLogistics?.advice ? `
          <div class="section">
            ${(() => {
              const totalTips = (missionData.gearLogistics?.advice ? 1 : 0) + (missionData.advice?.length || 0);
              return `<div class="section-title">Trip Planning & Tips (${totalTips} Tip${totalTips === 1 ? '' : 's'})</div>`;
            })()}
            ${missionData.gearLogistics?.advice ? `<div class="advice-card" style="border-left-color: #3498db; margin-bottom: 10px;"><b style="font-size: 8px; text-transform: uppercase; color: #777; display: block; margin-bottom: 3px;">Planning Logic</b><div style="font-size: 9px;">${missionData.gearLogistics.advice}</div></div>` : ''}
            ${(missionData.advice || []).map(a => `<div class="advice-card"><b style="font-size: 8px; text-transform: uppercase; color: #777; display: block; margin-bottom: 3px;">${a.title}</b><div style="font-size: 9px;">${a.text}</div></div>`).join('')}
          </div>` : ''}

          <div class="section">
            <div class="section-title">Trip Details</div>
            ${this._dress(missionData.nutritionSummaryHtml)}
          </div>

          <div class="section">
            <div class="section-title">Equipment Checklist</div>
            ${loadoutHtml}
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

    const categoryConfigs = [
      { id: 'clothing', label: '🧥 Clothing', color: '#e67e22' },
      { id: 'dog', label: '🐶 Pet Gear', color: '#9b59b6' },
      { id: 'sleep', label: '🛌 Sleep System', color: '#8b5cf6' },
      { id: 'nutrition', label: '🍎 Nutrition & Hydration', color: '#2ecc71' },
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

  _getCommonStyles(photoUrl, scoreColor = '#3498db') {
    return `
      <style>
        body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 30px; line-height: 1.4; font-size: 10px; }
        .mission-card {
          position: relative; border-radius: 12px; overflow: hidden; margin-bottom: 20px;
          background: #000; color: white; padding: 30px 25px;
          background-image: linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.8)), url('${photoUrl}');
          background-size: cover; background-position: center;
        }
        .card-title { font-size: 22px; font-weight: bold; margin-bottom: 4px; text-transform: uppercase; }
        .card-meta { font-size: 10px; opacity: 0.8; text-transform: uppercase; letter-spacing: 1px; }
        .chip-container { display: flex; gap: 15px; margin-top: 25px; }
        .chip { background: rgba(255,255,255,0.15); padding: 8px 12px; border-radius: 8px; text-align: center; border: 1px solid rgba(255,255,255,0.2); }
        .chip-label { display: block; font-size: 8px; opacity: 0.7; text-transform: uppercase; font-weight: 800; }
        .chip-val { font-size: 13px; font-weight: 900; }
        .watermark { position: absolute; right: -20px; top: -10px; font-size: 160px; opacity: 0.15; transform: rotate(-15deg); }
        .certified-seal { position: absolute; bottom: 20px; right: 25px; width: 80px; height: 80px; border: 2px solid rgba(241, 196, 15, 0.6); border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #f1c40f; font-weight: 900; font-size: 9px; text-transform: uppercase; transform: rotate(-10deg); background: linear-gradient(135deg, rgba(241, 196, 15, 0.1), rgba(241, 196, 15, 0.05)); backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px); box-shadow: 0 4px 15px rgba(0, 0, 0, 0.4), 0 0 15px rgba(241, 196, 15, 0.3); z-index: 10; line-height: 1.1; text-align: center; letter-spacing: 0.8px; }
        .section { margin-top: 20px; }
        .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 6px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 10px; font-size: 9px; letter-spacing: 0.5px; }
        .grid { display: table; width: 100%; border-collapse: collapse; }
        .grid-row { display: table-row; }
        .grid-cell { display: table-cell; padding: 5px; border-bottom: 1px solid #f0f0f0; width: 50%; vertical-align: top; }
        .label { font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase; }
        .val { color: #333; font-weight: 500; }
        .score-card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px; border-left: 6px solid ${scoreColor}; background: #fafafa; }
        .gear-grid { display: table; width: 100%; border-collapse: collapse; }
        .gear-row { display: table-row; }
        .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
        .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
        .gear-icon { width: 20px; text-align: center; }
        .footer { margin-top: 30px; font-size: 8px; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 8px; }
        .advice-card { padding: 8px; border-left: 4px solid #f1c40f; background: #fffdf0; margin-bottom: 8px; border-radius: 4px; border: 1px solid #eee; }
        details { display: block; border: 1px solid #eee; border-radius: 8px; padding: 12px; margin-bottom: 12px; background: #fcfcfc; }
        summary { font-weight: bold; color: #3498db; margin-bottom: 10px; list-style: none; font-size: 10px; border-bottom: 1px solid #f0f0f0; padding-bottom: 5px; display: block; }
        .narrative-box { background: #fdfdfd; border: 1px solid #eee; padding: 15px; border-radius: 8px; font-style: italic; line-height: 1.6; font-size: 11px; color: #444; border-left: 4px solid #e67e22; }
        .pdf-segmented-bar { display: table; width: 100%; height: 12px; border-radius: 6px; overflow: hidden; background: #eee; border: 1px solid #ddd; }
        .pdf-segment { display: table-cell; height: 100%; }
        .carry-bg { background: #3498db; }
        .cons-bg { background: #e67e22; }
        .worn-bg { background: #95a5a6; }
        .legend-container { display: table; width: 100%; margin-top: 8px; }
        .legend-item { display: table-cell; font-size: 8px; color: #666; font-weight: bold; width: 33%; }
        .legend-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 4px; }
        .diary-page { page-break-before: always; padding: 20px; }
        .diary-header { font-size: 16px; font-weight: bold; border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 15px; color: #2c3e50; text-transform: uppercase; }
      </style>`;
  }
};