(() => {
 'use strict';
 const $=s=>document.querySelector(s), cfg=window.SHARK_ACCOUNT_CONFIG;
 const db=window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true}});
 let me,peer;
 const el=(tag,text)=>{const x=document.createElement(tag);x.textContent=text;return x};
 const say=(text,kind='note')=>{$('#status').textContent=text;$('#status').className=kind};
 async function rpc(name,args){const {data,error}=await db.rpc(name,args);if(error)throw Error(error.message);return data}
 async function refreshUnread(){
   const data=await rpc('community_unread_counts');
   document.querySelectorAll('[data-peer-id]').forEach(button=>{
     const count=Number(data.by_sender?.[button.dataset.peerId])||0;
     const badge=button.querySelector('.person-unread');
     badge.hidden=count===0;
     badge.textContent=count>99?'99+':String(count);
     button.setAttribute('aria-label',`${button.dataset.name}，${count} 条未读消息`);
   });
   const total=Number(data.total)||0;
   document.title=(total?`(${total>99?'99+':total}) `:'')+'好友与聊天 · 鲨鱼英语';
 }
 async function contacts(){
   const [data,unread]=await Promise.all([rpc('community_contacts'),rpc('community_unread_counts')]);
   $('#incoming').replaceChildren();$('#outgoing').replaceChildren();$('#contacts').replaceChildren();
   for(const r of data.incoming){const row=el('div',r.name+' ');row.className='request';const actions=el('span','');
     for(const [label,yes] of [['接受',true],['拒絕',false]]){const b=el('button',label);if(!yes)b.className='secondary';b.onclick=async()=>{try{await rpc('respond_friend',{p_id:r.id,p_accept:yes});await contacts();say(yes?'已成為好友':'已拒絕申請','ok')}catch(e){say(e.message,'error')}};actions.append(b)}row.append(actions);$('#incoming').append(row)}
   if(!data.incoming.length)$('#incoming').append(el('p','暫無新申請'));
   for(const r of data.outgoing)$('#outgoing').append(el('div',r.name));
   if(!data.outgoing.length)$('#outgoing').append(el('p','暫無待接受申請'));
   const seen=new Set();
   for(const c of [...data.friends,...data.admins,...data.teachers,...(data.students||[]),...(data.assigned_teachers||[])]){if(seen.has(c.id))continue;seen.add(c.id);
     const b=el('button',c.name+(c.role==='admin'||data.admins.some(a=>a.id===c.id)?' · 管理員':''));b.className='person'+(peer?.id===c.id?' active':'');
     b.dataset.peerId=c.id;b.dataset.name=c.name;
     const count=Number(unread.by_sender?.[c.id])||0,badge=el('span',count>99?'99+':String(count));
     badge.className='person-unread';badge.hidden=count===0;b.append(badge);
     b.setAttribute('aria-label',`${c.name}，${count} 条未读消息`);
     b.onclick=()=>{peer=c;$('#peer-name').textContent='與 '+c.name+' 聊天';
       $('#contacts').querySelectorAll('.person').forEach(x=>x.classList.toggle('active',x===b));
       messages().catch(e=>say(e.message,'error'))};$('#contacts').append(b)}
   if(!seen.size)$('#contacts').append(el('p','暫無好友或已分配的師生'));
   const requested=new URLSearchParams(location.search).get('peer');
   if(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requested||'')&&!peer&&seen.has(requested)) $('#contacts').querySelector(`[data-peer-id="${requested}"]`)?.click();
   const total=Number(unread.total)||0;
   document.title=(total?`(${total>99?'99+':total}) `:'')+'好友与聊天 · 鲨鱼英语';
 }
 async function messages(){
   if(!peer)return;
   const openedPeer=peer;
   const rows=await rpc('community_messages',{p_peer:openedPeer.id});
   if(peer?.id!==openedPeer.id)return;
   const box=$('#messages');box.replaceChildren();
   for(const m of rows){const x=el('div',m.body);x.className='bubble'+(m.sender_id===me?' mine':'');
     const t=el('small',new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(m.created_at)));x.append(t);box.append(x)}
   if(!rows.length)box.append(el('p','還沒有訊息，打個招呼吧。'));box.scrollTop=box.scrollHeight;
   const newestIncoming=rows.filter(m=>m.sender_id===openedPeer.id).reduce((max,m)=>Math.max(max,Number(m.id)),0);
   if(newestIncoming&&!document.hidden){
     await rpc('mark_community_read',{p_peer:openedPeer.id,p_through_id:newestIncoming});
     await refreshUnread();
   }
 }
 $('#add-form').onsubmit=async e=>{e.preventDefault();try{await rpc('request_friend',{p_email:new FormData(e.target).get('email').trim()});e.target.reset();await contacts();say('好友申請已發送。','ok')}catch(x){say(x.message,'error')}};
 $('#send-form').onsubmit=async e=>{e.preventDefault();if(!peer){say('請先選擇好友。','error');return}try{await rpc('send_community_message',{p_peer:peer.id,p_body:new FormData(e.target).get('body')});e.target.reset();await messages()}catch(x){say(x.message,'error')}};
 (async()=>{const {data:{user}}=await db.auth.getUser();if(!user){location.replace('account.html');return}me=user.id;await contacts();say('每 15 秒更新一次對話和未讀訊息。');
   setInterval(()=>{if(document.hidden)return;refreshUnread().catch(()=>{});if(peer)messages().catch(()=>{})},15000);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshUnread().catch(()=>{});if(peer)messages().catch(()=>{})}})
 })().catch(e=>say(e.message,'error'));
})();
