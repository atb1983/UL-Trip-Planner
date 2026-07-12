/**
 * src/services/VisualizationService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Pure logic — provides methods for generating SVG graphs and other
 * visual elements. Uses `THEME.VISUALIZATION.{TEMP,RAIN,WIND}` colors
 * (read via globalThis, set by server.js's import of src/utils/Config.mjs in
 * startServer()).
 *
 * Backwards compat: server.js mirrors the export onto `context.X` and
 * `globalThis.X` so un-migrated classic scripts
 * (SituationReportPresenter.js, etc.) keep calling
 * `VisualizationService.generateTemperatureGraphSvg(...)` without
 * any code change.
 */
export const VisualizationService = {

  /**
   * Generates an SVG string for a temperature line graph.
   * @param {Array<Object>} hourlyData - Array of hourly weather slots.
   * @param {Object} missionWindow - The temporal window for scaling the X-axis.
   * @returns {string} SVG string.
   */
  generateTemperatureGraphSvg(hourlyData, missionWindow = null) {
    if (!hourlyData || hourlyData.length < 2) {
      return `<div style="text-align: center; color: #999; font-size: 9px; padding: 10px;">Temperature graph data insufficient.</div>`;
    }

    const startTs = missionWindow?.start || hourlyData[0].dt;
    const endTs = missionWindow?.end || hourlyData[hourlyData.length - 1].dt;
    const windowSeconds = Math.max(1, endTs - startTs);

    const temps = hourlyData.map(h => h.slot.temp);
    const minTemp = Math.min(...temps) - 2; // Add some padding
    const maxTemp = Math.max(...temps) + 2; // Add some padding
    const tempRange = maxTemp - minTemp;

    const width = 500; // SVG width
    const height = 150; // Increased height for legend
    const padding = 20; // Padding for axes

    // Points for the temperature line
    const points = hourlyData.map((h, i) => {
      const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
      const y = height - padding - ((h.slot.temp - minTemp) / tempRange) * (height - 2 * padding);
      return `${x},${y}`;
    }).join(' ');

    // Time labels (every 4 hours, or fewer if too many points)
    const numTimeLabels = Math.min(hourlyData.length, 6); // Max 6 time labels
    const timeLabelInterval = Math.floor(hourlyData.length / numTimeLabels);
    const timeLabelsSvg = hourlyData.map((h, i) => {
      const isDayBoundary = h.time === "00:00";
      if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) { // Add labels for every timeLabelInterval or the last point
        const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
        const label = isDayBoundary ? `🗓️ ${h.time}` : h.time;
        const fill = isDayBoundary ? "#fff" : "#777";
        const weight = isDayBoundary ? "bold" : "normal";
        return `<text x="${x}" y="${height - padding + 15}" font-size="8" font-weight="${weight}" fill="${fill}" text-anchor="middle">${label}</text>`;
      }
      return '';
    }).join('');

    // Data point labels
    const dataLabelsSvg = hourlyData.map((h, i) => {
      const isDayBoundary = h.time === "00:00";
      if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) { // Only label points that have time labels
        const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
        const y = height - padding - ((h.slot.temp - minTemp) / tempRange) * (height - 2 * padding);
        return `<text x="${x}" y="${y - 5}" font-size="8" fill="#fff" text-anchor="middle">${Math.round(h.slot.temp)}°</text>`;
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
      <svg width="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" style="background: #1a1a1a; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px;">
        <defs>
          <linearGradient id="tempGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="${THEME.VISUALIZATION.TEMP.HOT}" />
            <stop offset="50%" stop-color="${THEME.VISUALIZATION.TEMP.MILD}" />
            <stop offset="100%" stop-color="${THEME.VISUALIZATION.TEMP.COLD}" />
          </linearGradient>
        </defs>
        <!-- Grid lines -->
        ${[...new Set(tempLabels)].sort((a, b) => a - b).map(t => {
          const y = height - padding - ((t - minTemp) / tempRange) * (height - 2 * padding);
          return `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
        }).join('')}
        ${hourlyData.map((h, i) => {
          const isDayBoundary = h.time === "00:00";
          if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
            const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
            const stroke = isDayBoundary ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.05)";
            const strokeWidth = isDayBoundary ? "1.5" : "0.5";
            const dashArray = isDayBoundary ? "" : "2,2";
            return `<line x1="${x}" y1="${padding}" x2="${x}" y2="${height - padding}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-dasharray="${dashArray}" />`;
          }
          return '';
        }).join('')}
        <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
        <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />

        <!-- Temperature line -->
        <polyline points="${points}" fill="none" stroke="url(#tempGradient)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Data point labels -->
        ${dataLabelsSvg}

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
   * @param {Object} missionWindow - The temporal window for scaling the X-axis.
   * @returns {string} SVG string.
   */
  generateRainGraphSvg(hourlyData, missionWindow = null) {
    if (!hourlyData || hourlyData.length < 2) {
      return `<div style="text-align: center; color: #999; font-size: 9px; padding: 10px;">Rain probability graph data insufficient.</div>`;
    }

    const startTs = missionWindow?.start || hourlyData[0].dt;
    const endTs = missionWindow?.end || hourlyData[hourlyData.length - 1].dt;
    const windowSeconds = Math.max(1, endTs - startTs);

    const rainProbs = hourlyData.map(h => h.slot.rain);
    const maxRain = Math.max(...rainProbs);

    const width = 500;
    const height = 150; // Increased height for legend
    const padding = 20;

    const points = hourlyData.map((h, i) => {
      const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
      const y = height - padding - (h.slot.rain / 100) * (height - 2 * padding); // Rain is 0-100%
      return `${x},${y}`;
    }).join(' ');

    const numTimeLabels = Math.min(hourlyData.length, 6);
    const timeLabelInterval = Math.floor(hourlyData.length / numTimeLabels);
    let timeLabelsSvg = hourlyData.map((h, i) => {
      const isDayBoundary = h.time === "00:00";
      if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
        const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
        const label = isDayBoundary ? `🗓️ ${h.time}` : h.time;
        const fill = isDayBoundary ? "#fff" : "#777";
        const weight = isDayBoundary ? "bold" : "normal";
        return `<text x="${x}" y="${height - padding + 15}" font-size="8" font-weight="${weight}" fill="${fill}" text-anchor="middle">${label}</text>`;
      }
      return '';
    }).join('');

    // Data point labels
    const dataLabelsSvg = hourlyData.map((h, i) => {
      const isDayBoundary = h.time === "00:00";
      if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) { // Only label points that have time labels
        const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
        const y = height - padding - (h.slot.rain / 100) * (height - 2 * padding);
        return `<text x="${x}" y="${y - 5}" font-size="8" fill="#fff" text-anchor="middle">${Math.round(h.slot.rain)}%</text>`;
      }
      return '';
    }).join('');

    const rainLabels = [0, 50, 100];
    const rainLabelsSvg = rainLabels.map(r => {
      const y = height - padding - (r / 100) * (height - 2 * padding);
      return `<text x="${padding - 5}" y="${y + 3}" font-size="8" fill="#777" text-anchor="end">${r}%</text>`;
    }).join('');

    return `
      <svg width="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" style="background: #1a1a1a; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px;">
        <defs>
          <linearGradient id="rainGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="${THEME.VISUALIZATION.RAIN.LOW}" />
            <stop offset="50%" stop-color="${THEME.VISUALIZATION.RAIN.MOD}" />
            <stop offset="100%" stop-color="${THEME.VISUALIZATION.RAIN.HIGH}" />
          </linearGradient>
        </defs>
        <!-- Grid lines -->
        ${rainLabels.map(r => {
          const y = height - padding - (r / 100) * (height - 2 * padding);
          return `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
        }).join('')}
        ${hourlyData.map((h, i) => {
          const isDayBoundary = h.time === "00:00";
          if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
            const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
            const stroke = isDayBoundary ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.05)";
            const strokeWidth = isDayBoundary ? "1.5" : "0.5";
            const dashArray = isDayBoundary ? "" : "2,2";
            return `<line x1="${x}" y1="${padding}" x2="${x}" y2="${height - padding}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-dasharray="${dashArray}" />`;
          }
          return '';
        }).join('')}
        <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
        <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />

        <!-- Rain probability line -->
        <polyline points="${points}" fill="none" stroke="url(#rainGradient)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Data point labels -->
        ${dataLabelsSvg}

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
   * @param {Object} missionWindow - The temporal window for scaling the X-axis.
   * @returns {string} SVG string.
   */
  generateWindGraphSvg(hourlyData, missionWindow = null) {
    if (!hourlyData || hourlyData.length < 2) {
      return `<div style="text-align: center; color: #999; font-size: 9px; padding: 10px;">Wind speed graph data insufficient.</div>`;
    }

    const startTs = missionWindow?.start || hourlyData[0].dt;
    const endTs = missionWindow?.end || hourlyData[hourlyData.length - 1].dt;
    const windowSeconds = Math.max(1, endTs - startTs);

    const windSpeeds = hourlyData.map(h => h.slot.wind);
    const maxWind = Math.max(...windSpeeds) + 5; // Add some padding

    const width = 500;
    const height = 150; // Increased height for legend
    const padding = 20;

    const points = hourlyData.map((h, i) => {
      const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
      const y = height - padding - (h.slot.wind / maxWind) * (height - 2 * padding);
      return `${x},${y}`;
    }).join(' ');

    const numTimeLabels = Math.min(hourlyData.length, 6);
    const timeLabelInterval = Math.floor(hourlyData.length / numTimeLabels);
    let timeLabelsSvg = hourlyData.map((h, i) => {
      const isDayBoundary = h.time === "00:00";
      if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
        const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
        const label = isDayBoundary ? `🗓️ ${h.time}` : h.time;
        const fill = isDayBoundary ? "#fff" : "#777";
        const weight = isDayBoundary ? "bold" : "normal";
        return `<text x="${x}" y="${height - padding + 15}" font-size="8" font-weight="${weight}" fill="${fill}" text-anchor="middle">${label}</text>`;
      }
      return '';
    }).join('');

    // Data point labels
    const dataLabelsSvg = hourlyData.map((h, i) => {
      const isDayBoundary = h.time === "00:00";
      if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) { // Only label points that have time labels
        const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
        const y = height - padding - (h.slot.wind / maxWind) * (height - 2 * padding);
        return `<text x="${x}" y="${y - 5}" font-size="8" fill="#fff" text-anchor="middle">${Math.round(h.slot.wind)}</text>`;
      }
      return '';
    }).join('');

    const windLabels = [0, Math.round(maxWind / 2), Math.round(maxWind * 0.8)];
    const windLabelsSvg = windLabels.map(w => {
      const y = height - padding - (w / maxWind) * (height - 2 * padding);
      return `<text x="${padding - 5}" y="${y + 3}" font-size="8" fill="#777" text-anchor="end">${w}km/h</text>`;
    }).join('');

    return `
      <svg width="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" style="background: #1a1a1a; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px;">
        <defs>
          <linearGradient id="windGradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="${THEME.VISUALIZATION.WIND.HIGH}" />
            <stop offset="50%" stop-color="${THEME.VISUALIZATION.WIND.MOD}" />
            <stop offset="100%" stop-color="${THEME.VISUALIZATION.WIND.LOW}" />
          </linearGradient>
        </defs>
        <!-- Grid lines -->
        ${windLabels.map(w => {
          const y = height - padding - (w / maxWind) * (height - 2 * padding);
          return `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" stroke-dasharray="2,2" />`;
        }).join('')}
        ${hourlyData.map((h, i) => {
          const isDayBoundary = h.time === "00:00";
          if (isDayBoundary || i % timeLabelInterval === 0 || i === hourlyData.length - 1) {
            const x = padding + ((h.dt - startTs) / windowSeconds) * (width - 2 * padding);
            const stroke = isDayBoundary ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.05)";
            const strokeWidth = isDayBoundary ? "1.5" : "0.5";
            const dashArray = isDayBoundary ? "" : "2,2";
            return `<line x1="${x}" y1="${padding}" x2="${x}" y2="${height - padding}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-dasharray="${dashArray}" />`;
          }
          return '';
        }).join('')}
        <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
        <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />

        <!-- Wind speed line -->
        <polyline points="${points}" fill="none" stroke="url(#windGradient)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Data point labels -->
        ${dataLabelsSvg}

        <!-- Legend -->
        ${this._generateGraphLegend('windGradient', padding, height - padding + 30, width - 2 * padding, ['High Wind', 'Moderate Wind', 'Low Wind'])}

        <!-- Labels -->
        ${timeLabelsSvg}
        ${windLabelsSvg}
      </svg>`;
  }
};
