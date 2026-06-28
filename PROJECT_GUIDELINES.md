# Pack Dialed: Trip Planner: Project Guidelines & Best Practices

This document serves as the standard for development on the Pack Dialed: Trip Planner project. Follow these rules to ensure consistency, stability, and performance within the Google Apps Script environment.

## 1. Naming Conventions (Client-Side)

- **Global Prefix**: All utility and rendering functions defined in `Global_*.html` or intended for cross-component use must be prefixed with `global`.
  - *Correct*: `window.globalRenderClientPackableItem`
  - *Incorrect*: `window.renderClientPackableItem`
- **Function Declarations**: Always use named function declarations instead of anonymous assignments. This provides better stack traces during crashes.
  ```javascript
  function globalMyFunction() { ... }
  window.globalMyFunction = globalMyFunction;
  ```
- **No Legacy Aliases**: Do not create "backward compatibility" aliases (e.g., `window.oldName = window.globalNewName`). Update all call sites across the project to the new standard.

## 2. Single Source of Truth

- **Constants**: Constants like `GEAR_CATEGORIES`, `SCORE_THRESHOLDS`, and colors must be defined once in `Config.js` (Server-side).
- **Data Passing**: Pass these constants to the client within the initial payload or mission results (`r` object). Do not hardcode hex codes or labels in client-side JavaScript.

## 3. Architecture & File Inclusion

- **Modularization**: Keep logic separated by concern (e.g., `Client_Packing.html` for packing logic, `Global_UI_Renderers.html` for HTML generation).
- **Dialog Inclusion**: When adding a new HTML component or script file, ensure it is explicitly included in `Dialog.html` using the `include` helper:
  ```html
  <?!= include('Your_New_File'); ?>
  ```

## 4. Performance & Payload Management

- **Serialization Limits**: Google Apps Script has a payload limit (~100KB).
  - Always use `PayloadOptimizationService.optimize` on the server before returning data.
  - Manually prune large HTML strings or redundant weather data from the `finalResult` object.
- **PropertiesService vs. LocalStorage**:
  - Use `localStorage` for UI state, tab preferences, and checklist checked states.
  - Use `PropertiesService` only for critical server-side settings or security tokens. This minimizes slow server-side calls and respects storage quotas.
  - **UserProperties Policy**: Usage of `PropertiesService.getUserProperties()` is strictly prohibited. All user-specific data must be stored in the browser.

## 5. UI & UX Standards

- **Consistency**: Use `Global_UI_Renderers.html` for all common UI elements (item rows, rating stars, icon selectors).
- **Tooltips**: All interactive elements (especially pack icons) should have descriptive tooltips explaining the "Projected Pack Weight" or logic behind the recommendation.
- **Interactive Feedback**: Provide visual confirmation for all actions (e.g., "Draft Saved" indicators, "Success" sequences with confetti, and "Recalculating" loaders).

## 6. Error Handling

- **The Error Overlay**: Always use `handleGlobalError` or `showErrorOverlay` in `.withFailureHandler()` to catch RPC failures.
- **Data Integrity**: Implement "Sanity Checks" when loading gear lists or packed states to remove items that no longer exist in the Master Gear library.

- Do not use `try/catch` blocks for error handling. Instead, use `.withFailureHandler()` to catch RPC failures.
- Do not use google script user properties for storing user preferences.
- Do not repeat yourself, Single responsibility principle, Open closed principle, Liskov substitution principle, Interface segregation principle, Dependency inversion principle,
- Use a Themes file for theme colors, fonts and styles.
- Use a sStrings file for strings..
- Use a Config file for constants, colors, and other configuration settings.
- Use a Utils file for utility functions.
- Use a Services file for service functions.
- Use a Components file for component functions.
- don´t use military wording, this a friendly trip planner


---
*Last Updated: May 2026*

Be an implementation-first agent.
Make the change immediately.
Do not explain your reasoning.
Do not provide plans or summaries.
Only report:
1. What changed
2. Any errors encountered