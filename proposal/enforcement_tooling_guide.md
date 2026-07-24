# Enforcement Tooling Guide — Automated Pattern Enforcement

**Date:** 2026-07-24  
**Goal:** Provide practical, executable tools to enforce the UI/UX standards defined in `form_patterns_and_standards.md`

---

## Table of Contents
1. [Tooling Stack Overview](#tooling-stack-overview)
2. [ESLint Configuration](#eslint-configuration)
3. [Pre-Commit Hooks](#pre-commit-hooks)
4. [CI/CD Integration](#cicd-integration)
5. [Custom Audit Scripts](#custom-audit-scripts)
6. [IDE Extensions](#ide-extensions)
7. [Build-Time Guards](#build-time-guards)
8. [Quick Start Guide](#quick-start-guide)

---

## Tooling Stack Overview

### The 4-Layer Enforcement System

```
┌─────────────────────────────────────────────────────┐
│ Layer 1: IDE (Real-time feedback while coding)       │
│ ├── ESLint extension (VS Code, WebStorm)             │
│ ├── Prettier (auto-format on save)                   │
│ └── Error lens (inline error display)                │
└─────────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────────┐
│ Layer 2: Pre-Commit (Local gate before push)         │
│ ├── Husky (git hook runner)                          │
│ ├── lint-staged (only check staged files)            │
│ └── Custom bash/PowerShell checks                    │
└─────────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────────┐
│ Layer 3: CI/CD (Server-side validation)              │
│ ├── GitHub Actions / GitLab CI                       │
│ ├── npm run audit:all (4 audit scripts)              │
│ └── PR status checks (block merge on failure)        │
└─────────────────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────────────────┐
│ Layer 4: Runtime (Production guard)                  │
│ ├── Build warnings (console.warn in dev)             │
│ └── Feature flags (opt-in for new patterns)          │
└─────────────────────────────────────────────────────┘
```

### Recommended Tools

| Tool | Purpose | Cost | Effort |
|------|---------|------|--------|
| **ESLint** | Linting + custom rules | Free | 2 hours |
| **Husky** | Git hooks | Free | 1 hour |
| **lint-staged** | Run checks on staged files | Free | 30 min |
| **ESLint plugins** (`eslint-plugin-no-inline-styles`) | Inline style detection | Free | 1 hour |
| **Custom audit scripts** | God files, form patterns | Free | 4 hours |
| **GitHub Actions** | CI automation | Free (public) / $4/month (private) | 2 hours |
| **Prettier** | Code formatting | Free | 30 min |
| **SonarQube** | Advanced code quality | Free (Community) | 4 hours |

**Total setup time:** ~15 hours  
**Maintenance:** ~1 hour/week

---

## Part 1: ESLint Configuration

### 1.1 Install Dependencies

```bash
# Core ESLint
npm install --save-dev eslint

# Recommended plugins
npm install --save-dev \
  eslint-plugin-no-inline-styles \
  eslint-plugin-jsx-a11y \
  eslint-plugin-unicorn \
  eslint-plugin-import

# ESLint configs
npm install --save-dev \
  eslint-config-prettier \
  eslint-config-standard
```

### 1.2 Create `.eslintrc.mjs`

```javascript
/**
 * ESLint configuration for UL Trip Planner
 * Enforces: no inline styles, form patterns, accessibility, file length
 */
export default [
  // Base configs
  {
    ignores: [
      'node_modules/**',
      'public/**',           // Build output
      'dist/**',
      '*.min.js',
      'proposal/**',         // Design docs, not code
    ]
  },
  
  // Recommended rules
  {
    rules: {
      'no-unused-vars': ['error', { 
        varsIgnorePattern: '^_',
        argsIgnorePattern: '^_'
      }],
      'no-alert': 'error',
      'no-console': ['warn', { 
        allow: ['warn', 'error'] 
      }],
      'prefer-const': 'error',
      'no-var': 'error',
    }
  },
  
  // UL Trip Planner specific rules
  {
    rules: {
      // ── Ban inline styles ──────────────────────────
      'no-inline-styles/no-inline-styles': ['error', {
        exceptions: [
          // Allow data-bind attributes
          'data-bind',
          // Allow style bindings (Angular/Vue style)
          'style\\..*',
          // Allow animation frame styles
          'animation',
          'transition'
        ]
      }],

      // ── Ban prompt/confirm/alert ───────────────────
      'no-alert': 'error',
      'no-confirm': 'error',
      'no-prompt': 'error',

      // ── Enforce file length (< 1000 lines) ─────────
      'max-lines': ['error', {
        max: 1000,
        skipBlankLines: true,
        skipComments: true
      }],

      // ── Enforce design token usage ─────────────────
      'no-restricted-syntax': ['error', {
        selector: "Literal[value=/^#[0-9a-fA-F]{6}$/]",
        message: 'Use design tokens (var(--token)) instead of hardcoded hex colors'
      }],

      // ── Accessibility: require alt text ────────────
      'jsx-a11y/alt-text': 'error',

      // ── Accessibility: require ARIA labels ─────────
      'jsx-a11y/label-has-associated-control': 'error',

      // ── Prevent god functions (> 100 lines) ─────────
      'max-lines-per-function': ['warn', {
        max: 100,
        skipBlankLines: true,
        skipComments: true
      }],

      // ── Enforce const for config objects ───────────
      'prefer-object-spread': 'error',

      // ── Ban window globals (use module pattern) ─────
      'no-restricted-globals': ['error', {
        name: '__tripDesignerState',
        message: 'Use tdGetState() instead of direct global access'
      }]
    }
  }
];
```

### 1.3 Create Custom ESLint Plugin

Create `eslint-rules/no-inline-styles.js`:

```javascript
/**
 * Custom ESLint rule: no-inline-styles
 * Flags style="" attributes in HTML strings
 */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow inline styles',
      category: 'Best Practices',
      recommended: true
    },
    fixable: null,
    schema: [{
      type: 'object',
      properties: {
        exceptions: {
          type: 'array',
          items: { type: 'string' }
        }
      }
    }]
  },
  
  create(context) {
    const options = context.options[0] || {};
    const exceptions = options.exceptions || [];
    
    return {
      // Check string concatenations (html += '<div style="...">')
      BinaryExpression(node) {
        if (node.operator !== '+') return;
        
        checkStringConcatenation(node.left);
        checkStringConcatenation(node.right);
      }
    };
    
    function checkStringConcatenation(node) {
      // Check template literals
      if (node.type === 'TemplateLiteral') {
        node.quasis.forEach(quasi => {
          checkString(quasi.value.raw);
        });
      }
      
      // Check string literals
      if (node.type === 'Literal' && typeof node.value === 'string') {
        checkString(node.value);
      }
      
      // Recursively check nested binary expressions
      if (node.type === 'BinaryExpression' && node.operator === '+') {
        checkStringConcatenation(node.left);
        checkStringConcatenation(node.right);
      }
    }
    
    function checkString(str) {
      // Match style="..." or style='...'
      const matches = str.match(/style\s*=\s*["'][^"']*["']/g);
      
      if (!matches) return;
      
      matches.forEach(match => {
        // Check if it's in exceptions list
        const isException = exceptions.some(exc => {
          const regex = new RegExp(exc);
          return regex.test(match);
        });
        
        if (!isException) {
          context.report({
            node,
            message: 'Inline style detected. Extract to CSS class.',
            loc: {
              start: { line: node.loc?.start?.line || 1, column: 0 },
              end: { line: node.loc?.end?.line || 1, column: match.length }
            }
          });
        }
      });
    }
  }
};
```

### 1.4 Add to `package.json`

```json
{
  "scripts": {
    "lint": "eslint src/ --ext .mjs,.js",
    "lint:fix": "eslint src/ --ext .mjs,.js --fix",
    "lint:styles": "eslint src/ --ext .mjs,.js --rule 'no-inline-styles: error'",
    "audit:all": "npm run audit:inline-styles && npm run audit:god-files && npm run audit:forms && npm run audit:a11y"
  }
}
```

### 1.5 VS Code Integration

Create `.vscode/settings.json`:

```json
{
  "eslint.enable": true,
  "eslint.run": "onSave",
  "eslint.options": {
    "extensions": [".mjs", ".js", ".html"]
  },
  "files.eol": "\n",
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": true
  },
  
  // Highlight inline styles in red
  "editor.tokenColorCustomizations": {
    "textMateRules": [
      {
        "scope": ["string.quoted.double.html"],
        "settings": {
          "foreground": "#f8fafc"
        }
      }
    ]
  }
}
```

Install recommended extensions in `.vscode/extensions.json`:

```json
{
  "recommendations": [
    "dbaeumer.vscode-eslint",
    "editorconfig.editorconfig",
    "esbenp.prettier-vscode",
    "usernamehw.errorlens"
  ]
}
```

---

## Part 2: Pre-Commit Hooks

### 2.1 Install Husky + lint-staged

```bash
# Install
npm install --save-dev husky lint-staged

# Initialize
npx husky install

# Add pre-commit hook
npx husky add .husky/pre-commit "npx lint-staged"
```

### 2.2 Configure `lint-staged`

Add to `package.json`:

```json
{
  "lint-staged": {
    "src/**/*.{mjs,js}": [
      "eslint --fix",
      "npm run audit:inline-styles --silent",
      "npm run audit:god-files --silent"
    ],
    "src/**/*.html": [
      "grep -q 'style=\"' && echo '❌ Inline styles found in HTML' && exit 1 || true"
    ]
  }
}
```

### 2.3 Write Custom Pre-Commit Script

Create `scripts/hooks/pre-commit-checks.sh`:

```bash
#!/bin/bash
set -e  # Exit on error

echo "🔍 Running pre-commit checks..."

# Get staged files
STAGED=$(git diff --cached --name-only --diff-filter=ACM | grep -E '^src/.*\.(mjs|js|html)$' || true)

if [ -z "$STAGED" ]; then
  echo "✓ No relevant files to check"
  exit 0
fi

ERRORS=0

for file in $STAGED; do
  echo "  Checking: $file"
  
  # Check 1: Inline styles
  if grep -q 'style="' "$file"; then
    # Count occurrences
    COUNT=$(grep -o 'style="' "$file" | wc -l)
    echo "    ❌ FOUND: $COUNT inline style(s) in $file"
    echo "       Fix: Extract to CSS class in src/styles/"
    ERRORS=$((ERRORS + 1))
  fi
  
  # Check 2: prompt/confirm/alert
  if grep -q -E 'prompt\(|confirm\(|alert\(' "$file"; then
    echo "    ❌ FOUND: prompt/confirm/alert in $file"
    echo "       Fix: Use modal/toast components (see ulForm pattern)"
    ERRORS=$((ERRORS + 1))
  fi
  
  # Check 3: File length
  LINES=$(wc -l < "$file")
  if [ "$LINES" -gt 1000 ]; then
    echo "    ❌ FOUND: File exceeds 1000 lines ($LINES)"
    echo "       Fix: Split into modules (state/, components/, services/)"
    ERRORS=$((ERRORS + 1))
  fi
  
  # Check 4: Hardcoded colors (except black/white)
  if grep -qE 'style="[^"]*(background|color):\s*(#[0-9a-fA-F]{3,6}|rgb\()' "$file"; then
    echo "    ⚠️  WARNING: Hardcoded color in $file"
    echo "       Fix: Use design tokens (var(--accent), var(--success))"
    # Don't fail, just warn
  fi
done

if [ $ERRORS -gt 0 ]; then
  echo ""
  echo "❌ Pre-commit failed: $ERRORS error(s) found"
  echo ""
  echo "Quick fixes:"
  echo "  1. Run: npm run lint:fix"
  echo "  2. Manually extract inline styles to CSS"
  echo "  3. Replace prompt() with ulForm()"
  echo ""
  exit 1
fi

echo "✓ Pre-commit checks passed"
exit 0
```

Make executable:

```bash
chmod +x scripts/hooks/pre-commit-checks.sh
```

Update `.husky/pre-commit`:

```bash
#!/bin/bash
. "$(dirname "$0")/_/husky.sh"

echo "🔍 Running pre-commit checks..."

# Run lint-staged first (fast)
npx lint-staged

# Then run custom checks
bash scripts/hooks/pre-commit-checks.sh
```

---

## Part 3: CI/CD Integration

### 3.1 GitHub Actions Workflow

Create `.github/workflows/ui-standards.yml`:

```yaml
name: UI/UX Standards Enforcement

on:
  pull_request:
    branches: [ main, develop ]
  push:
    branches: [ main, develop ]

jobs:
  audit:
    name: Code Quality Audits
    runs-on: ubuntu-latest
    
    steps:
      - uses: actions/checkout@v4
      
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Run ESLint
        run: npm run lint
        continue-on-error: false
      
      - name: Audit: Inline Styles
        run: npm run audit:inline-styles
        continue-on-error: false
      
      - name: Audit: God Files
        run: npm run audit:god-files
        continue-on-error: false
      
      - name: Audit: Form Patterns
        run: npm run audit:forms
        continue-on-error: false
      
      - name: Audit: Accessibility
        run: npm run audit:a11y
        continue-on-error: false
      
      - name: Check: No prompt/confirm/alert
        run: |
          if grep -rE 'prompt\(|confirm\(|alert\(' src/; then
            echo "❌ Found prompt/confirm/alert usage"
            exit 1
          fi
          echo "✓ No prompt/confirm/alert found"
      
      - name: Check: File lengths
        run: |
          find src -type f \( -name "*.mjs" -o -name "*.js" \) -exec wc -l {} + | \
          awk '$1 > 1000 {print "❌ " $2 " (" $1 " lines)"; exit 1}'
        continue-on-error: false
      
      - name: Generate Standards Report
        if: always()
        run: |
          npm run audit:all > standards-report.txt 2>&1 || true
          echo "## UI Standards Report" >> $GITHUB_STEP_SUMMARY
          echo "" >> $GITHUB_STEP_SUMMARY
          echo '```' >> $GITHUB_STEP_SUMMARY
          cat standards-report.txt >> $GITHUB_STEP_SUMMARY
          echo '```' >> $GITHUB_STEP_SUMMARY
      
      - name: Comment on PR
        if: github.event_name == 'pull_request' && failure()
        uses: actions/github-script@v7
        with:
          script: |
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              body: '## ❌ UI Standards Check Failed\n\nThis PR violates one or more UI/UX standards. Please review the workflow logs and fix:\n\n- **Inline styles**: Extract to CSS classes\n- **God files**: Split into modules (< 1000 lines)\n- **Form patterns**: Use `ulForm()` for forms\n- **Accessibility**: Add keyboard navigation + ARIA labels\n\nSee: [Form Patterns & Standards](../blob/main/proposal/form_patterns_and_standards.md)'
            })
```

### 3.2 GitLab CI Alternative

Create `.gitlab-ci.yml` snippet:

```yaml
ui-standards-check:
  image: node:20
  stage: test
  before_script:
    - npm ci
  script:
    - npm run lint
    - npm run audit:all
  allow_failure: false
  only:
    - merge_requests
    - main
```

---

## Part 4: Custom Audit Scripts

### 4.1 Audit: Inline Styles

Create `scripts/audit-inline-styles.mjs`:

```javascript
/**
 * Audit script: Count inline styles in source files
 * Usage: node scripts/audit-inline-styles.mjs
 * Exit code: 0 = pass, 1 = fail (> 5% inline styles)
 */

import { readdir, readFile } from 'fs/promises';
import { join, extname } from 'path';

const SRC_DIR = join(process.cwd(), 'src');
const THRESHOLD = 0.05; // 5% max inline styles

async function findFiles(dir, extensions) {
  const files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      files.push(...await findFiles(fullPath, extensions));
    } else if (extensions.includes(extname(entry.name))) {
      files.push(fullPath);
    }
  }
  
  return files;
}

async function auditFile(filePath) {
  const content = await readFile(filePath, 'utf-8');
  const lines = content.split('\n');
  
  let totalLines = 0;
  let inlineStyleLines = 0;
  
  lines.forEach(line => {
    // Skip empty lines, comments
    if (line.trim().length === 0 || line.trim().startsWith('//')) return;
    
    totalLines++;
    
    // Count inline styles
    if (line.includes('style="') || line.includes("style='")) {
      inlineStyleLines++;
    }
  });
  
  const pct = totalLines > 0 ? inlineStyleLines / totalLines : 0;
  
  return {
    file: filePath.replace(SRC_DIR + '/', ''),
    totalLines,
    inlineStyleLines,
    pct: (pct * 100).toFixed(1)
  };
}

async function main() {
  console.log('🔍 Auditing inline styles...\n');
  
  const files = await findFiles(SRC_DIR, ['.mjs', '.js', '.html']);
  const results = [];
  
  for (const file of files) {
    const result = await auditFile(file);
    if (result.inlineStyleLines > 0) {
      results.push(result);
    }
  }
  
  // Sort by percentage (worst first)
  results.sort((a, b) => parseFloat(b.pct) - parseFloat(a.pct));
  
  // Display results
  console.log('Files with inline styles:');
  console.log('─'.repeat(80));
  
  let totalLines = 0;
  let totalInline = 0;
  
  results.forEach(r => {
    const status = parseFloat(r.pct) > THRESHOLD * 100 ? '❌' : '⚠️';
    console.log(`${status} ${r.file}`);
    console.log(`   ${r.inlineStyleLines}/${r.totalLines} lines (${r.pct}%)`);
    totalLines += r.totalLines;
    totalInline += r.inlineStyleLines;
  });
  
  console.log('─'.repeat(80));
  const overallPct = totalLines > 0 ? ((totalInline / totalLines) * 100).toFixed(1) : 0;
  console.log(`Overall: ${totalInline}/${totalLines} lines (${overallPct}%)`);
  console.log(`Threshold: ${THRESHOLD * 100}%\n`);
  
  // Exit with failure if over threshold
  if (parseFloat(overallPct) > THRESHOLD * 100) {
    console.log('❌ FAILED: Inline styles exceed threshold');
    console.log('Fix: Extract inline styles to CSS classes');
    process.exit(1);
  }
  
  console.log('✓ PASSED: Inline styles within threshold');
  process.exit(0);
}

main();
```

### 4.2 Audit: God Files

Create `scripts/audit-god-files.mjs`:

```javascript
/**
 * Audit script: Detect files exceeding 1000 lines
 * Usage: node scripts/audit-god-files.mjs
 */

import { readdir, readFile, stat } from 'fs/promises';
import { join, extname } from 'path';

const SRC_DIR = join(process.cwd(), 'src');
const MAX_LINES = 1000;

async function findFiles(dir, extensions) {
  let files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      files = files.concat(await findFiles(fullPath, extensions));
    } else if (extensions.includes(extname(entry.name))) {
      files.push(fullPath);
    }
  }
  
  return files;
}

async function auditFile(filePath) {
  const content = await readFile(filePath, 'utf-8');
  const lines = content.split('\n').length;
  
  return {
    file: filePath.replace(SRC_DIR + '/', ''),
    lines
  };
}

async function main() {
  console.log('🔍 Auditing file lengths...\n');
  
  const files = await findFiles(SRC_DIR, ['.mjs', '.js']);
  const results = [];
  
  for (const file of files) {
    const result = await auditFile(file);
    if (result.lines > MAX_LINES) {
      results.push(result);
    }
  }
  
  if (results.length === 0) {
    console.log('✓ PASSED: No files exceed', MAX_LINES, 'lines\n');
    process.exit(0);
  }
  
  console.log('❌ FAILED: Files exceeding', MAX_LINES, 'lines:\n');
  
  results.sort((a, b) => b.lines - a.lines);
  
  results.forEach(r => {
    console.log(`  ❌ ${r.file}: ${r.lines} lines (${r.lines - MAX_LINES} over limit)`);
  });
  
  console.log('\nFix: Split into modules');
  console.log('  - state/ (state management)');
  console.log('  - components/ (UI components)');
  console.log('  - services/ (API, geocoding, weather)');
  console.log('  - utils/ (helper functions)\n');
  
  process.exit(1);
}

main();
```

### 4.3 Audit: Form Patterns

Create `scripts/audit-form-patterns.mjs`:

```javascript
/**
 * Audit script: Check for form anti-patterns
 * - prompt()/confirm()/alert()
 * - Missing validation
 * - No feedback (toast/inline)
 */

import { readdir, readFile } from 'fs/promises';
import { join, extname } from 'path';

const SRC_DIR = join(process.cwd(), 'src');

async function findFiles(dir, extensions) {
  let files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      files = files.concat(await findFiles(fullPath, extensions));
    } else if (extensions.includes(extname(entry.name))) {
      files.push(fullPath);
    }
  }
  
  return files;
}

async function auditFile(filePath) {
  const content = await readFile(filePath, 'utf-8');
  const issues = [];
  
  // Check 1: prompt/confirm/alert
  const promptMatches = content.match(/prompt\(|confirm\(|alert\(/g);
  if (promptMatches) {
    issues.push({
      type: 'critical',
      message: `Found ${promptMatches.length} prompt/confirm/alert call(s)`,
      fix: 'Use ulForm() or custom modal component'
    });
  }
  
  // Check 2: No validation pattern
  if (content.includes('input.type') && !content.includes('validate') && !content.includes('required')) {
    issues.push({
      type: 'warning',
      message: 'Form inputs without validation pattern',
      fix: 'Add validation using ulForm() validate() option'
    });
  }
  
  // Check 3: No feedback mechanism
  if (content.includes('addEventListener') && !content.includes('globalShowToast') && !content.includes('success')) {
    issues.push({
      type: 'warning',
      message: 'Action handlers without success feedback',
      fix: 'Add toast or inline confirmation'
    });
  }
  
  return {
    file: filePath.replace(SRC_DIR + '/', ''),
    issues
  };
}

async function main() {
  console.log('🔍 Auditing form patterns...\n');
  
  const files = await findFiles(SRC_DIR, ['.mjs', '.js']);
  const results = [];
  
  for (const file of files) {
    const result = await auditFile(file);
    if (result.issues.length > 0) {
      results.push(result);
    }
  }
  
  if (results.length === 0) {
    console.log('✓ PASSED: No form anti-patterns found\n');
    process.exit(0);
  }
  
  console.log('❌ Issues found:\n');
  
  results.forEach(r => {
    console.log(`  📄 ${r.file}`);
    r.issues.forEach(issue => {
      console.log(`     ${issue.type === 'critical' ? '❌' : '⚠️'} ${issue.message}`);
      console.log(`        Fix: ${issue.fix}`);
    });
  });
  
  console.log('\nRun: npm run lint:fix to auto-fix some issues');
  
  const hasCritical = results.some(r => r.issues.some(i => i.type === 'critical'));
  process.exit(hasCritical ? 1 : 0);
}

main();
```

### 4.4 Audit: Accessibility

Create `scripts/audit-a11y.mjs`:

```javascript
/**
 * Audit script: Check accessibility basics
 * - Click handlers without keyboard handlers
 * - Missing tabindex on interactive elements
 * - Missing ARIA labels
 */

import { readdir, readFile } from 'fs/promises';
import { join, extname } from 'path';

const SRC_DIR = join(process.cwd(), 'src');

async function findFiles(dir, extensions) {
  let files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      files = files.concat(await findFiles(fullPath, extensions));
    } else if (extensions.includes(extname(entry.name))) {
      files.push(fullPath);
    }
  }
  
  return files;
}

async function auditFile(filePath) {
  const content = await readFile(filePath, 'utf-8');
  const issues = [];
  
  // Check 1: Click without keydown
  const clickMatches = content.match(/addEventListener\(['"']click['"']/g) || [];
  const keydownMatches = content.match(/addEventListener\(['"']keydown['"']/g) || [];
  
  if (clickMatches.length > keydownMatches.length) {
    issues.push({
      type: 'warning',
      message: `${clickMatches.length} click handlers but only ${keydownMatches.length} keydown handlers`,
      fix: 'Add keyboard support for all clickable elements'
    });
  }
  
  // Check 2: Role="button" without keyboard
  const roleButtons = content.match(/role\s*=\s*["']button["']/g) || [];
  if (roleButtons.length > 0 && keydownMatches.length === 0) {
    issues.push({
      type: 'warning',
      message: `${roleButtons.length} elements with role="button" but no keyboard handlers`,
      fix: 'Add Enter/Space keydown handlers'
    });
  }
  
  // Check 3: Missing aria-labels on icon-only buttons
  const iconButtons = content.match(/<button[^>]*>[^<]*[^\w\s][^<]*<\/button>/g) || [];
  if (iconButtons.length > 0) {
    issues.push({
      type: 'info',
      message: `${iconButtons.length} potential icon-only buttons detected`,
      fix: 'Add aria-label to all icon-only buttons'
    });
  }
  
  return {
    file: filePath.replace(SRC_DIR + '/', ''),
    issues
  };
}

async function main() {
  console.log('🔍 Auditing accessibility...\n');
  
  const files = await findFiles(SRC_DIR, ['.mjs', '.js']);
  const results = [];
  
  for (const file of files) {
    const result = await auditFile(file);
    if (result.issues.length > 0) {
      results.push(result);
    }
  }
  
  if (results.length === 0) {
    console.log('✓ PASSED: No accessibility issues found\n');
    process.exit(0);
  }
  
  console.log('⚠️  Accessibility suggestions:\n');
  
  results.forEach(r => {
    console.log(`  📄 ${r.file}`);
    r.issues.forEach(issue => {
      const icon = issue.type === 'critical' ? '❌' : issue.type === 'warning' ? '⚠️' : 'ℹ️';
      console.log(`     ${icon} ${issue.message}`);
      console.log(`        Fix: ${issue.fix}`);
    });
  });
  
  console.log('\nNote: These are suggestions, not blocking errors');
  process.exit(0); // Don't block on a11y warnings
}

main();
```

### 4.5 Master Audit Runner

Create `scripts/run-all-audits.mjs`:

```javascript
/**
 * Master audit runner - executes all audits
 * Usage: node scripts/run-all-audits.mjs
 */

import { spawn } from 'child_process';
import { join } = require('path');

const AUDITS = [
  { name: 'Inline Styles', script: 'scripts/audit-inline-styles.mjs' },
  { name: 'God Files', script: 'scripts/audit-god-files.mjs' },
  { name: 'Form Patterns', script: 'scripts/audit-form-patterns.mjs' },
  { name: 'Accessibility', script: 'scripts/audit-a11y.mjs' }
];

async function runAudit(audit) {
  return new Promise((resolve, reject) => {
    console.log(`\n${'─'.repeat(80)}`);
    console.log(`Running: ${audit.name}`);
    console.log('─'.repeat(80));
    
    const child = spawn('node', [join(process.cwd(), audit.script)], {
      stdio: 'inherit',
      shell: true
    });
    
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ name: audit.name, passed: true });
      } else {
        resolve({ name: audit.name, passed: false });
      }
    });
    
    child.on('error', (err) => {
      reject(err);
    });
  });
}

async function main() {
  console.log('🚀 Running all audits...\n');
  
  const results = [];
  
  for (const audit of AUDITS) {
    const result = await runAudit(audit);
    results.push(result);
  }
  
  // Summary
  console.log(`\n${'═'.repeat(80)}`);
  console.log('SUMMARY');
  console.log('═'.repeat(80));
  
  let passed = 0;
  let failed = 0;
  
  results.forEach(r => {
    const icon = r.passed ? '✓' : '❌';
    console.log(`${icon} ${r.name}: ${r.passed ? 'PASSED' : 'FAILED'}`);
    if (r.passed) passed++;
    else failed++;
  });
  
  console.log('─'.repeat(80));
  console.log(`Total: ${passed}/${results.length} passed`);
  console.log('═'.repeat(80));
  
  if (failed > 0) {
    console.log('\n❌ Some audits failed. Please fix the issues above.');
    process.exit(1);
  } else {
    console.log('\n✓ All audits passed!');
    process.exit(0);
  }
}

main();
```

Update `package.json`:

```json
{
  "scripts": {
    "audit:inline-styles": "node scripts/audit-inline-styles.mjs",
    "audit:god-files": "node scripts/audit-god-files.mjs",
    "audit:forms": "node scripts/audit-form-patterns.mjs",
    "audit:a11y": "node scripts/audit-a11y.mjs",
    "audit:all": "node scripts/run-all-audits.mjs"
  }
}
```

---

## Part 5: IDE Extensions

### 5.1 VS Code Setup

Create `.vscode/extensions.json`:

```json
{
  "recommendations": [
    // Linting
    "dbaeumer.vscode-eslint",
    "editorconfig.editorconfig",
    
    // Formatting
    "esbenp.prettier-vscode",
    
    // Error highlighting
    "usernamehw.errorlens",
    
    // Git hooks
    "donjayamanne.githistory",
    
    // TODO highlighting
    "wayou.vscode-todo-highlight"
  ]
}
```

Create `.vscode/settings.json`:

```json
{
  // ESLint: Auto-fix on save
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": true
  },
  
  // Error Lens: Show errors inline
  "errorLens.enabled": true,
  "errorLens.errorBackground": "rgba(239, 68, 68, 0.1)",
  "errorLens.warningBackground": "rgba(245, 158, 11, 0.1)",
  
  // TODO highlighting
  "todohighlight.keywords": [
    "TODO:",
    "FIXME:",
    "OPTIMIZE:",
    {
      "text": "❌",
      "color": "#ef4444",
      "backgroundColor": "rgba(239, 68, 68, 0.1)"
    }
  ],
  
  // Files to exclude from search
  "search.exclude": {
    "**/node_modules": true,
    "**/public": true,
    "**/dist": true
  },
  
  // Auto-format
  "editor.formatOnSave": true,
  "prettier.singleQuote": true
}
```

### 5.2 Custom VS Code Snippets

Create `.vscode/snippets/ul-forms.code-snippets`:

```json
{
  "UL Form": {
    "prefix": "ulform",
    "body": [
      "ulForm({",
      "  id: '${1:form-id}',",
      "  container: ${2:container},",
      "  fields: [",
      "    {",
      "      name: '${3:field_name}',",
      "      label: '${4:Field Label}',",
      "      type: '${5:text}',",
      "      required: ${6:true},",
      "      placeholder: '${7:Enter value...}'",
      "    }",
      "  ],",
      "  submitLabel: '${8:Save}',",
      "  onSubmit: function(data) {",
      "    return ${9:Promise.resolve()};",
      "  }",
      "});"
    ]
  },
  
  "UL Button": {
    "prefix": "ulbtn",
    "body": [
      "<button type=\"button\" class=\"ul-btn ul-btn-primary\">",
      "  ${1:Button Text}",
      "</button>"
    ]
  },
  
  "UL Card": {
    "prefix": "ulcard",
    "body": [
      "<div class=\"ul-card\">",
      "  ${1:Card content}",
      "</div>"
    ]
  }
}
```

### 5.3 WebStorm/IntelliJ Setup

Create `.idea/codeStyles/UL-Style.xml`:

```xml
<code_scheme name="UL Style" version="173">
  <option name="RIGHT_MARGIN" value="120" />
  <option name="SOFT_WRAPS" value="true" />
  
  <HTMLCodeStyleSettings>
    <option name="HTML_ATTRIBUTE_WRAP" value="2" />
    <option name="HTML_ALIGN_TEXT" value="false" />
  </HTMLCodeStyleSettings>
  
  <JSCodeStyleSettings>
    <option name="INDENT_CHAINED_CALLS" value="true" />
    <option name="SPACES_WITHIN_OBJECT_LITERAL_BRACES" value="true" />
  </JSCodeStyleSettings>
</code_scheme>
```

---

## Part 6: Build-Time Guards

### 6.1 React to Violations in Development

Add to `src/styles/Styles.html` or global init:

```javascript
/**
 * Development-only: Warn about inline styles
 */
if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
  // Watch for inline style mutations
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
        const el = mutation.target;
        if (el.style && el.style.length > 0 && !el.hasAttribute('data-bind')) {
          console.warn(
            '⚠️ Inline style detected on element:',
            el,
            'Consider extracting to CSS class'
          );
        }
      }
    });
  });
  
  // Observe body for inline style changes
  if (document.body) {
    observer.observe(document.body, {
      attributes: true,
      subtree: true,
      attributeFilter: ['style']
    });
  }
}
```

### 6.2 Banner/Warning on Page Load

```javascript
// Show banner if dev detected violations
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    const violations = document.querySelectorAll('[style]');
    const seriousViolations = Array.from(violations).filter(
      el => !el.hasAttribute('data-bind') && el.offsetWidth > 0
    );
    
    if (seriousViolations.length > 10) {
      console.warn(
        `⚠️ Found ${seriousViolations.length} elements with inline styles. ` +
        'Run npm run audit:inline-styles to see details.'
      );
    }
  });
}
```

---

## Part 7: Quick Start Guide

### 15-Minute Setup

```bash
# 1. Install dependencies (5 min)
npm install --save-dev \
  eslint \
  eslint-plugin-no-inline-styles \
  husky \
  lint-staged

# 2. Copy configs (3 min)
cp .eslintrc.mjs.example .eslintrc.mjs
cp scripts/hooks/pre-commit-checks.sh scripts/hooks/
chmod +x scripts/hooks/pre-commit-checks.sh

# 3. Initialize husky (2 min)
npx husky install
npx husky add .husky/pre-commit "bash scripts/hooks/pre-commit-checks.sh"

# 4. Copy audit scripts (5 min)
cp scripts/audit-*.mjs scripts/

# 5. Test (1 min)
npm run lint
npm run audit:all
```

### Daily Workflow

```bash
# Before committing
npm run lint:fix           # Auto-fix ESLint issues
npm run audit:all           # Run all audits

# If audits pass
git add .
git commit -m "feat: add new feature"
# Pre-commit hooks run automatically

# If audits fail
# Fix issues, then commit again
```

### Weekly Workflow

```bash
# Monday: Check standards compliance
npm run audit:all

# Generate report
npm run audit:all > standards-report.txt

# Share with team
```

---

## Part 8: Advanced Enforcement

### 8.1 Feature Flags for Gradual Rollout

```javascript
// config/features.js
const FEATURES = {
  ENFORCE_INLINE_STYLES: process.env.NODE_ENV === 'production',
  ENFORCE_FILE_LENGTH: process.env.NODE_ENV === 'production',
  ENFORCE_FORM_PATTERN: false, // Opt-in during migration
};

export default FEATURES;
```

### 8.2 Ban List for Legacy Code

```json
// .eslintignore
# Legacy files (migrate gradually)
src/views/TripDesignerView.mjs
src/panels/GearOptimizerPanel.mjs
src/panels/FavouritesPanel.mjs

# Ignore these until Week 5 migration
!src/views/TripDesignerView.mjs
!src/panels/GearOptimizerPanel.mjs
!src/panels/FavouritesPanel.mjs
```

Gradually remove from ignore list as you migrate.

### 8.3 Automated Refactoring

Create `scripts/refactor-inline-styles.mjs`:

```javascript
/**
 * Automated refactoring: Extract common inline styles to CSS
 * WARNING: Review all changes before committing
 */

// Detect common inline style patterns
const PATTERNS = [
  {
    name: 'card',
    pattern: /display\s*:\s*flex[^;]*align-items\s*:\s*center[^;]*gap\s*:\s*(\d+)px/,
    css: '.ul-card-row { display: flex; align-items: center; gap: $1px; }'
  },
  {
    name: 'button',
    pattern: /padding\s*:\s*(\d+)px\s+(\d+)px[^;]*border-radius\s*:\s*(\d+)px/,
    css: '.ul-btn-standard { padding: $1px $2px; border-radius: $3px; }'
  }
];

// Scan files, suggest replacements, generate CSS
```

---

## Part 9: Monitoring & Metrics

### 9.1 Track Compliance Over Time

Create `scripts/generate-standards-report.mjs`:

```javascript
import { execSync } from 'child_process';

function runAudit(name, command) {
  try {
    const output = execSync(command, { encoding: 'utf-8' });
    return { name, passed: true, output };
  } catch (error) {
    return { name, passed: false, output: error.stdout };
  }
}

const audits = [
  runAudit('Inline Styles', 'npm run audit:inline-styles'),
  runAudit('God Files', 'npm run audit:god-files'),
  runAudit('Form Patterns', 'npm run audit:forms'),
  runAudit('Accessibility', 'npm run audit:a11y')
];

// Generate markdown report
const report = audits.map(a => `
### ${a.name}
${a.passed ? '✓ PASSED' : '❌ FAILED'}
\`\`\`
${a.output}
\`\`\`
`).join('\n');

console.log('# UI Standards Report\n' + report);
```

### 9.2 PR Comment Automation

Already shown in GitHub Actions (Part 3.1).

---

## Part 10: Troubleshooting

### Common Issues

**Issue 1: ESLint false positives for inline styles**
```javascript
// Fix: Add exception in .eslintrc.mjs
'no-inline-styles': ['error', {
  exceptions: [
    'data-bind', // Allow your framework's bindings
    'animation'  // Allow animation styles
  ]
}]
```

**Issue 2: Pre-commit hook too slow**
```bash
# Fix: Use lint-staged (only check staged files)
npm install --save-dev lint-staged

# package.json
{
  "lint-staged": {
    "src/**/*.{mjs,js}": "eslint --fix"
  }
}
```

**Issue 3: Legacy files fail audits**
```bash
# Fix: Add to .eslintignore during migration
echo "src/views/TripDesignerView.mjs" >> .eslintignore

# Migrate incrementally, then remove from ignore list
```

---

## Success Checklist

- [ ] ESLint configured with all UL rules
- [ ] Pre-commit hooks installed and working
- [ ] CI pipeline runs audits on every PR
- [ ] IDE shows inline errors for violations
- [ ] Team trained on standards
- [ ] 80%+ inline styles eliminated
- [ ] 0 god files (> 1000 lines)
- [ ] 100% new code uses patterns
- [ ] Quarterly audit scheduled

---

## Resources

- **ESLint docs:** https://eslint.org
- **Husky:** https://typicode.github.io/husky/
- **lint-staged:** https://github.com/okonet/lint-staged
- **GitHub Actions:** https://docs.github.com/en/actions

---

**Next:** After setup, create a pilot feature using the new standards to validate the tooling works end-to-end.