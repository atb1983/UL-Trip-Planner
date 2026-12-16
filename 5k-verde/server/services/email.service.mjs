function clean(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\r\n?/g, '\n');
}

export function escapeHtml(value) {
  return clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPasswordResetEmail({ runnerId = '', resetUrl = '' } = {}) {
  const safeId = escapeHtml(runnerId);
  const safeUrl = escapeHtml(resetUrl);
  const textId = clean(runnerId);
  const textUrl = clean(resetUrl);
  return {
    subject: 'Restablece tu contraseña de 5K Verde',
    html: `<p>Hola ${safeId},</p><p>Usa este enlace para restablecer tu contraseña (caduca en 1 hora):</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>Si no lo solicitaste, ignora este mensaje.</p>`,
    text: `Hola ${textId},\n\nRestablece tu contraseña (caduca en 1 hora): ${textUrl}\n\nSi no lo solicitaste, ignora este mensaje.`,
  };
}

export function buildVolunteerEmail({ name = '', email = '', message = '' } = {}) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeMessage = escapeHtml(message).replace(/\n/g, '<br>');
  return {
    subject: 'Nuevo voluntario 5K Verde',
    html: `<p><strong>Nombre:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Mensaje:</strong></p><p>${safeMessage}</p>`,
    text: `Nombre: ${clean(name)}\nEmail: ${clean(email)}\n\n${clean(message)}`,
  };
}
