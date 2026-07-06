    const PASSWORD_EYE_OPEN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const PASSWORD_EYE_CLOSED = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

    // Show/hide password toggle. Swaps input.type between 'password' and
    // 'text' and updates the button's aria-label + icon so screen readers
    // announce the action correctly.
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

    const messageDiv = document.getElementById('message');
    const loginLink = document.getElementById('login-link');
    const resetForm = document.getElementById('reset-form');

    async function handleReset(e) {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type="submit"]');
      const passwordEl = document.getElementById('password');
      const confirmPasswordEl = document.getElementById('confirm-password');
      const password = passwordEl.value;
      const confirmPassword = confirmPasswordEl.value;
      const urlParams = new URLSearchParams(window.location.search);
      const token = urlParams.get('token');

      messageDiv.classList.add('hidden');

      if (!token) {
        messageDiv.textContent = 'Error: No reset token found. Please request a new link.';
        messageDiv.className = 'message error';
        return;
      }

      if (password !== confirmPassword) {
        messageDiv.textContent = 'Passwords do not match.';
        messageDiv.className = 'message error';
        return;
      }

      // Loading state while the request is in flight
      if (!btn.dataset.originalText) btn.dataset.originalText = btn.textContent;
      btn.classList.add('loading');
      btn.textContent = btn.getAttribute('data-loading-text') || 'Updating…';

      try {
        const response = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, password })
        });

        const data = await response.json();

        if (response.ok) {
          messageDiv.textContent = data.message || 'Your password has been reset successfully!';
          messageDiv.className = 'message success';
          resetForm.classList.add('hidden');
          loginLink.classList.remove('hidden');
          // Clear the input values so they don't linger in the DOM /
          // password manager state after a successful reset.
          passwordEl.value = '';
          confirmPasswordEl.value = '';
        } else {
          messageDiv.textContent = data.error || 'Password reset failed. The link may have expired.';
          messageDiv.className = 'message error';
        }
      } catch (err) {
        messageDiv.textContent = 'A network error occurred. Please try again.';
        messageDiv.className = 'message error';
      } finally {
        btn.classList.remove('loading');
        btn.textContent = btn.dataset.originalText;
        delete btn.dataset.originalText;
      }
    }
