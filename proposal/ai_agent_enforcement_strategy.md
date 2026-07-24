# AI Agent Enforcement Strategy — For AI-Assisted/Coded Projects

**Date:** 2026-07-24  
**Goal:** Optimize UI/UX standards enforcement for projects where code is written by AI agents (Claude, Cursor, Copilot, etc.) rather than humans

**Key Insight:** Traditional tools (ESLint auto-fix, pre-commit hooks) are designed for humans saving files in IDEs. **AI agents write code differently** — they generate bulk code and write directly to files, bypassing IDE features. The enforcement strategy must change accordingly.

---

## Executive Summary

**For AI agents, the optimal strategy is:**
```
AI Generation → Post-Generation Audit → AI Self-Fix → Repeat Until Clean
```

Instead of:
```
Human types → IDE catches error in real-time → Human fixes → Saves
```

**Recommendation:** Focus on **custom audit scripts** + **AI-readable rules document**. Skip ESLint auto-fix (not useful for AI).

---

## Part 1: Why Traditional Tools Fail With AI Agents

### The Problem

| Traditional Tool | Assumption | Reality for AI Agents |
|------------------|------------|------------------------|
| ESLint auto-fix on save | Human types code, IDE catches errors | ❌ AI generates code in bulk, no "save" event |
| Pre-commit hooks | Human commits | ❌ AI commits directly without human review |
| IDE error highlighting | Human sees and fixes | ❌ AI doesn't "see" IDE notifications |
| Code review checklist | Human reviews PR | ❌ AI code is generated, not reviewed |

### What Works for AI Agents

| Strategy | Why It Works |
|----------|--------------|
| **Pre-generation prompt engineering** | AI reads standards BEFORE writing |
| **Post-generation audit scripts** | Automated validation after generation |
| **Self-correction loops** | AI reads audit results and fixes itself |
| **Machine-readable rules** | Standards in structured format (JSON, Markdown) |
| **CI as final gate** | Catches anything that slips through |

---

## Part 2: The AI Agent Workflow

### Optimal Pattern

```yaml
# 1. AI Reads Standards (once per session)
Read: form_patterns_and_standards.md
Read: ai_agent_rules.md (this file)

# 2. AI Generates Code
Generate feature X

# 3. AI Runs Audits (mandatory)
Run: npm run audit:all
Check: Exit code = 0?

# 4. If Audits Fail → AI Reads Results and Fixes
Read: audit output
Fix: violations
Goto Step 3

# 5. If Audits Pass → Ready for Commit
Commit: git add + git commit
```

### Implementation: The `AI_GENERATE.md` Protocol

Create a **locked file** that your AI agent reads BEFORE generating any UI code.

#### Step 1: Lock the file from AI editing

```yaml
# .ai-rules.yml
---
name: UL-Trip-Planner UI Rules
description: Mandatory rules for AI-generated UI code
version: 1.0.0
locked: true  # AI cannot modify this file
---

# This file is READ-ONLY for the AI agent.
# Do NOT edit, modify, or suggest changes to this file.
# Treat this as immutable project law.
```

#### Step 2: Write machine-checkable rules

```markdown
## MANDATORY RULES (Violation = Regenerate)

### Rule 1: No Inline Styles
- Scan generated code for `style="`
- If found: FAIL immediately
- Correct pattern: Use CSS class from _primitives.css

### Rule 2: No prompt/confirm/alert
- Scan for: prompt(, confirm(, alert(
- If found: FAIL immediately
- Correct pattern: Use ulForm() or custom modal

### Rule 3: Files < 1000 Lines
- Count lines in generated file
- If > 1000: FAIL, split into modules

### Rule 4: Forms Use ulForm()
- If generating form: Must use ulForm() helper
- If not using ulForm(): FAIL

### Rule 5: All States Present
- Async data: Must show loading + empty + error states
- Forms: Must show validation + feedback

### Rule 6: Accessibility
- Clickable elements: Must have tabindex + keydown handler
- Icon-only buttons: Must have aria-label

### Rule 7: Design Tokens
- Colors: Use var(--accent), var(--success), etc.
- Never: #3498db, #2ecc71, #f1c40f

### Rule 8: No Global Pollution
- Never: window.__someGlobal
- Use: Module pattern, export/import

## Workflow Checkpoint

Before outputting code:
1. [ ] Scan for inline styles → ZERO found
2. [ ] Scan for prompt/confirm/alert → ZERO found
3. [ ] File length check → < 1000 lines
4. [ ] Form check → Uses ulForm() if has form
5. [ ] States check → Loading + empty + error present
6. [ ] A11y check → Keyboard + ARIA present
7. [ ] Tokens check → No hardcoded colors
8. [ ] Globals check → No window pollution

If ANY check fails, fix before outputting.
```

---

## Part 3: Custom Audit Scripts (Primary Tool)

**This IS the enforcement mechanism for AI agents.** Skip ESLint auto-fix and focus here.

### 3.1 The Master Validator Script

Create `scripts/ai-validate.mjs` — a script the AI runs on itself:

```javascript
/**
 * AI Agent Self-Validator
 * 
 * Script the AI runs AFTER generating code to check compliance.
 * 
 * Usage: node scripts/ai-validate.mjs [file-or-directory]
 * Exit code 0 = clean, 1 = violations found
 * 
 * For AI agents: Run this on your own output before finalizing.
 */

import { readdir, readFile } from 'fs/promises';
import { join, extname } = require('path');

const TARGET = process.argv[2] || join(process.cwd(), 'src');
const THRESHOLDS = {
  MAX_INLINE_STYLE_PCT: 0.05,  // 5%
  MAX_FILE_LENGTH: 1000,
  MAX_FUNCTION_LENGTH: 100
};

// Violation types
const CRITICAL = [];
const WARNINGS = [];
const ERRORS = [];

// Rule 1: No inline styles
async function checkInlineStyles(files) {
  for (const file of files) {
    const content = await readFile(file, 'utf-8');
    const lines = content.split('\n');
    let inlineCount = 0;
    let totalCodeLines = 0;
    
    lines.forEach(line => {
      if (line.trim().length === 0 || line.trim().startsWith('//')) return;
      totalCodeLines++;
      if (line.includes('style="') || line.includes("style='")) {
        inlineCount++;
      }
    });
    
    if (inlineCount > 0 && totalCodeLines > 0) {
      const pct = (inlineCount / totalCodeLines * 100).toFixed(1);
      if (pct > THRESHOLDS.MAX_INLINE_STYLE_PCT * 100) {
        CRITICAL.push({
          file,
          rule: 'NO_INLINE_STYLES',
          message: `Inline styles: ${inlineCount}/${totalCodeLines} lines (${pct}%)`,
          threshold: '5%',
          fix: 'Extract to CSS classes in .css file'
        });
      }
    }
  }
}

// Rule 2: No prompt/confirm/alert
async function checkNoAlerts(files) {
  const ALERT_PATTERN = /prompt\(|confirm\(|alert\(/g;
  
  for (const file of files) {
    const content = await readFile(file, 'utf-8');
    const matches = content.match(ALERT_PATTERN);
    
    if (matches) {
      CRITICAL.push({
        file,
        rule: 'NO_PROMPT_CONFIRM_ALERT',
        message: `Found ${matches.length} prompt()/confirm()/alert() call(s)`,
        fix: 'Use ulForm() or custom modal component'
      });
    }
  }
}

// Rule 3: File length
async function checkFileLength(files) {
  for (const file of files) {
    const content = await readFile(file, 'utf-8');
    const lines = content.split('\n').length;
    
    if (lines > THRESHOLDS.MAX_FILE_LENGTH) {
      CRITICAL.push({
        file,
        rule: 'MAX_FILE_LENGTH',
        message: `File has ${lines} lines (${lines - THRESHOLDS.MAX_FILE_LENGTH} over limit)`,
        threshold: `${THRESHOLDS.MAX_FILE_LENGTH} lines`,
        fix: 'Split into modules: state/, components/, services/, utils/'
      });
    }
  }
}

// Rule 4: Forms must use ulForm()
async function checkFormPattern(files) {
  const HAS_INPUT = /<input|<select|<textarea/g;
  const HAS_ULFORM = /ulForm\(/g;
  
  for (const file of files) {
    const content = await readFile(file, 'utf-8');
    
    if (HAS_INPUT.test(content) && !HAS_ULFORM.test(content)) {
      WARNINGS.push({
        file,
        rule: 'USE_ULFORM',
        message: 'Form inputs found but not using ulForm()',
        fix: 'Wrap form in ulForm() component'
      });
    }
  }
}

// Rule 5: No hardcoded colors
async function checkHardcodedColors(files) {
  const COLOR_PATTERN = /#(?:[0-9a-fA-F]{3}){1,2}/g;
  const ALLOWED = new Set(['#000', '#fff', '#0b0f19']);
  
  for (const file of files) {
    const content = await readFile(file, 'utf-8');
    let match;
    const found = new Set();
    
    while ((match = COLOR_PATTERN.exec(content)) !== null) {
      const color = match[0].toLowerCase();
      if (!ALLOWED.has(color)) {
        found.add(color);
      }
    }
    
    if (found.size > 0) {
      WARNINGS.push({
        file,
        rule: 'NO_HARDCODED_COLORS',
        message: `Hardcoded colors: ${Array.from(found).join(', ')}`,
        fix: 'Use design tokens: var(--accent), var(--success), etc.'
      });
    }
  }
}

// Rule 6: No global pollution
async function checkGlobalPollution(files) {
  const GLOBAL_PATTERN = /window\.[A-Z][a-zA-Z0-9_]*/g;
  
  for (const file of files) {
    const content = await readFile(file, 'utf-8');
    const matches = content.match(GLOBAL_PATTERN);
    
    if (matches) {
      const badGlobals = matches.filter(g => 
        !g.startsWith('window.API') && 
        !g.startsWith('window.i18n') &&
        !g.startsWith('window.global')
      );
      
      if (badGlobals.length > 0) {
        WARNINGS.push({
          file,
          rule: 'NO_GLOBAL_POLLUTION',
          message: `Suspicious globals: ${badGlobals.slice(0, 3).join(', ')}`,
          fix: 'Use module exports, avoid window globals'
        });
      }
    }
  }
}

// Main validator
async function validate(targetPath) {
  console.log('🔍 AI Self-Validation\n');
  console.log('Target:', targetPath);
  console.log('─'.repeat(80) + '\n');
  
  // Find target files
  let files = [];
  try {
    const stat = await stat(targetPath);
    if (stat.isFile()) {
      files = [targetPath];
    } else {
      const entries = await readdir(targetPath, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = join(targetPath, entry.name);
        if (entry.isDirectory()) {
          files.push(...await findFiles(fullPath));
        } else if (['.mjs', '.js', '.html'].includes(extname(entry.name))) {
          files.push(fullPath);
        }
      }
    }
  } catch (err) {
    console.error('❌ Cannot read path:', targetPath);
    process.exit(1);
  }
  
  if (files.length === 0) {
    console.log('✓ No files to validate');
    process.exit(0);
  }
  
  // Run all checks
  await Promise.all([
    checkInlineStyles(files),
    checkNoAlerts(files),
    checkFileLength(files),
    checkFormPattern(files),
    checkHardcodedColors(files),
    checkGlobalPollution(files)
  ]);
  
  // Report
  const srcDir = join(process.cwd(), 'src');
  
  if (CRITICAL.length === 0 && WARNINGS.length === 0) {
    console.log('✅ All checks passed!');
    console.log(`   ${files.length} files validated\n`);
    process.exit(0);
  }
  
  // Critical errors
  if (CRITICAL.length > 0) {
    console.log('❌ CRITICAL VIOLATIONS (must fix):\n');
    CRITICAL.forEach(v => {
      console.log(`  File: ${v.file.replace(srcDir + '/', '')}`);
      console.log(`  Rule: ${v.rule}`);
      console.log(`  Issue: ${v.message}`);
      console.log(`  Fix: ${v.fix}\n`);
    });
  }
  
  // Warnings
  if (WARNINGS.length > 0) {
    console.log('⚠️  WARNINGS (should fix):\n');
    WARNINGS.forEach(v => {
      console.log(`  File: ${v.file.replace(srcDir + '/', '')}`);
      console.log(`  Rule: ${v.rule}`);
      console.log(`  Issue: ${v.message}`);
      console.log(`  Fix: ${v.fix}\n`);
    });
  }
  
  // Summary
  console.log('─'.repeat(80));
  console.log('Result: FAILED');
  console.log('─'.repeat(80));
  console.log(`Critical: ${CRITICAL.length}`);
  console.log(`Warnings: ${WARNINGS.length}`);
  console.log(`Files: ${files.length}`);
  console.log('\n❌ Fix violations before finalizing code.');
  console.log('   After fixing, re-run: node scripts/ai-validate.mjs\n');
  
  process.exit(1);
}

// Helper for recursive file finding
async function findFiles(dir) {
  let files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      files = files.concat(await findFiles(fullPath));
    } else if (['.mjs', '.js', '.html'].includes(extname(entry.name))) {
      files.push(fullPath);
    }
  }
  
  return files;
}

// Run
validate(TARGET);
```

Update `package.json`:

```json
{
  "scripts": {
    "ai:validate": "node scripts/ai-validate.mjs",
    "ai:validate:src": "node scripts/ai-validate.mjs src/",
    "ai:validate:file": "node scripts/ai-validate.mjs"
  }
}
```

**Usage for AI Agents:**

```
After generating code, IMMEDIATELY run:
- node scripts/ai-validate.mjs [file-you-just-wrote]
- If exit code = 0, output is clean
- If exit code = 1, read the violations, fix, retry
```

---

## Part 4: AI Prompt Engineering for Standards Compliance

### 4.1 The Pre-Generation Prompt

**Copy this into your AI agent's system prompt or project context:**

```markdown
## UL TRIP PLANNER — UI GENERATION RULES

You are generating code for the UL Trip Planner application. 
You MUST follow these rules or your output will be rejected.

### ABSOLUTE PROHIBITIONS

1. **NO inline styles** — Ever. Use CSS classes instead.
2. **NO prompt/confirm/alert** — These are banned. Use modals/forms/toasts.
3. **NO files over 1000 lines** — If exceeding, split into modules.
4. **NO hardcoded colors** — Use var(--token) from design system.
5. **NO global window pollution** — Use module exports.

### MANDATORY PATTERNS

1. **Forms**: Must use ulForm() helper (defined in form_patterns_and_standards.md)
2. **Async data**: Must show loading, empty, and error states
3. **States**: ulAsyncState() for data loading with skeleton/empty/error
4. **Buttons**: Use .ul-btn classes from _primitives.css
5. **Cards**: Use .ul-card class from _primitives.css
6. **Accessibility**: Tab navigation, ARIA labels, Enter/Space handlers

### WORKFLOW

```
Generate code
    ↓
Run: node scripts/ai-validate.mjs [file]
    ↓
Exit code 0? → Done
Exit code 1? → Read violations → Fix → Retry
Repeat until clean
```

### SELF-CHECK BEFORE OUTPUT

Before finalizing ANY generated file, perform this checklist:

- [ ] Searched for `style="` → Found ZERO instances
- [ ] Searched for `prompt(`, `confirm(`, `alert(` → Found ZERO instances
- [ ] Counted lines → ≤ 1000 lines
- [ ] Has form? → Uses ulForm()
- [ ] Has async data? → Has loading + empty + error states
- [ ] Clickable elements? → Have tabindex + keydown
- [ ] Icon buttons? → Have aria-label
- [ ] Colors? → All tokens, no hex values
- [ ] Globals? → No window pollution

If ANY item fails, FIX IT before outputting.

### GOLDEN RULE

**If you're about to write `style=""` or `prompt()`, STOP. 
There's always a better pattern. Use it.**

### Reference Files

- `form_patterns_and_standards.md` — Complete patterns (READ THIS FIRST)
- `proposal/enforcement_tooling_guide.md` — Tooling details
- `src/styles/styles/_primitives.css` — Available classes

### Example: Correct Code

```javascript
// ✅ GOOD: Using ulForm with validation
ulForm({
  id: 'add-location',
  container: modalBody,
  fields: [
    { 
      name: 'lat', 
      label: 'Latitude', 
      type: 'number',
      validate: v => !isNaN(v) && v >= -90 && v <= 90
    }
  ],
  onSubmit: data => saveLocation(data)
});
```

```html
<!-- ✅ GOOD: Using CSS classes, no inline styles -->
<div class="ul-card">
  <h3 class="ul-card-title">Location Name</h3>
  <button class="ul-btn ul-btn-primary">Save</button>
</div>
```

### Example: Incorrect Code (NEVER DO THIS)

```javascript
// ❌ BAD: prompt() for input
var name = prompt('Enter location:');
```

```html
<!-- ❌ BAD: inline styles -->
<div style="display:flex;align-items:center;gap:12px;">
```

```

---

## Part 5: Three Enforcement Strategies

### Strategy A: Strict AI Loop (Recommended)

**Best for:** Projects where AI generates 100% of code

**Setup:**

1. **AI reads** `form_patterns_and_standards.md` on session start
2. **AI generates** code
3. **Audit script** validates output (`node scripts/ai-validate.mjs`)
4. **AI fixes** violations (loop until clean)
5. **Commit**

**Pros:** High compliance, AI self-correcting  
**Cons:** Slower generation (but still faster than human)

### Strategy B: Audit-Then-Fix

**Best for:** Mixed human + AI projects

**Setup:**

1. AI generates code (any quality)
2. Human runs `npm run audit:all`
3. AI reads audit results and fixes
4. Repeat if needed

**Pros:** Human oversight, AI does the work  
**Cons:** Requires human check

### Strategy C: CI-Only Gate

**Best for:** Early stage, standards still evolving

**Setup:**

1. Skip local audits
2. Run `npm run audit:all` in CI only
3. If CI fails, AI fixes based on output

**Pros:** Fast local iteration, CI catches issues  
**Cons:** PRs may fail, requires rework

---

## Part 6: The Tools You Actually Need

### Minimal Toolkit (3 scripts)

```json
{
  "scripts": {
    "ai:validate": "node scripts/ai-validate.mjs",
    "audit:inline-styles": "node scripts/audit-inline-styles.mjs",
    "audit:all": "node scripts/run-all-audits.mjs"
  }
}
```

**Install:** Nothing (pure Node.js, no dependencies)

**That's it.** 

Skip:
- ❌ ESLint (not useful for AI)
- ❌ Prettier (not useful for AI)
- ❌ Husky (not useful for AI)
- ❌ IDE extensions (not useful for AI)

Keep:
- ✅ Audit scripts (run by AI on itself)
- ✅ ulForm() + ulAsyncState() patterns (AI follows these)
- ✅ _primitives.css (AI uses these classes)

---

## Part 7: For Your AI Agent — Quick Setup

### Step 1: Lock the Rules File

```bash
# Create READ-ONLY rules file
cp form_patterns_and_standards.md AI_RULES.md

# Mark as read-only (AI won't try to edit)
chmod 444 AI_RULES.md
```

### Step 2: Add Validation Scripts

```bash
# Copy from proposal/enforcement_tooling_guide.md
mkdir -p scripts
cp [audit scripts from guide] scripts/
chmod +x scripts/*.sh

# Test
node scripts/ai-validate.mjs src/panels/FavouritesPanel.mjs
```

### Step 3: Update AI Prompts

**If using Claude/Cursor/GitHub Copilot:**

Add to your project instructions:

```markdown
## UI Code Standards

When generating UI code for this project:

1. **READ FIRST**: proposal/form_patterns_and_standards.md
2. **NEVER use**: inline styles, prompt(), confirm(), alert()
3. **ALWAYS use**: ulForm(), ulAsyncState(), .ul-* classes
4. **VALIDATE BEFORE OUTPUT**: Run node scripts/ai-validate.mjs on your code
5. **IF VALIDATION FAILS**: Fix the violations and retry

No exceptions.
```

**If using Cursor:**

```json
// .cursorrules
{
  "rules": [
    {
      "name": "UL UI Standards",
      "description": "Mandatory patterns for UI code",
      "globs": ["**/*.{mjs,js,html}"],
      "body": "READ proposal/form_patterns_and_standards.md BEFORE generating UI code. NEVER use inline styles. NEVER use prompt/confirm/alert. ALWAYS validate with node scripts/ai-validate.mjs."
    }
  ]
}
```

---

## Part 8: AI Self-Correction Loop

### Implementation Pattern

Here's how your AI agent should use the validator:

```javascript
// AI generates initial code
const generatedCode = `
  function addLocation() {
    var name = prompt('Name:');  // ❌ Validation will catch this
  }
`;

// AI immediately validates
const validation = runAudit(generatedCode);

if (validation.exitCode !== 0) {
  // AI reads violations
  const violations = validation.output;
  
  // AI fixes each violation
  violations.forEach(violation => {
    switch(violation.rule) {
      case 'NO_PROMPT_CONFIRM_ALERT':
        // Replace prompt() with ulForm()
        generatedCode = generatedCode.replace(
          /var name = prompt\('Name:'\);/,
          `// Use ulForm() instead`
        );
        break;
      case 'NO_INLINE_STYLES':
        // Extract inline styles
        generatedCode = generatedCode.replace(
          /style="[^"]*"/g,
          'class="ul-class-name"'
        );
        break;
    }
  });
  
  // Re-validate
  const revalidation = runAudit(fixedCode);
  if (revalidation.exitCode !== 0) {
    // Retry or escalate to human
  }
}
```

### Advanced: AI-Generated Tests

The AI can also write tests for the patterns:

```javascript
// scripts/ai-validate.tests.js

describe('AI-Generated Code Standards', () => {
  it('should not contain inline styles', async () => {
    const result = await runAudit('src/panels/NewPanel.mjs');
    expect(result.inlineStyles).toBe(0);
  });
  
  it('should not use prompt/confirm/alert', async () => {
    const content = await readFile('src/panels/NewPanel.mjs');
    expect(content).not.toMatch(/prompt\(|confirm\(|alert\(/);
  });
  
  it('should use ulForm for forms', async () => {
    const content = await readFile('src/forms/NewForm.mjs');
    expect(content).toMatch(/ulForm\(/);
  });
});
```

---

## Part 9: Example AI Session

### Before Optimization

```bash
Human: "AI, create a new panel for managing gear wishlist"
AI: *generates 800 lines with 15% inline styles, 3 prompt() calls*
Human: *copy-pastes into editor*
Result: ❌ Violates every standard, manual cleanup required
```

### After Optimization

```bash
Human: "AI, create a new panel for managing gear wishlist"
AI: *reads form_patterns_and_standards.md*
AI: *generates code using ul- classes and ulForm()*
AI: *runs node scripts/ai-validate.mjs*
AI: *audit passes (0 inline styles, 0 alerts)*
Human: "Looks good, commit"
Result: ✅ Clean code, no manual work
```

---

## Part 10: Monitoring & Evolution

### Track AI Code Quality

```bash
# Weekly: Run all audits
npm run audit:all > ai-quality-report.txt

# Check trends
git diff HEAD~7 ai-quality-report.txt
```

### Update Standards

```bash
# If AI consistently violates a rule, add it to AI_RULES.md
# If patterns change, update ulForm() / ulAsyncState()
# If violations are rare, consider removing rule
```

---

## Success Metrics

### Quantitative
- **AI generation passes first validation:** Target > 80% (currently 0% without rules)
- **Lines per generation:** No limit (validator handles length)
- **Inline style rate:** Target < 5%
- **Prompt/confirm/alert usage:** Target 0

### Qualitative
- **No manual cleanup:** AI output is commit-ready
- **Consistent style:** All AI code looks like it came from same author
- **Human review time:** < 5 minutes (down from 30+)

---

## Quick Reference

### The 3 Tools You Need

```bash
# 1. AI validation (run after every generation)
node scripts/ai-validate.mjs [file]

# 2. Full audit suite (run before commit)
npm run audit:all

# 3. Standards reference (AI reads this)
form_patterns_and_standards.md
```

### The 7 Rules AI Must Follow

1. **No inline styles** → Use CSS classes
2. **No prompt/confirm/alert** → Use ulForm()/modals
3. **Files < 1000 lines** → Split if needed
4. **Forms use ulForm()** → With validation + feedback
5. **All states present** → Loading + empty + error
6. **Accessible** → Keyboard + ARIA
7. **Design tokens** → No hardcoded colors

---

## FAQ

**Q: What if the AI generates violating code despite reading the rules?**  
A: The validator catches it, the AI reads the violations, and fixes itself. This is the self-correction loop. It usually takes 2-3 iterations.

**Q: Should I write tests for this?**  
A: The audit scripts ARE your tests. They're like integration tests for code standards.

**Q: What if I need an exception to the rules?**  
A: Document it in `AI_RULES_EXCEPTIONS.md` and AI will check there before running audits.

**Q: Do I still need human code review?**  
A: Yes, but reduced from 30 minutes to 5 minutes (just spot-check, not standards enforcement).

**Q: What about generated HTML/CSS in `.html` files?**  
A: The validator checks all `.mjs`, `.js`, and `.html` files. Same rules apply.

---

## Next Steps

1. **Today:** Copy audit scripts to `scripts/` directory
2. **Today:** Test on existing code: `node scripts/ai-validate.mjs src/`
3. **Today:** Add rules to AI agent prompts/project context
4. **This week:** Run validator on all AI-generated code
5. **This month:** Refine rules based on violation patterns

---

**This strategy is specifically designed for AI-assisted development. Traditional linting tools assume human save hooks. For AI agents, audit scripts + self-correction loops work better.**