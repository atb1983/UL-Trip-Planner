/**
 * Mobile/web client helper for FCM token registration.
 * Runs only on native Capacitor platforms; safely no-ops in browsers/desktop web.
 */
(function initPushNotificationsClient() {
  'use strict';

  var REGISTERED = false;
  var LAST_TOKEN = null;

  function isNativeCapacitor() {
    try {
      var cap = window.Capacitor;
      return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && cap.Plugins && cap.Plugins.PushNotifications);
    } catch (_) { return false; }
  }

  function platform() {
    try { return (window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform()) || 'unknown'; } catch (_) { return 'unknown'; }
  }

  async function postToken(token) {
    if (!token || token === LAST_TOKEN) return;
    if (!window.API || typeof window.API.apiPost !== 'function') return;
    await window.API.apiPost('/api/push/register', { token: token, platform: platform() });
    LAST_TOKEN = token;
  }

  async function register() {
    if (REGISTERED || !isNativeCapacitor()) return;
    var Push = window.Capacitor.Plugins.PushNotifications;
    if (!Push) return;
    REGISTERED = true;

    try { await Push.removeAllListeners(); } catch (_) {}

    await Push.addListener('registration', function (token) {
      var value = token && token.value;
      if (!value) return;
      postToken(value).catch(function () {});
    });
    await Push.addListener('registrationError', function () {
      // Registration failures are non-fatal; permission/device config controls outcome.
    });
    await Push.addListener('pushNotificationReceived', function () {
      // Foreground presentation is controlled by Capacitor config/native handlers.
    });
    await Push.addListener('pushNotificationActionPerformed', function () {
      // Future: route to a specific view using notification.data.
    });

    var perm = await Push.requestPermissions();
    if (!(perm && perm.receive === 'granted')) return;
    await Push.register();
  }

  window.globalRegisterPushNotifications = function globalRegisterPushNotifications() {
    return register().catch(function () { return false; });
  };

  // Re-register after auth syncs/user identity is available. API calls are CSRF-safe via API.apiPost.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(function () { window.globalRegisterPushNotifications(); }, 1500); }, { once: true });
  } else {
    setTimeout(function () { window.globalRegisterPushNotifications(); }, 1500);
  }
})();
