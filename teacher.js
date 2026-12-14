(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let zh = localStorage.getItem('teacherLanguage') === 'zh';
  const tr = (en, cn) => zh ? cn : en;
  const node = (tag, text, cls) => {
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const uk = 'Europe/London', cn = 'Asia/Shanghai';
  const date = (ms, timeZone, day = false) => new Date(ms).toLocaleString(zh ? 'zh-CN' : 'en-GB', {
    timeZone, hourCycle:'h23', hour:'2-digit', minute:'2-digit',
    ...(day ? {month:'short',day:'numeric',weekday:'short',year:'numeric'} : {})
  });
  const dayKey = ms => new Date(ms).toLocaleDateString('en-GB',{timeZone:uk});
  const name = b => zh ? b.course_name : ({'日常英语':'Everyday English','雅思口语':'IELTS Speaking'}[b.course_name] || b.course_name);
  const start = b => Date.parse(b.starts_at);
  const length = b => b.duration_minutes || 60;
  const end = b => start(b) + length(b)*60000;
  const assigned = b => b.status === 'confirmed';
  let profile, lessons, feedback, db, filter = 'upcoming', loading = false;
  const back = () => {
    $('content').hidden = true;
    location.replace('account.html');
  };
  function labels() {
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    $('label').textContent = tr('Teaching dashboard','老师工作台');
    $('home').textContent = tr('Browse','浏览课程');
    $('chat').textContent = tr('Messages','好友聊天');
    $('lang').textContent = tr('中文','English');
    $('logout').textContent = tr('Sign out','退出登录');
    $('refresh').textContent = tr('Refresh','刷新');
    $('schedule').textContent = tr('My schedule','我的课表');
    $('feedback').textContent = tr('Student reviews','学生评价');
  }
  function details(b) {
    const box = node('div','');
    box.append(node('h3',name(b)+' · '+length(b)+tr(' min',' 分钟')),
      node('p',tr('UK · ','英国 · ')+date(start(b),uk,true)),
      node('p',tr('Beijing · ','北京 · ')+date(start(b),cn,true),'muted'),
      node('small',tr('Student #','学员编号 ')+b.student_id.slice(0,8)));
    return box;
  }
  function join(b, now) {
    if (!assigned(b) || now < start(b)-900000 || now > end(b)+900000) return null;
    const link = node('a',tr('Enter classroom →','进入课堂 →'),'go');
    link.href = 'meeting.html?booking='+encodeURIComponent(b.id);
    return link;
  }
  function render() {
    if (!profile) return;
    const now = Date.now();
    $('title').textContent = tr('Hello, ','你好，')+profile.full_name;
    $('clock').textContent = tr('UK ','英国 ')+date(now,uk)+tr('  ·  Beijing ','  ·  北京 ')+date(now,cn);
    const upcoming = lessons.filter(b=>assigned(b) && end(b)+900000>=now);
    const done = lessons.filter(b=>b.status==='completed');
    const today = lessons.filter(b=>(assigned(b)||b.status==='completed') && dayKey(start(b))===dayKey(now));
    const next = upcoming.find(b=>end(b)>now) || upcoming[0];
    const hero = node('div','');
    hero.append(node('div',tr('Next classroom','近期课堂'),'label'));
    if (next) {
      const info = details(next);
      hero.append(...info.childNodes);
      const entry = join(next,now);
      $('next').replaceChildren(hero,entry || node('span',tr('Opens 15 min before class','开课前 15 分钟开放'),'hint'));
    } else {
      hero.append(node('h2',tr('No upcoming lessons','暂时没有待上课程')),
        node('p',tr('Lessons appear here once payment is verified and an admin assigns you.','管理员核实收款并给你分配课程后，课表会自动更新。')));
      $('next').replaceChildren(hero);
    }
    const rating = feedback?.length ? (feedback.reduce((a,r)=>a+Number(r.rating),0)/feedback.length).toFixed(1)+' / 5' : '—';
    $('stats').replaceChildren(...[[tr('Today (UK)','今日课程（英国）'),today.length],[tr('Completed','已完成'),done.length],[tr('Average rating','平均评分'),rating]].map(([title,value])=>{
      const box=node('div','','stat');
      box.append(node('small',title),node('strong',value));
      return box;
    }));
    const tabs = {upcoming:tr('Upcoming','待上课'),today:tr('Today','今天'),history:tr('History','历史记录')};
    $('filters').replaceChildren(...Object.entries(tabs).map(([key,text])=>{
      const btn=node('button',text);
      btn.setAttribute('aria-pressed',String(key===filter));
      btn.onclick=()=>{filter=key;render()};
      return btn;
    }));
    const list = filter==='today' ? today : filter==='upcoming' ? upcoming :
      lessons.filter(b=>!assigned(b) || end(b)+900000<now).reverse();
    $('lessons').replaceChildren();
    if (!list.length) $('lessons').append(node('p',tr('No lessons in this view.','这里还没有课程。'),'muted'));
    for (const b of list) {
      const card=node('article','','row');
      const state = {completed:tr('Completed','已完课'),cancelled:tr('Cancelled','已取消'),
        confirmed:end(b)<=now?tr('Awaiting completion','待核实完课'):tr('Confirmed','已确认')}[b.status];
      const controls=node('div','','actions');
      controls.append(join(b,now)||node('span',state,'pill'));
      if (assigned(b) && now<=end(b)+900000) {
        const setup=node('a',tr('Set up VooV','设置腾讯会议'));
        setup.href='meeting.html?booking='+encodeURIComponent(b.id);
        controls.append(setup);
      }
      card.append(details(b),controls);
      $('lessons').append(card);
    }
    $('reviews').replaceChildren();
    if (!feedback?.length) $('reviews').append(node('p',feedback ? tr('No reviews yet.','暂无学生评价。') : tr('Unable to load reviews. Please refresh.','评价加载失败，请刷新。'),'muted'));
    for (const review of feedback || []) {
      const card=node('article','');
      const lesson=lessons.find(b=>b.id===review.booking_id);
      card.append(node('strong','★ '+review.rating+' / 5'+(lesson?' · '+name(lesson):'')),
        node('p',review.comment),node('small',date(review.created_at,uk,true)+tr(' UK',' 英国时间')));
      $('reviews').append(card);
    }
    $('content').hidden=false;
  }
  async function refresh() {
    if (loading) return;
    loading=true;
    $('refresh').disabled=true;
    try {
      if (!db) {
        const cfg=window.SHARK_ACCOUNT_CONFIG;
        db=window.supabase.createClient(cfg.url,cfg.publishableKey);
        db.auth.onAuthStateChange((event,session)=>{
          if (event==='SIGNED_OUT'||(session && profile && session.user.id!==profile.id)) back();
        });
      }
      const {data:{user},error}=await db.auth.getUser();
      if (!user && (!error || error.name==='AuthSessionMissingError' || error.status===401)) return back();
      if (error || !user) throw error;
      const p=await db.from('profiles').select('id,full_name,role').eq('id',user.id).single();
      if (p.error) throw p.error;
      const owner=p.data.role==='admin' && user.email?.toLowerCase()==='zy382@exeter.ac.uk';
      if (p.data.role!=='teacher' && !owner) return back();
      $('owner-switch').hidden=!owner;
      const [bookings,reviews,unread]=await Promise.all([
        db.from('course_bookings').select('id,student_id,course_name,starts_at,duration_minutes,status')
          .eq('teacher_id',user.id).in('status',['confirmed','completed','cancelled']).order('starts_at'),
        db.from('course_reviews').select('booking_id,rating,comment,created_at')
          .eq('teacher_id',user.id).order('created_at',{ascending:false}),
        db.rpc('community_unread_counts')
      ]);
      if (bookings.error) throw bookings.error;
      profile=p.data;
      lessons=bookings.data;
      feedback=reviews.error ? null : reviews.data;
      const count=Number(unread.data?.total)||0;
      $('badge').hidden=!count;
      $('badge').textContent=count>99?'99+':count;
      $('notice').textContent='';
      render();
    } catch {
      profile=null;
      $('content').hidden=true;
      $('title').textContent=tr('Teaching dashboard','老师工作台');
      $('notice').textContent=tr('Could not load your schedule. Please refresh.','课表加载失败，请刷新重试。');
    } finally {
      loading=false;
      $('refresh').disabled=false;
    }
  }
  $('logout').onclick=async()=>{
    if (!db) return back();
    const {error}=await db.auth.signOut({scope:'local'});
    if (error) $('notice').textContent=tr('Sign out failed. Please retry.','退出失败，请重试。');
    else back();
  };
  $('lang').onclick=()=>{
    zh=!zh;
    localStorage.setItem('teacherLanguage',zh?'zh':'en');
    labels();
    render();
  };
  $('refresh').onclick=refresh;
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
  setInterval(()=>{if(!document.hidden)refresh()},30000);
  labels();
  refresh();
})();
