const { reply, clients, headers } = require('../lib/_shared.cjs');
exports.handler = async event => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed.' });
  try {
    const payload = JSON.parse(event.body || '{}');
    const callback = payload?.Body?.stkCallback;
    if (!callback?.CheckoutRequestID) return reply(400, { ResultCode: 1, ResultDesc: 'Invalid callback payload.' });
    const admin = clients();
    const success = Number(callback.ResultCode) === 0;
    const items = callback.CallbackMetadata?.Item || [];
    const receipt = items.find(x => x.Name === 'MpesaReceiptNumber')?.Value;
    const phone = items.find(x => x.Name === 'PhoneNumber')?.Value;
    const amount = items.find(x => x.Name === 'Amount')?.Value;
    const { data: payment, error: findError } = await admin.from('payments').select('id,user_id,amount,status').eq('checkout_request_id', callback.CheckoutRequestID).single();
    if (findError || !payment) return reply(200, { ResultCode: 0, ResultDesc: 'Callback received; no matching payment was found.' });
    if (payment.status !== 'pending') return reply(200, { ResultCode: 0, ResultDesc: 'Payment already processed.' });
    if (success && Number(amount) === Number(payment.amount) && Number(amount) === 200 && receipt) {
      const { error: updateError } = await admin.from('payments').update({ status: 'approved', mpesa_reference: receipt, sender_phone: phone ? String(phone) : undefined, result_code: 0, result_desc: 'Payment confirmed by M-Pesa.' }).eq('id', payment.id);
      if (updateError) throw updateError;
      const { error: profileError } = await admin.from('profiles').update({ membership_status: 'active' }).eq('id', payment.user_id);
      if (profileError) throw profileError;
    } else {
      const { error: updateError } = await admin.from('payments').update({ status: 'failed', result_code: Number(callback.ResultCode), result_desc: callback.ResultDesc || 'M-Pesa payment was not completed.' }).eq('id', payment.id);
      if (updateError) throw updateError;
    }
    return reply(200, { ResultCode: 0, ResultDesc: 'Callback processed successfully.' });
  } catch (error) {
    console.error('M-Pesa callback processing failed:', error);
    return reply(500, { ResultCode: 1, ResultDesc: 'Callback processing failed.' });
  }
};
