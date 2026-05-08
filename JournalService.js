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
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="width: 50%; vertical-align: top; padding-right: 15px;">
                  <div class="journal-item"><div class="journal-label">Vibe</div><div class="journal-val">${fmtVal(j.trip)}</div></div>
                  <div class="journal-item"><div class="journal-label">Comfort</div><div class="journal-val">${fmtVal(j.comfort)}</div></div>
                  <div class="journal-item"><div class="journal-label">Gear Performance</div><div class="journal-val">${fmtVal(j.gearRating)}</div></div>
                </td>
                <td style="width: 50%; vertical-align: top;">
                  <div class="journal-item"><div class="journal-label">Actual Distance</div><div class="journal-val">${j.dist || 'N/A'} km</div></div>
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