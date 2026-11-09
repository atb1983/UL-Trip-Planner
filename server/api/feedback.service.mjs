/**
 * Feedback use case for PR-R2.3.
 * Routes validate/authenticate; this service owns persistence and notifications.
 */

export function createFeedbackService({ db, getDb, emailService, adminEmail, getDevAdminEmail }) {
  const resolveDb = typeof getDb === 'function' ? getDb : () => db;
  return {
    async submit({ user, text, type = 'feedback', diagnostics }) {
      if (!user) throw Object.assign(new Error('Authentication required.'), { status: 401 });
      if (typeof text !== 'string' || !text.trim()) {
        throw Object.assign(new Error('Feedback text is required.'), { status: 400 });
      }

      const userEmail = user.email;
      const userName = user.username || user.displayName || 'User';
      const cleanText = text.trim();
      const cleanType = typeof type === 'string' && type.trim() ? type.trim() : 'feedback';
      // Diagnostics are client-reported environment strings (build, OS,
      // screen, locale). They are stored + emailed escaped, never logged,
      // and never trusted for auth: unknown keys are dropped, strings are
      // trimmed and length-capped again here (the route Zod schema is the
      // first bound; this is the defense-in-depth bound).
      const DIAG_FIELDS = ['buildVersion', 'buildMode', 'osPlatform', 'userAgent', 'appLocale', 'browserLocale', 'timezone', 'screen', 'viewport', 'dpr', 'online', 'effectiveType', 'shellMode', 'page', 'capturedAt'];
      const MAX_LEN = { buildVersion: 80, buildMode: 32, osPlatform: 80, userAgent: 500, appLocale: 20, browserLocale: 32, timezone: 64, screen: 32, viewport: 32, dpr: 16, online: 16, effectiveType: 20, shellMode: 32, page: 128, capturedAt: 40 };
      const cleanDiagnostics = {};
      if (diagnostics && typeof diagnostics === 'object' && !Array.isArray(diagnostics)) {
        for (const k of DIAG_FIELDS) {
          const v = diagnostics[k];
          if (typeof v === 'string' && v.trim()) cleanDiagnostics[k] = v.trim().slice(0, MAX_LEN[k] || 64);
          else if (typeof v === 'number' && Number.isFinite(v)) cleanDiagnostics[k] = String(v).slice(0, MAX_LEN[k] || 64);
        }
      }
      const hasDiagnostics = Object.keys(cleanDiagnostics).length > 0;

      const currentDb = resolveDb();
      if (currentDb) {
        const doc = {
          userId: user._id,
          userEmail,
          userName,
          type: cleanType,
          text: cleanText,
          createdAt: new Date(),
        };
        if (hasDiagnostics) doc.diagnostics = cleanDiagnostics;
        await currentDb.collection('feedbacks').insertOne(doc);
      } else {
        // Do not log user-submitted content when the database is unavailable.
        console.warn('DB connection not fully established; feedback was not persisted.');
      }

      await this._sendUserConfirmation({ userEmail, userName, text: cleanText });
      await this._sendAdminNotification({ userEmail, userName, text: cleanText, type: cleanType, diagnostics: cleanDiagnostics });

      return { message: 'Feedback submitted successfully. Thank you!' };
    },

    async _sendUserConfirmation({ userEmail, userName, text }) {
      try {
        const escapedName = emailService.escapeHtml(userName);
        const escapedFeedback = emailService.escapeHtml(text);
        await emailService.send({
          to: userEmail,
          subject: 'Trip Dialed — Thanks for your feedback! 🙌',
          html: `
            <div style="font-family:sans-serif;max-width:540px;margin:0 auto;color:#1a1a2e;">
              <h2 style="color:#3498db;">Thanks for reaching out, ${escapedName}!</h2>
              <p>We've received your message and will review it shortly.</p>
              <blockquote style="border-left:3px solid #3498db;margin:16px 0;padding:8px 16px;background:#f0f7ff;border-radius:4px;color:#333;">
                ${escapedFeedback.replace(/\r\n|\r|\n/g, '<br>')}
              </blockquote>
              <p style="color:#666;font-size:13px;">— Trip Dialed Team</p>
            </div>
          `,
        });
      } catch (error) {
        console.warn('Could not send feedback confirmation email:', error.message);
      }
    },

    async _sendAdminNotification({ userEmail, userName, text, type, diagnostics }) {
      try {
        const devRecipient = typeof getDevAdminEmail === 'function' ? getDevAdminEmail() : '';
        const recipient = !emailService.canSendReal() && devRecipient
          ? devRecipient
          : adminEmail;
        const escapedType = emailService.escapeHtml(type);
        const escapedName = emailService.escapeHtml(userName);
        const escapedEmail = emailService.escapeHtml(userEmail);
        const escapedText = emailService.escapeHtml(text);
        const diagRows = diagnostics && typeof diagnostics === 'object'
          ? Object.keys(diagnostics).map((k) => {
              const v = emailService.escapeHtml(String(diagnostics[k]));
              return `<tr><td style="color:#666;white-space:nowrap;padding:2px 8px 2px 0;">${emailService.escapeHtml(k)}</td><td style="padding:2px 0;">${v}</td></tr>`;
            }).join('')
          : '';
        await emailService.send({
          to: recipient,
          subject: `📬 New ${type} from ${userName} <${userEmail}>`,
          html: `
            <div style="font-family:sans-serif;max-width:540px;color:#1a1a2e;">
              <h3>New ${escapedType} received</h3>
              <p><strong>From:</strong> ${escapedName} (${escapedEmail})</p>
              <blockquote style="border-left:3px solid #e67e22;margin:16px 0;padding:8px 16px;background:#fff8f0;border-radius:4px;">
                ${escapedText.replace(/\r\n|\r|\n/g, '<br>')}
              </blockquote>
              ${diagRows ? `<h4 style="color:#666;margin:12px 0 4px 0;">Diagnostics (auto-attached)</h4><table style="font-size:12px;border-collapse:collapse;">${diagRows}</table>` : ''}
            </div>
          `,
        });
      } catch (error) {
        console.warn('Could not send admin feedback notification:', error.message);
      }
    },
  };
}
