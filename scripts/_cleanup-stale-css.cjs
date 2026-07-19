// Remove stale CSS blocks (lines 704-1286) from ActiveTripView.html
// These correspond to removed canvas components: sticky CTA, rail tabs,
// journal panel, gear panel, map panel, ready panel, deploy button.
const fs = require('fs');
const lines = fs.readFileSync('src/views/ActiveTripView.html', 'utf8').split('\n');
const removed = lines.splice(703, 583); // 0-indexed: remove 583 lines starting at index 703 (line 704)
fs.writeFileSync('src/views/ActiveTripView.html', lines.join('\n'));
console.log('Removed ' + removed.length + ' lines of stale CSS from ActiveTripView.html');
console.log('New line count:', lines.length);
console.log('First removed line:', removed[0].substring(0, 80));
console.log('Last removed line:', removed[removed.length - 1].substring(0, 80));
