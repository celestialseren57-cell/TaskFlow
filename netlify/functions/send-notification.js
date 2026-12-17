const { reply, clients } = require('../lib/_shared.cjs');
const { sendEmail, getUserEmail, sendAdminAlert } = require('../lib/_email.cjs');
const templates = {
  registration: { subject: 'Welcome to TaskFlow', title: 'Welcome to TaskFlow', message: 'Your registration has been received. Please verify your email using the confirmation link sent by the authentication system before signing in.' },
  login: { subject: 'New sign-in to your TaskFlow account', title: 'A sign-in was successful', message: 'Your TaskFlow account was just used to sign in. If this was not you, reset your password and contact support.' },
  password_changed: { subject: 'Your TaskFlow password was changed', title: 'Password updated', message: 'Your account password was changed successfully. If you did not make this change, reset it immediately and contact support.' },
  payment_submitted: { subject: 'We received your membership payment details', title: 'Payment submitted for review', message: 'We received your M-Pesa transaction details. Your membership remains locked while an administrator verifies the payment.' },
  withdrawal_requested: { subject: 'Your withdrawal request was received', title: 'Withdrawal request received', message: 'Your withdrawal request is now awaiting administrator review. This message does not mean the M-Pesa payout has been sent.' },
  task_submitted: { subject: 'Your task submission is in review', title: 'Task submitted successfully', message: 'Your task submission has been received. Any reward is credited only after an administrator approves the work.' }
};
exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: require('../lib/_shared.cjs').headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  try {
    const auth = event.headers.authorization || event.headers.Authorization || '';
    if (!auth.startsWith('Bearer ')) return reply(401, { error: 'Authentication required.' });
    const admin = clients();
    const { data: { user }, error } = await admin.auth.getUser(auth.slice(7));
    if (error || !user) return reply(401, { error: 'Invalid session.' });
    const { type, details = [] } = JSON.parse(event.body || '{}');
    const template = templates[type];
    if (!template) return reply(400, { error: 'Unsupported notification type.' });
    const safeDetails = Array.isArray(details) ? details.slice(0, 5).map(item => [String(item.label || '').slice(0, 40), String(item.value || '').slice(0, 100)]) : [];
    const { email, name } = await getUserEmail(admin, user.id);
    await sendEmail({ to: email, ...template, message: `${name}, ${template.message}`, details: safeDetails, buttonUrl: process.env.APP_URL });
    if (['registration', 'payment_submitted', 'withdrawal_requested', 'task_submitted'].includes(type)) {
      await sendAdminAlert({ subject: `TaskFlow admin alert: ${template.subject}`, title: template.title, message: `${name} (${email}) triggered this event.`, details: safeDetails });
    }
    return reply(200, { ok: true });
  } catch (error) {
    console.error('Notification error:', error);
    return reply(502, { error: 'Notification could not be sent. The platform action itself may still have succeeded.' });
  }
};
