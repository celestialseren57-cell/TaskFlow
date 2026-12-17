const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const money = value => `KES ${Number(value || 0).toLocaleString('en-KE')}`;

exports.sendEmail = async ({to, subject, title, message, details = [], buttonUrl, buttonText = 'Open TaskFlow'}) => {
  if (!to) return { skipped: true, reason: 'No recipient email' };
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.BREVO_SENDER_EMAIL;
  const fromName = process.env.BREVO_SENDER_NAME || 'TaskFlow';
  if (!apiKey || !from) {
    console.warn('Email not sent: BREVO_API_KEY or BREVO_SENDER_EMAIL is not configured.');
    return { skipped: true, reason: 'Brevo is not configured' };
  }
  const detailHtml = details.length ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:20px 0">${details.map(([k,v]) => `<tr><td style="padding:9px 0;color:#64748b;border-bottom:1px solid #e2e8f0">${escapeHtml(k)}</td><td style="padding:9px 0;text-align:right;font-weight:600;border-bottom:1px solid #e2e8f0">${escapeHtml(v)}</td></tr>`).join('')}</table>` : '';
  const actionHtml = buttonUrl ? `<p style="margin:26px 0"><a href="${escapeHtml(buttonUrl)}" style="background:#6656d9;color:#fff;padding:12px 18px;border-radius:9px;text-decoration:none;font-weight:600">${escapeHtml(buttonText)}</a></p>` : '';
  const htmlContent = `<!doctype html><html><body style="margin:0;background:#f3f5fb;font-family:Arial,sans-serif;color:#172033"><div style="max-width:600px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden"><div style="background:#17172b;padding:24px 30px;color:#fff;font-size:22px;font-weight:700">TaskFlow</div><div style="padding:30px"><h1 style="font-size:23px;margin:0 0 16px">${escapeHtml(title)}</h1><p style="line-height:1.65;color:#475569">${escapeHtml(message)}</p>${detailHtml}${actionHtml}<p style="font-size:12px;line-height:1.6;color:#94a3b8;margin-top:30px">If you did not expect this message, contact the TaskFlow support team. Never share your password, M-Pesa PIN or one-time verification codes.</p></div></div></body></html>`;
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'accept': 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ sender: { name: fromName, email: from }, to: [{ email: to }], subject, htmlContent })
  });
  if (!response.ok) {
    const errorText = await response.text();
    console.error('Brevo email error:', response.status, errorText);
    throw new Error('Email provider rejected the notification. Check Brevo sender verification and API key.');
  }
  return response.json();
};

exports.getUserEmail = async (admin, userId) => {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error) throw error;
  return { email: data.user?.email, name: data.user?.user_metadata?.full_name || 'there' };
};

exports.sendAdminAlert = async ({subject, title, message, details = []}) => {
  const address = process.env.ADMIN_NOTIFICATION_EMAIL;
  if (!address) return;
  return exports.sendEmail({to: address, subject, title, message, details, buttonUrl: process.env.APP_URL});
};
