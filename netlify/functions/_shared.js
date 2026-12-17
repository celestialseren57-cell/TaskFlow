const { createClient } = require('@supabase/supabase-js');
exports.headers = {'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
exports.reply = (statusCode, body) => ({statusCode,headers:exports.headers,body:JSON.stringify(body)});
exports.clients = () => {
 const url=process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) throw new Error('Server Supabase environment variables are missing.');
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
};
exports.requireAdmin = async event => {
 const auth=event.headers.authorization||event.headers.Authorization||'';
 if(!auth.startsWith('Bearer ')) throw new Error('Authentication required.');
 const admin=exports.clients();
 const {data:{user},error}=await admin.auth.getUser(auth.slice(7));
 if(error||!user) throw new Error('Invalid session.');
 const {data:profile,error:profileError}=await admin.from('profiles').select('role').eq('id',user.id).single();
 if(profileError||profile?.role!=='admin') throw new Error('Administrator access required.');
 return {admin,user};
};
