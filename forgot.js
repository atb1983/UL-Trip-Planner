    async function handleForgot(e) {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type="submit"]');
      const messageDiv = document.getElementById('message');

      // Loading state while the request is in flight so the user gets
      // feedback on slow networks.
      if (!btn.dataset.originalText) btn.dataset.originalText = btn.textContent;
      btn.classList.add('loading');
      btn.textContent = btn.getAttribute('data-loading-text') || 'Sending…';
      try {
        const email = document.getElementById('email').value;
        const response = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });
        const data = await response.json();
        // Always show the server-provided message — for security we don't
        // reveal whether the email exists. Style the message based on
        // response.ok so a 5xx or network failure doesn't pretend to be
        // a success.
        messageDiv.textContent = data.message || (response.ok
          ? 'If an account exists for that email, a reset link is on the way.'
          : 'Something went wrong. Please try again.');
        messageDiv.className = response.ok ? 'message success' : 'message error';
      } catch (err) {
        messageDiv.textContent = 'A network error occurred. Please try again.';
        messageDiv.className = 'message error';
      } finally {
        btn.classList.remove('loading');
        btn.textContent = btn.dataset.originalText;
        delete btn.dataset.originalText;
      }
    }
