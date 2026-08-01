'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
const present = (source, marker, label) => {
  if (!source.includes(marker)) throw new Error(label + ' is missing ' + marker);
};
const absent = (source, marker, label) => {
  if (source.includes(marker)) throw new Error(label + ' unexpectedly contains ' + marker);
};

const component = read('src/components/Preferences.html');
const dictionary = read('js/i18n-dict.mjs');
const englishDictionary = dictionary.slice(dictionary.indexOf('\n  en: {'), dictionary.indexOf('\n  es: {'));
const spanishDictionary = dictionary.slice(dictionary.indexOf('\n  es: {'));
let checks = 0;
const checkPresent = (source, marker, label) => {
  present(source, marker, label);
  checks += 1;
};
const checkAbsent = (source, marker, label) => {
  absent(source, marker, label);
  checks += 1;
};
const rendererStart = component.indexOf('function getCondensedMarkup()');
const rendererEnd = component.indexOf('window.getMarkup = getMarkup;', rendererStart);
if (rendererStart < 0 || rendererEnd < 0) {
  throw new Error('Could not isolate getCondensedMarkup()');
}
const renderer = component.slice(rendererStart, rendererEnd);

[
  ['<section class="pref-condensed-hero"', 'canonical condensed hero'],
  ['class="pref-condensed-stats"', 'condensed summary stats'],
  ['class="panel-btn panel-btn-primary panel-open-full-btn pref-condensed-expand"', 'canonical full-settings CTA'],
  ['data-pref-expand', 'full-settings interaction hook'],
  ['data-pref-chip', 'quick-jump interaction hook'],
  ['class="pref-chip', 'canonical quick-jump chip'],
  ['data-i18n="preferences.condensed.workspace"', 'workspace i18n hook'],
  ['data-i18n="preferences.condensed.apiKeysReady"', 'API-key stat i18n hook'],
  ['data-i18n="preferences.condensed.extensions"', 'extensions stat i18n hook'],
  ['class="pref-condensed-api-status"', 'API status summary'],
].forEach(([marker, label]) => checkPresent(component, marker, label));

checkAbsent(renderer, 'style="', 'condensed renderer inline styles');
[
  "'preferences.condensed.workspace':",
  "'preferences.condensed.apiKeysReady':",
  "'preferences.condensed.extensions':",
  "'preferences.condensed.ready':",
  "'preferences.condensed.partial':",
  "'preferences.condensed.add':"
].forEach((marker) => {
  checkPresent(englishDictionary, marker, 'English compact Preferences translations');
  checkPresent(spanishDictionary, marker, 'Spanish compact Preferences translations');
});

console.log('PreferencesCondensed.tests.js: ' + checks + ' passed, 0 failed');
