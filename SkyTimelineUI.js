/**
 * SKY TIMELINE PLUGIN
 * Decoupled UI logic for the 24H visual sky outlook.
 */
const SkyTimelineUI = {
  render(hourly, sunsetRaw, sunriseRaw, moonPhase, lat, emojiProvider) {
    if (!hourly || hourly.length === 0) return "";

    const now = Math.floor(Date.now() / 1000);
    const date = new Date(hourly[0].dt * 1000);
    
    // Calculate Day of Year for Seasonal Solar Declination
    const startOfYear = new Date(date.getFullYear(), 0, 0);
    const diff = date - startOfYear;
    const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));
    
    // Approx solar declination in radians
    const declination = 23.44 * Math.cos((360 / 365.25) * (dayOfYear + 10) * Math.PI / 180) * Math.PI / 180;
    const latRad = lat * Math.PI / 180;

    // Golden hour duration scales based on the sun's angle of approach.
    // Near the poles or during solstices, the sun's path is shallower, lengthening twilight.
    const solarFactor = Math.cos(latRad) * Math.cos(declination);
    const goldenWindow = Math.min(10800, 3600 / Math.max(0.1, solarFactor));

    const daySeconds = 86400;
    const declDeg = (declination * 180 / Math.PI).toFixed(1);
    const twilightMins = Math.round(goldenWindow / 60);
    const solarInsight = `<hr style="border:0; border-top:1px solid rgba(255,255,255,0.1); margin:8px 0 4px 0;">` +
                         `<div style="font-size: 9px; line-height: 1.3; opacity: 0.8; font-weight: normal;">` +
                         `<b>Astro Insight:</b><br>` +
                         `Solar declination of ${declDeg}° and latitude scale twilight path to <b>${twilightMins}m</b>.` +
                         `</div>`;

    // Calculate Latitude-aware Gradients
    const latVibrancy = Math.min(1, Math.abs(lat) / 60);
    const sunsetGradient = `linear-gradient(to bottom, #ff4500, rgb(${Math.round(128 + latVibrancy * 127)}, 0, ${Math.round(255 - latVibrancy * 100)}))`;
    const sunriseGradient = `linear-gradient(to bottom, #ffd700, rgb(255, ${Math.round(105 + latVibrancy * 50)}, ${Math.round(180 + latVibrancy * 75)}))`;

    const startDt = hourly[0].dt;
    const hours24 = [];
    for (let i = 0; i < 24; i++) {
      const targetDt = startDt + (i * 3600);
      const closest = hourly.reduce((prev, curr) => 
        Math.abs(curr.dt - targetDt) < Math.abs(prev.dt - targetDt) ? curr : prev
      );
      
      // Sliding Solar Window: Adjust sunrise/sunset for the specific hour being rendered
      let effSunrise = sunriseRaw;
      let effSunset = sunsetRaw;
      while (targetDt > effSunset + 43200) { effSunrise += daySeconds; effSunset += daySeconds; }
      while (targetDt < effSunrise - 43200) { effSunrise -= daySeconds; effSunset -= daySeconds; }

      const isNight = targetDt < effSunrise || targetDt > (effSunset + 3600);
      const isGolden = !isNight && (Math.abs(targetDt - effSunrise) < goldenWindow || Math.abs(targetDt - effSunset) < goldenWindow);
      const isSunrise = isGolden && Math.abs(targetDt - effSunrise) < Math.abs(targetDt - effSunset);
      const isSunset = isGolden && !isSunrise;
      
      hours24.push({ 
        dt: targetDt, slot: closest.slot, time: this._formatTime(targetDt), 
        isNight, isGolden, isSunrise, isSunset, effSunrise, effSunset 
      });
    }

    const skyStyles = this._getStyles();

    let nodesHtml = "";
    hours24.forEach(h => {
      const dt = h.dt;
      const isNow = Math.abs(dt - now) < 1800;
      const slot = h.slot;
      const { isNight, isGolden, isSunrise, isSunset, effSunrise, effSunset } = h;

      const cond = (slot.condition || "").toLowerCase();
      const isRainy = cond.includes("rain") || (slot.rain || 0) > 10;
      const isStormy = cond.includes("thunderstorm") || cond.includes("storm");
      const isFoggy = cond.includes("fog") || cond.includes("mist") || cond.includes("haze");
      const isCloudy = (slot.clouds || 0) > 30;
      const isHumid = (slot.humidity || 0) >= 85;
      
      let starOpacity = 0;
      if (isNight) {
        const cloudFactor = 1 - (slot.clouds / 100);
        const lunarBrightness = 1 - (2 * Math.abs(0.5 - moonPhase));
        starOpacity = (0.4 * cloudFactor * (1 - (lunarBrightness * 0.5))).toFixed(2);
      }

      let stateClass = isNight ? 'night' : (isGolden ? 'golden' : 'day');
      if (isSunrise) stateClass += ' sunrise';
      if (isSunset) stateClass += ' sunset';
      if (isStormy) stateClass += ' stormy';
      if (isRainy) stateClass += ' rainy';
      if (isNow) stateClass += ' is-now';
      else if (isFoggy) stateClass += ' foggy';
      else if (isCloudy) stateClass += ' cloudy';
      if (isHumid) stateClass += ' humid';
      
      let icon = emojiProvider(slot.condition, isNight);
      if (isNight && (1 - (slot.clouds / 100)) > 0.5) icon = this._getMoonEmoji(moonPhase);
      if (isGolden && (1 - (slot.clouds / 100)) > 0.5) icon = "🌅";
      if (isStormy) icon = "⛈️"; // Add thunder icon if stormy

      let yOffset = 0;
      if (!isNight) {
        const progress = (dt - effSunrise) / (effSunset - effSunrise);
        if (progress >= 0 && progress <= 1) yOffset = Math.sin(progress * Math.PI) * 15;
      } else {
        const nightDur = (effSunrise + 86400) - effSunset;
        const progress = dt >= effSunset ? (dt - effSunset) / nightDur : (dt - (effSunset - 86400)) / nightDur;
        if (progress >= 0 && progress <= 1) yOffset = Math.sin(progress * Math.PI) * 10;
      }

      nodesHtml += `
        <div class="sky-node ${stateClass} has-tooltip" style="--star-opacity: ${starOpacity};" onclick="toggleCustomTooltip(event, this)">
          ${isNow ? '<div class="current-marker">NOW</div>' : ''}
          ${isNight ? '<div class="stars-layer"></div>' : ''}
          ${isNight ? '<div class="shooting-star"></div>' : ''}
          ${isHumid ? '<div class="humidity-drop">💧</div>' : ''}
          ${isRainy ? '<div class="rain-layer"></div>' : ''}
          ${isStormy ? '<div class="lightning-layer"></div>' : ''}
          <div class="icon" style="--y-offset: -${yOffset.toFixed(1)}px;">${icon}</div>
          <div class="time">${h.time}</div>
          <div class="custom-tooltip" style="width: 160px; z-index:20;">
            <b style="color: #3498db;">${h.time} Outlook</b><br>
            ✨ <b>${slot.condition}</b><br>
            🌡️ Feel: ${slot.feel}<br>
            🚩 Wind: ${slot.wind} km/h<br>
            ☁️ Clouds: ${slot.clouds}%<br>
            🌧️ Rain: ${slot.rain}%<br>
            ${solarInsight}
          </div>
        </div>`;
    });

    return skyStyles + 
      `<div class="sky-timeline-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <span style="font-weight: 800; color: #fff; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;">🌌 24H SKY TIMELINE</span>
          <small style="opacity:0.4; font-size: 10px;">DRAG OR SCROLL HORIZONTALLY →</small>
        </div>
        <div class="sky-track">
          ${nodesHtml}
        </div>
      </div>` + this._getDragScript();
  },

  _formatTime(dt) {
    return new Date(dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  },

  _getMoonEmoji(p) {
    if (p < 0.05 || p > 0.95) return "🌑";
    if (p < 0.25) return "🌒";
    if (p < 0.45) return "🌓";
    if (p < 0.55) return "🌔";
    if (p < 0.75) return "🌖";
    if (p < 0.95) return "🌘";
    return "🌑";
  },

  _getStyles() {
    return `
      <style>
        .sky-timeline-card { background: #000; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 15px; margin-bottom: 15px; overflow: hidden; }
        .sky-track { 
          display: flex; overflow-x: auto; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);
          scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; scroll-behavior: smooth;
          scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.2) transparent; padding-bottom: 4px; cursor: grab; user-select: none;
          overscroll-behavior-x: contain; touch-action: pan-y;
        }
        .sky-track.dragging { cursor: grabbing; scroll-snap-type: none !important; scroll-behavior: auto !important; }
        .sky-track::-webkit-scrollbar { height: 4px; }
        .sky-track::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 10px; }
        .sky-node.is-now { border: 2px solid #3498db !important; background: rgba(52, 152, 219, 0.15) !important; z-index: 5; }
        .current-marker { position: absolute; top: 0; left: 50%; transform: translateX(-50%); background: #3498db; color: #fff; font-size: 8px; font-weight: 900; padding: 2px 4px; border-radius: 0 0 4px 4px; z-index: 10; pointer-events: none; }
        .sky-node { 
          flex: 0 0 65px; height: 110px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; 
          padding: 10px 0; position: relative; border-right: 1px solid rgba(255,255,255,0.08); 
          transition: transform 0.2s ease; cursor: default; scroll-snap-align: start; overflow: hidden; background: rgba(255,255,255,0.03); 
        }
        /* Contrast Scrim to ensure text accessibility on bright day/golden backgrounds */ 
        .sky-node::after {
          content: ''; position: absolute; bottom: 0; left: 0; right: 0; height: 50%;
          background: linear-gradient(to top, rgba(0,0,0,0.4) 0%, transparent 100%);
          pointer-events: none; z-index: 3;
        }
        /* .sky-node:hover { transform: scale(1.03); z-index: 10; box-shadow: 0 0 15px rgba(0,0,0,0.5); } */
        .sky-node .time { font-size: 10px; font-weight: 900; color: #fff; z-index: 5; text-shadow: 0 1px 4px rgba(0,0,0,0.8); margin-top: 5px; }
        .sky-node .icon { font-size: 20px; z-index: 4; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.6)); transform: translateY(var(--y-offset, 0)); transition: transform 0.6s cubic-bezier(0.4, 0, 0.2, 1); margin-bottom: 20px; }
        .sky-node .custom-tooltip {
          position: absolute; bottom: 105%; left: 50%; transform: translateX(-50%);
          background: rgba(10, 10, 10, 0.95); color: #fff; padding: 10px; border-radius: 8px; font-size: 11px;
          border: 1px solid rgba(255,255,255,0.2); visibility: hidden; opacity: 0; transition: opacity 0.2s, visibility 0.2s;
          pointer-events: none; box-shadow: 0 4px 20px rgba(0,0,0,0.6); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
        }
        .sky-node:hover .custom-tooltip { visibility: visible; opacity: 1; transform: translateX(-50%) translateY(0); }
        .sky-node.day { background: linear-gradient(to bottom, #4faafb, #9adcfb); }
        .sky-node.night { background: linear-gradient(to bottom, #0b1021, #1b2735); }
        .sky-node.golden.sunrise { background: var(--sunrise-bg); }
        .sky-node.golden.sunset { background: var(--sunset-bg); }
        .sky-node.humid { filter: saturate(2) contrast(1.1); }
        .sky-node.cloudy::before { content: ''; position: absolute; inset: 0; background: rgba(255, 255, 255, 0.1); mix-blend-mode: soft-light; pointer-events: none; z-index: 1; }
        .sky-node.foggy::before { content: ''; position: absolute; inset: 0; background: rgba(255, 255, 255, 0.15); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); mix-blend-mode: overlay; pointer-events: none; z-index: 1; }
        .sky-node.night.foggy::before { background: rgba(100, 149, 237, 0.1); }
        .sky-node.rainy::after { content: ''; position: absolute; inset: 0; background: rgba(0, 0, 0, 0.3); box-shadow: inset 0 0 30px rgba(0,0,0,0.3); pointer-events: none; z-index: 2; }
        .sky-node.night.rainy::after { background: rgba(0, 0, 0, 0.5); }
        .sky-node .stars-layer { position: absolute; top: 0; left: 0; width: 200%; height: 100%; background-image: radial-gradient(white 1px, transparent 0); background-size: 24px 24px; opacity: var(--star-opacity, 0); z-index: 2; animation: twinkling 4s infinite ease-in-out, star-drift 120s linear infinite; pointer-events: none; }
        .sky-node.rainy .rain-layer { position: absolute; inset: 0; background-image: linear-gradient(105deg, transparent 45%, rgba(255,255,255,0.2) 50%, transparent 55%); background-size: 6px 12px; opacity: 0.6; z-index: 2; animation: rain-fall 0.4s linear infinite; pointer-events: none; }
        .sky-node.stormy .lightning-layer { position: absolute; inset: 0; background: #fff; opacity: 0; z-index: 3; pointer-events: none; animation: lightning-flash 7s infinite; }
        .sky-node .humidity-drop { position: absolute; top: 5px; right: 5px; font-size: 8px; opacity: 0.8; z-index: 4; }
        .sky-node .shooting-star { position: absolute; top: 20%; right: -10px; width: 2px; height: 2px; background: #fff; border-radius: 50%; box-shadow: 0 0 4px #fff; opacity: 0; z-index: 3; pointer-events: none; }
        .sky-node.night:nth-child(6n) .shooting-star { animation: shooting-star-anim 15s infinite 5s; }
        .sky-node.golden .icon { animation: golden-sun-glow 3.5s infinite ease-in-out; }
        .sky-node.night .icon { animation: celestial-moon-glow 4.5s infinite ease-in-out; }
        @keyframes golden-sun-glow { 0%, 100% { filter: drop-shadow(0 0 5px #f39c12) drop-shadow(0 0 10px #fa709a); transform: translateY(var(--y-offset, 0)) scale(1); } 50% { filter: drop-shadow(0 0 12px #f39c12) drop-shadow(0 0 18px #fa709a); transform: translateY(var(--y-offset, 0)) scale(1.08); } }
        @keyframes celestial-moon-glow { 0%, 100% { filter: drop-shadow(0 0 4px #a29bfe) drop-shadow(0 0 8px rgba(255,255,255,0.3)); transform: translateY(var(--y-offset, 0)) scale(1); } 50% { filter: drop-shadow(0 0 10px #a29bfe) drop-shadow(0 0 15px rgba(255,255,255,0.5)); transform: translateY(var(--y-offset, 0)) scale(1.06); } }
        @keyframes twinkling { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.7; } }
        @keyframes star-drift { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes rain-fall { 0% { background-position: 0 0; } 100% { background-position: 12px 24px; } }
        @keyframes lightning-flash { 0%, 90%, 100% { opacity: 0; } 91% { opacity: 0.8; } 92% { opacity: 0; } 93% { opacity: 0.5; } 94% { opacity: 0; } }
        @keyframes shooting-star-anim { 0% { transform: translate(0,0) scale(0); opacity: 0; } 2% { transform: translate(-40px, 40px) scale(1); opacity: 1; } 4% { transform: translate(-80px, 80px) scale(0); opacity: 0; } 100% { transform: translate(-80px, 80px) scale(0); opacity: 0; } }
      </style>
    `;
  },

  _getDragScript() {
    return `
    <script>
      (function() {
        const initDrag = () => {
          const tracks = document.querySelectorAll('.sky-track');
          tracks.forEach(track => {
            // Auto-scroll to current hour marker
            const nowNode = track.querySelector('.is-now');
            if (nowNode && track.dataset.scrolled !== "true") {
              track.dataset.scrolled = "true";
              setTimeout(() => {
                const center = track.offsetWidth / 2;
                const nodeLeft = nowNode.offsetLeft;
                const nodeWidth = nowNode.offsetWidth;
                track.scrollTo({
                  left: nodeLeft - center + (nodeWidth / 2),
                  behavior: 'smooth'
                });
              }, 100);
            }

            if (!track || track.dataset.dragActive === "true") return;
            track.dataset.dragActive = "true";
            let isDown = false, startX, scrollLeft;

            track.addEventListener('pointerdown', (e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              isDown = true;
              track.classList.add('dragging');
              track.setPointerCapture(e.pointerId);
              startX = e.pageX - track.offsetLeft;
              scrollLeft = track.scrollLeft;
            });

            const stop = (e) => { 
              if (!isDown) return; 
              isDown = false; 
              track.classList.remove('dragging'); 
              if (e.pointerId) track.releasePointerCapture(e.pointerId);
            };
            track.addEventListener('pointerup', stop);
            track.addEventListener('pointercancel', stop);

            track.addEventListener('pointermove', (e) => {
              if (!isDown) return;
              const x = e.pageX - track.offsetLeft;
              const walk = (x - startX) * 1.5;
              track.scrollLeft = scrollLeft - walk;
            });
          });
        };
        initDrag();
        new MutationObserver(initDrag).observe(document.body, { childList: true, subtree: true });
      })();
    </script>`;
  }
};