    function switchTab(tab) {
      const loginForm = document.getElementById('login-form');
      const registerForm = document.getElementById('register-form');
      const tabs = document.querySelectorAll('.tab-btn');
      const subtitle = document.querySelector('.subtitle');

      tabs.forEach(t => t.classList.remove('active'));

      if (tab === 'login') {
        loginForm.classList.remove('hidden');
        registerForm.classList.add('hidden');
        tabs[0].classList.add('active');
        subtitle.textContent = 'Sign in to continue';
      } else {
        loginForm.classList.add('hidden');
        registerForm.classList.remove('hidden');
        tabs[1].classList.add('active');
        subtitle.textContent = 'Sign up to continue';
      }

      document.getElementById('error-message').classList.add('hidden');
    }

    // Show/hide password toggle. Swaps input.type between 'password' and
    // 'text' and updates the button's aria-label + icon so screen readers
    // announce the action correctly.
    const PASSWORD_EYE_OPEN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const PASSWORD_EYE_CLOSED = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

    function togglePassword(inputId, btn) {
      const input = document.getElementById(inputId);
      if (!input) return;
      if (input.type === 'password') {
        input.type = 'text';
        btn.setAttribute('aria-label', 'Hide password');
        btn.setAttribute('aria-pressed', 'true');
        btn.innerHTML = PASSWORD_EYE_CLOSED;
      } else {
        input.type = 'password';
        btn.setAttribute('aria-label', 'Show password');
        btn.setAttribute('aria-pressed', 'false');
        btn.innerHTML = PASSWORD_EYE_OPEN;
      }
    }

    // Toggle a primary auth button's loading state. Saves the original label
    // so we can restore it once the request completes.
    function setAuthButtonLoading(btn, loading) {
      if (!btn) return;
      if (loading) {
        if (!btn.dataset.originalText) btn.dataset.originalText = btn.textContent;
        btn.classList.add('loading');
        const loadingText = btn.getAttribute('data-loading-text');
        if (loadingText) btn.textContent = loadingText;
      } else {
        btn.classList.remove('loading');
        if (btn.dataset.originalText) {
          btn.textContent = btn.dataset.originalText;
          delete btn.dataset.originalText;
        }
      }
    }

    async function performAuthAction(url, body, defaultErrorMsg) {
      const errorDiv = document.getElementById('error-message');
      const unverifiedDiv = document.getElementById('unverified-message');

      // Hide all messages on a new attempt
      errorDiv.classList.add('hidden');
      unverifiedDiv.classList.add('hidden');

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });

        const data = await response.json();

        if (response.ok) {
          if (data.needsVerification) {
            // Registration success — show check-email message, don't redirect
            errorDiv.style.background = 'rgba(46,204,113,0.1)';
            errorDiv.style.color = '#2ecc71';
            errorDiv.style.borderColor = 'rgba(46,204,113,0.35)';
            errorDiv.textContent = data.message || 'Account created! Please check your email to verify before logging in.';
            errorDiv.classList.remove('hidden');
            return { ok: true, needsVerification: true };
          } else {
            // Successful login — clear storage and redirect
            localStorage.clear();
            sessionStorage.clear();
            localStorage.setItem('show_dashboard_on_load', 'true');
            window.location.href = '/';
            return { ok: true, needsVerification: false };
          }
        } else {
          // Reset error div styling in case it was coloured green previously
          errorDiv.style.background = '';
          errorDiv.style.color = '';
          errorDiv.style.borderColor = '';

          if (data.error && data.error.toLowerCase().includes('verify your email')) {
            const unverifiedText = document.getElementById('unverified-message-text');
            if (unverifiedText && body.email) {
              unverifiedText.innerHTML = `Your email <strong>${body.email}</strong> is not verified. <button id="resend-btn" onclick="resendVerification(event)" style="background: none; border: none; color: #f1c40f; font-weight: 700; cursor: pointer; text-decoration: underline; padding: 0; font-size: 13px;">Resend verification email</button>`;
            }
            unverifiedDiv.classList.remove('hidden');
            return { ok: false, reason: 'unverified' };
          } else {
            errorDiv.textContent = data.error || defaultErrorMsg;
            errorDiv.classList.remove('hidden');
            return { ok: false, reason: 'error', error: data.error };
          }
        }
      } catch (err) {
        errorDiv.textContent = 'A network error occurred. Please try again.';
        errorDiv.classList.remove('hidden');
        return { ok: false, reason: 'network' };
      }
    }

    async function handleLogin(e) {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type="submit"]');
      setAuthButtonLoading(btn, true);
      try {
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        const captchaChecked = document.getElementById('login-captcha').checked;
        if (!captchaChecked) {
          const errorDiv = document.getElementById('error-message');
          errorDiv.textContent = "Please complete the \"I'm not a robot\" check.";
          errorDiv.classList.remove('hidden');
          return;
        }
        await performAuthAction('/api/auth/login', { email, password }, 'Login failed');
      } finally {
        setAuthButtonLoading(btn, false);
      }
    }

    async function handleRegister(e) {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type="submit"]');
      setAuthButtonLoading(btn, true);
      try {
        const username = document.getElementById('register-username').value;
        const email = document.getElementById('register-email').value;
        const password = document.getElementById('register-password').value;

        const termsChecked = document.getElementById('register-terms').checked;
        const captchaChecked = document.getElementById('register-captcha').checked;
        if (!termsChecked || !captchaChecked) {
          const errorDiv = document.getElementById('error-message');
          errorDiv.textContent = 'Please agree to the Terms & Conditions and check the Captcha.';
          errorDiv.classList.remove('hidden');
          return;
        }

        // Register, then auto-attempt login with the credentials we just
        // submitted so the user doesn't have to retype them — especially
        // helpful on the unverified-email path where they only have to
        // verify and click Sign In once.
        const result = await performAuthAction('/api/auth/register', { username, email, password }, 'Registration failed');
        if (result && result.ok && result.needsVerification) {
          // Pre-fill the login form with the registered credentials so the
          // user can sign in with a single click after verifying their email.
          const loginEmailEl = document.getElementById('login-email');
          const loginPasswordEl = document.getElementById('login-password');
          if (loginEmailEl) loginEmailEl.value = email;
          if (loginPasswordEl) loginPasswordEl.value = password;

          // Try to log in now — the server will reject with the unverified
          // error, and performAuthAction's unverified branch will show the
          // yellow banner with the "Resend verification email" button.
          await performAuthAction('/api/auth/login', { email, password }, 'Auto-login failed');

          // Switch to login tab so the user can sign in after verifying
          setTimeout(() => switchTab('login'), 1500);
        }
        // If !needsVerification, performAuthAction already redirected to dashboard.
      } finally {
        setAuthButtonLoading(btn, false);
      }
    }

    function handleGoogleSignIn(e) {
      const btn = e.currentTarget;
      // Clear storage on sign-in attempt to ensure a clean slate
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('show_dashboard_on_load', 'true');
      btn.classList.add('loading');
    }

    async function resendVerification(e) {
      e.preventDefault();
      const button = e.target.closest('button') || e.target;
      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = 'Sending...';

      // Get the email the user typed in the login form
      const email = document.getElementById('login-email')?.value || '';

      try {
        const response = await fetch('/api/auth/resend-verification', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });
        const data = await response.json();
        button.textContent = '✓ Sent!';
        setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 4000);
      } catch (err) {
        button.textContent = 'Error — try again';
        setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 2000);
      }
    }

    // Switch tab if mode or tab is set to register in the URL
    window.addEventListener('DOMContentLoaded', async () => {
      // If the user is already authenticated, redirect to the dashboard
      // instead of clearing their session and forcing a re-login.
      try {
        const checkRes = await fetch('/api/auth/check');
        const checkData = await checkRes.json();
        if (checkData && checkData.authenticated) {
          window.location.href = '/';
          return;
        }
      } catch (e) {
        // /api/auth/check is best-effort; fall through to the login form.
      }

      // Not authenticated — clear any stale local state and show the login form.
      localStorage.clear();
      sessionStorage.clear();

      const urlParams = new URLSearchParams(window.location.search);
      const mode = urlParams.get('mode') || urlParams.get('tab');
      if (mode === 'register' || mode === 'signup') {
        switchTab('register');
      }
    });
