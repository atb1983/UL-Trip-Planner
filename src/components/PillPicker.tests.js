/**
 * PillPicker.tests.js — Unit tests for Canonical PillPicker component.
 * ====================================================================
 * Run: node src/components/PillPicker.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const SRC = fs.readFileSync(path.join(__dirname, 'PillPicker.mjs'), 'utf8');

function createEnv() {
  const sandbox = {
    window: {},
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {}
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  return sandbox;
}

async function run() {
  const t = new SimpleTester();

  await t.group('PillPicker.renderHtml()', (t) => {
    const env = createEnv();
    const PillPicker = env.window.PillPicker;

    t.assert(typeof PillPicker === 'object', 'PillPicker is exported on window');
    t.assert(typeof PillPicker.renderHtml === 'function', 'PillPicker.renderHtml is a function');

    // Options type
    const htmlOpt = PillPicker.renderHtml({
      id: 'test-act',
      label: 'Activity',
      icon: '🏔️',
      value: 'hiking',
      displayValue: 'Hiking',
      type: 'options',
      options: [
        { value: 'hiking', label: 'Hiking', icon: '🏔️', desc: 'Moderate pace' },
        { value: 'running', label: 'Running', icon: '🏃', desc: 'High pace' }
      ]
    });

    t.assert(htmlOpt.includes('id="test-act-wrap"'), 'renders wrap with id');
    t.assert(htmlOpt.includes('class="td-pill-btn"'), 'renders pill button');
    t.assert(htmlOpt.includes('class="td-pill-ico"'), 'renders icon');
    t.assert(htmlOpt.includes('Hiking</span>'), 'renders display value');
    t.assert(htmlOpt.includes('data-opt-val="hiking"'), 'renders option cards');

    // Slider type
    const htmlSlider = PillPicker.renderHtml({
      id: 'test-temp',
      label: 'Temp',
      icon: '🌡️',
      value: 5,
      displayValue: '5°C',
      type: 'slider',
      slider: {
        min: -5,
        max: 25,
        unit: '°C',
        presets: [{ value: 0, label: 'Freezing' }, { value: 15, label: 'Mild' }]
      }
    });

    t.assert(htmlSlider.includes('class="td-pill-slider-input"'), 'renders slider input');
    t.assert(htmlSlider.includes('data-preset-val="0"'), 'renders preset buttons');
  });

  await t.group('PillPicker.init() lifecycle and methods', (t) => {
    const env = createEnv();
    const PillPicker = env.window.PillPicker;

    let changeVal = null;
    const mockWrap = {
      id: 'my-picker-wrap',
      contains: () => true,
      querySelector: (sel) => {
        if (sel === '.td-pill-btn') return {
          classList: { add: () => {}, remove: () => {}, toggle: () => {} },
          setAttribute: () => {},
          addEventListener: () => {},
          removeEventListener: () => {}
        };
        if (sel === '.td-pill-popover') return {
          classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false }
        };
        if (sel === '.td-pill-val') return { textContent: '' };
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {}
    };

    const inst = PillPicker.init(mockWrap, {
      id: 'my-picker',
      value: 'hiking',
      onChange: (val) => { changeVal = val; }
    });

    t.assert(typeof inst === 'object', 'init returns instance API');
    t.assert(inst.getValue() === 'hiking', 'getValue returns initial value');

    inst.setValue('running', 'Trail Running');
    t.assert(inst.getValue() === 'running', 'setValue updates internal value');
    t.assert(changeVal === 'running', 'onChange callback triggered with new value');
    t.assert(typeof inst.destroy === 'function', 'destroy method is exposed');
  });

  const ok = t.report();
  process.exit(ok ? 0 : 1);
}

run();
