/**
 * JournalService: Encapsulates server-side business logic for trip logging, reporting, and external media integrations.
 */
const JournalService = {
  /**
   * Saves a trip log entry to User Properties.
   */
  saveLog(logEntry) {
    const logs = this.getLogs();
    logs.push(logEntry);
    PropertiesService.getUserProperties().setProperty('TRIP_LOGS', JSON.stringify(logs));
    return true;
  },

  /**
   * Retrieves all stored trip logs.
   */
  getLogs() {
    const stored = PropertiesService.getUserProperties().getProperty('TRIP_LOGS');
    return stored ? JSON.parse(stored) : [];
  },

  /**
   * Deletes a specific trip log entry by index.
   */
  deleteLog(index) {
    const logs = this.getLogs();
    if (index >= 0 && index < logs.length) {
      logs.splice(index, 1);
      PropertiesService.getUserProperties().setProperty('TRIP_LOGS', JSON.stringify(logs));
    }
    return true;
  },

  /**
   * Generates a high-density, printable PDF report from mission data and journal reflections.
   */
  exportPdf(r) {
    try {
      const loc = r.weather?.location || r.cityInput || "Manual Location";
      const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const act = r.activity || "Mission";
      const j = r.journal || {};
      const mDay1 = r.weather?.days?.[parseInt(r.startDate) || 0];
      const hourlyData = r.weather?.days?.[0]?.hourly || [];
      const wikiLink = this.searchWikipedia(loc);
      const mapsLink = r.weather?.coord ? `https://www.google.com/maps/search/?api=1&query=${r.weather.coord.lat},${r.weather.coord.lon}` : null;
      const narrative = this.generateAdventureNarrative(j, r);
      const weatherSummary = r.weather?.current?.condition ? `${r.weather.current.condition} (${r.weather.current.temp}°C)` : "N/A";
      const hazardsSummary = r.briefing?.score?.explanation?.split('\n').filter(line => line.includes('-') && line.includes(':')).map(l => l.replace('• ', '').trim()).join(', ') || "No specific hazards noted.";

      // Helper to format journal ratings/choices for PDF
      const fmtVal = (val) => val ? val.charAt(0).toUpperCase() + val.slice(1) : 'N/A';
      const getRatingIcons = (val) => val ? '★'.repeat(parseInt(val)) + '☆'.repeat(5 - parseInt(val)) : 'N/A';

      let html = `
        <html>
        <head>
          <style>
            body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 30px; line-height: 1.4; font-size: 10px; }
            .header { border-bottom: 2px solid #3498db; padding-bottom: 8px; margin-bottom: 15px; display: table; width: 100%; }
            .title-group { display: table-cell; vertical-align: bottom; }
            .meta-links { font-size: 8px; color: #7f8c8d; margin-top: 5px; }
            .meta-links a { color: #3498db; text-decoration: none; margin-right: 10px; }
            .title { font-size: 18px; font-weight: bold; color: #2c3e50; margin: 0; }
            .subtitle { font-size: 10px; color: #7f8c8d; text-transform: uppercase; letter-spacing: 0.5px; }
            .section { margin-top: 15px; }
            .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 4px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px; }
            .grid { display: table; width: 100%; border-collapse: collapse; }
            .grid-row { display: table-row; }
            .grid-cell { display: table-cell; padding: 5px; border-bottom: 1px solid #f0f0f0; width: 50%; vertical-align: top; }
            .row { border-bottom: 1px solid #f0f0f0; padding: 6px 0; display: table; width: 100%; }
            .label { display: table-cell; font-weight: bold; color: #777; width: 130px; font-size: 8px; text-transform: uppercase; }
            .val { display: table-cell; }
            .score-card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px; border-left: 6px solid ${r.briefing?.score?.color || '#3498db'}; background: #fafafa; }
            .journal-grid-full { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-top: 10px; }
            .gear-grid { display: table; width: 100%; }
            .gear-row { display: table-row; }
            .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
            .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
            .gear-icon { width: 20px; text-align: center; }
            .summary-box { background: #fdfdfd; border: 1px solid #eee; padding: 10px; font-size: 10px; border-radius: 4px; }
            .journal-item { margin-bottom: 5px; border-bottom: 1px solid #f9f9f9; padding-bottom: 3px; }
            .journal-item-grid { display: flex; flex-direction: column; gap: 5px; }
            .journal-label { font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase; }
            .journal-val { font-size: 10px; color: #333; }
            .footer { margin-top: 30px; font-size: 8px; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 8px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="title-group">
              <div class="title">${(j.title || loc).toUpperCase()}</div>
              <div class="subtitle">${act} &bull; ${r.duration} &bull; ${date}</div>
              <div class="meta-links">
                ${mapsLink ? `<a href="${mapsLink}">📍 View on Google Maps</a>` : ''}
                ${wikiLink ? `<a href="${wikiLink}">📖 Wikipedia</a>` : ''}
              </div>
            </div>
          </div>
          ${j.photoUrl ? `<img src="${j.photoUrl}" style="width: 100%; max-height: 250px; object-fit: cover; border-radius: 8px; margin-bottom: 15px;">` : ''}
          <div class="score-card">
            <div style="font-size: 14px; font-weight: bold; color: ${r.briefing?.score?.color || '#333'};">Safety Score: ${r.briefing?.score?.value}/100</div>
            <div style="font-size: 10px; margin-top: 4px; white-space: pre-line;">${r.briefing?.score?.explanation || ''}</div>
          </div>
          <div class="section">
            <div class="section-title">Environmental Context</div>
            <div class="grid">
              <div class="grid-row">
                <div class="grid-cell"><div class="label">Conditions</div><div class="val">${r.weather?.current?.condition || 'N/A'} (${r.weather?.current?.temp}°C, feels ${r.weather?.current?.feel}°C)</div></div>
                <div class="grid-cell"><div class="label">Wind & Rain</div><div class="val">🚩 ${r.weather?.current?.wind || '0'} km/h | 🌧️ ${r.weather?.current?.rain || '0'}%</div></div>
              </div>
              <div class="grid-row">
                <div class="grid-cell"><div class="label">Solar Path</div><div class="val">🌅 ${r.weather?.sunrise} | 🌇 ${r.weather?.sunset}</div></div>
                <div class="grid-cell"><div class="label">Moon & Astro</div><div class="val">🌙 ${this._getMoonPhaseName(r.weather?.moonPhase || 0)} | ✨ ${r.primaryAstroEventSummary || 'Stable'}</div></div>
              </div>
            </div>
            ${hourlyData.length > 0 ? `
              <div style="margin-top: 15px;">
                <div class="section-title" style="margin-bottom: 8px;">Temperature Trend</div>
                ${this._generateTemperatureGraphSvg(hourlyData)}
              </div>` : ''}
            ${r.snapshots?.pitch ? `<div style="margin-top: 8px; font-size: 9px; color: #666;"><b>Pitch Guide:</b> ${r.snapshots.pitch}</div>` : ''}
          </div>
          <div class="section">
            <div class="section-title">Trip Logistics</div>
            <div class="grid">
              <div class="grid-row">
                <div class="grid-cell"><div class="label">Base Pack Weight</div><div class="val"><b>${r.weight} kg</b> (Target: ${r.ulTarget}kg)</div></div>
                <div class="grid-cell"><div class="label">Consumables</div><div class="val">${r.nutritionMeta?.totalWater?.toFixed(1)}L Water &bull; ${r.nutritionMeta?.totalCals?.toLocaleString()} kcal</div></div>
              </div>
            </div>
          </div>
          <div class="section">
            <div class="section-title">Journal Reflections</div>
            ${j.desc ? `<div style="margin-bottom: 10px; font-style: italic; color: #555;">"${j.desc}"</div>` : ''}
            ${narrative ? `<div style="margin-bottom: 15px; line-height: 1.5; color: #333; background: #f9f9f9; padding: 12px; border-radius: 6px; border: 1px solid #eee;"><b>Adventure Narrative:</b> ${narrative}</div>` : ''}
            
            <div class="journal-grid-full">
              <div>
                <div class="section-title" style="margin-top: 0;">Vibe & Conditions</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Overall Experience</div><div class="journal-val">${fmtVal(j.trip)}</div></div>
                  <div class="journal-item"><div class="journal-label">Forecast Accuracy</div><div class="journal-val">${fmtVal(j.fcst)}</div></div>
                  <div class="journal-item"><div class="journal-label">Thermal Comfort</div><div class="journal-val">${fmtVal(j.comfort)}</div></div>
                </div>
              </div>
              <div>
                <div class="section-title" style="margin-top: 0;">Technical Performance</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Terrain Difficulty</div><div class="journal-val">${fmtVal(j.terrainRating)}</div></div>
                  <div class="journal-item"><div class="journal-label">Gear Performance</div><div class="journal-val">${fmtVal(j.gearRating)}</div></div>
                  <div class="journal-item"><div class="journal-label">Navigation Accuracy</div><div class="journal-val">${fmtVal(j.navigationRating)}</div></div>
                </div>
              </div>
              <div>
                <div class="section-title">Resources & Fuel</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Water Consumption</div><div class="journal-val">${fmtVal(j.water)}</div></div>
                  <div class="journal-item"><div class="journal-label">Food Supply</div><div class="journal-val">${fmtVal(j.food)}</div></div>
                  <div class="journal-item"><div class="journal-label">Resource Management</div><div class="journal-val">${fmtVal(j.resourceManagementRating)}</div></div>
                </div>
              </div>
              <div>
                <div class="section-title">Pack Weight Analysis</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Actual Weight</div><div class="journal-val">${j.actualWeight || '--'} kg</div></div>
                  <div class="journal-item"><div class="journal-label">Pack Performance</div><div class="journal-val">${fmtVal(j.packPerformanceRating)}</div></div>
                </div>
              </div>
              <div>
                <div class="section-title">Location Feedback</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Overall Impression</div><div class="journal-val">${fmtVal(j.locationImpression)}</div></div>
                  <div class="journal-item"><div class="journal-label">Ease of Finding</div><div class="journal-val">${fmtVal(j.locationEase)}</div></div>
                  <div class="journal-item"><div class="journal-label">Recommendation</div><div class="journal-val">${fmtVal(j.locationRecommend)}</div></div>
                  ${j.locationNotes ? `<div class="journal-item"><div class="journal-label">Notes</div><div class="journal-val">${j.locationNotes}</div></div>` : ''}
                </div>
              </div>
              <div>
                <div class="section-title">Activity Logistics</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Distance</div><div class="journal-val">${j.dist || '--'} km</div></div>
                  <div class="journal-item"><div class="journal-label">Duration</div><div class="journal-val">${j.dur || '--'} hrs</div></div>
                  <div class="journal-item"><div class="journal-label">Mission Intensity</div><div class="journal-val">${fmtVal(j.intensity)}</div></div>
                </div>
              </div>
              <div>
                <div class="section-title">Environmental Performance</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Last Updated</div><div class="journal-val">${r.weather?.lastUpdated || 'N/A'}</div></div>
                  <div class="journal-item"><div class="journal-label">Conditions</div><div class="journal-val">${weatherSummary}</div></div>
                  <div class="journal-item"><div class="journal-label">Solar (SR/SS)</div><div class="journal-val">${r.weather?.sunrise} / ${r.weather?.sunset}</div></div>
                  <div class="journal-item"><div class="journal-label">Thermal (H/L)</div><div class="journal-val">${mDay1?.peak?.temp}°C / ${mDay1?.cold?.temp}°C</div></div>
                  <div class="journal-item"><div class="journal-label">Lunar Phase</div><div class="journal-val">${this._getMoonPhaseName(r.weather?.moonPhase || 0)}</div></div>
                  <div class="journal-item"><div class="journal-label">Celestial Event</div><div class="journal-val">${r.primaryAstroEventSummary}</div></div>
                  <div class="journal-item"><div class="journal-label">Hazard Snapshot</div><div class="journal-val">${hazardsSummary}</div></div>
                </div>
              </div>
              ${r.duration === 'overnight' ? `
              <div>
                <div class="section-title">Overnight Experience</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Campsite Selection</div><div class="journal-val">${fmtVal(j.campsiteSelection)}</div></div>
                  <div class="journal-item"><div class="journal-label">Shelter Pitch Quality</div><div class="journal-val">${fmtVal(j.shelterPitch)}</div></div>
                  <div class="journal-item"><div class="journal-label">Camp Kitchen Efficiency</div><div class="journal-val">${fmtVal(j.campKitchen)}</div></div>
                  <div class="journal-item"><div class="journal-label">Shelter Performance</div><div class="journal-val">${fmtVal(j.shelterPerf)}</div></div>
                  <div class="journal-item"><div class="journal-label">Sleep Quality</div><div class="journal-val">${fmtVal(j.sleepQuality)}</div></div>
                </div>
              </div>` : ''}
              ${r.dogComing ? `
              <div>
                <div class="section-title">Canine Companion</div>
                <div class="journal-item-grid">
                   <div class="journal-item"><div class="journal-label">Dog Behavior</div><div class="journal-val">${fmtVal(j.dogBehaviorRating)}</div></div>
                   <div class="journal-item"><div class="journal-label">Health & Energy</div><div class="journal-val">${fmtVal(j.dogHealthRating)}</div></div>
                </div>
              </div>` : ''}
              <div>
                <div class="section-title">Reflections</div>
                <div class="journal-item-grid">
                  <div class="journal-item"><div class="journal-label">Overall Reflection</div><div class="journal-val">${fmtVal(j.overallReflection)}</div></div>
                  ${j.notes ? `<div class="journal-item"><div class="journal-label">Highlights & Wins</div><div class="journal-val">${j.notes}</div></div>` : ''}
                  ${j.challenges ? `<div class="journal-item"><div class="journal-label">Challenges & Lessons</div><div class="journal-val">${j.challenges}</div></div>` : ''}
                </div>
              </div>
            </div>

            ${j.tags && j.tags.length > 0 ? `
              <div style="margin-top: 20px;">
                <div class="section-title">Mission Tags</div>
                <div style="margin-top: 8px;">
                  ${j.tags.map(t => `<span style="background:#eee; padding: 4px 8px; border-radius: 4px; margin-right: 5px; font-size: 9px; color: #555;">${t}</span>`).join('')}
                </div>
              </div>` : ''}
          </div>
          <div class="section">
            <div class="section-title">Equipment Checklist</div>
            <div class="gear-grid">
              ${(r.totalList || []).map(item => `
                <div class="gear-row">
                  <div class="gear-cell gear-icon">${item.isWorn ? '👕' : (item.isConsumable ? '🍶' : '🎒')}</div>
                  <div class="gear-cell">${item.name} ${item.isWorn ? '<span style="color:#aaa; font-size:8px;">(Worn)</span>' : ''}</div>
                  <div class="gear-cell gear-weight">${item.weight.toFixed(3)}kg</div>
                </div>
              `).join('')}
            </div>
          </div>
          <div class="footer">
            Trip Planner &bull; ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v1.4'} &bull; Generated from live trip parameters
          </div>
        </body>
        </html>`;

      const blob = Utilities.newBlob(html, "text/html", "Mission_Report.html").getAs("application/pdf");
      return Utilities.base64Encode(blob.getBytes());
    } catch (e) {
      console.error("PDF Export Error: " + e.message);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Exports only the journal report as a PDF.
   */
  exportJournalPdf(r) {
    try {
      const loc = r.weather?.location || r.cityInput || "Manual Location";
      const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const j = r.journal || {};
      const mDay1 = r.weather?.days?.[parseInt(r.startDate) || 0];
      const hourlyData = r.weather?.days?.[0]?.hourly || [];
      const wikiLink = this.searchWikipedia(loc);
      const mapsLink = r.weather?.coord ? `https://www.google.com/maps/search/?api=1&query=${r.weather.coord.lat},${r.weather.coord.lon}` : null;
      const narrative = this.generateAdventureNarrative(j, r);
      const fmtVal = (val) => val ? val.charAt(0).toUpperCase() + val.slice(1) : 'N/A';
      const weatherSummary = r.weather?.current?.condition ? `${r.weather.current.condition} (${r.weather.current.temp}°C)` : "N/A";
      const hazardsSummary = r.briefing?.score?.explanation?.split('\n').filter(line => line.includes('-') && line.includes(':')).map(l => l.replace('• ', '').trim()).join(', ') || "No specific hazards noted.";

      let html = `
        <html>
        <head>
          <style>
            body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 30px; line-height: 1.4; font-size: 11px; }
            .header { border-bottom: 2px solid #3498db; padding-bottom: 8px; margin-bottom: 15px; }
            .title { font-size: 20px; font-weight: bold; color: #2c3e50; margin: 0; }
            .subtitle { font-size: 11px; color: #7f8c8d; text-transform: uppercase; }
            .meta-links { font-size: 9px; margin-top: 5px; }
            .meta-links a { color: #3498db; text-decoration: none; margin-right: 15px; }
            .section { margin-top: 20px; }
            .journal-grid-full { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-top: 10px; }
            .journal-item-grid { display: flex; flex-direction: column; gap: 5px; }
            .tags-container { margin-top: 10px; }
            .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 5px 12px; font-weight: bold; margin-bottom: 10px; }
            .journal-grid { display: table; width: 100%; border-collapse: collapse; }
            .journal-row { display: table-row; }
            .journal-cell { display: table-cell; padding: 8px; border-bottom: 1px solid #eee; width: 50%; }
            .label { font-weight: bold; color: #7f8c8d; font-size: 9px; text-transform: uppercase; margin-bottom: 2px; }
            .narrative-box { background: #fdfdfd; border: 1px solid #eee; padding: 15px; border-radius: 8px; font-style: italic; line-height: 1.6; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="title">${(j.title || "Adventure Log").toUpperCase()}</div>
            <div class="subtitle">${loc} &bull; ${date}</div>
            <div class="meta-links">
              ${mapsLink ? `<a href="${mapsLink}">📍 Google Maps</a>` : ''}
              ${wikiLink ? `<a href="${wikiLink}">📖 Wikipedia</a>` : ''}
            </div>
          </div>
          ${j.photoUrl ? `<img src="${j.photoUrl}" style="width: 100%; max-height: 300px; object-fit: cover; border-radius: 8px; margin-bottom: 20px;">` : ''}
          
          <div class="section">
            <div class="section-title">Adventure Summary</div>
            <div class="narrative-box">${narrative || 'No narrative generated yet.'}</div>
          </div>
          ${hourlyData.length > 0 ? `
            <div class="section">
              <div class="section-title">Temperature Trend</div>
              ${this._generateTemperatureGraphSvg(hourlyData)}
            </div>` : ''}

          <div class="section">
            <div class="section-title">Entry Details</div>
            <div class="journal-grid">
              <div class="journal-row">
                <div class="journal-cell"><div class="label">Experience Vibe</div><div>${fmtVal(j.trip)}</div></div>
                <div class="journal-cell"><div class="label">Thermal Comfort</div><div>${fmtVal(j.comfort)}</div></div>
              </div>
              <div class="journal-row">
                <div class="journal-cell"><div class="label">Actual Distance</div><div>${j.dist || '--'} km</div></div>
                <div class="journal-cell"><div class="label">Measured Weight</div><div>${j.actualWeight || '--'} kg</div></div>
              </div>
              <div class="journal-row">
                <div class="journal-cell"><div class="label">Terrain Difficulty</div><div>${fmtVal(j.terrainRating)}</div></div>
                <div class="journal-cell"><div class="label">Gear Performance</div><div>${fmtVal(j.gearRating)}</div></div>
              </div>
            </div>
          </div>
          ${j.notes ? `<div class="section"><div class="section-title">Highlights</div><div style="padding: 0 10px;">${j.notes}</div></div>` : ''}
          ${j.challenges ? `<div class="section"><div class="section-title">Challenges</div><div style="padding: 0 10px;">${j.challenges}</div></div>` : ''}
          ${j.tags && j.tags.length > 0 ? `
            <div class="section"><div class="section-title">Tags</div><div class="tags-container">${j.tags.map(tag => `<span style="background: #e0e0e0; color: #555; padding: 4px 8px; border-radius: 4px; margin-right: 5px; font-size: 10px;">${tag}</span>`).join('')}</div></div>
          ` : ''}
        </body>
        </html>`;

      const blob = Utilities.newBlob(html, "text/html", "Journal_Report.html").getAs("application/pdf");
      return Utilities.base64Encode(blob.getBytes());
    } catch (e) {
      return ErrorHandler.format(e);
    }
  },

  /**
   * Automatically constructs a readable narrative from structured journal data.
   */
  generateAdventureNarrative(j, r, isLivePreview = false) {
    if (!j || Object.keys(j).length < 2) return isLivePreview ? "Start logging to see your narrative..." : "";
    
    const parts = [];
    const rData = r || {};
    
    // 1. Vibe & Experience (Phase 2 entry)
    const vibeMap = {
      'meh': 'was a challenging day of grit 😞',
      'good': 'was a solid, rewarding journey 🙂',
      'epic': 'was an absolute legend of an adventure 🤩'
    };
    if (j.trip) parts.push(`The trip ${vibeMap[j.trip] || 'was a great experience'} 🏞️.`);

    // 2. Weather & Comfort (Phase 3 entry)
    const cond = [];
    if (j.fcst === 'spoton') cond.push("the forecast was exceptionally accurate ✅");
    else if (j.fcst === 'close') cond.push("conditions stayed mostly true to the plan 🌤️");
    else if (j.fcst === 'wrong') cond.push("the elements were more unpredictable than expected ❌");
    
    if (j.comfort === 'perfect') cond.push("maintaining a perfect thermal equilibrium 🌡️");
    else if (j.comfort === 'cold') cond.push("pushing through some significant cold 🥶");
    else if (j.comfort === 'hot') cond.push("managing through high-heat exposure 🥵");
    
    if (cond.length > 0) parts.push(`Atmospherically, ${cond.join(' and ')} 🌬️.`);

    // 3. Technical Performance (Phase 2 entry)
    const tech = [];
    const terrainMap = {
      'easy': 'the route was smooth and fast 🛣️',
      'moderate': 'the terrain offered a balanced challenge 🥾',
      'brutal': 'the terrain was extremely technical and demanding 🧗'
    };
    if (j.terrainRating) tech.push(terrainMap[j.terrainRating]);

    const gearMap = {
      'fail': 'some gear reached its limits ❌',
      'good': 'the equipment proved reliable 🛠️',
      'perfect': 'the gear loadout performed with flawless precision 💎'
    };
    if (j.gearRating) tech.push(gearMap[j.gearRating]);

    if (tech.length > 0) parts.push(`On the technical side, ${tech.join(', while ')} 🗺️.`);

    // 4. Resource & Pack Management
    const resourceMap = {
      'critical': 'I cut it close with water and fuel 💀',
      'ideal': 'hydration and calories were perfectly balanced ✅',
      'excess': 'I finished with a comfortable margin of resources 💧'
    };
    if (j.water || j.food) parts.push(`Regarding sustainment, ${resourceMap[j.water] || 'supplies were adequate'} 🔋.`);

    const weightMap = {
      'heavy': 'a bit heavy 🎒',
      'ideal': 'perfectly balanced ✅',
      'technical': 'lean and efficient ⚡'
    };
    if (j.packPerformanceRating) parts.push(`The pack felt ${weightMap[j.packPerformanceRating]} at the actual weight of ${j.actualWeight || '--'}kg.`);

    // 5. Overnight Logic
    if (rData.duration === 'overnight' && j.sleepQuality) {
      const sleepMap = {
        'fragmented': 'somewhat restless 😵',
        'restorative': 'good 😴',
        'recharged': 'highly restorative 🔋'
      };
      const shelterMap = {
        'compromised': 'some shelter challenges ⚠️',
        'solid': 'a solid setup 🏠',
        'impervious': 'a bomber pitch 🛡️'
      };
      parts.push(`The camp phase featured ${shelterMap[j.shelterPerf] || 'a standard setup'} and ${sleepMap[j.sleepQuality] || 'adequate'} rest 🏕️.`);
    }
    
    // 6. Movement & Statistics
    if (j.dist || j.dur) {
      parts.push(`Final metrics logged ${j.dist || '--'}km 📏 in approximately ${j.dur || '--'} hours ⏱️.`);
    }

    // 7. Overall Reflection
    const winMap = {
      'learning': 'was a valuable learning experience 🧠',
      'success': 'stands as a clear success ✅',
      'epic': 'was a defining win for the log 🏆'
    };
    if (j.overallReflection) {
      parts.push(`Ultimately, this mission ${winMap[j.overallReflection] || 'was a great addition to the history'}.`);
    }

    return parts.join('<br><br>');
  },

  /**
   * Generates a short, emoji-rich version of the adventure narrative for social sharing.
   */
  generateShortAdventureNarrative(j, r) {
    if (!j || Object.keys(j).length < 3) return "";

    const emojis = [];
    const phrases = [];
    const rData = r || {};

    // Vibe
    if (j.trip === 'epic') emojis.push('🤩');
    else if (j.trip === 'good') emojis.push('🙂');
    else if (j.trip === 'meh') emojis.push('😞');

    // Weather
    if (j.fcst === 'spoton') emojis.push('✅');
    else if (j.fcst === 'wrong') emojis.push('❌');
    if (j.comfort === 'cold') emojis.push('🥶');
    else if (j.comfort === 'hot') emojis.push('🥵');

    // Terrain
    if (j.terrainRating === 'brutal') emojis.push('🧗');
    else if (j.terrainRating === 'easy') emojis.push('🛣️');

    // Gear
    if (j.gearRating === 'perfect') emojis.push('💎');
    else if (j.gearRating === 'fail') emojis.push('❌');

    // Pack Weight
    if (j.packPerformanceRating === 'heavy') emojis.push('🎒');
    else if (j.packPerformanceRating === 'technical') emojis.push('⚡');

    // Water/Food
    if (j.water === 'critical' || j.food === 'hungry') emojis.push('💀');

    // Overnight
    if (rData.duration === 'overnight' && j.sleepQuality === 'fragmented') emojis.push('😵');

    // Overall Win
    if (j.overallReflection === 'epic') emojis.push('🏆');
    else if (j.overallReflection === 'learning') emojis.push('🧠');
    
    // Add tags to the narrative if available
    if (j.tags && j.tags.length > 0) {
      emojis.push(...j.tags.map(tag => tag.replace('#', ''))); // Remove '#' for emoji representation
    }

    // Main phrase
    let mainPhrase = `My adventure to ${rData.weather?.location || 'the wild'} was a ${j.trip || 'unique'} experience!`;
    if (j.title && j.title.length > 0) mainPhrase = `"${j.title}"`;

    phrases.push(mainPhrase);
    if (j.dist) phrases.push(`${j.dist}km 📏`);
    if (j.actualWeight) phrases.push(`${j.actualWeight}kg ⚖️`);

    return `${emojis.join('')} ${phrases.join(' • ')} #ULAdventurePlanner`;
  },

  /**
   * Wikipedia Search proxy.
   */
  searchWikipedia(query) {
    try {
      const encodedQuery = encodeURIComponent(query);
      const url = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodedQuery}&limit=1&format=json`;
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const data = JSON.parse(response.getContentText());
      if (data && data[3] && data[3].length > 0) return data[3][0];
    } catch (e) { console.error("Wikipedia search failed: " + e.message); }
    return "";
  },

  /**
   * Unsplash Search proxy.
   */
  searchUnsplash(query) {
    const unsplashKey = PropertiesService.getScriptProperties().getProperty("UNSPLASH_KEY");
    if (!unsplashKey) return "";
    try { // No change here
      const encodedQuery = encodeURIComponent(query);
      const url = `https://api.unsplash.com/search/photos?query=${encodedQuery}&per_page=1&client_id=${unsplashKey}`;
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const data = JSON.parse(response.getContentText());
      if (data && data.results && data.results.length > 0) return data.results[0].urls.regular;
    } catch (e) { console.error("Unsplash search failed: " + e.message); }
    return "";
  },

  /**
   * Generates an HTML string for a social share card.
   * @param {Object} journalData - The current journal draft.
   * @param {Object} missionData - The last mission result.
   * @returns {string} HTML content for the social share card.
   */
  generateSocialShareHtml(journalData, missionData) {
    const j = journalData || {};
    const r = missionData || {};

    const loc = r.weather?.location || r.cityInput || "The Wild";
    const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const title = j.title || `${r.activity || 'Adventure'} in ${loc}`;
    const photoUrl = j.photoUrl || 'https://images.unsplash.com/photo-1501785888041-af3ba6f60060?auto=format&fit=crop&w=600&q=80'; // Default image if none uploaded

    const score = r.briefing?.score?.value || 'N/A';
    const scoreColor = r.briefing?.score?.color || '#3498db';
    const weight = r.weight || 'N/A';
    const distance = j.dist || 'N/A';
    const duration = r.duration || 'N/A';
    const tags = (j.tags && j.tags.length > 0) ? j.tags.join(' ') : '#Adventure';

    const template = HtmlService.createTemplateFromFile('SocialShareCard');
    template.photoUrl = photoUrl;
    template.title = title;
    template.location = loc;
    template.date = date;
    template.score = score;
    template.scoreColor = scoreColor;
    template.weight = weight;
    template.distance = distance;
    template.duration = duration;
    template.tags = tags;
    return template.evaluate().getContent();
  },

  /**
   * Helper to get moon phase name from a phase value (0-1).
   */
  _getMoonPhaseName(p) {
    if (p < 0.05 || p > 0.95) return "New Moon";
    if (p < 0.25) return "Waxing Crescent";
    if (p < 0.45) return "First Quarter";
    if (p < 0.55) return "Full Moon";
    if (p < 0.75) return "Waning Gibbous";
    if (p < 0.95) return "Last Quarter";
    return "New Moon";
  },

  /**
   * Generates an SVG string for a temperature line graph.
   * @param {Array<Object>} hourlyData - Array of hourly weather slots.
   * @returns {string} SVG string.
   */
  _generateTemperatureGraphSvg(hourlyData) {
    if (!hourlyData || hourlyData.length < 2) {
      return `<div style="text-align: center; color: #999; font-size: 9px; padding: 10px;">Temperature graph data insufficient.</div>`;
    }

    const temps = hourlyData.map(h => h.slot.temp);
    const minTemp = Math.min(...temps) - 2; // Add some padding
    const maxTemp = Math.max(...temps) + 2; // Add some padding
    const tempRange = maxTemp - minTemp;

    const width = 500; // SVG width
    const height = 150; // Increased height for legend
    const padding = 20; // Padding for axes

    // Points for the temperature line
    const points = hourlyData.map((h, i) => {
      const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
      const y = height - padding - ((h.slot.temp - minTemp) / tempRange) * (height - 2 * padding);
      return `${x},${y}`;
    }).join(' ');

    // Time labels (every 4 hours, or fewer if too many points)
    const numTimeLabels = Math.min(hourlyData.length, 6); // Max 6 time labels
    const timeLabelInterval = Math.floor(hourlyData.length / numTimeLabels);
    const timeLabelsSvg = hourlyData.map((h, i) => {
      if (i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
        const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
        return `<text x="${x}" y="${height - padding + 15}" font-size="8" fill="#777" text-anchor="middle">${h.time}</text>`;
      }
      return '';
    }).join('');

    // Temperature labels (min, max, and a couple in between)
    const tempLabels = [];
    if (tempRange > 0) {
      tempLabels.push(minTemp + 2);
      if (tempRange > 10) tempLabels.push(minTemp + Math.round(tempRange / 2));
      tempLabels.push(maxTemp - 2);
    } else { // Handle flat temperature line
      tempLabels.push(minTemp + 2);
    }
    
    const tempLabelsSvg = [...new Set(tempLabels)].sort((a, b) => a - b).map(t => {
      const y = height - padding - ((t - minTemp) / tempRange) * (height - 2 * padding);
      return `<text x="${padding - 5}" y="${y + 3}" font-size="8" fill="#777" text-anchor="end">${t}°C</text>`;
    }).join('');

    return `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background: #f8f8f8; border: 1px solid #eee; border-radius: 6px;">
        <defs>
          <linearGradient id="tempGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#ff7675" />
            <stop offset="50%" stop-color="#f1c40f" />
            <stop offset="100%" stop-color="#3498db" />
          </linearGradient>
        </defs>
        <!-- Grid lines -->
        ${[...new Set(tempLabels)].sort((a, b) => a - b).map(t => {
          const y = height - padding - ((t - minTemp) / tempRange) * (height - 2 * padding);
          return `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
        }).join('')}
        ${hourlyData.map((h, i) => {
          if (i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
            const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
            return `<line x1="${x}" y1="${padding}" x2="${x}" y2="${height - padding}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
          }
          return '';
        }).join('')}
        <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
        <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />

        <!-- Temperature line -->
        <polyline points="${points}" fill="none" stroke="url(#tempGradient)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Legend -->
        ${this._generateGraphLegend('tempGradient', padding, height - padding + 30, width - 2 * padding, ['Hot', 'Mild', 'Cold'])}

        <!-- Labels -->
        ${timeLabelsSvg}
        ${tempLabelsSvg}
      </svg>`;
  },

  /**
   * Helper to generate a common legend for graphs.
   * @param {string} gradientId - The ID of the linear gradient to use.
   * @param {number} x - X position of the legend bar.
   * @param {number} y - Y position of the legend bar.
   * @param {number} width - Width of the legend bar.
   * @param {Array<string>} labels - Labels for the start, middle, and end of the gradient.
   * @returns {string} SVG string for the legend.
   */
  _generateGraphLegend(gradientId, x, y, width, labels) {
    const legendHeight = 8;
    return `
      <g class="legend">
        <rect x="${x}" y="${y}" width="${width}" height="${legendHeight}" fill="url(#${gradientId})" rx="4" ry="4" />
        <text x="${x}" y="${y + legendHeight + 10}" font-size="8" fill="#777" text-anchor="start">${labels[0]}</text>
        <text x="${x + width / 2}" y="${y + legendHeight + 10}" font-size="8" fill="#777" text-anchor="middle">${labels[1]}</text>
        <text x="${x + width}" y="${y + legendHeight + 10}" font-size="8" fill="#777" text-anchor="end">${labels[2]}</text>
      </g>
    `;
  },

  /**
   * Generates an SVG string for a rain probability line graph.
   * @param {Array<Object>} hourlyData - Array of hourly weather slots.
   * @returns {string} SVG string.
   */
  _generateRainGraphSvg(hourlyData) {
    if (!hourlyData || hourlyData.length < 2) {
      return `<div style="text-align: center; color: #999; font-size: 9px; padding: 10px;">Rain probability graph data insufficient.</div>`;
    }

    const rainProbs = hourlyData.map(h => h.slot.rain);
    const maxRain = Math.max(...rainProbs);

    const width = 500;
    const height = 150; // Increased height for legend
    const padding = 20;

    const points = hourlyData.map((h, i) => {
      const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
      const y = height - padding - (h.slot.rain / 100) * (height - 2 * padding); // Rain is 0-100%
      return `${x},${y}`;
    }).join(' ');

    const numTimeLabels = Math.min(hourlyData.length, 6);
    const timeLabelInterval = Math.floor(hourlyData.length / numTimeLabels);
    const timeLabelsSvg = hourlyData.map((h, i) => {
      if (i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
        const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
        return `<text x="${x}" y="${height - padding + 15}" font-size="8" fill="#777" text-anchor="middle">${h.time}</text>`;
      }
      return '';
    }).join('');

    const rainLabels = [0, 50, 100];
    const rainLabelsSvg = rainLabels.map(r => {
      const y = height - padding - (r / 100) * (height - 2 * padding);
      return `<text x="${padding - 5}" y="${y + 3}" font-size="8" fill="#777" text-anchor="end">${r}%</text>`;
    }).join('');

    return `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background: #1a1a1a; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px;">
        <defs>
          <linearGradient id="rainGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#3498db" />
            <stop offset="50%" stop-color="#2ecc71" />
            <stop offset="100%" stop-color="#f1c40f" />
          </linearGradient>
        </defs>
        <!-- Grid lines -->
        ${rainLabels.map(r => {
          const y = height - padding - (r / 100) * (height - 2 * padding);
          return `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
        }).join('')}
        ${hourlyData.map((h, i) => {
          if (i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
            const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
            return `<line x1="${x}" y1="${padding}" x2="${x}" y2="${height - padding}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
          }
          return '';
        }).join('')}
        <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
        <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />

        <!-- Rain probability line -->
        <polyline points="${points}" fill="none" stroke="url(#rainGradient)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Legend -->
        ${this._generateGraphLegend('rainGradient', padding, height - padding + 30, width - 2 * padding, ['Low Rain', 'Moderate Rain', 'High Rain'])}

        <!-- Labels -->
        ${timeLabelsSvg}
        ${rainLabelsSvg}
      </svg>`;
  },

  /**
   * Generates an SVG string for a wind speed line graph.
   * @param {Array<Object>} hourlyData - Array of hourly weather slots.
   * @returns {string} SVG string.
   */
  _generateWindGraphSvg(hourlyData) {
    if (!hourlyData || hourlyData.length < 2) {
      return `<div style="text-align: center; color: #999; font-size: 9px; padding: 10px;">Wind speed graph data insufficient.</div>`;
    }

    const windSpeeds = hourlyData.map(h => h.slot.wind);
    const maxWind = Math.max(...windSpeeds) + 5; // Add some padding

    const width = 500;
    const height = 150; // Increased height for legend
    const padding = 20;

    const points = hourlyData.map((h, i) => {
      const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
      const y = height - padding - (h.slot.wind / maxWind) * (height - 2 * padding);
      return `${x},${y}`;
    }).join(' ');

    const numTimeLabels = Math.min(hourlyData.length, 6);
    const timeLabelInterval = Math.floor(hourlyData.length / numTimeLabels);
    const timeLabelsSvg = hourlyData.map((h, i) => {
      if (i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
        const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
        return `<text x="${x}" y="${height - padding + 15}" font-size="8" fill="#777" text-anchor="middle">${h.time}</text>`;
      }
      return '';
    }).join('');

    const windLabels = [0, Math.round(maxWind / 2), Math.round(maxWind * 0.8)];
    const windLabelsSvg = windLabels.map(w => {
      const y = height - padding - (w / maxWind) * (height - 2 * padding);
      return `<text x="${padding - 5}" y="${y + 3}" font-size="8" fill="#777" text-anchor="end">${w}km/h</text>`;
    }).join('');

    return `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background: #1a1a1a; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px;">
        <defs>
          <linearGradient id="windGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#e74c3c" />
            <stop offset="50%" stop-color="#f1c40f" />
            <stop offset="100%" stop-color="#3498db" />
          </linearGradient>
        </defs>
        <!-- Grid lines -->
        ${windLabels.map(w => {
          const y = height - padding - (w / maxWind) * (height - 2 * padding);
          return `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
        }).join('')}
        ${hourlyData.map((h, i) => {
          if (i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
            const x = padding + (i / (hourlyData.length - 1)) * (width - 2 * padding);
            return `<line x1="${x}" y1="${padding}" x2="${x}" y2="${height - padding}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
          }
          return '';
        }).join('')}
        <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
        <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />

        <!-- Wind speed line -->
        <polyline points="${points}" fill="none" stroke="url(#windGradient)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Legend -->
        ${this._generateGraphLegend('windGradient', padding, height - padding + 30, width - 2 * padding, ['High Wind', 'Moderate Wind', 'Low Wind'])}

        <!-- Labels -->
        ${timeLabelsSvg}
        ${windLabelsSvg}
      </svg>`;
  }
};