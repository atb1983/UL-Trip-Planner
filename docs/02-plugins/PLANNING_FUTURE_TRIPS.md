# Planning a future trip — start date cannot be in the past

Status: planning. Owner: Dev Agent. This document is the single source of truth for the
feature until it ships; the code later becomes the implementation and is not a second source.

## 1. Problem statement

A user planning a future trip must never be able to set a start date in the past. "Past"
means the parsed start date is before the user's current local wall clock (`Date.now()`),
with the same tolerance the existing trip-start-time correction rule uses.

The app already guards against this at save time (`js/views/trip-designer/when.mjs` →
`tdWhenStartIsPast`). The future-trip flow must make the blocked state catchable earlier
and harder to slip past: field-level disabled state in the pick flow, a confirmation dialog
before leaving the picker with a past value, and a server-side reject that never trusts the
client.

## 2. Scope and non-scope

In scope:
- Trip-destination picker / plan flow for a NEW future trip.
- Start date selection with a hard "not in the past" rule.
- A confirm step before the user comms the selected destination/date out of band.
- Server-side validation of the persisted start date.
- Tests, i18n, and a docs record.

Out of scope (explicit non-goals):
- Editing an already-deployed active trip's start date. That has its own path.
- Overhauling the whole destination-picking UX beyond what this doc names.
- Changing the definition of "past": this doc inherits `tdWhenStartIsPast`.

## 3. Source of truth for "start cannot be older than now"

Single owner: `js/views/trip-designer/when.mjs` →
`globalThis.tdWhenStartIsPast(state)`.

```
globalThis.tdWhenStartIsPast = function tdWhenStartIsPast(state) {
  if (!state || !state.startDate) return false;
  var ms = Date.parse(state.startDate);
  return !isNaN(ms) && ms < Date.now();
};
```

Every other reader in the planner/designer must resolve "is this start in the past?" through
this function or through the same contract, never through its own private comparison. New
readers are a regression the `npm run audit:global-ownership` gate would flag if it re-grew.

Required tolerance for "now": inherit the correction window already used for overdue trip
start correction. Operationalize it concretely in §7 (tests) with a measurable threshold so
the tests are not race-dependent.

## 4. Existing behavior the new flow must not regress

- The When section flags red for a past start (`td-sec-past-start`).
- Required-field rule: a past start is not "filled" (`tdFieldFilled` returns false), but
  the create/apply CTA stays tappable and the handler itself refuses + explains.
- A stale deployed draft carrying a past `startDate` is restored as-is (no silent shift) and
  is flagged red on mount.
- A "Fix" path exists to move an overdue start forward.

## 5. Desired behavior for the destination picker

The pick flow is a NEW surface that writes a future trip. Before it is finalized:

### 5.1 Field rules
- The start-date field inside the picker carries the same rule: no value parsed before now
  is accepted.
- If the user reaches for a "1h ago" choice, the field rejects at the setter level, not only
  on submit.
- The UI states the rule in-region: "Start date must be in the future." Start `now` as the
  default recommended point for a day trip, with an easy forward-time increment.

### 5.2 Confirm step
Before the user saves/comms the chosen trip out of the picker:
- A confirmation dialog blocks exec on a past start. The dialog shows the planned start and a
  one-tap "update to now / move forward" affordance that lands on a valid start.
- The confirm action is disabled while the start is invalid, so the dialog itself cannot be a
  bypass.

### 5.3 Server side
- The endpoint that persists a planned future trip rejects a `startDate` before now with a
  stable error. The client treats the server reject as authoritative; the local disabled state
  is UX, not security.
- The server must never accept a date-only start that is in the past; it must also handle the
  time-qualified form consistently with how the app currently treats `startDate`/`startTime`.

## 6. Data model and where it lives

This doc deliberately does NOT invent a new schema. If the feature lands, the schema/contract
ownership is the plan's own document, but this doc captures the constant rule:

- `startDate` is required and must be in the future, as defined by `tdWhenStartIsPast`.
- "Future" = not `Date.now()` before the parsed start, under the tolerance in §3.

## 7. Tests planned

- Unit: `tdWhenStartIsPast` with explicit timestamps before now, exactly now tolerance, and
  after now. At least one tolerance-window test so "now-ish but still valid" is measured, not
  asserted by chance.
- Field integration: setter rejects a past value; UI shows the in-region rule; confirm dialog
  is blocked + disabled with a past start.
- Save-flow integration: confirm with a valid future start succeeds; confirm with a past start
  is blocked at the dialog and does not fire the save; direct-programmatic save is rejected by
  the server.
- Regression: an existing stale-draft past start still mounts flagged and is not silently
  shifted by the new picker.

## 8. i18n planned

Every user-facing string in the pick flow needs EN + ES:

- "Start date must be in the future."
- "Start date and time are in the past — pick a future start." variant if reused.
- Confirm dialog copy.
- Fix affordance copy ("update start to now").

The existing dictionary already carries past-start messages; the new flow may reuse or extend
them. Any new key must carry both locales.

## 9. Out of scope / follow-up candidates

- Editing an active trip's overdue start: separate path (existing overdue-trip handling).
- Calendar plugin "future trips" domain if the app later adds one: separate docs.
- Time-zone edge cases for cross-day starts: defer if not in this feature's acceptance scope.

## 10. Acceptance criteria

Before marking done, the feature must satisfy:
- A past start is rejected at the field level in the pick flow.
- The confirm dialog is blocked/disabled on a past start and offers a forward-time fix.
- The server side rejects a persisted past start and the client treats that as authoritative.
- No regression on the existing designer past-start behavior.
- Tests cover the tolerance boundary, not just arbitrary "before now" / "after now".
- EN + ES for every new string.
