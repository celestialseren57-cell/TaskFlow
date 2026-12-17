const {reply,requireAdmin}=require('../lib/_shared.cjs');
const {sendEmail,getUserEmail,sendAdminAlert}=require('../lib/_email.cjs');
const money = n => `KES ${Number(n || 0).toLocaleString('en-KE')}`;
exports.handler=async event=>{
 if(event.httpMethod==='OPTIONS')return {statusCode:204,headers:require('../lib/_shared.cjs').headers,body:''};
 if(event.httpMethod!=='POST')return reply(405,{error:'Method not allowed'});
 try{
  const {admin,user}=await requireAdmin(event);const {kind,id,decision}=JSON.parse(event.body||'{}');
  if(!['payment','submission','withdrawal'].includes(kind)||!id||!(['approve','reject'].includes(decision)||(kind==='withdrawal'&&decision==='mark_paid')))return reply(400,{error:'Invalid review request.'});
  const {error}=decision==='mark_paid' ? await admin.rpc('admin_mark_withdrawal_paid',{p_actor:user.id,p_id:id}) : await admin.rpc('admin_review_request',{p_actor:user.id,p_kind:kind,p_id:id,p_decision:decision});
  if(error)throw error;
  try {
   let table = kind === 'payment' ? 'payments' : kind === 'submission' ? 'task_submissions' : 'withdrawal_requests';
   const {data: record, error: recordError} = await admin.from(table).select('*').eq('id',id).single();
   if(recordError) throw recordError;
   const {email,name} = await getUserEmail(admin,record.user_id);
   const approved = decision === 'approve';
   if(decision==='mark_paid') {
    await sendEmail({to:email,subject:'Your TaskFlow withdrawal has been paid',title:'M-Pesa payout completed',message:`${name}, the administrator has confirmed that your withdrawal was sent through M-Pesa.`,details:[['Amount',money(record.amount)],['M-Pesa number',record.mpesa_phone],['Status','Paid']],buttonUrl:process.env.APP_URL});
    await sendAdminAlert({subject:'TaskFlow payout marked paid',title:'Withdrawal payout completed',message:`An administrator confirmed an M-Pesa payout to ${name} (${email}).`,details:[['Amount',money(record.amount)],['M-Pesa number',record.mpesa_phone]]});
    return reply(200,{ok:true,notificationAttempted:true});
   }
   const subjectByKind = {
    payment: approved ? 'Your TaskFlow membership is active' : 'Your membership payment needs attention',
    submission: approved ? 'Your task was approved and earnings credited' : 'Your task submission was not approved',
    withdrawal: approved ? 'Your withdrawal request was approved' : 'Your withdrawal request was declined'
   };
   const titleByKind = {
    payment: approved ? 'Membership activated' : 'Payment not approved',
    submission: approved ? 'Task approved' : 'Task not approved',
    withdrawal: approved ? 'Withdrawal approved â€” payout still pending' : 'Withdrawal request declined'
   };
   const messageByKind = {
    payment: approved ? 'Your M-Pesa payment was verified and your TaskFlow membership is now active. You can sign in and access available tasks.' : 'Your membership payment could not be approved. Please check your M-Pesa transaction details and contact support before submitting again.',
    submission: approved ? 'Your task passed review. The reward has been credited to your TaskFlow wallet.' : 'Your task did not pass review. Please check the task instructions and contact support if you believe this was an error.',
    withdrawal: approved ? 'Your request passed review and the requested amount has been reserved from your wallet. This is not confirmation that the M-Pesa transfer has been sent. You will receive another notification after the administrator confirms payout.' : 'Your withdrawal request was declined. If a reason was provided by the administrator, please contact support for clarification. Any amount not paid remains subject to your wallet balance and ledger.'
   };
   const details = [['Request type',kind],['Decision',decision],['Amount',money(record.amount)]];
   if(record.mpesa_reference) details.push(['M-Pesa reference',record.mpesa_reference]);
   if(record.mpesa_phone) details.push(['M-Pesa number',record.mpesa_phone]);
   await sendEmail({to:email,subject:subjectByKind[kind],title:titleByKind[kind],message:`${name}, ${messageByKind[kind]}`,details,buttonUrl:process.env.APP_URL});
   await sendAdminAlert({subject:`TaskFlow review completed: ${kind}`,title:'A request was reviewed',message:`An administrator reviewed a ${kind} request for ${name} (${email}).`,details});
  } catch(emailError) { console.error('Review succeeded but notification failed:',emailError); }
  return reply(200,{ok:true,notificationAttempted:true});
 }catch(e){return reply(e.message==='Administrator access required.'?403:400,{error:e.message||'Review failed.'});}
};
