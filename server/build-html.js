/**
 * Build script to resolve Google Apps Script includes
 * Converts <?!= include('file') ?> to actual file contents
 */

const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const COMPONENTS_DIR = path.join(__dirname, '..');

// Ensure public directory exists
if (!fs.existsSync(PUBLIC_DIR)) {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
}

/**
 * Resolves include directives in HTML files
 */
function resolveIncludes(content, baseDir) {
  const includeRegex = /<\?!= include\('([^']+)'\); \?>/g;
  
  return content.replace(includeRegex, (match, filePath) => {
    try {
      let resolvedPath = path.join(baseDir, filePath);
      if (!fs.existsSync(resolvedPath)) {
        if (fs.existsSync(resolvedPath + '.html')) {
          resolvedPath += '.html';
        } else {
          console.warn(`Warning: Include file not found: ${filePath}`);
          return `<!-- Include not found: ${filePath} -->`;
        }
      }
      const includedContent = fs.readFileSync(resolvedPath, 'utf8');
      console.log(`  ✓ Included: ${filePath}`);
      return includedContent;
    } catch (error) {
      console.error(`Error including ${filePath}:`, error.message);
      return `<!-- Error including ${filePath} -->`;
    }
  });
}

/**
 * Process a single HTML file
 */
function processHtmlFile(inputPath, outputPath) {
  console.log(`\nProcessing: ${path.basename(inputPath)}`);
  
  let content = fs.readFileSync(inputPath, 'utf8');
  
  // Resolve includes
  content = resolveIncludes(content, COMPONENTS_DIR);
  
  // Write processed file
  fs.writeFileSync(outputPath, content, 'utf8');
  console.log(`  ✓ Output: ${outputPath}`);
}

/**
 * Main build function
 */
function build() {
  console.log('🔨 Building HTML files...\n');
  
  const filesToProcess = [
    { input: 'Dialog.html', output: 'index.html' },
    { input: 'Landing.html', output: 'landing.html' },
    { input: 'Client_Modals.html', output: 'modals.html' },
    { input: 'Client_Environment_UI.html', output: 'environment.html' },
    { input: 'Component_LogicTuner.html', output: 'logic-tuner.html' },
    { input: 'Component_ImportDialog.html', output: 'import-dialog.html' }
  ];
  
  filesToProcess.forEach(({ input, output }) => {
    const inputPath = path.join(COMPONENTS_DIR, input);
    const outputPath = path.join(PUBLIC_DIR, output);
    
    if (fs.existsSync(inputPath)) {
      processHtmlFile(inputPath, outputPath);
    } else {
      console.warn(`⚠️  Source file not found: ${input}`);
    }
  });
  
  // Copy other static assets
  console.log('\n📦 Copying static assets...');
  
  // Copy all JS files
  const jsDir = path.join(COMPONENTS_DIR, 'js');
  if (fs.existsSync(jsDir)) {
    const publicJsDir = path.join(PUBLIC_DIR, 'js');
    if (!fs.existsSync(publicJsDir)) {
      fs.mkdirSync(publicJsDir, { recursive: true });
    }
    
    const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js'));
    jsFiles.forEach(file => {
      fs.copyFileSync(
        path.join(jsDir, file),
        path.join(publicJsDir, file)
      );
      console.log(`  ✓ Copied: js/${file}`);
    });
  }
  
  // Copy ApiKeyManager.js and PluginsPresenter.js to public/
  const clientScripts = ['ApiKeyManager.js', 'PluginsPresenter.js'];
  clientScripts.forEach(file => {
    const srcPath = path.join(COMPONENTS_DIR, file);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(PUBLIC_DIR, file));
      console.log(`  ✓ Copied: ${file}`);
    }
  });
  
  // Copy CSS files
  const cssFiles = fs.readdirSync(COMPONENTS_DIR).filter(f => f.endsWith('.css') || f.endsWith('.html') && f.includes('Styles'));
  cssFiles.forEach(file => {
    if (file.includes('Styles') || file.includes('Theme') || file.includes('Typography')) {
      fs.copyFileSync(
        path.join(COMPONENTS_DIR, file),
        path.join(PUBLIC_DIR, file)
      );
      console.log(`  ✓ Copied: ${file}`);
    }
  });
  
  // Copy _redirects file if it exists
  const redirectsPath = path.join(COMPONENTS_DIR, '_redirects');
  if (fs.existsSync(redirectsPath)) {
    fs.copyFileSync(redirectsPath, path.join(PUBLIC_DIR, '_redirects'));
    console.log('  ✓ Copied: _redirects');
  }
  
  console.log('\n✅ Build complete!');
  console.log(`📁 Output directory: ${PUBLIC_DIR}`);
}

// Run build
build();