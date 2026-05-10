/**
 * JournalService: Encapsulates server-side business logic for trip logging, reporting, and external media integrations.
 */
const JournalService = {
  // Server-side storage disabled per technical requirement.
  // Use LocalJournalRepository in the browser instead.
  saveLog(logEntry) {
    return false; 
  },
  getLogs() { return []; },
  deleteLog(index) {
    return false;
  },

  /**
   * Generates a high-density, printable PDF report from mission data and journal reflections.
   */
  exportPdf(r) {
    try {
      const loc = r.weather?.location || r.cityInput || "Manual Location";
      const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const act = r.activity || "Mission";
      const mapsLink = r.weather?.coord ? `https://www.google.com/maps/search/?api=1&query=${r.weather.coord.lat},${r.weather.coord.lon}` : null;
      const hazardsSummary = r.briefing?.score?.explanation?.split('\n').filter(line => line.includes('-') && line.includes(':')).map(l => l.replace('• ', '').trim()).join(', ') || "No specific hazards noted.";

      /**
       * Enhanced thematic 'dress' helper.
       * Global regex handling (/g) naturally styles all occurrences (nested or flat) 
       * without needing functional recursion.
       */
      const dress = (h, color = '#3498db', bg = '#fcfcfc') => {
        if (!h) return '';
        let content = h;
        // Fallback: If component lacks a details tag, wrap it to ensure theme application
        if (!content.includes('<details')) {
          content = `<div style="border-left: 5px solid ${color}; background-color: ${bg}; padding: 12px; border-radius: 8px; border: 1px solid #eee; margin-bottom: 12px;">${content}</div>`;
        }
        return content.replace(/<details/g, `<details open style="border-left: 5px solid ${color}; background-color: ${bg}; margin-bottom: 12px;"`)
                .replace(/SUMMARY_ICON/g, '📍')
                .replace(/<summary/g, `<summary style="color: ${color}; border-bottom-color: ${color}22;"`);
      };

      // Filter checklist for packed or worn items only as requested
      const packedMap = PackingService.getPackedMap();
      const checklistItems = (r.totalList || []).filter(item => item.isWorn || packedMap[item.name]);
      
      // Define mission-aligned category order and colors
      const categories = [
        { id: 'clothing', label: '🧥 CLOTHING', color: '#e67e22' },
        { id: 'dog', label: '🐾 CANINE GEAR', color: '#9b59b6' },
        { id: 'sleep', label: '🛌 SLEEP SYSTEM', color: '#8b5cf6' },
        { id: 'nutrition', label: '🍎 NUTRITION & HYDRATION', color: '#2ecc71' },
        { id: 'safety', label: '🩹 SAFETY & MEDICAL', color: '#e74c3c' },
        { id: 'base', label: '⚙️ BASE GEAR', color: '#3498db' },
        { id: 'other', label: '📦 OTHER', color: '#95a5a6' }
      ];

      const grouped = {};
      checklistItems.forEach(item => {
        let cat = item.categoryType || 'other';
        // Robust fallback categorization for the PDF grouping
        const n = (item.name || "").toLowerCase();
        if (cat === 'other') {
          if (n.includes('dog') || n.includes('canine')) cat = 'dog';
          else if (n.includes('quilt') || n.includes('bag') || n.includes('pad') || n.includes('tent')) cat = 'sleep';
          else if (n.includes('water') || n.includes('food') || n.includes('kcal')) cat = 'nutrition';
          else if (n.includes('aid') || n.includes('sos') || n.includes('bivy')) cat = 'safety';
        }
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(item);
      });

      const loadoutHtml = categories.map(cat => {
        const items = grouped[cat.id] || [];
        if (items.length === 0) return "";
        return `
          <div style="margin-bottom: 12px;">
            <div style="color: ${cat.color}; font-weight: bold; font-size: 8px; border-bottom: 1px solid ${cat.color}44; margin-bottom: 5px; padding-bottom: 2px;">${cat.label}</div>
            <div class="gear-grid">
              ${items.map(item => `
                <div class="gear-row">
                  <div class="gear-cell gear-icon">${item.isWorn ? '👕' : (item.isConsumable ? '🍶' : '🎒')}</div>
                  <div class="gear-cell">${item.name} ${item.isWorn ? '<span style="color:#aaa; font-size:7px;">(Worn)</span>' : ''}</div>
                  <div class="gear-cell gear-weight">${item.weight.toFixed(3)}kg</div>
                </div>
              `).join('')}
            </div>
          </div>`;
      }).join('');

      const photoUrl = r.photoUrl || "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80";

      let html = `
        <html>
        <head>
          <style>
            body { font-family: 'Helvetica', Arial, sans-serif; color: #333; padding: 30px; line-height: 1.4; font-size: 10px; }
            
            /* Mission Card Replication */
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
            .chip-label { display: block; font-size: 7px; opacity: 0.7; text-transform: uppercase; font-weight: 800; }
            .chip-val { font-size: 13px; font-weight: 900; }
            .watermark { position: absolute; right: -20px; top: -10px; font-size: 160px; opacity: 0.15; transform: rotate(-15deg); }

            .section { margin-top: 15px; }
            .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 4px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px; }
            .grid { display: table; width: 100%; border-collapse: collapse; }
            .grid-row { display: table-row; }
            .grid-cell { display: table-cell; padding: 5px; border-bottom: 1px solid #f0f0f0; width: 50%; vertical-align: top; }
            .label { display: table-cell; font-weight: bold; color: #777; width: 130px; font-size: 8px; text-transform: uppercase; }
            .val { display: table-cell; }
            .score-card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px; border-left: 6px solid ${r.briefing?.score?.color || '#3498db'}; background: #fafafa; }
            .gear-grid { display: table; width: 100%; }
            .gear-row { display: table-row; }
            .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
            .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
            .gear-icon { width: 20px; text-align: center; }
            .footer { margin-top: 30px; font-size: 8px; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 8px; }
            .advice-card { padding: 8px; border-left: 4px solid #f1c40f; background: #fffdf0; margin-bottom: 8px; border-radius: 4px; border: 1px solid #eee; }
            
            /* Component Card Dressing */
            details { display: block; border: 1px solid #eee; border-radius: 8px; padding: 12px; margin-bottom: 12px; background: #fcfcfc; }
            summary { font-weight: bold; color: #3498db; margin-bottom: 10px; list-style: none; font-size: 10px; border-bottom: 1px solid #f0f0f0; padding-bottom: 5px; display: block; }
            .sit-rep-details { display: block !important; }
            .diary-prompt { font-size: 10px; color: #777; font-style: italic; margin-bottom: 10px; }
            .diary-page { page-break-before: always; padding: 20px; }
            .diary-header { font-size: 16px; font-weight: bold; border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 15px; color: #2c3e50; text-transform: uppercase; }
            .diary-section { margin-bottom: 25px; border-left: 2px solid #eee; padding-left: 15px; }
            .diary-section-title { font-weight: 900; font-size: 9px; color: #777; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 5px; }
          </style>
        </head>
        <body>
          <div class="mission-card">
            <div class="watermark">${r.briefing?.activityIcon || '🥾'}</div>
            <div class="card-title">MISSION INTELLIGENCE REPORT</div>
            <div class="card-meta">📍 ${loc} &bull; ${act} &bull; ${r.duration.toUpperCase()} &bull; ${date}</div>
            
            <div class="chip-container">
              <div class="chip">
                <span class="chip-label">Safety Score</span>
                <span class="chip-val" style="color: ${r.briefing?.score?.color || '#2ecc71'}">${r.briefing?.score?.value}/100</span>
              </div>
              <div class="chip">
                <span class="chip-label">Pack Weight</span>
                <span class="chip-val">${r.weight}kg</span>
              </div>
              <div class="chip">
                <span class="chip-label">UL Target</span>
                <span class="chip-val">${r.ulTarget}kg</span>
              </div>
            </div>
            <div style="margin-top: 15px; font-size: 8px; opacity: 0.6;">
              ${mapsLink ? `📍 Mission Datalink: ${mapsLink}` : ''}
            </div>
          </div>

          <div class="section">
            <div class="section-title">Atmospheric Context & Pulse</div>
            ${dress(r.pulseContentHtml, '#3498db', '#ebf5fb')}
            ${dress(r.envTrendsContentHtml, '#3498db', '#f8f9f9')}
          </div>

          <div class="section">
            <div class="section-title">Hazard Trajectory & Outlook</div>
            ${dress(r.timelineContentHtml, '#f1c40f', '#fef9e7')}
            ${dress(r.forecastContentHtml, '#3498db', '#fcfcfc')}
          </div>

          <div class="section">
            <div class="section-title">Environmental Strategy (Pitch Assistant)</div>
            ${dress(r.envTacticsContentHtml, '#1abc9c', '#e8f8f5')}
          </div>

          <div class="section">
            <div class="section-title">Celestial Outlook & Sky Awareness</div>
            ${dress(r.celestialOutlookContentHtml, '#9b59b6', '#f5eef8')}
          </div>

          <div class="section">
            <div class="section-title">Visibility & Light Cycles</div>
            ${dress(r.visibilityContentHtml, '#a29bfe', '#f4f3ff')}
          </div>

          <div class="section">
            <div class="section-title">Technical Mission Log (Trip Intel)</div>
            ${dress(r.techSummaryHtml, '#34495e', '#f4f6f7')}
          </div>

          <div class="section">
            <div class="section-title">Tactical Gear Logic</div>
            ${dress(r.gearLogicContentHtml, '#e67e22', '#fdf2e9')}
          </div>

          ${(r.advice && r.advice.length > 0) || r.gearLogistics?.advice ? `
          <div class="section">
            <div class="section-title">Mission Tactics & Rocket Tips</div>
            ${r.gearLogistics?.advice ? `<div class="advice-card" style="border-left-color: #3498db; margin-bottom: 10px;"><b style="font-size: 8px; text-transform: uppercase; color: #777; display: block; margin-bottom: 3px;">Tactical Strategy</b><div style="font-size: 9px;">${r.gearLogistics.advice}</div></div>` : ''}
            ${(r.advice || []).map(a => `<div class="advice-card"><b style="font-size: 8px; text-transform: uppercase; color: #777; display: block; margin-bottom: 3px;">${a.title}</b><div style="font-size: 9px;">${a.text}</div></div>`).join('')}
          </div>` : ''}

          <div class="section">
            <div class="section-title">Trip Logistics</div>
            ${dress(r.nutritionSummaryHtml)}
          </div>

          <div class="section">
            <div class="section-title">Verified Equipment Loadout</div>
            ${loadoutHtml}
          </div>

          ${(() => {
            const tripDays = r.weather?.days || [];
            const diaryDays = (r.duration === 'overnight') ? tripDays.slice(parseInt(r.startDate) || 0, parseInt(r.startDate) || 0 + 2) : [tripDays[parseInt(r.startDate) || 0]];
            const prompts = [
              { t: "PHASE 01: MORNING / START", p: "¿How was your start and immediate strategy?" },
              { t: "PHASE 02: MID-DAY / AFTERNOON", p: "¿How are the conditions and your pace?" },
              { t: "PHASE 03: SUNSET / CAMP", p: "¿What is your plan for the night?" },
              { t: "PHASE 04: NIGHT OPS / FINISH", p: "Reflection on the mission success." }
            ];
            return diaryDays.map((day, idx) => `
              <div class="diary-page">
                <div class="diary-header">📓 MISSION LOG: DAY ${idx + 1} &bull; ${new Date(day.dt * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long' })}</div>
                <div style="padding: 0 20px;">
                  ${prompts.map(step => `
                    <div class="diary-section">
                      <div class="diary-section-title">${step.t}</div>
                      <div class="diary-prompt">${step.p}</div>
                    </div>
                  `).join('')}
                </div>
              </div>`).join('');
          })()}

          <div class="footer">
            Mission Intelligence System &bull; ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v1.4'} &bull; Verified on ${date}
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
      const loc = r.weather?.location || r.cityInput || "The Wild";
      const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const j = r.journal || {};
      const act = r.activity || "Mission";
      const mapsLink = r.weather?.coord ? `https://www.google.com/maps/search/?api=1&query=${r.weather.coord.lat},${r.weather.coord.lon}` : null;
      const narrative = this.generateAdventureNarrative(j, r);
      const hazardsSummary = r.briefing?.score?.explanation?.split('\n').filter(line => line.includes('-') && line.includes(':')).map(l => l.replace('• ', '').trim()).join(', ') || "No specific hazards noted.";
      const startIdx = parseInt(r.startDate) || 0;
      const dress = (h, color = '#3498db', bg = '#fcfcfc') => {
        if (!h) return '';
        let content = h;
        if (!content.includes('<details')) {
          content = `<div style="border-left: 5px solid ${color}; background-color: ${bg}; padding: 12px; border-radius: 8px; border: 1px solid #eee; margin-bottom: 12px;">${content}</div>`;
        }
        return content.replace(/<details/g, `<details open style="border-left: 5px solid ${color}; background-color: ${bg}; margin-bottom: 12px;"`)
                .replace(/SUMMARY_ICON/g, '📍')
                .replace(/<summary/g, `<summary style="color: ${color}; border-bottom-color: ${color}22;"`);
      };
      
      const fmtVal = (val) => val ? val.charAt(0).toUpperCase() + val.slice(1) : 'N/A';

      // Use the same grouped gear logic as the mission report for consistency
      const packedMap = PackingService.getPackedMap();
      const checklistItems = (r.totalList || []).filter(item => item.isWorn || packedMap[item.name]);
      
      // Calculate Weight Distribution for the segmented bar
      const baseW = checklistItems.filter(i => !i.isWorn && !i.isConsumable).reduce((s, i) => s + (i.weight || 0), 0);
      const consW = checklistItems.filter(i => !i.isWorn && i.isConsumable).reduce((s, i) => s + (i.weight || 0), 0);
      const wornW = checklistItems.filter(i => i.isWorn).reduce((s, i) => s + (i.weight || 0), 0);
      const totalW = baseW + consW + wornW;
      
      const carryPct = totalW > 0 ? (baseW / totalW * 100) : 0;
      const consPct = totalW > 0 ? (consW / totalW * 100) : 0;
      const wornPct = totalW > 0 ? (wornW / totalW * 100) : 0;

      const categories = [
        { id: 'clothing', label: '🧥 CLOTHING', color: '#e67e22' },
        { id: 'dog', label: '🐾 CANINE GEAR', color: '#9b59b6' },
        { id: 'sleep', label: '🛌 SLEEP SYSTEM', color: '#8b5cf6' },
        { id: 'nutrition', label: '🍎 NUTRITION & HYDRATION', color: '#2ecc71' },
        { id: 'safety', label: '🩹 SAFETY & MEDICAL', color: '#e74c3c' },
        { id: 'base', label: '⚙️ BASE GEAR', color: '#3498db' },
        { id: 'other', label: '📦 OTHER', color: '#95a5a6' }
      ];

      const grouped = {};
      checklistItems.forEach(item => {
        let cat = item.categoryType || 'other';
        const n = (item.name || "").toLowerCase();
        if (cat === 'other') {
          if (n.includes('dog') || n.includes('canine')) cat = 'dog';
          else if (n.includes('quilt') || n.includes('bag') || n.includes('pad') || n.includes('tent')) cat = 'sleep';
          else if (n.includes('water') || n.includes('food') || n.includes('kcal')) cat = 'nutrition';
          else if (n.includes('aid') || n.includes('sos') || n.includes('bivy')) cat = 'safety';
        }
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(item);
      });

      const loadoutHtml = categories.map(cat => {
        const items = grouped[cat.id] || [];
        if (items.length === 0) return "";
        return `
          <div style="margin-bottom: 12px;">
            <div style="color: ${cat.color}; font-weight: bold; font-size: 8px; border-bottom: 1px solid ${cat.color}44; margin-bottom: 5px; padding-bottom: 2px;">${cat.label}</div>
            <div class="gear-grid">
              ${items.map(item => `
                <div class="gear-row">
                  <div class="gear-cell gear-icon">${item.isWorn ? '👕' : (item.isConsumable ? '🍶' : '🎒')}</div>
                  <div class="gear-cell">${item.name} ${item.isWorn ? '<span style="color:#aaa; font-size:7px;">(Worn)</span>' : ''}</div>
                  <div class="gear-cell gear-weight">${item.weight.toFixed(3)}kg</div>
                </div>
              `).join('')}
            </div>
          </div>`;
      }).join('');

      const photoUrl = r.photoUrl || "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=80";

      const tripDays = r.weather?.days || [];
      const diaryDays = (r.duration === 'overnight') ? tripDays.slice(startIdx, startIdx + 2) : [tripDays[startIdx]];

      let html = `
        <html>
        <head>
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

            .section { margin-top: 25px; }
            .section-title { background: #f0f4f8; border-left: 4px solid #3498db; padding: 6px 10px; font-weight: bold; text-transform: uppercase; margin-bottom: 10px; font-size: 9px; letter-spacing: 0.5px; }
            .narrative-box { background: #fdfdfd; border: 1px solid #eee; padding: 15px; border-radius: 8px; font-style: italic; line-height: 1.6; font-size: 11px; color: #444; border-left: 4px solid var(--accent); }
            
            .journal-grid-full { display: table; width: 100%; margin-top: 10px; border-collapse: collapse; }
            .journal-item { margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px solid #f9f9f9; display: flex; justify-content: space-between; }
            .journal-label { font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase; }
            .journal-val { color: #333; font-weight: 600; }

            .gear-grid { display: table; width: 100%; }
            .gear-row { display: table-row; }
            .gear-cell { display: table-cell; padding: 3px 5px; border-bottom: 1px solid #eee; }
            .gear-weight { text-align: right; width: 60px; font-family: monospace; color: #777; }
            .grid { display: table; width: 100%; border-collapse: collapse; }
            .grid-row { display: table-row; }
            .grid-cell { display: table-cell; padding: 6px; border-bottom: 1px solid #f0f0f0; width: 50%; vertical-align: top; }
            .label { font-weight: bold; color: #777; width: 130px; font-size: 8px; text-transform: uppercase; display: inline-block; margin-right: 5px; }
            .val { color: #333; font-weight: 500; }
            .score-card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 15px; border-left: 6px solid ${r.briefing?.score?.color || '#3498db'}; background: #fafafa; }
            .advice-card { padding: 10px; border-left: 3px solid #f1c40f; background: #fffdf0; margin-bottom: 8px; border-radius: 4px; border: 1px solid #eee; border-left-width: 4px; }
            
            .pdf-segmented-bar { display: table; width: 100%; height: 12px; border-radius: 6px; overflow: hidden; background: #eee; border: 1px solid #ddd; }
            .pdf-segment { display: table-cell; height: 100%; }
            .carry-bg { background: #3498db; }
            .cons-bg { background: #e67e22; }
            .worn-bg { background: #95a5a6; }
            .legend-container { display: table; width: 100%; margin-top: 8px; }
            .legend-item { display: table-cell; font-size: 8px; color: #666; font-weight: bold; width: 33%; }
            .legend-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 4px; }

            /* Component Card Dressing */
            details { display: block; border: 1px solid #eee; border-radius: 8px; padding: 12px; margin-bottom: 12px; background: #fcfcfc; }
            summary { font-weight: bold; color: #3498db; margin-bottom: 10px; list-style: none; font-size: 10px; border-bottom: 1px solid #f0f0f0; padding-bottom: 5px; display: block; }

            .diary-page { page-break-before: always; padding: 20px; }
            .diary-header { font-size: 16px; font-weight: bold; border-bottom: 2px solid #333; padding-bottom: 8px; margin-bottom: 15px; color: #2c3e50; text-transform: uppercase; }
            .diary-content { height: 750px; border: 1px solid #eee; border-radius: 8px; background-image: linear-gradient(#e8e8e1 1px, transparent 1px); background-size: 100% 25px; padding-top: 25px; line-height: 25px; }
            .gear-icon { width: 20px; text-align: center; }
            .footer { margin-top: 40px; font-size: 8px; color: #aaa; text-align: center; border-top: 1px solid #eee; padding-top: 10px; }
          </style>
        </head>
        <body>
          <div class="mission-card">
            <div class="watermark">📓</div>
            <div class="card-title">${(j.title || "Adventure Log").toUpperCase()}</div>
            <div class="card-meta">${loc} &bull; ${act.toUpperCase()} &bull; ${date}</div>
            
            <div class="chip-container">
              <div class="chip">
                <span class="chip-label">Final Outcome</span>
                <span class="chip-val" style="color: #2ecc71;">${fmtVal(j.overallReflection)}</span>
              </div>
              <div class="chip">
                <span class="chip-label">Measured Weight</span>
                <span class="chip-val">${j.actualWeight || r.weight}kg</span>
              </div>
              <div class="chip">
                <span class="chip-label">Distance</span>
                <span class="chip-val">${j.dist || '--'}km</span>
              </div>
            </div>
          </div>

          <div class="score-card">
            <div style="font-size: 13px; font-weight: bold; color: ${r.briefing?.score?.color || '#333'};">Safety Score: ${r.briefing?.score?.value}/100</div>
            <div style="font-size: 10px; margin-top: 4px; white-space: pre-line; color: #555;">${r.briefing?.score?.explanation || ''}</div>
          </div>
          
          <div class="section">
            <div class="section-title">Mission Intelligence & Performance Narrative</div>
            <div class="narrative-box">${narrative || 'No journal narrative recorded.'}</div>
          </div>

          <div class="section">
            <div class="section-title">Environmental Intelligence</div>
            <div class="grid">
              <div class="grid-row">
                <div class="grid-cell"><span class="label">Atmosphere</span><span class="val">${r.weather?.current?.condition || 'N/A'} (${r.weather?.current?.temp}°C, feels ${r.weather?.current?.feel}°C)</span></div>
                <div class="grid-cell"><span class="label">Peak Window</span><span class="val">🚩 ${r.weather?.current?.wind || '0'} km/h | 🌧️ ${r.weather?.current?.rain || '0'}%</span></div>
              </div>
              <div class="grid-row">
                <div class="grid-cell"><span class="label">Celestial</span><span class="val">🌙 ${EnvironmentUtils.getMoonPhaseName(r.weather?.moonPhase || 0)} | ✨ ${r.primaryAstroEventSummary || 'Stable'}</span></div>
                <div class="grid-cell"><span class="label">Pitch Guide</span><span class="val">${r.snapshots?.pitch || 'Standard Site Selection'}</span></div>
              </div>
            </div>

            ${hourlyData.length > 0 ? `
              <div style="margin-top: 15px;">
                <div style="font-size: 8px; font-weight: bold; color: #777; text-transform: uppercase; margin-bottom: 8px;">Tactical Pitch & Environmental Trends</div>
                <div style="display: table; width: 100%;">
                  <div style="display: table-row;">
                    <div style="display: table-cell; width: 33%; padding: 2px;">${VisualizationService.generateTemperatureGraphSvg(hourlyData)}<div style="text-align:center; font-size:7px; color:#777;">Temperature</div></div>
                    <div style="display: table-cell; width: 33%; padding: 2px;">${VisualizationService.generateRainGraphSvg(hourlyData)}<div style="text-align:center; font-size:7px; color:#777;">Rain Probability</div></div>
                    <div style="display: table-cell; width: 33%; padding: 2px;">${VisualizationService.generateWindGraphSvg(hourlyData)}<div style="text-align:center; font-size:7px; color:#777;">Wind Speed</div></div>
                  </div>
                </div>
              </div>` : ''}
          </div>

          <div class="section">
            <div class="section-title">Celestial Outlook & Sky Map</div>
            ${astroEvents.length > 0 ? `
              <div class="gear-grid">
                ${astroEvents.slice(0, 1).map(ev => {
                  const skyUrl = r.weather?.coord ? `https://stellarium-web.org/skymap?lat=${r.weather.coord.lat}&lng=${r.weather.coord.lon}&date=${new Date(ev.date).toISOString()}` : null;
                  return `
                  <div class="gear-row">
                    <div class="gear-cell" style="width: 80px; font-size: 8px;">${new Date(ev.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</div>
                    <div class="gear-cell"><b>Primary Event: ${ev.name}</b> ${skyUrl ? `<a href="${skyUrl}" style="color: #3498db; text-decoration: none; font-size: 8px; margin-left: 5px;">[VIEW SKY MAP]</a>` : ''}</div>
                  </div>`;
                }).join('')}
              </div>` : ''}
            <div style="margin-top: 10px; background: #000; border-radius: 8px; padding: 10px; overflow: hidden;">
              <div style="font-size: 7px; color: #666; text-transform: uppercase; margin-bottom: 5px;">24H Sky Awareness Timeline</div>
              ${r.skyTimelineContentHtml || ''}
            </div>
          </div>

          <div class="section">
            <div class="section-title">5-Day Mission Forecast</div>
            <div class="gear-grid">
              ${(r.weather?.days || []).map(day => `
                <div class="gear-row">
                  <div class="gear-cell" style="width: 40px;"><b>${day.weekday}</b></div>
                  <div class="gear-cell" style="width: 60px; color: #777;">${day.dateLabel}</div>
                  <div class="gear-cell" style="width: 30px; text-align: center;">${SituationReportView.getWeatherEmoji(day.peak.condition)}</div>
                  <div class="gear-cell" style="width: 100px;"><b>${day.peak.temp}° / ${day.cold.temp}°C</b></div>
                  <div class="gear-cell" style="opacity: 0.8;">${day.peak.condition} (Wind: ${day.peak.wind}km/h | Pop: ${day.peak.rain}%)</div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="section">
            <div class="section-title">Tactical Gear Logic & Sustenance</div>
            <div class="grid">
              <div class="grid-row">
                <div class="grid-cell">
                  <div class="label">Operational Profile</div>
                  <div class="val" style="margin-top: 4px;"><b>${r.gearLogistics?.gearRange || 'Standard'} Setup</b> optimized for ${r.gearLogistics?.minTemp || '--'}° feel${r.gearLogistics?.sleepTxt || ''}.</div>
                </div>
                <div class="grid-cell">
                  <div class="label">Tactics</div>
                  <div class="val" style="margin-top: 4px;">${r.gearLogistics?.advice || 'No tactical adjustments required.'}</div>
                </div>
              </div>
              <div class="grid-row">
                <div class="grid-cell">
                  <div class="label">Metabolic Intake</div>
                  <div class="val" style="margin-top: 4px;">${r.nutritionMeta?.totalWater?.toFixed(1)}L Hydration &bull; ${r.nutritionMeta?.totalCals?.toLocaleString()} kcal Requirement</div>
                </div>
                <div class="grid-cell">
                  <div class="label">Sustainment Rates</div>
                  <div class="val" style="margin-top: 4px;">${r.nutritionMeta?.hWaterRate?.toFixed(2)}L/hr | ${r.nutritionMeta?.hCalsRate} kcal/hr (Active)</div>
                </div>
              </div>
            </div>
          </div>

          <div class="section">
            <div class="section-title">Verified Mass Distribution</div>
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

          ${(r.advice && r.advice.length > 0) || r.gearLogistics?.advice ? `
          <div class="section">
            <div class="section-title">Mission Tactics & Rocket Tips</div>
            ${r.gearLogistics?.advice ? `<div class="advice-card" style="border-left-color: #3498db; margin-bottom: 10px;"><b style="font-size: 8px; text-transform: uppercase; color: #777; display: block; margin-bottom: 3px;">Tactical Strategy</b><div style="font-size: 9px;">${r.gearLogistics.advice}</div></div>` : ''}
            ${(r.advice || []).map(a => `<div class="advice-card"><b style="font-size: 8px; text-transform: uppercase; color: #777; display: block; margin-bottom: 3px;">${a.title}</b><div style="font-size: 9px;">${a.text}</div></div>`).join('')}
          </div>` : ''}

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
          </div>

          ${j.notes || j.challenges ? `
          <div class="section">
            <div class="section-title">Highlights & Challenges</div>
            <div class="grid">
              <div class="grid-row">
                <div class="grid-cell"><div class="label">Highs</div><div class="val">${j.notes || 'None recorded.'}</div></div>
                <div class="grid-cell"><div class="label">Lows</div><div class="val">${j.challenges || 'None recorded.'}</div></div>
              </div>
            </div>
          </div>` : ''}

          <div class="section">
            <div class="section-title">Final Verified Equipment Loadout</div>
            ${loadoutHtml}
          </div>

          ${diaryDays.map((day, idx) => {
            const dStr = new Date(day.dt * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
            const dayMeta = day.peak ? `METEO: ${day.peak.temp}C / ${day.cold.temp}C • ${day.condition}` : "METEO: STABLE";
            const prompts = [
              { t: "PHASE 01: MORNING / START", p: "¿How was your start and immediate strategy?" },
              { t: "PHASE 02: MID-DAY / AFTERNOON", p: "¿How are the conditions and your pace?" },
              { t: "PHASE 03: SUNSET / CAMP", p: "¿What is your plan for the night?" },
              { t: "PHASE 04: NIGHT OPS / FINISH", p: "Reflection on the mission success." }
            ];
            return `
              <div class="diary-page">
                <div class="diary-header">📓 MISSION LOG: DAY ${idx + 1} &bull; ${dStr}</div>
                <div style="padding: 0 20px;">
                  ${prompts.map(step => `
                    <div class="diary-section">
                      <div class="diary-section-title">${step.t}</div>
                      <div class="diary-prompt">${step.p}</div>
                    </div>
                  `).join('')}
                </div>
                <div style="font-size: 8px; color: #aaa; margin-top: 10px; text-align: right; font-family: monospace;">
                  ${dayMeta}
                </div>
              </div>
            `;
          }).join('')}

          <div class="footer">
            Adventure Journal &bull; Trip Planner ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : ''} &bull; Historically archived on ${date}
          </div>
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

    const navMap = {
      'smooth': 'navigation was intuitive and fluid 📍',
      'challenging': 'finding the route required constant vigilance 🗺️',
      'lost': 'the path was elusive, leading to some critical nav errors 😵'
    };
    if (j.navigationRating) tech.push(navMap[j.navigationRating]);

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
    
    if (j.actualWeight) {
      const plannedW = parseFloat(rData.weight) || 0;
      const weightContext = j.packPerformanceRating ? `felt ${weightMap[j.packPerformanceRating]}` : "was recorded";
      parts.push(`The verified pack weight ${weightContext} at ${j.actualWeight}kg (Planned: ${plannedW.toFixed(2)}kg) ⚖️.`);
    }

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

    // 6b. Highlights & Lows
    if (j.notes) parts.push(`The highlights of the mission were: "${j.notes}" ✨.`);
    if (j.challenges) parts.push(`I faced some hurdles, specifically: "${j.challenges}" 🧗.`);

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


};