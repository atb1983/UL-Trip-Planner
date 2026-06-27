const fs = require('fs');
const path = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/GearLogicManagerComponent.js';
let content = fs.readFileSync(path, 'utf-8');

// === CHANGE 1: Move settings panel from left to right ===
// Find the settings panel block
const leftComment = '        <!-- Left Side: Settings Panel -->';
const rightComment = '        <!-- Right Side: Main Table Workspace -->';

const leftIdx = content.indexOf(leftComment);
const rightIdx = content.indexOf(rightComment);

const settingsBlock = content.substring(leftIdx, rightIdx);
const tableColumnStart = '        <!-- Left Side: Main Table Workspace -->\n        <div class="glm-table-column" style="flex: 1; min-width: 0; display: flex; flex-direction: column;">\n          <div class="glm-tab-content clothing-tab-content">';

// Remove the old settings panel and the old table column opening tags (3 lines after right comment)
// After the right comment, there's also a <div class="glm-table-column"...> and <div class="glm-tab-content clothing-tab-content">
const removeTo = rightIdx + rightComment.length;
// Find the 3rd newline after removeTo to include the three lines (comment + 2 divs)
let nlCount = 0;
let extraIdx = removeTo;
while (nlCount < 3 && extraIdx < content.length) {
  if (content[extraIdx] === '\n') nlCount++;
  extraIdx++;
}
content = content.substring(0, leftIdx) + tableColumnStart + content.substring(extraIdx);

// === CHANGE 2: Find where to insert settings panel on right side ===
// The closing structure is:
//       </div>  (logic-manager-container)
//       </div>  (sleep-tab-content)
//       </div>  (glm-table-column)
//       </div>  (glm-main-layout)
//       <style>
// We need to insert the settings panel before the main layout closing div

const styleTag = '\n      <style>\n:root {';
const styleIdx = content.indexOf(styleTag);

// Find the 4th </div> before <style>
let closingDivCount = 0;
let searchIdx = styleIdx;
while (closingDivCount < 4 && searchIdx > 0) {
  searchIdx = content.lastIndexOf('      </div>', searchIdx - 1);
  closingDivCount++;
}

// The 4th </div> is the glm-main-layout close. Insert settings panel before it.
const panelHtml = settingsBlock
  .replace('        <!-- Left Side: Settings Panel -->', '        <!-- Right Side: Settings Panel -->')
  .replace('        <!-- Left Side: Settings Panel -->\n', '');

content = content.substring(0, searchIdx) + '\n' + panelHtml + '\n' + content.substring(searchIdx);

// === CHANGE 3: Add CSS for glm-settings-hidden ===
const hiddenCss = '.glm-tab-content.hidden {\n          display: none !important;\n        }';
const newHiddenCss = hiddenCss + '\n        .glm-settings-column.glm-settings-hidden {\n          display: none !important;\n        }';
content = content.replace(hiddenCss, newHiddenCss);

// === CHANGE 4: Fix add rule button vertical alignment ===
content = content.replace(
  'display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; height: 36px; box-sizing: border-box; margin: 0;',
  'display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap; height: 36px; line-height: 1; box-sizing: border-box; margin: 0;'
);

fs.writeFileSync(path, content, 'utf-8');
console.log('Done! File updated successfully.');
