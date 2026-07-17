/**
 * js/i18n-dict.mjs — Phase 57 (canonical source).
 * ──────────────────────────────────────────────────────────────
 * i18n catalog source-of-truth for the SPA host (Dialog.html) + the
 * 5 GAS-injected src/onboarding/* fragments. Decoupled from Dialog.html in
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
      'briefing.checkGear': '🎒 CHECK YOUR GEAR →',
    // D.10 PR-N — Hero More-actions dropdown
    'dashboard.hero.action.more': 'More actions',
    // D.9 PR-N — Hero Details toggle
    'dashboard.hero.toggle.details': 'Details',
    // PR-N — Custom activity labels (designer.what section)
    'designer.what.activity.custom': 'Custom',
    'designer.what.customHint': 'Name your activity and pick the closest intensity profile — hydration, energy, and gear calculations use this multiplier.',
      'briefing.empty': 'No briefing data yet — fill in your trip details to generate one.',
      'briefing.error': "Couldn't load briefing. Check your connection and try again.",
      'briefing.retry': 'Retry',
      'journal.welcomeTitle': 'Your trail journal',
      'journal.startWriting': 'Start writing',
      'journal.autosave.saved': 'Saved',
      'journal.autosave.saving': 'Saving…',
      'journal.autosave.unsaved': 'Unsaved',
      'dashboard.continueTrip': '▶ Continue My Trip',
      'dashboard.tooltip.continueTrip': 'Pick up where you left off.',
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
    // (src/views/Landing.html + Auth/{Login,ForgotPassword,ResetPassword}.html).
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
    'onboarding.welcome.basic.feature1': 'Activities & Insights',
    'onboarding.welcome.basic.feature2': 'Travel Tips & History',
    'onboarding.welcome.basic.feature3': 'Weather & Geolocation',
    'onboarding.welcome.pro.title': 'Pro Version',
    'onboarding.welcome.pro.desc': 'Full-featured workspace enabling all advanced plugins including Celestial, Lunar, and Packwizard.',
    'onboarding.welcome.pro.feature1': 'Everything in Basic',
    'onboarding.welcome.pro.feature2': 'Celestial, Lunar & Sky',
    'onboarding.welcome.pro.feature3': 'Pack Wizard, Map & Gear Inventory',
    'onboarding.welcome.pro.feature4': 'Inspiration & Sponsors',
    'onboarding.welcome.cta.continue': 'Continue',
    'onboarding.welcome.pro.options.desc': 'Choose how you want to initialize your gear repository for the Pro workspace preset:',
    'onboarding.welcome.pro.options.importCta': 'Import Recommended Data',
    'onboarding.welcome.pro.options.scratchCta': 'Start with a Blank Database',
    'onboarding.presetInfo.unavailable.title': 'Extension catalog unavailable',
    'onboarding.presetInfo.unavailable.hint': 'Try reloading the page.',
    'onboarding.presetInfo.title.pro': 'Pro Workspace',
    'onboarding.presetInfo.title.basic': 'Basic Workspace',
    'onboarding.presetInfo.subtitle.pro': '{count} plugins enabled',
    'onboarding.presetInfo.subtitle.basic': '{count} enabled • {proCount} Pro-only',
    'onboarding.presetInfo.section.enabled': 'Enabled',
    'onboarding.presetInfo.section.proOnly': 'Pro Only — upgrade to unlock',
    'onboarding.presetInfo.seeDetails': 'See details',
    'onboarding.presetInfo.hideDetails': 'Hide details',
    'onboarding.presetInfo.toggleAriaLabel': 'See details for this workspace preset',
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
    // Phase 54: locale.* keys for the floating language badge in the
    // .floating-support-cluster. Mirror the canonical strings in
    // src/auth/Login.html's locale dict (same keys, same en/es flip
    // pattern: current=Spanish when target=English on es mode).
    'locale.current': 'English',
    'locale.target': 'Español',
    'locale.switch': 'Switch interface language',
    // Phase 97 PR-N: BMC badge + aria-label translations for the
    // #floating-bmc-widget in src/views/index-shell.html. The canonical
    // `bmc.aria` strings are borrowed from src/auth/Login.html (line 1311)
    // + src/auth/ResetPassword.html + src/auth/ForgotPassword.html (same key,
    // same translation). `bmc.badge` is the inner "Buy me a coffee"
    // text introduced in src/new_onboarding/Onboarding_Home.html:535
    // (data-i18n="bmc.badge"). Without these keys, the i18n walker
    // silently falls back to the HTML textContent (English only),
    // leaving Spanish users with an un-translated badge — a minor
    // i18n regression vs the previous broken-pill bug. Native-speaker
    // signoff is the standard precondition (see §17.4 Phase 53
    // Spanish review note).
    'bmc.aria': 'Support the project \u2014 Buy Me a Coffee (opens in new tab)',
    'bmc.badge': 'Support my work',
    // Phase 99 PR-N: 6 dashboard tooltip translations closing the UX
    // audit P0 HIGH finding. Each tooltipped control now resolves via
    // the i18n walker on DOMContentLoaded, so Spanish users get
    // translated hover hints instead of hardcoded English. The walker
    // resolves the textContent of the [data-i18n] element, so placing
    // the attribute on the .custom-tooltip div itself (not on a
    // child span) is intentional — the inner text is the tooltip
    // body and that's what gets translated. Native-speaker signoff
    // is the standard precondition (see §17.4 Phase 53 Spanish
    // review note).
    'dashboard.tooltip.locationNotSet': 'Home location not set. Click to set with GPS.',
    'dashboard.tooltip.locationIsSet': 'Home location is set. Click to change.',
    'dashboard.tooltip.checkingConnection': 'Checking connection\u2026',
    // Phase 103 PR-N: initial fallback text for the NEW 3rd status
    // badge (network status). The text is overwritten dynamically by
    // globalUpdateStatusBadges() based on the actual network state
    // (online/4g/3g/2g/offline), so this is the static pre-JS render
    // value + the i18n walker fallback. Mirrors the
    // dashboard.tooltip.checkingConnection pattern.
    'dashboard.tooltip.dataStatus': 'Network status',
    'dashboard.statusBadge.data': 'Network status',
    'dashboard.statusBadge.notifications': 'Notifications',
    'dashboard.tooltip.notifications': 'Notification preferences',
    'dashboard.tooltip.newTrip': 'Begin a new adventure plan.',
    'dashboard.tooltip.history': 'View and manage your past trip logs.',
    'dashboard.tooltip.favourites': 'Browse your saved destinations.',
    'dashboard.tooltip.plugins': 'Toggle workspace modules.',
    'preferences.tier.switchedToBasic': 'Switched to 👤 Basic mode.',
    'preferences.tier.switchedToPro': 'Switched to ⭐ Pro mode.',
    // Phase 104 PR-N — geolocation prompt for home location. 12 new keys
    // (confirmation dialog + 5 toast variants + the tooltip update above).
    // Calibrated against the existing dashboard.* en voice (imperative,
    // action-oriented). The confirmation dialog mirrors the existing
    // globalShowConfirmDialog(title, body, allowLabel, cancelLabel, ...)
    // contract used by the active-trip-delete + new-trip dialogs.
    'dashboard.location.confirm.title': 'SET HOME LOCATION?',
    'dashboard.location.confirm.desc': "Use your device's GPS to set your home location? This personalises forecasts and daylight tracking.",
    'dashboard.location.confirm.allow': 'ALLOW',
    'dashboard.location.confirm.cancel': 'NOT NOW',
    'dashboard.location.toast.supported': 'Geolocation is not supported in this browser.',
    'dashboard.location.toast.requesting': 'Requesting GPS location…',
    'dashboard.location.toast.success': 'Home location saved successfully.',
    'dashboard.location.toast.errGeneral': "Couldn't get your location.",
    'dashboard.location.toast.errDenied': 'Location permission denied. Enable it in your browser settings.',
    'dashboard.location.toast.errUnavail': 'Location unavailable. Try again outdoors.',
    'dashboard.location.toast.errTimeout': 'Location request timed out. Try again.',
    // Phase 106 PR-N: dashboard sponsor slideshow (src/components/SponsorSlideshow.html).
    // 6 keys cover the widget chrome + CTA + a11y labels for the
    // prev/next arrow controls. Mirrored in the `es` block below.
    'sponsorSlideshow.pill': 'SPONSORED',
    'sponsorSlideshow.featured': 'FEATURED',
    'sponsorSlideshow.cta': 'Shop Now',
    'sponsorSlideshow.pin': 'Pin — lock position and size',
    'sponsorSlideshow.unpin': 'Unpin — allow dragging',
    'sponsorSlideshow.empty': 'No active sponsors yet.',
    'sponsorSlideshow.prev': 'Previous slide',
    'sponsorSlideshow.next': 'Next slide',
    // Phase 107 PR-N: shared FloatingWidget component (src/components/FloatingWidget.html).
    // Generic pin/unpin tooltip strings — reusable by any floating widget
    // that includes FloatingWidget. Mirrored in the `es` block below.
    'floatingWidget.pin': 'Pin — lock position and size',
    'floatingWidget.unpin': 'Unpin — allow dragging',
    // Phase 138 PR-N: tooltip strings for the collapse / restore button on
    // every floating widget. Set by `_ensureCollapseButton` + `toggleCollapse`
    // in src/components/FloatingWidget.html. Calibrated against the existing
    // floatingWidget.pin voice ("action — description" pattern). Mirrored
    // in the `es` block below. Native-speaker signoff is the standard
    // precondition (see §17.4 Phase 53 Spanish review note).
    'floatingWidget.collapse': 'Collapse to header bar',
    'floatingWidget.restore': 'Restore full widget',
    // Phase 107 PR-N: notification center panel (globalOpenNotificationCenter
    // in src/new_onboarding/Onboarding_Home.html). The bell badge opens a
    // shared-modal showing browser notification history with dismiss controls.
    'notificationCenter.title': 'NOTIFICATION CENTER',
    'notificationCenter.emptyTitle': 'No notifications yet',
    'notificationCenter.emptyDesc': 'They\u2019ll appear here when Trip Dialed alerts you about trips, weather, and celestial events.',
    'notificationCenter.dismiss': 'Dismiss',
    'notificationCenter.dismissAll': 'Dismiss All',
    'notificationCenter.time.justNow': 'Just now',
    'notificationCenter.time.minAgo': '{n}m ago',
    'notificationCenter.time.hourAgo': '{n}h ago',
    'notificationCenter.time.dayAgo': '{n}d ago',
    // Phase 141 PR-N (Upsell): unified Pro upsell strip
    'preferences.upsell.shared.ctaTitle': 'Unlock <span class="upsell-cta-plus">more</span> with Pro',
    'preferences.upsell.shared.upgradeCta': '✨ Upgrade to Pro',
    'preferences.upsell.plugins.title': '📦 Pro plugins you’re missing',
    'preferences.upsell.plugins.body':  'Power-user extensions (DeepBriefing, SponsorDeck, VendorSync) live behind Pro. Upgrade to compose a trip planner that fits your exact workflow.',
    'preferences.upsell.notifications.title': '🔔 Smart alerts you’re missing',
    'preferences.upsell.notifications.body':  'Storm-window pings, gear-failure correlates, and lunar dark-mode nudges are Pro-only. Stay ahead — never after.',
    'preferences.upsell.inspiration.title': '🚀 Trip inspiration you’re missing',
    'preferences.upsell.inspiration.body':  'Curated regional lookbooks, seasonal wildcards, and untransacted invites from destinations near you — all behind Pro.',
    // Phase 142 PR-N (Quick-Jump + tier microcopy)
    'preferences.quickjump.preferences': 'General',
    'preferences.quickjump.plugins':     'Extensions',
    'preferences.quickjump.apikeys':     'API Keys',
    'preferences.quickjump.notifications': 'Notifications',
    'preferences.quickjump.inspiration': 'Inspiration',
    'preferences.quickjump.support':     'Support',
    'preferences.quickjump.network':     'Network',
    'preferences.quickjump.developer':   'Developer',
    'preferences.upsell.tier.label':     'Current plan',
    'preferences.upsell.tier.globalLine': 'Basic gets the core planner. Pro unlocks all plugins, smart alerts, and curated inspiration.',
    // Phase 148 PR-N — floating Nearest-Astronomy-Event widget
    // (src/components/FloatingNearestAstroWidget.html). 6 keys cover the
    // widget chrome (title) + 2 button i18n hooks (refresh + open) + 2
    // empty states (no events in 180d vs no home location yet). The
    // open-panel button routes to the sibling CelestialOutlookPanel via
    // window.globalOpenAstroEventsInline, so its translation mirrors
    // existing dashboard.astro.* voice (calibrated against Phase 99 +
    // Phase 103 dashboards.tooltip.* en style: imperative, brief).
    // Native-speaker signoff is the standard precondition for new es
    // entries (see §17.4 Phase 53 Spanish review note).
    'dashboard.astro.widget.title': 'NEXT SKY EVENT',
    'dashboard.astro.widget.empty': 'Quiet skies ahead — no major events detected.',
    'dashboard.astro.widget.emptyNoLoc': 'Set your home location to detect upcoming celestial events.',
    'dashboard.astro.widget.refreshAria': 'Refresh celestial events',
    'dashboard.astro.widget.openTooltip': 'Open detailed Celestial Outlook',
    'dashboard.astro.widget.openAria': 'Open detailed Celestial Outlook panel',
    // Phase 152 PR-N polish: empty-state copy for the Current Location
    // inner panel (READ STATE card when no home base is set yet).
    // Forward-compat keys today — the i18n walker currently resolves
    // only attribute hooks, not [data-i18n] textContent; the data-i18n
    // call-sites in src/controllers/ModalsController.html's
    // globalBuildCurrentLocationPanelHtml activate when the walker
    // expands to textContent (a Phase 53d-style followup). Native-
    // speaker signoff is the standard precondition for new es entries
    // (see §17.4 Phase 53 Spanish review note).
    'currentLocation.empty.headline': 'No home base set yet',
    "currentLocation.empty.sub": "Type a city, drop a pin, or use GPS \u2192",
    // Phase 156 PR-N — favourites table i18n keys (en)
    'currentLocation.fav.title': 'SAVED FAVOURITES',
    'currentLocation.fav.search': 'Search favourites…',
    'currentLocation.fav.sortNameAsc': 'Name A→Z',
    'currentLocation.fav.sortNameDesc': 'Name Z→A',
    'currentLocation.fav.sortRecent': 'Most Recent',
    'currentLocation.fav.empty': 'No saved favourites yet',
    'currentLocation.fav.emptySub': 'Save locations from the map or trip planner to see them here.',
    'currentLocation.fav.noMatch': 'No favourites match your search.',
    'currentLocation.fav.deleteSelected': 'Delete Selected',
    'currentLocation.fav.cancel': 'Cancel',
    'currentLocation.fav.deleted': 'Favourite deleted',
    'currentLocation.fav.deleteFailed': 'Failed to delete favourite',
    'currentLocation.fav.loadFailed': 'Failed to load favourites',
    'currentLocation.fav.count': 'favourite',
    'currentLocation.fav.countPlural': 'favourites',
    'currentLocation.fav.selected': 'selected',
    // Phase 156c PR-N — Add button i18n keys (en)
    'currentLocation.fav.add': 'Add',
    'currentLocation.fav.addPlaceholder': 'Search or type a name to add…',
    'currentLocation.fav.addSuccess': 'Added to favourites',
    'currentLocation.fav.addFailed': 'Failed to add favourite',
    // Phase 155 PR-N — weather widget clouds + humidity tile labels.
    // The existing weather widget keys (temp/feel/wind/condition) all use
    // _t() fallbacks and were never added to the dict; these 4 new keys
    // (2 widget + 2 skeleton) follow the same forward-compat pattern.
    'dashboard.weather.widget.clouds': 'Clouds',
    'dashboard.weather.widget.humidity': 'Humidity',
    'weather.skeleton.clouds': 'Clouds',
    'weather.skeleton.humidity': 'Humidity',
    // Phase 155b PR-N — floating mission tips widget labels.
    'dashboard.missionTips.widget.title': 'MISSION TIPS',
    'dashboard.missionTips.refresh': 'Next tip',
    'dashboard.missionTips.badge': 'ULTRALIGHT WISDOM',
  },
  es: {
      'briefing.checkGear': '🎒 REVISA TU EQUIPO →',
    // D.10 PR-N — Hero More-actions dropdown
    'dashboard.hero.action.more': 'Más acciones',
    // D.9 PR-N — Hero Details toggle
    'dashboard.hero.toggle.details': 'Detalles',
    // PR-N — Custom activity labels (designer.what section)
    'designer.what.activity.custom': 'Personalizado',
    'designer.what.customHint': 'Nombra tu actividad y elige el perfil de intensidad más cercano: los cálculos de hidratación, energía y equipo usan este multiplicador.',
      'briefing.empty': 'Aún no hay datos del briefing — completa los detalles de tu viaje para generar uno.',
      'briefing.error': 'No se pudo cargar el briefing. Verifica tu conexión e inténtalo de nuevo.',
      'briefing.retry': 'Reintentar',
      'journal.welcomeTitle': 'Tu diario de ruta',
      'journal.startWriting': 'Empezar a escribir',
      'journal.autosave.saved': 'Guardado',
      'journal.autosave.saving': 'Guardando…',
      'journal.autosave.unsaved': 'Sin guardar',
      'dashboard.continueTrip': '▶ Continuar mi viaje',
      'dashboard.tooltip.continueTrip': 'Continúa donde lo dejaste.',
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
    // the app, not a generic word — see src/components/PluginsManager.html).
    'onboarding.welcome.basic.desc': 'Espacio de trabajo más simple con los plugins principales habilitados: Actividades, Insights, Consejos de viaje e Historial.',
    'onboarding.welcome.basic.feature1': 'Actividades e Insights',
    'onboarding.welcome.basic.feature2': 'Consejos de viaje e Historial',
    'onboarding.welcome.basic.feature3': 'Clima y Geolocalización',
    'onboarding.welcome.pro.title': 'Versión Pro',
    // "que habilitan" (plural) to agree with "los plugins avanzados".
    'onboarding.welcome.pro.desc': 'Espacio de trabajo con todas las funciones que habilitan los plugins avanzados, incluyendo Celestial, Lunar y Packwizard.',
    'onboarding.welcome.pro.feature1': 'Todo lo del Básico',
    'onboarding.welcome.pro.feature2': 'Celestial, Lunar y Sky',
    'onboarding.welcome.pro.feature3': 'Pack Wizard, Mapa e Inventario de Equipo',
    'onboarding.welcome.pro.feature4': 'Inspiración y Patrocinadores',
    'onboarding.welcome.cta.continue': 'Continuar',
    'onboarding.welcome.pro.options.desc': 'Elija cómo desea inicializar su repositorio de equipo para el perfil Pro:',
    'onboarding.welcome.pro.options.importCta': 'Importar datos recomendados',
    'onboarding.welcome.pro.options.scratchCta': 'Empezar con una base de datos vacía',
    'onboarding.presetInfo.unavailable.title': 'Catálogo de extensiones no disponible',
    'onboarding.presetInfo.unavailable.hint': 'Intente recargar la página.',
    'onboarding.presetInfo.title.pro': 'Espacio de trabajo Pro',
    'onboarding.presetInfo.title.basic': 'Espacio de trabajo básico',
    'onboarding.presetInfo.subtitle.pro': '{count} plugins habilitados',
    'onboarding.presetInfo.subtitle.basic': '{count} habilitados • {proCount} solo Pro',
    'onboarding.presetInfo.section.enabled': 'Habilitados',
    'onboarding.presetInfo.section.proOnly': 'Solo Pro — actualice para desbloquear',
    'onboarding.presetInfo.seeDetails': 'Ver detalles',
    'onboarding.presetInfo.hideDetails': 'Ocultar detalles',
    'onboarding.presetInfo.toggleAriaLabel': 'Ver detalles de este espacio de trabajo',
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
    // Spanish translations for the 3 locale.* keys above: same
    // canonical flip pattern as src/auth/Login.html (current=Español,
    // target=English, switch=Cambiar idioma).
    'locale.current': 'Español',
    'locale.target': 'English',
    'locale.switch': 'Cambiar idioma de la interfaz',
    // Spanish translations for the 2 BMC keys above. bmc.aria matches
    // the canonical es string already shipped in src/auth/Login.html:1364 +
    // src/auth/ResetPassword.html:664 + src/auth/ForgotPassword.html:639
    // (same key, same translation). bmc.badge is the badge text in
    // the #floating-bmc-widget + the Onboarding_Home #bmc-corner-btn
    // (identical data-i18n hook, see Onboarding_Home.html:535).
    'bmc.aria': 'Invítame un café \u2014 Buy Me a Coffee (se abre en nueva pesta\u00f1a)',
    'bmc.badge': 'Invítame un café',
    // Spanish translations for the 6 dashboard tooltip keys above.
    // Calibrated against the existing dashboard.* es style (formal
    // "usted" → informal "tú" since the dashboard is the user's own
    // home surface; mirrors src/views/Landing.html's "Elige tu" voice from
    // Phase 53).
    'dashboard.tooltip.locationNotSet': 'Ubicación de casa no establecida. Haz clic para configurar con GPS.',
    'dashboard.tooltip.checkingConnection': 'Comprobando conexión\u2026',
    // Spanish translation for the Phase 103 PR-N 3rd status badge
    // (network status). Same dynamic-update contract as the en
    // block above — globalUpdateStatusBadges() overwrites with the
    // actual state, this is the static fallback. Calibrated against
    // the existing dashboard.* es style (informal tú since the
    // dashboard is the user's own home surface; mirrors
    // src/views/Landing.html's "Elige tu" voice from Phase 53).
    'dashboard.tooltip.dataStatus': 'Estado de la red',
    'dashboard.statusBadge.data': 'Estado de la red',
    'dashboard.statusBadge.notifications': 'Notificaciones',
    'dashboard.tooltip.notifications': 'Preferencias de notificaciones',
    'dashboard.tooltip.newTrip': 'Empieza un nuevo plan de aventura.',
    'dashboard.tooltip.history': 'Ver y gestionar tus registros de viajes.',
    'dashboard.tooltip.favourites': 'Explora tus destinos guardados.',
    'dashboard.tooltip.plugins': 'Alternar módulos del espacio de trabajo.',
    'preferences.tier.switchedToBasic': 'Cambiado a modo 👤 Basic.',
    'preferences.tier.switchedToPro': 'Cambiado a modo ⭐ Pro.',
    // Spanish translations of the 12 Phase 104 PR-N keys above.
    // Calibrated against the existing dashboard.* es voice (informal tú,
    // same formal \u00bf\u00bf construction used in the auth pages' i18n helper).
    'dashboard.location.confirm.title': '\u00bfCONFIGURAR UBICACI\u00d3N DE CASA?',
    'dashboard.location.confirm.desc': '\u00bfUsar el GPS de tu dispositivo para configurar tu ubicaci\u00f3n de casa? Esto personaliza los pron\u00f3sticos del clima y el seguimiento de luz del d\u00eda.',
    'dashboard.location.confirm.allow': 'PERMITIR',
    'dashboard.location.confirm.cancel': 'AHORA NO',
    'dashboard.location.toast.supported': 'La geolocalizaci\u00f3n no es compatible con este navegador.',
    'dashboard.location.toast.requesting': 'Solicitando ubicaci\u00f3n GPS\u2026',
    'dashboard.location.toast.success': 'Ubicaci\u00f3n de casa guardada correctamente.',
    'dashboard.location.toast.errGeneral': 'No se pudo obtener tu ubicaci\u00f3n.',
    'dashboard.location.toast.errDenied': 'Permiso de ubicaci\u00f3n denegado. Habil\u00edtalo en la configuraci\u00f3n de tu navegador.',
    'dashboard.location.toast.errUnavail': 'Ubicaci\u00f3n no disponible. Int\u00e9ntalo de nuevo al aire libre.',
    'dashboard.location.toast.errTimeout': 'Tiempo de espera agotado. Int\u00e9ntalo de nuevo.',
    // Phase 106 PR-N: Spanish translations for the 6 sponsor slideshow
    // keys above. Calibrated against the existing dashboard.* es voice
    // (informal tú, brief). The "FEATURED" label keeps the English
    // brand word (matching the existing dashboard pattern of keeping
    // English brand names like "Insights" untranslated).
    'sponsorSlideshow.pill': 'PATROCINADO',
    'sponsorSlideshow.featured': 'DESTACADO',
    'sponsorSlideshow.cta': 'Comprar ahora',
    'sponsorSlideshow.pin': 'Anclar — bloquear posición y tamaño',
    'sponsorSlideshow.unpin': 'Desanclar — permitir arrastrar',
    'sponsorSlideshow.empty': 'A\u00fan no hay patrocinadores activos.',
    'sponsorSlideshow.prev': 'Diapositiva anterior',
    'sponsorSlideshow.next': 'Diapositiva siguiente',
    // Phase 107 PR-N: Spanish translations for the 2 floatingWidget
    // keys above. Calibrated against the existing sponsorSlideshow.*
    // es voice (informal tú, brief).
    'floatingWidget.pin': 'Anclar — bloquear posición y tamaño',
    'floatingWidget.unpin': 'Desanclar — permitir arrastrar',
    // Phase 138 PR-N: Spanish translations for the 2 collapse / restore
    // tooltip keys above. Calibrated against the same "action —
    // descripción" pattern as floatingWidget.pin. The collapsed-bar
    // hit area is the WHOLE widget body now (Phase 138 PR-N: click-to-
    // expand on the bar) — the button itself stays as a keyboard-
    // accessible backup so the aria-label translation here still matters
    // for screen readers.
    'floatingWidget.collapse': 'Contraer a barra de encabezado',
    'floatingWidget.restore': 'Restaurar widget completo',
    // Phase 107 PR-N: Spanish translations for the 5 notification center
    // keys above. Calibrated against the existing dashboard.* es voice.
    'notificationCenter.title': 'CENTRO DE NOTIFICACIONES',
    'notificationCenter.emptyTitle': 'Aún no hay notificaciones',
    'notificationCenter.emptyDesc': 'Aparecerán aquí cuando Trip Dialed te avise sobre viajes, clima y eventos celestiales.',
    'notificationCenter.dismiss': 'Descartar',
    'notificationCenter.dismissAll': 'Descartar todas',
    'notificationCenter.time.justNow': 'Ahora mismo',
    'notificationCenter.time.minAgo': 'hace {n} min',
    'notificationCenter.time.hourAgo': 'hace {n} h',
    'notificationCenter.time.dayAgo': 'hace {n} d',
    // Phase 148 PR-N — Spanish translations for the 6 floating-nearest-astronomy
    // keys above. Calibrated against the existing dashboard.* es voice
    // (informal tú, brief). Uses the same canonical translation patterns
    // as Phase 99 / Phase 103 / Phase 104 PR-N spans.
    'dashboard.astro.widget.title': 'PRÓXIMO EVENTO DEL CIELO',
    'dashboard.astro.widget.empty': 'Cielo tranquilo — no se detectaron eventos importantes.',
    'dashboard.astro.widget.emptyNoLoc': 'Configura tu ubicación de casa para detectar eventos celestiales próximos.',
    'dashboard.astro.widget.refreshAria': 'Actualizar eventos celestiales',
    'dashboard.astro.widget.openTooltip': 'Abrir pronóstico celeste detallado',
    'dashboard.astro.widget.openAria': 'Abrir panel detallado del Pronóstico Celeste',
    // Phase 152 PR-N polish: Spanish translations for the 2
    // currentLocation.empty.* keys above. Calibrated against the
    // existing dashboard.* es voice (informal tú, brief).
    'currentLocation.empty.headline': 'Aún no has establecido tu ubicación base',
    "currentLocation.empty.sub": "Escribe una ciudad, suelta un pin o usa el GPS \u2192",
    // Phase 156 PR-N — favourites table i18n keys (es)
    'currentLocation.fav.title': 'FAVORITOS GUARDADOS',
    'currentLocation.fav.search': 'Buscar favoritos…',
    'currentLocation.fav.sortNameAsc': 'Nombre A→Z',
    'currentLocation.fav.sortNameDesc': 'Nombre Z→A',
    'currentLocation.fav.sortRecent': 'Más recientes',
    'currentLocation.fav.empty': 'Aún no hay favoritos guardados',
    'currentLocation.fav.emptySub': 'Guarda ubicaciones desde el mapa o el planificador de viajes para verlas aquí.',
    'currentLocation.fav.noMatch': 'Ningún favorito coincide con tu búsqueda.',
    'currentLocation.fav.deleteSelected': 'Eliminar seleccionados',
    'currentLocation.fav.cancel': 'Cancelar',
    'currentLocation.fav.deleted': 'Favorito eliminado',
    'currentLocation.fav.deleteFailed': 'Error al eliminar el favorito',
    'currentLocation.fav.loadFailed': 'Error al cargar los favoritos',
    'currentLocation.fav.count': 'favorito',
    'currentLocation.fav.countPlural': 'favoritos',
    'currentLocation.fav.selected': 'seleccionados',
    // Phase 156c PR-N — Add button i18n keys (es)
    'currentLocation.fav.add': 'Añadir',
    'currentLocation.fav.addPlaceholder': 'Busca o escribe un nombre para añadir…',
    'currentLocation.fav.addSuccess': 'Añadido a favoritos',
    'currentLocation.fav.addFailed': 'Error al añadir favorito',
    // Phase 155 PR-N — Spanish translations for the 4 weather widget keys above.
    'dashboard.weather.widget.clouds': 'Nubes',
    'dashboard.weather.widget.humidity': 'Humedad',
    'weather.skeleton.clouds': 'Nubes',
    'weather.skeleton.humidity': 'Humedad',
    // Phase 155b PR-N — Spanish translations for the 3 mission tips keys.
    'dashboard.missionTips.widget.title': 'CONSEJOS DE MISIÓN',
    'dashboard.missionTips.refresh': 'Siguiente consejo',
    'dashboard.missionTips.badge': 'SABIDURÍA ULTRALIGERA',
  },
};
export default TD_ATTR_BRIDGE_DICT;
