const { reply, clients, headers } = require('../lib/_shared.cjs');
const crypto = require('crypto');
const AMOUNT = 200;

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  throw new Error('Enter a valid Kenyan Safaricom number, for example 07XXXXXXXX or 2547XXXXXXXX.');
}
function timestamp() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const v = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${v.year}${v.month}${v.day}${v.hour}${v.minute}${v.second}`;
}
exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed.' });
  let admin, user, payment;
  try {
    const auth = event.headers.authorization || event.headers.Authorization || '';
    if (!auth.startsWith('Bearer ')) return reply(401, { error: 'Please sign in again.' });
    admin = clients();
    const { data: authData, error: authError } = await admin.auth.getUser(auth.slice(7));
    if (authError || !authData.user) return reply(401, { error: 'Your session is invalid. Please sign in again.' });
    user = authData.user;
    const { data: profile, error: profileError } = await admin.from('profiles').select('membership_status,role').eq('id', user.id).single();
    if (profileError || !profile) throw new Error('Could not load your TaskFlow profile.');
    if (profile.membership_status === 'active' || profile.role === 'admin') return reply(409, { error: 'Your membership is already active.' });
    const phone = normalizePhone(JSON.parse(event.body || '{}').phone);
    const missing = ['DARAJA_CONSUMER_KEY','DARAJA_CONSUMER_SECRET','DARAJA_SHORTCODE','DARAJA_PASSKEY','MPESA_CALLBACK_URL'].filter(k => !process.env[k]);
    if (missing.length) return reply(503, { error: `M-Pesa is not configured on the server yet. Missing: ${missing.join(', ')}.` });
    const id = crypto.randomUUID();
    const { data: created, error: insertError } = await admin.from('payments').insert({ id, user_id: user.id, amount: AMOUNT, mpesa_reference: `STK-${id}`, sender_phone: phone, status: 'pending' }).select('id').single();
    if (insertError) throw insertError;
    payment = created;
    const credentials = Buffer.from(`${process.env.DARAJA_CONSUMER_KEY}:${process.env.DARAJA_CONSUMER_SECRET}`).toString('base64');
    const tokenResponse = await fetch(`${process.env.DARAJA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${credentials}` } });
    const tokenBody = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenBody.access_token) throw new Error(tokenBody.error_description || 'Could not authenticate with M-Pesa.');
    const ts = timestamp();
    const password = Buffer.from(`${process.env.DARAJA_SHORTCODE}${process.env.DARAJA_PASSKEY}${ts}`).toString('base64');
    const host = process.env.DARAJA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
    const stkResponse = await fetch(`${host}/mpesa/stkpush/v1/processrequest`, { method: 'POST', headers: { Authorization: `Bearer ${tokenBody.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ BusinessShortCode: process.env.DARAJA_SHORTCODE, Password: password, Timestamp: ts, TransactionType: process.env.DARAJA_TRANSACTION_TYPE || 'CustomerPayBillOnline', Amount: AMOUNT, PartyA: phone, PartyB: process.env.DARAJA_SHORTCODE, PhoneNumber: phone, CallBackURL: process.env.MPESA_CALLBACK_URL, AccountReference: 'TASKFLOW', TransactionDesc: 'TaskFlow membership' }) });
    const stkBody = await stkResponse.json();
    if (!stkResponse.ok || String(stkBody.ResponseCode) !== '0') throw new Error(stkBody.errorMessage || stkBody.ResponseDescription || 'Safaricom did not accept the STK Push request.');
    const { error: updateError } = await admin.from('payments').update({ merchant_request_id: stkBody.MerchantRequestID, checkout_request_id: stkBody.CheckoutRequestID }).eq('id', id);
    if (updateError) throw updateError;
    return reply(200, { ok: true, paymentId: id, message: 'M-Pesa prompt sent. Check your phone and complete the KES 200 payment.' });
  } catch (error) {
    if (admin && payment) await admin.from('payments').update({ status: 'failed', result_desc: error.message }).eq('id', payment.id);
    console.error('STK push error:', error);
    return reply(400, { error: error.message || 'Could not start M-Pesa payment.' });
  }
};
