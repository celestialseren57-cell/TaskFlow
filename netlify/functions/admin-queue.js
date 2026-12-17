const {reply,requireAdmin}=require('../lib/_shared.cjs');
exports.handler=async event=>{
 if(event.httpMethod==='OPTIONS')return {statusCode:204,headers:require('../lib/_shared.cjs').headers,body:''};
 if(event.httpMethod!=='GET')return reply(405,{error:'Method not allowed'});
 try{
  const {admin}=await requireAdmin(event);
  const [payments,withdrawals,submissions]=await Promise.all([
   admin.from('payments').select('*').order('created_at',{ascending:false}).limit(100),
   admin.from('withdrawal_requests').select('*').order('created_at',{ascending:false}).limit(100),
   admin.from('task_submissions').select('*,tasks(title,reward)').order('created_at',{ascending:false}).limit(100)
  ]);
  for(const r of [payments,withdrawals,submissions])if(r.error)throw r.error;
  return reply(200,{payments:payments.data,withdrawals:withdrawals.data,submissions:submissions.data});
 }catch(e){return reply(e.message==='Administrator access required.'?403:400,{error:e.message||'Could not load admin queue.'});}
};
