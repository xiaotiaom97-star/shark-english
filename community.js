(() => {
 'use strict';
 const $=s=>document.querySelector(s), cfg=window.SHARK_ACCOUNT_CONFIG;
 const db=window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true}});
 let me,peer;
 const el=(tag,text)=>{const x=document.createElement(tag);x.textContent=text;return x};
 const say=(text,kind='note')=>{$('#status').textContent=text;$('#status').className=kind};
 async function rpc(name,args){const {data,error}=await db.rpc(name,args);if(error)throw Error(error.message);return data}
 async function contacts(){
   const data=await rpc('community_contacts');
   $('#incoming').replaceChildren();$('#outgoing').replaceChildren();$('#contacts').replaceChildren();
   for(const r of data.incoming){const row=el('div',r.name+' ');row.className='request';const actions=el('span','');
     for(const [label,yes] of [['接受',true],['拒絕',false]]){const b=el('button',label);if(!yes)b.className='secondary';b.onclick=async()=>{try{await rpc('respond_friend',{p_id:r.id,p_accept:yes});await contacts();say(yes?'已成為好友':'已拒絕申請','ok')}catch(e){say(e.message,'error')}};actions.append(b)}row.append(actions);$('#incoming').append(row)}
   if(!data.incoming.length)$('#incoming').append(el('p','暫無新申請'));
   for(const r of data.outgoing)$('#outgoing').append(el('div',r.name));
   if(!data.outgoing.length)$('#outgoing').append(el('p','暫無待接受申請'));
   const seen=new Set();
   for(const c of [...data.friends,...data.admins,...data.teachers]){if(seen.has(c.id))continue;seen.add(c.id);
     const b=el('button',c.name+(c.role==='admin'||data.admins.some(a=>a.id===c.id)?' · 管理員':''));b.className='person'+(peer?.id===c.id?' active':'');
     b.onclick=()=>{peer=c;$('#peer-name').textContent='與 '+c.name+' 聊天';contacts();messages()};$('#contacts').append(b)}
   if(!seen.size)$('#contacts').append(el('p','暫無好友'));
 }
 async function messages(){
   if(!peer)return;
   const rows=await rpc('community_messages',{p_peer:peer.id}),box=$('#messages');box.replaceChildren();
   for(const m of rows){const x=el('div',m.body);x.className='bubble'+(m.sender_id===me?' mine':'');
     const t=el('small',new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(m.created_at)));x.append(t);box.append(x)}
   if(!rows.length)box.append(el('p','還沒有訊息，打個招呼吧。'));box.scrollTop=box.scrollHeight;
 }
 $('#add-form').onsubmit=async e=>{e.preventDefault();try{await rpc('request_friend',{p_email:new FormData(e.target).get('email').trim()});e.target.reset();await contacts();say('好友申請已發送。','ok')}catch(x){say(x.message,'error')}};
 $('#send-form').onsubmit=async e=>{e.preventDefault();if(!peer){say('請先選擇好友。','error');return}try{await rpc('send_community_message',{p_peer:peer.id,p_body:new FormData(e.target).get('body')});e.target.reset();await messages()}catch(x){say(x.message,'error')}};
 (async()=>{const {data:{user}}=await db.auth.getUser();if(!user){location.replace('account.html');return}me=user.id;await contacts();say('每 15 秒更新一次對話。');setInterval(()=>{if(!document.hidden&&peer)messages().catch(()=>{})},15000)})().catch(e=>say(e.message,'error'));
})();
