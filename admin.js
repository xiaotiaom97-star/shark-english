(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  const labels = {pending_payment:'待核实付款',paid:'已核款，待分配老师',confirmed:'已确认，待上课',completed:'已完成',cancelled:'已取消'};
  const client = window.supabase?.createClient(config.url, config.publishableKey, {
    auth:{persistSession:true,autoRefreshToken:true}
  });
  let overview = {bookings:[],teachers:[],applications:[]};
  let metrics = {today:{},trend:[]};
  let chartMode = 'visitors';
  let ownerTeacher = null;
  let accounts = [];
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
  async function refreshUnread() {
    if (document.hidden) return;
    const data = await rpc('community_unread_counts');
    const count = Number(data?.total) || 0;
    const badge = $('#community-unread');
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.setAttribute('aria-label', `${count} 条未读消息`);
  }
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
    [overview,metrics,accounts] = await Promise.all([
      rpc('admin_get_overview'), rpc('admin_get_metrics'), rpc('admin_list_accounts')
    ]);
    const todayKey=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    metrics.today.total_users=accounts.length;
    metrics.today.new_users=accounts.filter(a=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(a.created_at))===todayKey).length;
    if (ownerTeacher && !overview.teachers.some(t=>t.id===ownerTeacher.id)) overview.teachers.push(ownerTeacher);
    render();
    message('数据已更新 · '+new Intl.DateTimeFormat('zh-CN',{
      timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'
    }).format(new Date())+'（北京时间）','ok');
  }
  const cell = (row,...children) => {
    const td = node('td');
    td.append(...children);
    row.append(td);
    return td;
  };
  const small = (text) => node('small',text);
  const number = value => Number(value || 0).toLocaleString('zh-CN');
  const pounds = value => '£'+Number(value || 0).toLocaleString('en-GB',{
    minimumFractionDigits:2,maximumFractionDigits:2
  });
  function renderMetrics() {
    $('#today-date').textContent = new Intl.DateTimeFormat('zh-CN',{
      timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'long'
    }).format(new Date())+' · 北京时间';
    const today = metrics.today || {};
    const cards = [
      ['独立访客',number(today.visitors),'全站访问的去重浏览器','◉',true],
      ['首页访客',number(today.home_visitors),'打开首页的去重浏览器','⌂'],
      ['页面浏览量',number(today.page_views),'全站页面打开次数','▤'],
      ['已登录活跃账号',number(today.active_accounts),'登录状态下访问的去重账号','♙'],
      ['今日新注册',number(today.new_users),'累计 '+number(today.total_users)+' 个账号（含管理员）','＋'],
      ['新预约订单',number(today.new_orders),'套餐按一笔订单计算','▦'],
      ['今日核款金额',pounds(today.verified_amount),'已核实 '+number(today.verified_orders)+' 笔订单','£',true],
      ['待核款金额',pounds(today.pending_amount),'待核实 '+number(today.pending_orders)+' 笔订单','◷']
    ];
    const holder=$('#metrics'); holder.replaceChildren();
    for (const [label,value,caption,icon,primary] of cards) {
      const card=node('article'); card.className='metric'+(primary?' primary':'');
      const head=node('div'); head.className='metric-head';
      const symbol=node('span',icon); symbol.className='metric-icon';
      const labelNode=node('span',label); labelNode.className='metric-label';
      head.append(labelNode,symbol);
      card.append(head,node('strong',value),small(caption));
      holder.append(card);
    }
    renderChart();
    const queue=$('#queue'); queue.replaceChildren();
    const paid=(overview.bookings||[]).filter(b=>b.status==='paid').length;
    const items=[
      ['待核款订单',number(today.pending_orders)],
      ['待分配老师的课',number(paid)],
      ['待审核老师',number((overview.applications||[]).length)]
    ];
    for (const [label,value] of items) {
      const item=node('div'); item.className='queue-item';
      const dot=node('i'); dot.className='dot'; dot.setAttribute('aria-hidden','true');
      item.append(dot,node('span',label),node('strong',value)); queue.append(item);
    }
  }
  function renderChart() {
    const points=metrics.trend||[];
    const chart=$('#chart'); chart.replaceChildren();
    $('#chart-visitors').classList.toggle('active',chartMode==='visitors');
    $('#chart-revenue').classList.toggle('active',chartMode==='verified_amount');
    $('#chart-description').textContent=chartMode==='visitors'?'每日独立访客':'每日核款预约英镑标价';
    if (!points.length) { chart.append(node('div','暂无趋势数据')); return; }
    const max=Math.max(1,...points.map(day=>Number(day[chartMode]||0)));
    chart.setAttribute('aria-label','近 7 日'+(chartMode==='visitors'?'独立访客':'核款金额')+'趋势');
    for (const day of points) {
      const value=Number(day[chartMode]||0);
      const col=node('div'); col.className='chart-day';
      const wrap=node('div'); wrap.className='chart-bar-wrap';
      const bar=node('div'); bar.className='chart-bar';
      bar.style.height=(value?Math.max(5,value/max*100):2)+'%';
      bar.title=day.date+' · '+(chartMode==='visitors'?number(value):pounds(value));
      wrap.append(bar);
      col.append(wrap,node('span',chartMode==='visitors'?number(value):'£'+number(value)),
        node('span',String(day.date).slice(5)));
      col.children[1].className='chart-value';
      col.children[2].className='chart-date';
      chart.append(col);
    }
  }
  function render() {
    const bookings = overview.bookings || [];
    renderMetrics();
    const body = $('#bookings');
    body.replaceChildren();
    const filter = $('#filter').value;
    const shown = bookings.filter(b=>filter==='all'||b.status===filter);
    $('#booking-count').textContent='当前显示 '+number(shown.length)+' 节课';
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
      if (b.status==='confirmed' && b.teacher_id) {
        const setup=node('a','设置腾讯会议');
        setup.href='meeting.html?booking='+encodeURIComponent(b.id);
        actions.append(setup);
      }
      if (b.status==='pending_payment') actions.append(button(b.group_id?'核实整组到账':'核实到账',async()=>{
        if (!confirm('是否已在微信账单中核实这笔实际到账？未到账请取消。')) return;
        const note=prompt('填写微信账单核对备注（如收款时间、付款人备注或交易单号；不要填写密码）：');
        if (!note) return;
        const count=await rpc('admin_mark_paid',{p_booking_id:b.id,p_payment_note:note.trim()});
        await load(); message('已核实 '+count+' 节课的付款；请逐节分配老师。','ok');
      }));
      if (ownerTeacher && b.status==='pending_payment' && !b.group_id && b.teacher_name==='鲨鱼英语 · 创办人') {
        actions.append(button('确认为免费测试课',async()=>{
          if (!confirm('确认这是你与该学生的免费测试课？该预约将标记为 £0、未收款，并开放课堂。')) return;
          await rpc('admin_confirm_owner_test',{p_booking_id:b.id});
          await load(); message('免费测试课已确认；请在“设置腾讯会议”中绑定本节课的会议链接。','ok');
        }));
      }
      if (b.status==='paid') {
        const select=node('select');
        select.setAttribute('aria-label','选择已审核老师');
        select.append(new Option('选择老师',''));
        for (const t of overview.teachers||[]) select.append(new Option(t.name+' · '+t.email,t.id));
        actions.append(select,button('分配并开放课堂',async()=>{
          if (!select.value) throw new Error('请先选择已审核的老师。');
          if (!confirm('确认老师档期并开放这节课的课堂入口？')) return;
          await rpc('admin_assign_teacher',{p_booking_id:b.id,p_teacher_id:select.value});
          await load(); message('已分配老师；绑定腾讯会议链接后，学生即可入会。','ok');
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
      const info=node('div');info.append(node('strong',p.name));
      const account=accounts.find(a=>a.id===p.id);
      if (account) info.append(teacherDetails(account));
      cell(row,info);
      cell(row,node('span',p.email));
      cell(row,node('span',p.phone));
      cell(row,button('批准成为老师',async()=>{
        if (!confirm('是否已人工核实该申请人的资料和授课资格？')) return;
        await rpc('admin_approve_teacher',{p_teacher_id:p.id});
        await load(); message('老师申请已批准。','ok');
      }));
      applicants.append(row);
    }
    const approved=$('#approved-teachers');
    approved.replaceChildren();
    const teachers=(overview.teachers||[]).filter(t=>t.id!==ownerTeacher?.id);
    if (!teachers.length) {
      const row=node('tr'); cell(row,node('span','尚无已开通的老师账号。')).colSpan=3; approved.append(row);
    }
    for (const t of teachers) {
      const row=node('tr');
      const info=node('div');info.append(node('strong',t.name));
      const account=accounts.find(a=>a.id===t.id);
      if (account) info.append(teacherDetails(account));
      cell(row,info);
      cell(row,node('span',t.email));
      const badge=node('span','已开通老师工作台'); badge.className='badge';
      cell(row,badge);
      approved.append(row);
    }
    const list=$('#accounts');list.replaceChildren();
    $('#total-accounts').textContent='累计 '+number(accounts.length)+' 个账号';
    $('#account-breakdown').textContent='学生 '+number(accounts.filter(a=>a.role==='student').length)+' · 老师申请 '+number(accounts.filter(a=>a.role==='teacher_pending').length)+' · 已批准老师 '+number(accounts.filter(a=>a.role==='teacher').length)+' · 管理员 '+number(accounts.filter(a=>a.role==='admin').length);
    for(const a of accounts){
      const row=node('tr');
      cell(row,node('strong',a.name));cell(row,node('span',a.email));
      cell(row,node('span',({student:'学生',teacher_pending:'老师申请',teacher:'已批准老师',admin:'管理员'})[a.role]||a.role));
      cell(row,node('span',a.verified?'已验证':'未验证'));
      cell(row,node('span',date(a.created_at,'Asia/Shanghai')));
      list.append(row);
    }
  }
  function teacherDetails(a){
    const details=node('details');
    const summary=node('summary','查看老师资料与报价');details.append(summary);
    if(a.photo_path){const img=node('img');img.alt='老师头像';img.width=72;img.height=72;img.style.borderRadius='12px';img.style.objectFit='cover';img.src=client.storage.from('teacher-photos').getPublicUrl(a.photo_path).data.publicUrl;details.append(img)}
    for(const [label,value] of [['简介',a.headline],['教学经历',a.bio],['履历说明',a.cv_summary]]) if(value) details.append(node('p',label+'：'+value));
    details.append(node('p','报价：Small Talk £'+(a.rate_talk??6)+' · 日常英语 £'+(a.rate_general??15)+' · 雅思口语 £'+(a.rate_ielts??17)));
    if(a.cv_path){const link=node('a','查看履历 PDF ↗');link.target='_blank';link.rel='noopener noreferrer';details.append(link);client.storage.from('teacher-cvs').createSignedUrl(a.cv_path,300).then(({data})=>{if(data?.signedUrl)link.href=data.signedUrl;else link.textContent='履历暂不可打开'}).catch(()=>{link.textContent='履历暂不可打开'})}
    return details;
  }
  $('#filter').addEventListener('change',render);
  $('#chart-visitors').addEventListener('click',()=>{chartMode='visitors';renderChart();});
  $('#chart-revenue').addEventListener('click',()=>{chartMode='verified_amount';renderChart();});
  $('#refresh').addEventListener('click',()=>load().catch(e=>message(e.message,'error')));
  (async()=>{
    if (!client) { message('账号服务暂时无法连接。','error'); return; }
    const {data:{user},error}=await client.auth.getUser();
    if (error||!user) { location.replace('account.html'); return; }
    const {data:profile,error:profileError}=await client.from('profiles')
      .select('role').eq('id',user.id).single();
    if (profileError||profile?.role!=='admin') { message('当前账号没有管理员权限。','error'); return; }
    const owner=user.email?.toLowerCase()==='zy382@exeter.ac.uk';
    $('#owner-switch').hidden=!owner;
    if (owner) ownerTeacher={id:user.id,name:'我自己（管理员）',email:user.email};
    refreshUnread().catch(()=>{});
    setInterval(()=>refreshUnread().catch(()=>{}),15000);
    document.addEventListener('visibilitychange',()=>refreshUnread().catch(()=>{}));
    await load();
  })().catch(error=>message('后台加载失败：'+error.message,'error'));
})();
