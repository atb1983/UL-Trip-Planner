# Trip Dialer Documentation

## Structure

```
docs/
├── 00-index/           # Master index & roadmap
│   ├── AUDIT.md        # Master defect ledger (AUDIT_SEPT_2026)
│   └── ROADMAP_STATUS.json5
│
├── 01-architecture/    # Core architecture & security
│   ├── ARCHITECTURE_SECURITY.md
│   ├── FEATURE_HANDBOOK.md
│   ├── GOD_FILE_DECOMPOSITION.md
│   ├── STACK_STRUCTURE_AUDIT.md
│   └── THREAT_MODEL.md
│
├── 02-plugins/         # Plugin contracts & audits
│   ├── ACTIVE_TRIP_CONSISTENCY.md
│   ├── CELESTIAL_DATA_SOURCES.md
│   ├── CELESTIAL_IMPROVEMENTS.md
│   ├── CELESTIAL_PANEL_UX_AUDIT.md
│   ├── CELESTIAL_PLANET_ALTITUDES.md
│   ├── FAVOURITES_PANEL_UX_AUDIT.md
│   ├── GEAR_DUPLICATES.md
│   ├── GEAR_LOGIC_MANAGER.md
│   ├── GEAR_OPTIMIZER_ENGINE.md
│   ├── GEAR_OPTIMIZER_ENGINE.md
│   ├── GEAR_OPTIMIZER_ENGINE.md
│   ├── GEAR_PACK_CARD_AUDIT.md
│   ├── PLUGIN_DOMAIN_GATE.md
│   ├── TRIP_GUIDE_WIDGET_SPEC.md
│   ├── WEATHER_PROVIDERS.md
│   ├── WIDGET_MINI_STATE.md
│   └── WIDGET_PLUGIN_ARCHITECTURE.md
│
├── 03-features/        # Feature specs & audits
│   ├── ACTIVE_TRIP_FLOW_AUDIT.md
│   ├── ACTIVE_TRIP_FLOW_SPEC.md
│   ├── ACTIVE_TRIP_PR_ROADMAP.md
│   ├── ACTIVE_TRIP_FLOW_AUDIT.md
│   ├── BRIEFING_CONDITIONS_MOCKUP.md
│   ├── CELESTIAL_OBSERVATION_PLANNER.md
│   ├── CELESTIAL_PLANET_ALTITUDES.md
│   ├── DUPLICATION_AUDIT.md
│   ├── FREE_POI_APIS.md
│   ├── GEAR_PACK_RELOCATION.md
│   ├── JOURNAL_SURFACE_AUDIT.md
│   ├── MAP_PREVIEW_CONSISTENCY.md
│   ├── MAP_SIDEBAR_MOCKUP.html
│   ├── OFFLINE_CAPABILITY_AUDIT.md
│   ├── SAVED_ROUTES_MAP_ARCHITECTURE.md
│   ├── SCENARIOS_WIDGETS_MATRIX.md
│   ├── SCORING_REFERENCE.md
│   ├── SAVED_ROUTES_MAP_ARCHITECTURE.md
│   ├── SCENARIOS_WIDGETS_MATRIX.md
│   ├── SCORING_REFERENCE.md
│   ├── TERMINOLOGY_UX_AUDIT.md
│   ├── TRAIL_FEATURES_AUDIT.md
│   ├── TRIP_DIALER_COMPANION_MOCKUP.md
│   ├── WEATHER_HAZARDS.md
│   ├── WEATHER_LIVE_FETCH_ISSUE.md
│   └── WIDGET_SESSION_ISOLATION.md
│
├── 04-ops/             # Operations & platform
│   ├── ACCESSIBILITY_CHECKLIST.md
│   ├── BROWSER_SUPPORT.md
│   ├── DESKTOP_APP_PLAN.md
│   ├── EMOJI_CATALOG.md
│   ├── MOBILE_APP_PLAN.md
│   ├── MOBILE_SHELL_AUDIT.md
│   └── SVG_EMOJIS_ICONS.md
│
├── 05-archive/         # Superseded / historical
│   ├── LEGACY_GAS_FINDINGS.md
│   ├── LEGACY_MANIFEST.json
│   ├── LEGACY_MANIFEST_SCHEMA.json
│   └── legacy/
│
├── adr/                # Architecture Decision Records
│   ├── ADR-001-telemetry-privacy-and-release-policy.md
│   └── ADR-002-trip-designer-esm-decomposition.md
│
└── runbooks/           # Operational runbooks
    ├── database-migrations.md
    ├── incident-response.md
    ├── local-development.md
    ├── production-deploy.md
    ├── release-blocker-checklist.md
    └── secret-rotation.md
```

## Navigation

| Area | Start Here |
|------|------------|
| **New contributor** | `00-index/AUDIT.md` → `01-architecture/FEATURE_HANDBOOK.md` |
| **Plugin work** | `02-plugins/PLUGIN_DOMAIN_GATE.md` |
| **Feature spec** | `03-features/ACTIVE_TRIP_FLOW_SPEC.md` |
| **Architecture** | `01-architecture/ARCHITECTURE_SECURITY.md` |
| **Deploy/ops** | `04-ops/DESKTOP_APP_PLAN.md`, `runbooks/production-deploy.md` |
| **Legacy** | `05-archive/legacy/` |

## Naming Conventions

- **UPPER_SNAKE_CASE.md** for all documents
- **Numbered prefixes** (00-05) for folder ordering
- **Category prefix** in filename (e.g., `GEAR_`, `WEATHER_`, `WIDGET_`)
- **Suffix** indicates type: `_AUDIT`, `_SPEC`, `_AUDIT`, `_SPEC`, `_ARCHITECTURE`, `_MOCKUP`, `_ROADMAP`

## Cross-Reference Rules

- No `docs/archive/` references from outside `05-archive/`
- Cross-folder refs use relative paths: `../01-architecture/THREAT_MODEL.md`
- ADRs in `adr/` are immutable once accepted