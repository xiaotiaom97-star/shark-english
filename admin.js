(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  const labels = {pending_payment:'待核实付款',paid:'已核款，待分配老师',confirmed:'已确认，待上课',completed:'已完成',cancelled:'已取消'};
  const client = window.supabase?.createClient(config.url, config.publishableKey, {
    auth:{persistSession:true,autoRefreshToken:true}
  });
  let overview = {bookings:[],teachers:[],applications:[]};
  const node = (tag,text) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = String(text);
    return el;
  };
  const message = (text,type='note') => {
    $('#message').textContent = text;
    $('#message').className = type;
  };
  const date = (value,zone) => new Intl.DateTimeFormat('zh-CN',{
    dateStyle:'medium',timeStyle:'short',timeZone:zone
  }).format(new Date(value));
  const rpc = async (name,args) => {
    const {data,error} = await client.rpc(name,args);
    if (error) throw new Error(error.message);
    return data;
  };
  const button = (label,action) => {
    const el = node('button',label);
    el.addEventListener('click',async () => {
      el.disabled = true;
      try { await action(); }
      catch (error) { message(error.message,'error'); }
      finally { el.disabled = false; }
    });
    return el;
  };
  async function load() {
    overview = await rpc('admin_get_overview');
    render();
    message('数据已更新。');
  }
  const cell = (row,...children) => {
    const td = node('td');
    td.append(...children);
    row.append(td);
    return td;
  };
  const small = (text) => node('small',text);
  function render() {
    const bookings = overview.bookings || [];
    const stats = $('#stats');
    stats.replaceChildren();
    for (const [status,label] of [['pending_payment','待核款'],['paid','已核款待分配'],['confirmed','已确认'],['completed','已完成']]) {
      const card = node('div');
      card.className = 'stat';
      card.append(node('span',label),node('strong',bookings.filter(b=>b.status===status).length));
      stats.append(card);
    }
    const body = $('#bookings');
    body.replaceChildren();
    const filter = $('#filter').value;
    const shown = bookings.filter(b=>filter==='all'||b.status===filter);
    if (!shown.length) {
      const row=node('tr'); cell(row,node('span','暂无该状态的预约。')).colSpan=6; body.append(row);
    }
    for (const b of shown) {
      const row=node('tr');
      const assignedTeacher=(overview.teachers||[]).find(t=>t.id===b.teacher_id);
      const order=node('div',b.id.slice(0,8).toUpperCase());
      if (b.group_id) order.append(small('套餐组 '+b.group_id.slice(0,8).toUpperCase()));
      cell(row,order,small('提交：'+date(b.created_at,'Asia/Shanghai')));
      cell(row,node('strong',b.student_name||'未知'),small(b.student_email||''),small(b.student_phone||''));
      cell(row,node('strong',b.course_name),small('意向老师：'+(b.teacher_name||'未选择')),
        small('授课老师：'+(assignedTeacher?.name|| (b.teacher_id?'已分配老师':'待分配'))),
        small('北京时间：'+date(b.starts_at,'Asia/Shanghai')),
        small('英国时间：'+date(b.starts_at,'Europe/London')));
      cell(row,node('strong','£'+Number(b.price_gbp).toFixed(2)),
        small(b.payment_checked_at?'核款：'+date(b.payment_checked_at,'Asia/Shanghai'):'尚未核款'),
        small(b.payment_note||''));
      const badge=node('span',labels[b.status]||b.status); badge.className='badge';
      cell(row,badge,b.completed_at?small('完成：'+date(b.completed_at,'Asia/Shanghai')):small(''));
      const actions=node('div'); actions.className='actions';
      if (b.status==='pending_payment') actions.append(button(b.group_id?'核实整组到账':'核实到账',async()=>{
        if (!confirm('是否已在微信账单中核实这笔实际到账？未到账请取消。')) return;
        const note=prompt('填写微信账单核对备注（如收款时间、付款人备注或交易单号；不要填写密码）：');
        if (!note) return;
        const count=await rpc('admin_mark_paid',{p_booking_id:b.id,p_payment_note:note.trim()});
        await load(); message('已核实 '+count+' 节课的付款；请逐节分配老师。','ok');
      }));
      if (b.status==='paid') {
        const select=node('select');
        select.setAttribute('aria-label','选择已审核老师');
        select.append(new Option('选择老师',''));
        for (const t of overview.teachers||[]) select.append(new Option(t.name+' · '+t.email,t.id));
        actions.append(select,button('分配并开放课堂',async()=>{
          if (!select.value) throw new Error('请先选择已审核的老师。');
          if (!confirm('确认老师档期并开放这节课的课堂入口？')) return;
          await rpc('admin_assign_teacher',{p_booking_id:b.id,p_teacher_id:select.value});
          await load(); message('已分配老师，课堂将在开课前 15 分钟开放。','ok');
        }));
      }
      if (b.status==='confirmed') actions.append(button('确认已上完课',async()=>{
        if (!confirm('你已核实这节课确实完成了吗？')) return;
        await rpc('admin_complete_booking',{p_booking_id:b.id});
        await load(); message('已标记课程完成。','ok');
      }));
      cell(row,actions);
      body.append(row);
    }
    const applicants=$('#applications');
    applicants.replaceChildren();
    if (!(overview.applications||[]).length) {
      const row=node('tr'); cell(row,node('span','暂无待审核申请。')).colSpan=4; applicants.append(row);
    }
    for (const p of overview.applications||[]) {
      const row=node('tr');
      cell(row,node('strong',p.name));
      cell(row,node('span',p.email));
      cell(row,node('span',p.phone));
      cell(row,button('批准成为老师',async()=>{
        if (!confirm('是否已人工核实该申请人的资料和授课资格？')) return;
        await rpc('admin_approve_teacher',{p_teacher_id:p.id});
        await load(); message('老师申请已批准。','ok');
      }));
      applicants.append(row);
    }
  }
  $('#filter').addEventListener('change',render);
  $('#refresh').addEventListener('click',()=>load().catch(e=>message(e.message,'error')));
  (async()=>{
    if (!client) { message('账号服务暂时无法连接。','error'); return; }
    const {data:{user},error}=await client.auth.getUser();
    if (error||!user) { location.replace('account.html'); return; }
    const {data:profile,error:profileError}=await client.from('profiles')
      .select('role').eq('id',user.id).single();
    if (profileError||profile?.role!=='admin') { message('当前账号没有管理员权限。','error'); return; }
    await load();
  })().catch(error=>message('后台加载失败：'+error.message,'error'));
})();
