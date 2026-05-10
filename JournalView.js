/**
 * JournalView: Renders the After Action Report (AAR) interface for Step 4.
 * Implements a phased, card-based UI with emoji rating toggles and live narrative preview.
 */
const JournalView = {
  render(journalData, missionData, narrative) {
    const j = journalData || {};
    const r = missionData || {};
    
    return `
      <div class="journal-entry-container">
        <!-- Hero Section -->
        <div class="journal-hero" style="background-image: linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.8)), url('${j.photoUrl || r.photoUrl || 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80'}');">
          <div class="journal-hero-inner">
            <div class="hero-status-tag">MISSION COMPLETED</div>
            <input type="text" id="journal-title-input" class="journal-title-input" 
                   placeholder="Title your adventure..." value="${j.title || ''}" 
                   oninput="updateJournalField('title', this.value)">
            <div class="journal-hero-meta">
              <span>📍 ${r.weather?.location || 'Manual Location'}</span>
              <span class="meta-sep">&bull;</span>
              <span>🗓️ ${new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span>
            </div>
          </div>
        </div>

        <div class="journal-layout-grid">
          <!-- Main Input Column -->
          <div class="journal-form-column">
            ${this.renderLogisticsCard(j, r)}
            ${this.renderEnvironmentCard(j)}
            ${this.renderTechnicalCard(j)}
            ${this.renderNotesCard(j)}
          </div>

          <!-- Sidebar Preview Column -->
          <div class="journal-sidebar-column">
            <div class="narrative-sticky-card">
              <div class="narrative-card-header">
                📖 LIVE MISSION NARRATIVE
                <div class="live-indicator">● LIVE</div>
              </div>
              <div id="narrative-preview-content" class="narrative-preview-body">
                ${narrative || '<span style="opacity: 0.4;">Start documenting to generate your story...</span>'}
              </div>
              <div class="narrative-card-footer">
                <button class="btn-copy-snippet" onclick="copySocialSnippet()" title="Copy short emoji version for social media">
                  <span>🚀 Copy Social Snippet</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      ${this._getStyles()}
    `;
  },

  renderLogisticsCard(j, r) {
    const plannedWeight = parseFloat(r.weight) || 0;
    const actualWeight = parseFloat(j.actualWeight) || plannedWeight;
    const diff = (actualWeight - plannedWeight).toFixed(2);
    const deltaClass = diff > 0 ? 'delta-plus' : (diff < 0 ? 'delta-minus' : 'delta-zero');
    const deltaLabel = diff != 0 ? `<span class="weight-delta ${deltaClass}">${diff > 0 ? '+' : ''}${diff}kg</span>` : '';

    return `
      <div class="journal-card" style="border-left: 5px solid #3498db;">
        <div class="card-phase-header">PHASE 01: LOGISTICS & OUTCOME</div>
        
        <div class="journal-input-row">
          <div class="journal-input-item">
            <label>Actual Measured Weight (kg)</label>
            <div class="field-meta">Planned: ${plannedWeight.toFixed(2)}kg ${deltaLabel}</div>
            <input type="number" step="0.01" value="${actualWeight}" onchange="updateJournalField('actualWeight', this.value)">
          </div>
          <div class="journal-input-item">
            <label>Logged Distance (km)</label>
            <div class="field-meta">Total movement track</div>
            <input type="number" step="0.1" value="${j.dist || ''}" placeholder="0.0" onchange="updateJournalField('dist', this.value)">
          </div>
        </div>

        <div class="journal-rating-section">
          <label>Overall Experience Vibe</label>
          <div class="emoji-toggle-group">
            <button class="emoji-btn ${j.trip === 'meh' ? 'active' : ''}" onclick="updateJournalField('trip', 'meh')">😞 <span>Meh</span></button>
            <button class="emoji-btn ${j.trip === 'good' ? 'active' : ''}" onclick="updateJournalField('trip', 'good')">🙂 <span>Good</span></button>
            <button class="emoji-btn ${j.trip === 'epic' ? 'active' : ''}" onclick="updateJournalField('trip', 'epic')">🤩 <span>Epic</span></button>
          </div>
        </div>
      </div>
    `;
  },

  renderEnvironmentCard(j) {
    return `
      <div class="journal-card" style="border-left: 5px solid #1abc9c;">
        <div class="card-phase-header">PHASE 02: ENVIRONMENTAL REVIEW</div>

        <div class="journal-rating-section">
          <label>Thermal Comfort Reflection</label>
          <div class="emoji-toggle-group">
            <button class="emoji-btn ${j.comfort === 'cold' ? 'active' : ''}" onclick="updateJournalField('comfort', 'cold')">🥶 <span>Cold</span></button>
            <button class="emoji-btn ${j.comfort === 'perfect' ? 'active' : ''}" onclick="updateJournalField('comfort', 'perfect')">🌡️ <span>Perfect</span></button>
            <button class="emoji-btn ${j.comfort === 'hot' ? 'active' : ''}" onclick="updateJournalField('comfort', 'hot')">🥵 <span>Hot</span></button>
          </div>
        </div>

        <div class="journal-rating-section">
          <label>Forecast Accuracy</label>
          <div class="emoji-toggle-group">
            <button class="emoji-btn ${j.fcst === 'wrong' ? 'active' : ''}" onclick="updateJournalField('fcst', 'wrong')">❌ <span>Wrong</span></button>
            <button class="emoji-btn ${j.fcst === 'close' ? 'active' : ''}" onclick="updateJournalField('fcst', 'close')">🌤️ <span>Close</span></button>
            <button class="emoji-btn ${j.fcst === 'spoton' ? 'active' : ''}" onclick="updateJournalField('fcst', 'spoton')">✅ <span>Spot on</span></button>
          </div>
        </div>
      </div>
    `;
  },

  renderTechnicalCard(j) {
    return `
      <div class="journal-card" style="border-left: 5px solid #e67e22;">
        <div class="card-phase-header">PHASE 03: TECHNICAL PERFORMANCE</div>

        <div class="journal-rating-section">
          <label>Gear Reliability & Performance</label>
          <div class="emoji-toggle-group">
            <button class="emoji-btn ${j.gearRating === 'fail' ? 'active' : ''}" onclick="updateJournalField('gearRating', 'fail')">❌ <span>Fail</span></button>
            <button class="emoji-btn ${j.gearRating === 'good' ? 'active' : ''}" onclick="updateJournalField('gearRating', 'good')">🛠️ <span>Good</span></button>
            <button class="emoji-btn ${j.gearRating === 'perfect' ? 'active' : ''}" onclick="updateJournalField('gearRating', 'perfect')">💎 <span>Perfect</span></button>
          </div>
        </div>

        <div class="journal-rating-section">
          <label>Terrain Difficulty</label>
          <div class="emoji-toggle-group">
            <button class="emoji-btn ${j.terrainRating === 'easy' ? 'active' : ''}" onclick="updateJournalField('terrainRating', 'easy')">🛣️ <span>Easy</span></button>
            <button class="emoji-btn ${j.terrainRating === 'moderate' ? 'active' : ''}" onclick="updateJournalField('terrainRating', 'moderate')">🥾 <span>Moderate</span></button>
            <button class="emoji-btn ${j.terrainRating === 'brutal' ? 'active' : ''}" onclick="updateJournalField('terrainRating', 'brutal')">🧗 <span>Brutal</span></button>
          </div>
        </div>

        <div class="journal-rating-section">
          <label>Navigation Experience</label>
          <div class="emoji-toggle-group">
            <button class="emoji-btn ${j.navigationRating === 'smooth' ? 'active' : ''}" onclick="updateJournalField('navigationRating', 'smooth')">📍 <span>Smooth</span></button>
            <button class="emoji-btn ${j.navigationRating === 'challenging' ? 'active' : ''}" onclick="updateJournalField('navigationRating', 'challenging')">🗺️ <span>Challenging</span></button>
            <button class="emoji-btn ${j.navigationRating === 'lost' ? 'active' : ''}" onclick="updateJournalField('navigationRating', 'lost')">😵 <span>Lost</span></button>
          </div>
        </div>
      </div>
    `;
  },

  renderNotesCard(j) {
    return `
      <div class="journal-card" style="border-left: 5px solid #9b59b6;">
        <div class="card-phase-header">PHASE 04: FIELD NOTES</div>

        <div class="journal-textarea-group">
          <label>Adventure Highs (Highlights)</label>
          <textarea class="journal-textarea" placeholder="Unforgettable moments, wins, or discoveries..." 
                    oninput="updateJournalField('notes', this.value)">${j.notes || ''}</textarea>
        </div>

        <div class="journal-textarea-group" style="margin-top: 15px;">
          <label>Adventure Lows (Challenges)</label>
          <textarea class="journal-textarea" placeholder="Struggles, gear failures, or tactical mistakes..." 
                    oninput="updateJournalField('challenges', this.value)">${j.challenges || ''}</textarea>
        </div>
      </div>
    `;
  },

  _getStyles() {
    return `
      <style>
        /* Implementation note: These styles ensure consistent appearance on both desktop and mobile */
        .journal-entry-container { padding: 20px; background: #0a0a0a; min-height: 100%; color: #eee; font-family: 'Inter', sans-serif; }
        .journal-hero { height: 200px; border-radius: 12px; margin-bottom: 25px; background-size: cover; background-position: center; display: flex; align-items: flex-end; padding: 30px; position: relative; overflow: hidden; border: 1px solid rgba(255,255,255,0.08); }
        .journal-hero-inner { position: relative; z-index: 2; width: 100%; }
        .hero-status-tag { font-size: 10px; font-weight: 900; letter-spacing: 2px; color: var(--accent); margin-bottom: 8px; }
        .journal-title-input { background: transparent; border: none; font-size: 28px; font-weight: 800; color: #fff; width: 100%; outline: none; padding: 0; text-shadow: 0 2px 10px rgba(0,0,0,0.5); }
        .journal-hero-meta { margin-top: 10px; font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.7); display: flex; gap: 10px; }
        .journal-layout-grid { display: grid; grid-template-columns: 1fr 320px; gap: 25px; }
        .journal-card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.05); border-radius: 10px; padding: 20px; margin-bottom: 20px; transition: transform 0.2s, background 0.2s; }
        .card-phase-header { font-size: 11px; font-weight: 900; letter-spacing: 1px; color: #777; margin-bottom: 20px; }
        .emoji-toggle-group { display: flex; gap: 10px; }
        .emoji-btn { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 12px 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; cursor: pointer; transition: all 0.2s; color: #777; font-weight: 700; font-size: 10px; }
        .emoji-btn.active { background: rgba(52, 152, 219, 0.15); border-color: #3498db; color: #fff; box-shadow: 0 4px 15px rgba(52, 152, 219, 0.2); }
        .journal-rating-section { margin-bottom: 15px; }
        .journal-textarea { width: 100%; min-height: 100px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 12px; color: #fff; font-size: 13px; line-height: 1.6; outline: none; resize: vertical; }
        .narrative-sticky-card { position: sticky; top: 20px; background: #151515; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; overflow: hidden; }
        .narrative-preview-body { padding: 25px; font-size: 14px; line-height: 1.8; color: #ccc; font-style: italic; max-height: 450px; overflow-y: auto; }
        .weight-delta { padding: 2px 6px; border-radius: 4px; font-weight: 800; font-size: 10px; margin-left: 5px; }
        .delta-plus { color: #ff7675; background: rgba(255, 118, 117, 0.1); }
        .delta-minus { color: #2ecc71; background: rgba(46, 204, 113, 0.1); }
      </style>
    `;
  }
};