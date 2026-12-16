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
    subject: 'Restablece tu contraseña de 5K La Vuelta Verde',
    html: `<p>Hola ${safeId},</p><p>Usa este enlace para restablecer tu contraseña (caduca en 1 hora):</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>Si no lo solicitaste, ignora este mensaje.</p>`,
    text: `Hola ${textId},\n\nRestablece tu contraseña (caduca en 1 hora): ${textUrl}\n\nSi no lo solicitaste, ignora este mensaje.`,
  };
}

export function buildVolunteerEmail({ name = '', email = '', message = '' } = {}) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeMessage = escapeHtml(message).replace(/\n/g, '<br>');
  return {
    subject: 'Nuevo voluntario 5K La Vuelta Verde',
    html: `<p><strong>Nombre:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Mensaje:</strong></p><p>${safeMessage}</p>`,
    text: `Nombre: ${clean(name)}\nEmail: ${clean(email)}\n\n${clean(message)}`,
  };
}

export function buildResultsReadyEmail({ runnerId = '', displayName = '', editionNumber = 0, date = '', resultsUrl = '' } = {}) {
  const safeName = escapeHtml(displayName || runnerId || 'corredor/a');
  const safeEdition = escapeHtml(editionNumber);
  const safeDate = escapeHtml(date);
  const safeUrl = escapeHtml(resultsUrl);
  const textUrl = clean(resultsUrl);
  return {
    subject: `Resultados listos — 5K La Vuelta Verde edición #${clean(editionNumber)}`,
    html: `<p>Hola ${safeName},</p><p>Los resultados de <strong>5K La Vuelta Verde edición #${safeEdition}</strong> (${safeDate}) ya están disponibles.</p><p><a href="${safeUrl}">Ver resultados</a></p><p>Si no esperabas este mensaje, puedes ignorarlo.</p>`,
    text: `Hola ${clean(displayName || runnerId || 'corredor/a')},\n\nLos resultados de 5K La Vuelta Verde edición #${clean(editionNumber)} (${clean(date)}) ya están disponibles.\n\nVer resultados: ${textUrl}\n`,
  };
}
