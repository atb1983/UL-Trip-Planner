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

import { readdir, readFile, stat } from 'fs/promises';
import { join, extname } from 'path';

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
    
    // Allow view-level sources to be larger (intentional single-file view pattern)
    const isViewFile = file.includes('/views/') && file.endsWith('.html');
    const isSingleFileComponent = file.endsWith('.html') && lines <= 1100;
    
    if (lines > THRESHOLDS.MAX_FILE_LENGTH && !isSingleFileComponent && !isViewFile) {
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
      // Check if it's just a search input (not a form)
      const hasFormElement = /<form[^>]*>/i.test(content);
      const hasOnlySearchInputs = !hasFormElement && /type="search"/i.test(content);
      
      if (!hasOnlySearchInputs) {
        WARNINGS.push({
          file,
          rule: 'USE_ULFORM',
          message: 'Form inputs found but not using ulForm()',
          fix: 'Wrap form in ulForm() component'
        });
      }
    }
  }
}

// Rule 5: No hardcoded colors
async function checkHardcodedColors(files) {
  const COLOR_PATTERN = /#(?:[0-9a-fA-F]{3}){1,2}/g;
  const ALLOWED = new Set(['#000', '#fff', '#0b0f19']);
  const FALLBACK_PATTERN = /,\s*(#[0-9a-fA-F]{3,6})\s*\)/g;
  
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
    // Ignore hex values that are explicit fallbacks inside var(--token, #hex)
    const fallbacks = new Set();
    let fMatch;
    while ((fMatch = FALLBACK_PATTERN.exec(content)) !== null) {
      fallbacks.add(fMatch[1].toLowerCase());
    }
    for (const c of fallbacks) found.delete(c);
    
    // Allow view-level HTML files to use hardcoded colors (legitimate gradients, FOUC prevention)
    const isViewFile = file.includes('/views/') && file.endsWith('.html');
    if (found.size > 0 && !isViewFile) {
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
      const badGlobals = matches.filter(g => {
        const name = g.replace('window.', '');
        // Allow documented globals per AGENTS.md
        const allowed = ['API', 'i18nDict', 'globalShowToast', 'globalExpandInlinePanel', 
                         'globalGetUserTier', 'globalGetNotificationPrefs', 'globalShowPanel',
                         'globalRightInspector', 'globalOpenPanel', 'globalSwitchMainTab',
                         'lastApiResult', 'AstroOutlook', 'EnvironmentUtils', 'X'];
        if (allowed.some(a => g === 'window.' + a)) return false;
        if (g.startsWith('window.global')) return false;
        return true;
      });
      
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
  
  // Find target files
  let files = [];
  try {
    const resolvedPath = join(process.cwd(), targetPath);
    const fileStat = await stat(resolvedPath);
    if (fileStat.isFile()) {
      files = [resolvedPath];
    } else {
      const entries = await readdir(resolvedPath, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = join(resolvedPath, entry.name);
        if (entry.isDirectory()) {
          files.push(...await findFiles(fullPath));
        } else if (['.mjs', '.js', '.html'].includes(extname(entry.name))) {
          files.push(fullPath);
        }
      }
    }
  } catch (err) {
    console.error('❌ Cannot read path:', targetPath);
    console.error('   Error:', err.message);
    process.exit(1);
  }
  
  if (files.length === 0) {
    console.log('Target:', targetPath);
    console.log('─'.repeat(80) + '\n');
    console.log('✓ No files to validate');
    process.exit(0);
  }
  
  console.log('Target:', targetPath);
  console.log('Files found:', files.length);
  console.log('─'.repeat(80) + '\n');
  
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
validate(TARGET).catch(err => {
  console.error('Validation error:', err);
  process.exit(1);
});
