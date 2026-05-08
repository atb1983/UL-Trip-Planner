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
      const narrative = this.generateAdventureNarrative(j, r);

      // Helper to format journal ratings/choices for PDF
      const fmtVal = (val) => val ? val.charAt(0).toUpperCase() + val.slice(1) : 'N/A';

      let html = `
        <html>
        <head>
          <style>
            body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 25px; line-height: 1.4; font-size: 10px; }
            .header { border-bottom: 2px solid #3498db; padding-bottom: 8px; margin-bottom: 15px; display: table; width: 100%; }
            .title-group { display: table-cell; vertical-align: bottom; }
            .title { font-size: 18px; font-weight: bold; color: #2c3e50; margin: 0; }
            .subtitle { font-size: 10px; color: #7f8c8d; text-transform: uppercase; letter-spacing: 0.5px; }
            .section { margin-top: 15px; }
            .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 4px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px; }
            .row { border-bottom: 1px solid #f0f0f0; padding: 6px 0; display: table; width: 100%; }
            .label { display: table-cell; font-weight: bold; color: #555; width: 130px; }
            .val { display: table-cell; }
            .score-card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px; border-left: 6px solid ${r.briefing?.score?.color || '#3498db'}; background: #fafafa; }
            .gear-grid { display: table; width: 100%; }
            .gear-row { display: table-row; }
            .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
            .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
            .summary-box { background: #fdfdfd; border: 1px solid #eee; padding: 10px; font-size: 10px; border-radius: 4px; }
            .journal-item { margin-bottom: 5px; border-bottom: 1px solid #f9f9f9; padding-bottom: 3px; }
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
            </div>
          </div>
          <div class="score-card">
            <div style="font-size: 14px; font-weight: bold; color: ${r.briefing?.score?.color || '#333'};">Safety Score: ${r.briefing?.score?.value}/100</div>
            <div style="font-size: 10px; margin-top: 4px; white-space: pre-line;">${r.briefing?.score?.explanation || ''}</div>
          </div>
          <div class="section">
            <div class="section-title">Trip Logistics</div>
            <div class="row"><div class="label">Total Loadout Weight</div><div class="val"><b>${r.weight} kg</b></div></div>
            <div class="row"><div class="label">Nutrition (Human)</div><div class="val">${r.nutritionMeta?.totalWater?.toFixed(1)}L Water &bull; ${r.nutritionMeta?.totalCals?.toLocaleString()} kcal</div></div>
          </div>
          <div class="section">
            <div class="section-title">Journal Reflections</div>
            ${j.desc ? `<div style="margin-bottom: 10px; font-style: italic; color: #555;">"${j.desc}"</div>` : ''}
            ${narrative ? `<div style="margin-bottom: 15px; line-height: 1.5; color: #333; background: #f9f9f9; padding: 12px; border-radius: 6px; border: 1px solid #eee;"><b>Adventure Narrative:</b> ${narrative}</div>` : ''}
            
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="width: 50%; vertical-align: top; padding-right: 15px;">
                  <div class="journal-item"><div class="journal-label">Vibe</div><div class="journal-val">${fmtVal(j.trip)}</div></div>
                  <div class="journal-item"><div class="journal-label">Comfort</div><div class="journal-val">${fmtVal(j.comfort)}</div></div>
                  <div class="journal-item"><div class="journal-label">Gear Performance</div><div class="journal-val">${fmtVal(j.gearRating)}</div></div>
                </td>
                <td style="width: 50%; vertical-align: top;">
                  <div class="journal-item"><div class="journal-label">Actual Distance</div><div class="journal-val">${j.dist ? j.dist + ' km' : 'N/A'}</div></div>
                  <div class="journal-item"><div class="journal-label">Actual Weight</div><div class="journal-val">${j.actualWeight ? j.actualWeight + ' kg' : 'N/A'}</div></div>
                  <div class="journal-item"><div class="journal-label">Water Status</div><div class="journal-val">${fmtVal(j.water)}</div></div>
                  <div class="journal-item"><div class="journal-label">Overall Win</div><div class="journal-val">${fmtVal(j.overallReflection)}</div></div>
                </td>
              </tr>
            </table>
            ${j.notes ? `<div style="margin-top: 10px;"><div class="journal-label">Highlights</div><div class="journal-val">${j.notes}</div></div>` : ''}
          </div>
          <div class="section">
            <div class="section-title">Equipment Checklist</div>
            <div class="gear-grid">
              ${(r.totalList || []).map(item => `
                <div class="gear-row">
                  <div class="gear-cell">&bull; ${item.name}</div>
                  <div class="gear-cell gear-weight">${item.weight.toFixed(3)}kg</div>
                </div>
              `).join('')}
            </div>
          </div>
          <div class="footer">
            UL Adventure Planner &bull; ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v1.4'} &bull; Generated from live trip parameters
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
   * Generates a high-density, printable PDF report with only journal reflections.
   */
  exportJournalPdf(r) {
    try {
      const loc = r.weather?.location || r.cityInput || "Manual Location";
      const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const act = r.activity || "Mission";
      const j = r.journal || {};
      const narrative = this.generateAdventureNarrative(j, r);

      const fmtVal = (val) => val ? val.charAt(0).toUpperCase() + val.slice(1) : 'N/A';

      let html = `
        <html>
        <head>
          <style>
            body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 25px; line-height: 1.4; font-size: 10px; }
            .header { border-bottom: 2px solid #3498db; padding-bottom: 8px; margin-bottom: 15px; display: table; width: 100%; }
            .title-group { display: table-cell; vertical-align: bottom; }
            .title { font-size: 18px; font-weight: bold; color: #2c3e50; margin: 0; }
            .subtitle { font-size: 10px; color: #7f8c8d; text-transform: uppercase; letter-spacing: 0.5px; }
            .section { margin-top: 15px; }
            .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 4px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px; }
            .journal-item { margin-bottom: 5px; border-bottom: 1px solid #f9f9f9; padding-bottom: 3px; }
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
            </div>
          </div>
          <div class="section">
            <div class="section-title">Journal Reflections</div>
            ${j.desc ? `<div style="margin-bottom: 10px; font-style: italic; color: #555;">"${j.desc}"</div>` : ''}
            ${narrative ? `<div style="margin-bottom: 15px; line-height: 1.5; color: #333; background: #f9f9f9; padding: 12px; border-radius: 6px; border: 1px solid #eee;"><b>Adventure Narrative:</b> ${narrative}</div>` : ''}
            
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="width: 50%; vertical-align: top; padding-right: 15px;">
                  <div class="journal-item"><div class="journal-label">Vibe</div><div class="journal-val">${fmtVal(j.trip)}</div></div>
                  <div class="journal-item"><div class="journal-label">Comfort</div><div class="journal-val">${fmtVal(j.comfort)}</div></div>
                  <div class="journal-item"><div class="journal-label">Gear Performance</div><div class="journal-val">${fmtVal(j.gearRating)}</div></div>
                </td>
                <td style="width: 50%; vertical-align: top;">
                  <div class="journal-item"><div class="journal-label">Actual Distance</div><div class="journal-val">${j.dist ? j.dist + ' km' : 'N/A'}</div></div>
                  <div class="journal-item"><div class="journal-label">Actual Weight</div><div class="journal-val">${j.actualWeight ? j.actualWeight + ' kg' : 'N/A'}</div></div>
                  <div class="journal-item"><div class="journal-label">Water Status</div><div class="journal-val">${fmtVal(j.water)}</div></div>
                  <div class="journal-item"><div class="journal-label">Overall Win</div><div class="journal-val">${fmtVal(j.overallReflection)}</div></div>
                </td>
              </tr>
            </table>
            ${j.notes ? `<div style="margin-top: 10px;"><div class="journal-label">Highlights</div><div class="journal-val">${j.notes}</div></div>` : ''}
            ${j.challenges ? `<div style="margin-top: 10px;"><div class="journal-label">Lessons Learned</div><div class="journal-val">${j.challenges}</div></div>` : ''}
            ${j.locationNotes ? `<div style="margin-top: 10px;"><div class="journal-label">Location Notes</div><div class="journal-val">${j.locationNotes}</div></div>` : ''}
          </div>
          <div class="footer">
            UL Adventure Planner &bull; ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v1.4'} &bull; Generated from live trip parameters
          </div>
        </body>
        </html>`;

      const blob = Utilities.newBlob(html, "text/html", "Journal_Report.html").getAs("application/pdf");
      return Utilities.base64Encode(blob.getBytes());
    } catch (e) {
      console.error("Journal PDF Export Error: " + e.message);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Automatically constructs a readable narrative from structured journal data.
   */
  generateAdventureNarrative(j, r) {
    if (!j || Object.keys(j).length < 3) return ""; // Require minimum data for a quality narrative
    
    const parts = [];
    const rData = r || {};
    
    // 1. Vibe & Experience
    const vibeMap = {
      'meh': 'was a challenging day of grit 😞.',
      'good': 'was a solid, rewarding journey 🙂.',
      'epic': 'was an absolute legend of an adventure 🤩.'
    };
    if (j.trip) parts.push(`The trip ${vibeMap[j.trip] || 'was a great experience'} 🏞️.`);

    // 2. Weather & Comfort
    const cond = [];
    if (j.fcst === 'spoton') cond.push("the forecast was exceptionally accurate ✅.");
    else if (j.fcst === 'close') cond.push("conditions stayed mostly true to the plan 🌤️.");
    else if (j.fcst === 'wrong') cond.push("the elements were more unpredictable than expected ❌.");
    
    if (j.comfort === 'perfect') cond.push("maintaining a perfect thermal equilibrium 🌡️.");
    else if (j.comfort === 'cold') cond.push("pushing through some significant cold 🥶.");
    else if (j.comfort === 'hot') cond.push("managing through high-heat exposure 🥵.");
    
    if (cond.length > 0) parts.push(`Atmospherically, ${cond.join(' and ')} 🌬️.`);

    // 3. Technical Performance
    const tech = [];
    const terrainMap = {
      'easy': 'the route was smooth and fast 🛣️.',
      'moderate': 'the terrain offered a balanced challenge 🥾.',
      'brutal': 'the terrain was extremely technical and demanding 🧗.'
    };
    if (j.terrainRating) tech.push(terrainMap[j.terrainRating]);

    const gearMap = {
      'fail': 'some gear reached its limits ❌.',
      'good': 'the equipment proved reliable 🛠️.',
      'perfect': 'the gear loadout performed with flawless precision 💎.'
    };
    if (j.gearRating) tech.push(gearMap[j.gearRating]);

    if (tech.length > 0) parts.push(`On the technical side, ${tech.join(', while ')} 🗺️.`);

    // 4. Resource & Pack Management
    const resourceMap = {
      'critical': 'I cut it close with water and fuel 💀.',
      'ideal': 'hydration and calories were perfectly balanced ✅.',
      'excess': 'I finished with a comfortable margin of resources 💧.'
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
        'fragmented': 'somewhat restless 😵.',
        'restorative': 'good 😴.',
        'recharged': 'highly restorative 🔋.'
      };
      const shelterMap = {
        'compromised': 'some shelter challenges ⚠️.',
        'solid': 'a solid setup 🏠.',
        'impervious': 'a bomber pitch 🛡️.'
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
    try {
      const encodedQuery = encodeURIComponent(query);
      const url = `https://api.unsplash.com/search/photos?query=${encodedQuery}&per_page=1&client_id=${unsplashKey}`;
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const data = JSON.parse(response.getContentText());
      if (data && data.results && data.results.length > 0) return data.results[0].urls.regular;
    } catch (e) { console.error("Unsplash search failed: " + e.message); }
    return "";
  }
};