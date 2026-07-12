#!/usr/bin/env python3
"""
migrate-cm-account-dialogs.py
Phase 67 — Client_Modals.html migration helper.

Applies the same migration shape that was applied to Component_UserProfile.html:
  1. Removes the legacy `<div id="profile-action-overlay">` chassis + @keyframes slideUpFade.
  2. Replaces the legacy `window.globalOpenAccountDialog(type)` opener with 3 dedicated
     shared-modal openers (`globalOpenAccountPasswordModal` / `globalOpenAccountFeedbackModal`
     / `globalOpenAccountDeleteModal`) that mount `smc-account-password` / `-feedback` /
     `-delete` instances on top of `smc-user-profile`.
  3. Replaces the legacy `window.globalCloseAccountDialog()` (display:none) with a
     backward-compat shim that detects the open sub-dialog via its unique input ID and
     delegates to the matching `globalCloseSharedModal('smc-account-{type}')`.
  4. Updates the 3 button onclick handlers in the profileHtml body to call the new openers.
  5. Removes the native `window.confirm()` belt-and-suspenders prompt in `globalHandleDeleteAccount`
     (the typed-password IS the second confirmation gate — typo of password = no delete).

DRIFT NOTE: Both files (Component_UserProfile.html AND Client_Modals.html) end up with
byte-identical copies of these helper functions. Last-registered-wins for each `window.X`
last registration. Load order in Dialog.html puts Client_Modals.html BEFORE the
conditional Component_UserProfile.html load, so Component_UserProfile.html's registration
wins at runtime. Both implementations are byte-identical so the user-visible behavior
is unchanged — this is defensive redundancy, not drift-causing. Phase 47 SRP extraction
will de-dup in a future PR.
"""
from pathlib import Path
import sys


CM = 'Client_Modals.html'


def patch_file(name, work):
    p = Path(name)
    s = p.read_text(encoding='utf-8')
    out = work(s)
    p.write_text(out, encoding='utf-8')
    print(f'  ok {name}: {len(s)} -> {len(out)} chars')


NEW_OPENERS_AND_CLOSE = '''
function _accountOpenWithBody(modalId, icon, title, bodyHtml) {
  if (typeof globalShowSharedModal !== 'function') {
    // Defensive: if the shared-modal core failed to load, the user-profile's
    // 3 sub-dialogs are unrecoverable without the chassis. Surface loud.
    console.error('> [USER-PROFILE] shared-modal unavailable — cannot open "' + modalId + '"');
    return;
  }
  globalShowSharedModal({ id: modalId, icon: icon, title: title, bodyHtml: bodyHtml });
}

window.globalOpenAccountPasswordModal = function() {
  _accountOpenWithBody(
    'smc-account-password',
    '\U0001F512',
    'CHANGE PASSWORD',
    `<div style="padding: 4px 2px;">
      <h3 style="margin:0 0 18px 0;font-size:15px;font-weight:800;color:#fff;">\U0001F512 Change Password</h3>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <input type="password" id="dialog-old-password" placeholder="Current Password" style="width:100%;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.12);padding:11px 14px;border-radius:8px;color:#fff;font-size:13px;box-sizing:border-box;outline:none;transition:border 0.2s;" onfocus="this.style.borderColor='rgba(52,152,219,0.5)'" onblur="this.style.borderColor='rgba(255,255,255,0.12)'">
        <input type="password" id="dialog-new-password" placeholder="New Password (min 6 chars)" style="width:100%;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.12);padding:11px 14px;border-radius:8px;color:#fff;font-size:13px;box-sizing:border-box;outline:none;transition:border 0.2s;" onfocus="this.style.borderColor='rgba(52,152,219,0.5)'" onblur="this.style.borderColor='rgba(255,255,255,0.12)'">
        <button id="dialog-save-pw-btn" onclick="window.globalHandleProfileChangePassword()" style="width:100%;background:linear-gradient(135deg,#2ecc71,#27ae60);color:#fff;font-weight:700;border:none;padding:11px;border-radius:8px;cursor:pointer;font-size:13px;transition:filter 0.2s;margin-top:4px;" onmouseover="this.style.filter='brightness(1.1)'" onmouseout="this.style.filter='brightness(1)'">Update Password</button>
        <div id="dialog-pw-message" style="font-size:11px;text-align:center;min-height:16px;"></div>
      </div>
    </div>`
  );
};

window.globalOpenAccountFeedbackModal = function() {
  _accountOpenWithBody(
    'smc-account-feedback',
    '\U0001F4AC',
    'FEEDBACK & BUG REPORTS',
    `<div style="padding: 4px 2px;">
      <h3 style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#fff;">\U0001F4AC Feedback</h3>
      <p style="margin:0 0 16px 0;font-size:12px;color:#7fb3d3;line-height:1.5;">Share your thoughts, report a bug, or suggest a new feature. We read every message!</p>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <select id="dialog-feedback-type" style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.12);padding:8px 12px;border-radius:8px;color:#fff;font-size:12px;font-weight:600;flex-shrink:0;cursor:pointer;outline:none;">
          <option value="feedback">\U0001F4AC Feedback</option>
          <option value="bug">\U0001F41B Bug Report</option>
          <option value="feature">\u2728 Feature Request</option>
        </select>
        <textarea id="dialog-feedback-text" placeholder="Describe your feedback, bug, or feature idea..." required style="width:100%;min-height:100px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.12);padding:11px 14px;border-radius:8px;color:#fff;font-size:13px;box-sizing:border-box;resize:vertical;outline:none;font-family:inherit;transition:border 0.2s;line-height:1.5;" onfocus="this.style.borderColor='rgba(52,152,219,0.5)'" onblur="this.style.borderColor='rgba(255,255,255,0.12)'"></textarea>
        <button id="dialog-feedback-btn" onclick="window.globalHandleSendFeedback()" style="width:100%;background:linear-gradient(135deg,#3498db,#2980b9);color:#fff;font-weight:700;border:none;padding:11px;border-radius:8px;cursor:pointer;font-size:13px;transition:filter 0.2s;" onmouseover="this.style.filter='brightness(1.1)'" onmouseout="this.style.filter='brightness(1)'">Send Message</button>
        <div id="dialog-feedback-message" style="font-size:11px;text-align:center;min-height:16px;"></div>
      </div>
    </div>`
  );
};

window.globalOpenAccountDeleteModal = function() {
  _accountOpenWithBody(
    'smc-account-delete',
    '\U0001F5D1\uFE0F',
    'DELETE ACCOUNT',
    `<div style="padding: 4px 2px;">
      <h3 style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#ff7675;">\U0001F5D1\uFE0F Delete Account</h3>
      <div style="background:rgba(231,76,60,0.08);border:1px solid rgba(231,76,60,0.2);border-radius:8px;padding:12px;margin-bottom:16px;font-size:12px;color:#ff7675;line-height:1.5;">\u26A0\uFE0F This action is <strong>permanent</strong> and cannot be undone. All your data, trips, gear and settings will be deleted immediately.</div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <input type="password" id="dialog-delete-password" placeholder="Enter your password to confirm" style="width:100%;background:rgba(0,0,0,0.3);border:1px solid rgba(231,76,60,0.2);padding:11px 14px;border-radius:8px;color:#fff;font-size:13px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='rgba(231,76,60,0.5)'" onblur="this.style.borderColor='rgba(231,76,60,0.2)'">
        <button id="dialog-delete-btn" onclick="window.globalHandleDeleteAccount()" style="width:100%;background:#e74c3c;color:#fff;font-weight:700;border:none;padding:11px;border-radius:8px;cursor:pointer;font-size:13px;transition:filter 0.2s;" onmouseover="this.style.filter='brightness(0.88)'" onmouseout="this.style.filter='brightness(1)'">Permanently Delete My Account</button>
        <div id="dialog-delete-message" style="font-size:11px;text-align:center;min-height:16px;"></div>
      </div>
    </div>`
  );
};

// Backward-compat shim — keeps the 3 handlers untouched. They call
// `window.globalCloseAccountDialog()` (no args); we detect which sub-dialog
// is open via its unique input ID and delegate to the matching shared-modal close.
window.globalCloseAccountDialog = function(type) {
  if (typeof globalCloseSharedModal !== 'function') return;
  if (!type) {
    if (document.getElementById('dialog-old-password'))        type = 'password';
    else if (document.getElementById('dialog-feedback-text'))  type = 'feedback';
    else if (document.getElementById('dialog-delete-password')) type = 'delete';
    else return;
  }
  globalCloseSharedModal('smc-account-' + type);
};

// Backward-compat alias for callers that still reach for the type string.
window.globalOpenAccountDialog = function(type) {
  if (type === 'password') return window.globalOpenAccountPasswordModal();
  if (type === 'feedback') return window.globalOpenAccountFeedbackModal();
  if (type === 'delete')   return window.globalOpenAccountDeleteModal();
  console.warn('> [USER-PROFILE] globalOpenAccountDialog: unknown type "' + type + '"');
};
'''


def cm_migrate(s):
    """Apply all 5 substitutions to Client_Modals.html."""
    n_changes = 0

    # 1. Remove the legacy chassis + slideUpFade style
    # The legacy chassis anchors: `<!-- Focused Account Action Overlay -->` through the
    # closing of `</style>` and `\`;` (end of the inline template literal).
    OLD_CHASSIS = (
        "  <!-- Focused Account Action Overlay -->\n"
        "  <div id=\"profile-action-overlay\" style=\"display:none; position:fixed; inset:0; background:rgba(0,0,0,0.75); z-index:20000; align-items:center; justify-content:center; backdrop-filter:blur(4px);\">\n"
        "    <div id=\"profile-action-panel\" style=\"background:linear-gradient(135deg,#1a1f35,#0f1225); border:1px solid rgba(52,152,219,0.25); border-radius:16px; padding:24px; max-width:370px; width:90vw; position:relative; box-shadow:0 25px 60px rgba(0,0,0,0.7); animation: slideUpFade 0.25s ease;\">\n"
        "      <button onclick=\"window.globalCloseAccountDialog()\" style=\"position:absolute;top:12px;right:14px;background:none;border:none;color:#667;font-size:20px;cursor:pointer;line-height:1;transition:color 0.2s;\" onmouseover=\"this.style.color='#fff'\" onmouseout=\"this.style.color='#667'\">\u2715</button>\n"
        "      <div id=\"profile-action-content\"></div>\n"
        "    </div>\n"
        "  </div>\n"
        "  <style>\n"
        "    @keyframes slideUpFade {\n"
        "      from { opacity:0; transform:translateY(12px); }\n"
        "      to   { opacity:1; transform:translateY(0); }\n"
        "    }\n"
        "  </style>\n"
        "`;"
    )
    if OLD_CHASSIS in s:
        s = s.replace(OLD_CHASSIS, "  <!-- Phase 67: legacy `#profile-action-overlay` chassis REMOVED. The 3 sub-dialogs now mount as their own shared-modal instances on top of `smc-user-profile`. Deeper modal-stack max drops to 2 (§7.10.2 P6 closed). -->\n`;", 1)
        n_changes += 1
        print('  ok Client_Modals.html: legacy chassis removed')
    else:
        print('  WARN: legacy chassis anchor not found (manual check needed)')

    # 2. Strip the entire legacy `window.globalOpenAccountDialog = function(type) { ... }`
    #    plus the legacy `window.globalCloseAccountDialog = function() { ... }` block.
    # Strategy: find the opener start, find the close anchor (`window.globalCloseAccountDialog = window.globalCloseAccountDialog;`), replace the slice between them with NEW_OPENERS_AND_CLOSE.
    OPENER_HEAD = (
        "  window.globalOpenAccountDialog = function(type) {\n"
        "    const overlay = document.getElementById('profile-action-overlay');\n"
        "    const content = document.getElementById('profile-action-content');\n"
        "    if (!overlay || !content) return;\n"
    )
    CLOSE_TAIL = (
        "\n  window.globalCloseAccountDialog = window.globalCloseAccountDialog;\n"
    )

    idx_opener = s.find(OPENER_HEAD)
    if idx_opener != -1:
        idx_close = s.find(CLOSE_TAIL, idx_opener)
        if idx_close == -1:
            # Fallback: scan for `window.globalCloseAccountDialog = window.globalCloseAccountDialog;` (no preceding newline)
            idx_close = s.find('window.globalCloseAccountDialog = window.globalCloseAccountDialog;', idx_opener + len(OPENER_HEAD))
            if idx_close != -1:
                # include the preceding `\n  ` and trailing `\n`
                idx_close_start = s.rfind('\n  ', idx_opener, idx_close) + 2
                idx_close_end = idx_close + len('window.globalCloseAccountDialog = window.globalCloseAccountDialog;')
                s = s[:idx_close_start] + NEW_OPENERS_AND_CLOSE + '\n' + s[idx_close_end:]
                n_changes += 1
                print('  ok Client_Modals.html: legacy opener+close replaced (variant A)')
            else:
                print('  WARN: opener found but close-anchor missing — manual fix needed')
        else:
            idx_close_end = idx_close + len(CLOSE_TAIL)
            s = s[:idx_opener] + NEW_OPENERS_AND_CLOSE + '\n' + s[idx_close_end:]
            n_changes += 1
            print('  ok Client_Modals.html: legacy opener+close replaced (variant B)')
    else:
        print('  WARN: legacy opener anchor not found')

    # 3. Update the 3 button onclick handlers
    for old_str, new_str in [
        ("window.globalOpenAccountDialog('password')", 'window.globalOpenAccountPasswordModal()'),
        ("window.globalOpenAccountDialog('feedback')", 'window.globalOpenAccountFeedbackModal()'),
        ("window.globalOpenAccountDialog('delete')",   'window.globalOpenAccountDeleteModal()'),
    ]:
        if old_str in s:
            s = s.replace(old_str, new_str, 1)
            n_changes += 1
            print(f'  ok Client_Modals.html: button onclick updated to {new_str}')

    # 4. Remove the native `window.confirm()` belt-and-suspenders in globalHandleDeleteAccount
    OLD_CONFIRM_BLOCK = (
        "  if (!password) {\n"
        "    if (msgEl) { msgEl.style.color = '#ff7675'; msgEl.textContent = 'Please enter your password to confirm deletion.'; }\n"
        "    return;\n"
        "  }\n"
        "\n"
        "  if (!confirm('Are you absolutely sure you want to permanently delete your account? This cannot be undone.')) {\n"
        "    return;\n"
        "  }\n"
        "\n"
        "  if (msgEl) { msgEl.style.color = '#888'; msgEl.textContent = 'Deleting account\u2026'; }"
    )
    NEW_CONFIRM_BLOCK = (
        "  if (!password) {\n"
        "    if (msgEl) { msgEl.style.color = '#ff7675'; msgEl.textContent = 'Please enter your password to confirm deletion.'; }\n"
        "    return;\n"
        "  }\n"
        "\n"
        "  // Phase 67: removed the native window.confirm() belt-and-suspenders prompt.\n"
        "  // The shared-modal focus-trap was breaking on the synchronous native dialog.\n"
        "  // The password input itself is the explicit second confirmation gate\n"
        "  // (typo of password = no delete) and the destructive red card UI already\n"
        "  // conveys the gravity of the action. The skip-confirm form keeps a\n"
        "  // clean focus-return path through the shared-modal stack.\n"
        "  if (msgEl) { msgEl.style.color = '#888'; msgEl.textContent = 'Deleting account\u2026'; }"
    )
    if OLD_CONFIRM_BLOCK in s:
        s = s.replace(OLD_CONFIRM_BLOCK, NEW_CONFIRM_BLOCK, 1)
        n_changes += 1
        print('  ok Client_Modals.html: native window.confirm() removed from delete handler')

    print(f'  total changes to {CM}: {n_changes}')
    return s


def main():
    patch_file(CM, cm_migrate)


if __name__ == '__main__':
    main()
