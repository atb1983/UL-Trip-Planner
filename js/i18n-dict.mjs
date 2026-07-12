/**
 * js/i18n-dict.mjs — Phase 57 (canonical source).
 * ──────────────────────────────────────────────────────────────
 * i18n catalog source-of-truth for the SPA host (Dialog.html) + the
 * 5 GAS-injected Onboarding/* fragments. Decoupled from Dialog.html in
 * Phase 57 to harden against the malformed-entry + duplicate-insertion
 * failure mode observed in the Phase 56 PR-N2 cycle (2 duplicated
 * comment blocks + 1 zero-indented key line left as articulacts of
 * the multi-str_replace cycle — cleaned up in Phase 57 PR-N as the
 * "extraction cleanup tax"; all 50 key values preserved verbatim so
 * runtime behavior is unchanged). Centralizing future additions in
 * one ESM module makes the inline-script surface zero-tolerance for
 * typos.
 *
 * Consumed by Dialog.html via:
 *   `import TD_ATTR_BRIDGE_DICT from '/js/i18n-dict.mjs';`
 * then passed to applyI18nBridge / lookupKey in js/i18n-bridge.mjs,
 * and to window.globalT / window.globalReapplyI18n on DOMContentLoaded
 * + each [data-locale-target="toggle"] click.
 *
 * Dict contract: flat-key under each locale sub-object, string values.
 * `en: {}` MUST have the same key set as `es: {}` (50 keys each). The
 * walker (js/i18n-bridge.mjs::lookupKey) falls back to `en` when the
 * active locale is missing a key, and to the RAW key as last resort.
 *
 * {count} / {proCount} placeholder values interpolate from
 * el.dataset.count / el.dataset.proCount at resolve-time. See the
 * COORDINATION CONTRACT comment in Dialog.html + js/i18n-bridge.mjs.
 *
 * LOCALE persistence: 'en' | 'es' from localStorage.td_locale, default
 * 'en' (Dialog.html::tdGetLocale).
 *
 * CANONICAL-SOURCE-MIRROR invariant: this file lives at
 * js/i18n-dict.mjs. The runtime copy at public/js/i18n-dict.mjs MUST
 * stay byte-identical via `npm run sync:esm` (parity script) +
 * vite.config.mjs staticFilesPlugin recursive `js/` walker.
 */

const TD_ATTR_BRIDGE_DICT = {
  en: {
    'dashboard.userPill.tooltip': 'Account & System Status',
    'logic.tuner.loading': 'Loading…',
    'logic.tuner.loadingRule': 'Loading rule…',
    // Phase 56 PR-N2 cleanup tax: the 2 `logic.tuner.*` keys above were added
    // so Spanish users (localStorage.td_locale='es') stop seeing hardcoded
    // English on every gear-rule open (see ARCHITECTURE.md §17.4 entry).
    'dashboard.userPill.ariaLabel': 'Account & System Status',
    'dashboard.statusBadge.location': 'Home location status',
    'dashboard.statusBadge.connection': 'Server connection status',
    'dashboard.title': 'TRIP DASHBOARD',
    'dashboard.subtext': 'Your next adventure, planned.',
    // Phase 53+53b i18n forward-compat: the keys below (13 Phase 53
    // + 4 Phase 53b) carry textContent-walker strings used by
    // Onboarding_Welcome.html (globalSetPresetMode +
    // _buildPresetInfoPanelHTML + the Basic/Pro preset card titles/
    // descriptions in both the wizard AND the welcome-back dialog).
    // The current js/i18n-bridge.mjs walker only resolves the 4
    // attribute hooks, not plain [data-i18n] textContent — so these
    // entries are a CONTRACT update, not a behavior change. They'll
    // activate when a future PR extends the walker to walk
    // textContent. The {count} / {proCount} placeholders follow the
    // t(key, vars) convention from the auth pages' i18n helper
    // (Landing.html + Auth/{Login,ForgotPassword,ResetPassword}.html).
    'onboarding.welcome.basic.options.desc': 'The basic workspace will be configured and recommended gear setup will be automatically imported.',
    // Phase 53b i18n forward-compat: these 4 keys are used by both
    // the wizard (showImportSampleDataDialog) AND the welcome-back
    // dialog (showWelcomeBackDialog) for the Basic/Pro preset card
    // titles + descriptions. Today the welcome-back dialog had the
    // data-i18n attrs but the wizard didn't — Phase 53b adds them
    // to the wizard for consistency (and the dict for forward-compat
    // — see the COORDINATION CONTRACT comment at the top of
    // TD_ATTR_BRIDGE_DICT for the walker contract).
    'onboarding.welcome.basic.title': 'Basic Version',
    'onboarding.welcome.basic.desc': 'Simpler workspace with core plugins enabled: Activities, Insights, Travel Tips, and History.',
    'onboarding.welcome.pro.title': 'Pro Version',
    'onboarding.welcome.pro.desc': 'Full-featured workspace enabling all advanced plugins including Celestial, Lunar, and Packwizard.',
    'onboarding.welcome.cta.continue': 'Continue',
    'onboarding.welcome.pro.options.desc': 'Choose how you want to initialize your gear repository for the Pro workspace preset:',
    'onboarding.welcome.pro.options.importCta': 'Import Recommended Data',
    'onboarding.welcome.pro.options.scratchCta': 'Start with a Blank Database',
    'onboarding.presetInfo.unavailable.title': 'Plugin catalog unavailable',
    'onboarding.presetInfo.unavailable.hint': 'Try reloading the page.',
    'onboarding.presetInfo.title.pro': 'Pro Workspace',
    'onboarding.presetInfo.title.basic': 'Basic Workspace',
    'onboarding.presetInfo.subtitle.pro': '{count} plugins enabled',
    'onboarding.presetInfo.subtitle.basic': '{count} enabled • {proCount} Pro-only',
    'onboarding.presetInfo.section.enabled': 'Enabled',
    'onboarding.presetInfo.section.proOnly': 'Pro Only — upgrade to unlock',
    // Phase 53d: the 19 keys below are the pre-existing static-HTML
    // onboarding strings that were forward-compat only before the
    // textContent walker landed. They're needed for the welcome dialog,
    // the 4-step wizard (all 4 steps), and the welcome-back dialog to
    // translate fully in Spanish. Modal titles + the OK/confirmation
    // buttons are also here so call-sites can resolve them via
    // `window.globalT('onboarding.welcome.modalTitle.fresh')` etc.
    'onboarding.welcome.modalTitle.welcomeBack': 'WELCOME BACK',
    'onboarding.welcome.modalTitle.fresh': 'WELCOME TO TRIP DIALED APP',
    // Welcome-back dialog (single-screen for users with existing data).
    'onboarding.welcomeBack.subtitle': 'Great to see you again. Choose your workspace preset before we launch.',
    'onboarding.welcomeBack.ok': "OK, Let's Go!",
    // Phase 60 PR-N: recovery nudge when the 5-second boot safety net
    // fires. Tone matches the existing welcome-onboard voice (helpful,
    // brief, no alarm). Mirrored in the `es` block below.
    'onboarding.recovery.toast': 'Recovered from a slow boot. If anything looks off, try reloading the page.',
    // Wizard step 1: preset picker.
    'onboarding.welcome.fresh.subtitle': 'To get you started, choose your workspace preset and initialize your libraries.',
    // Wizard step 2: import progress.
    'onboarding.welcome.importing.title': 'Importing Gear Systems',
    'onboarding.welcome.importing.initial': 'Initializing...',
    // Wizard step 3: gear closet picker (3 options + status texts).
    'onboarding.welcome.gearCloset.title': 'Fill Your Gear Closet',
    'onboarding.welcome.gearCloset.subtitle': 'Your core rules are set! Now choose how to populate your gear repository.',
    'onboarding.welcome.gearCloset.recommended': 'RECOMMENDED',
    'onboarding.welcome.gearCloset.sample.title': 'Use Sample Data',
    'onboarding.welcome.gearCloset.sample.desc': "Import atb1983's curated ultralight pack (~200 items). Perfect for getting started right away.",
    'onboarding.welcome.gearCloset.import.title': 'Import from Pack Wizard / CSV',
    'onboarding.welcome.gearCloset.import.desc': 'Opens the file picker so you can drop in a PackWizard.com CSV/JSON, or your own gear list, right now.',
    'onboarding.welcome.gearCloset.empty.title': 'Start Empty',
    'onboarding.welcome.gearCloset.empty.desc': 'Begin with an empty closet. You can add items manually or import later.',
    'onboarding.welcome.gearLoading': 'Loading gear\u2026',
    // Wizard step 4: success screen.
    'onboarding.welcome.success.title': 'Setup Complete!',
    'onboarding.welcome.success.ok': "OK, Let's Go!",
    // Phase 53d (call-site helpers): the 3 keys below resolve the
    // hardcoded English strings still embedded in
    // Onboarding_Welcome.html's DOM markup. The "?" button's
    // title/aria-label wrap as data-i18n-* on the button itself;
    // the popover Close button's aria-label wraps as
    // data-i18n-aria-label="common.close". Both are resolved by the
    // walker, no JS-scope lookup needed. Keep the button title +
    // aria-label text identical for sighted/title-tooltip vs screen
    // reader audience consistency (Spanish button is intentionally
    // identical to its English counterpart string-wise — different
    // translation would confuse users who relocale mid-session).
    'common.close': 'Close',
    'onboarding.presetInfo.button.title': 'See all plugins in this preset',
    'onboarding.presetInfo.button.ariaLabel': 'See all plugins in this preset',
    // Phase 54: locale.* keys for the floating language badge in the
    // .floating-support-cluster. Mirror the canonical strings in
    // Auth/Login.html's locale dict (same keys, same en/es flip
    // pattern: current=Spanish when target=English on es mode).
    'locale.current': 'English',
    'locale.target': 'Español',
    'locale.switch': 'Switch interface language',
  },
  es: {
    'dashboard.userPill.tooltip': 'Estado de cuenta y del sistema',
    'logic.tuner.loading': 'Cargando…',
    'logic.tuner.loadingRule': 'Cargando regla…',
    'dashboard.userPill.ariaLabel': 'Estado de cuenta y del sistema',
    'dashboard.statusBadge.location': 'Estado de la ubicación',
    'dashboard.statusBadge.connection': 'Estado de la conexión',
    'dashboard.title': 'PANEL DE VIAJE',
    'dashboard.subtext': 'Tu próxima aventura, planificada.',        // Spanish translations of the 13 onboarding textContent keys above.
        // Placeholders {count} / {proCount} interpolate at
    // resolve-time once the textContent walker lands (the walker MUST
    // also read el.dataset.count / el.dataset.proCount — see the
    // COORDINATION CONTRACT comment at the top of TD_ATTR_BRIDGE_DICT).
    'onboarding.welcome.basic.options.desc': 'Se configurará el espacio de trabajo básico y se importará automáticamente la configuración de equipo recomendada.',
    // Spanish translations of the 4 Basic/Pro preset card keys above.
    'onboarding.welcome.basic.title': 'Versión básica',
    // "Insights" kept as English brand name (it's a plugin tile in
    // the app, not a generic word — see Component_PluginsManager.html).
    'onboarding.welcome.basic.desc': 'Espacio de trabajo más simple con los plugins principales habilitados: Actividades, Insights, Consejos de viaje e Historial.',
    'onboarding.welcome.pro.title': 'Versión Pro',
    // "que habilitan" (plural) to agree with "los plugins avanzados".
    'onboarding.welcome.pro.desc': 'Espacio de trabajo con todas las funciones que habilitan los plugins avanzados, incluyendo Celestial, Lunar y Packwizard.',
    'onboarding.welcome.cta.continue': 'Continuar',
    'onboarding.welcome.pro.options.desc': 'Elija cómo desea inicializar su repositorio de equipo para el perfil Pro:',
    'onboarding.welcome.pro.options.importCta': 'Importar datos recomendados',
    'onboarding.welcome.pro.options.scratchCta': 'Empezar con una base de datos vacía',
    'onboarding.presetInfo.unavailable.title': 'Catálogo de plugins no disponible',
    'onboarding.presetInfo.unavailable.hint': 'Intente recargar la página.',
    'onboarding.presetInfo.title.pro': 'Espacio de trabajo Pro',
    'onboarding.presetInfo.title.basic': 'Espacio de trabajo básico',
    'onboarding.presetInfo.subtitle.pro': '{count} plugins habilitados',
    'onboarding.presetInfo.subtitle.basic': '{count} habilitados • {proCount} solo Pro',
    'onboarding.presetInfo.section.enabled': 'Habilitados',
    'onboarding.presetInfo.section.proOnly': 'Solo Pro — actualice para desbloquear',
    // Phase 53d Spanish translations for the 19 onboarding keys
    // above. Calibrated against the existing `dashboard.*` es style +
    // the earlier Phase 53 catalog. Native-speaker signoff is the
    // standard precondition (see §17.4 Phase 53 Spanish review note).
    'onboarding.welcome.modalTitle.welcomeBack': 'BIENVENIDO DE NUEVO',
    'onboarding.welcome.modalTitle.fresh': 'BIENVENIDO A TRIP DIALED APP',
    'onboarding.welcomeBack.subtitle': 'Qué bueno verte de nuevo. Elige tu espacio de trabajo antes de empezar.',
    'onboarding.welcomeBack.ok': '¡OK, Vamos!',
    // Phase 60 PR-N: same recovery nudge translated for Spanish users.
    'onboarding.recovery.toast': 'Recuperado de un arranque lento. Si algo se ve mal, intenta recargar la página.',
    'onboarding.welcome.fresh.subtitle': 'Para empezar, elige tu espacio de trabajo e inicializa tus bibliotecas.',
    'onboarding.welcome.importing.title': 'Importando Sistemas de Equipo',
    'onboarding.welcome.importing.initial': 'Inicializando...',
    'onboarding.welcome.gearCloset.title': 'Llena tu Armario de Equipo',
    'onboarding.welcome.gearCloset.subtitle': '¡Tus reglas principales están listas! Ahora elige cómo poblar tu repositorio de equipo.',
    'onboarding.welcome.gearCloset.recommended': 'RECOMENDADO',
    'onboarding.welcome.gearCloset.sample.title': 'Usar Datos de Muestra',
    'onboarding.welcome.gearCloset.sample.desc': 'Importa el paquete ultraligero curado de atb1983 (~200 artículos). Perfecto para empezar de inmediato.',
    'onboarding.welcome.gearCloset.import.title': 'Importar desde Pack Wizard / CSV',
    'onboarding.welcome.gearCloset.import.desc': 'Abre el selector de archivos para que puedas subir un CSV/JSON de PackWizard.com, o tu propia lista, ahora mismo.',
    'onboarding.welcome.gearCloset.empty.title': 'Empezar Vacío',
    'onboarding.welcome.gearCloset.empty.desc': 'Empieza con un armario vacío. Puedes añadir artículos manualmente o importar más tarde.',
    'onboarding.welcome.gearLoading': 'Cargando equipo\u2026',
    'onboarding.welcome.success.title': '¡Configuración Completa!',
    'onboarding.welcome.success.ok': '¡OK, Vamos!',
    // Spanish translations for the 3 call-site helpers above: the
    // popover Close button uses 'Cerrar' (standard imperative form);
    // the "?" button title and aria-label share an identical Spanish
    // string by design (see en comment).
    'common.close': 'Cerrar',
    'onboarding.presetInfo.button.title': 'Ver todos los plugins de este perfil',
    'onboarding.presetInfo.button.ariaLabel': 'Ver todos los plugins de este perfil',
    // Spanish translations for the 3 locale.* keys above: same
    // canonical flip pattern as Auth/Login.html (current=Español,
    // target=English, switch=Cambiar idioma).
    'locale.current': 'Español',
    'locale.target': 'English',
    'locale.switch': 'Cambiar idioma de la interfaz',
  },
};
export default TD_ATTR_BRIDGE_DICT;
