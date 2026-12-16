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
  let profile, lessons, feedback, tutor, students=[], db, filter = 'upcoming', loading = false, profileFormReady=false;
  const back = () => {
    $('content').hidden = true;
    location.replace('account.html');
  };
  function labels() {
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    $('label').textContent = tr('Teaching dashboard','老师工作台');
    $('home').textContent = tr('Browse','浏览课程');
    $('chat').textContent = tr('Messages','好友聊天');
    $('guide').textContent = tr('Tutor guide','上课指南');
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
    if (!assigned(b) || now > end(b)+900000) return null;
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
      $('next').replaceChildren(hero,entry || node('span',tr('Classroom unavailable','课堂暂不可用'),'hint'));
    } else {
      hero.append(node('h2',tr('No upcoming lessons','暂时没有待上课程')),
        node('p',tr('Lessons appear here once payment is verified and an admin assigns you.','管理员核实收款并给你分配课程后，课表会自动更新。')));
      $('next').replaceChildren(hero);
    }
    const rating = feedback?.length ? (feedback.reduce((a,r)=>a+Number(r.rating),0)/feedback.length).toFixed(1)+' / 5' : '—';
    $('stats').replaceChildren(...[[tr('Upcoming','待上课程'),upcoming.length],[tr('Today (UK)','今日课程（英国）'),today.length],[tr('Completed','已完成'),done.length],[tr('Average rating','平均评分'),rating]].map(([title,value])=>{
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
    const approved=profile.role==='teacher'||profile.role==='admin';
    $('approval-state').textContent=approved?tr('Approved tutor · Ready for assignments','已通过审核 · 可接课'):tr('Account active · Awaiting approval for assignments','账号已开通 · 等待管理员审核后接课');
    $('approval-state').classList.toggle('ready',approved);
    $('students').replaceChildren();
    if (!students.length) $('students').append(node('p',tr('No students assigned yet.','暂无已分配学生。'),'muted'));
    for (const student of students) {
      const row=node('div','','student-row');
      const info=node('div','');
      info.append(node('strong',student.name),node('small',student.email));
      const link=node('a',tr('Message →','发消息 →'));
      link.href='community.html?peer='+encodeURIComponent(student.id);
      row.append(info,link);
      $('students').append(row);
    }
    $('content').hidden=false;
  }
  async function showTutorProfile() {
    if (!profileFormReady) {
      const f=$('profile-form').elements;
      f.headline.value=tutor?.headline||'';
      f.bio.value=tutor?.bio||'';
      f.cv_summary.value=tutor?.cv_summary||'';
      const r=$('rates-form').elements;
      r.talk.value=tutor?.rate_talk ?? 6;
      r.general.value=tutor?.rate_general ?? 15;
      r.ielts.value=tutor?.rate_ielts ?? 17;
      profileFormReady=true;
    }
    if (tutor?.photo_path) {
      $('profile-photo').src=db.storage.from('teacher-photos').getPublicUrl(tutor.photo_path).data.publicUrl;
    }
    if (tutor?.cv_path) {
      const {data}=await db.storage.from('teacher-cvs').createSignedUrl(tutor.cv_path,300);
      $('cv-link').hidden=!data?.signedUrl;
      if (data?.signedUrl) $('cv-link').href=data.signedUrl;
    }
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
      if (!['teacher','teacher_pending'].includes(p.data.role) && !owner) return back();
      $('owner-switch').hidden=!owner;
      const [bookings,reviews,unread,tutorData,roster]=await Promise.all([
        db.from('course_bookings').select('id,student_id,course_name,starts_at,duration_minutes,status')
          .eq('teacher_id',user.id).in('status',['confirmed','completed','cancelled']).order('starts_at'),
        db.from('course_reviews').select('booking_id,rating,comment,created_at')
          .eq('teacher_id',user.id).order('created_at',{ascending:false}),
        db.rpc('community_unread_counts'),
        db.from('teacher_profiles').select('*').eq('teacher_id',user.id).maybeSingle(),
        db.rpc('teacher_student_roster')
      ]);
      if (bookings.error) throw bookings.error;
      if (tutorData.error) throw tutorData.error;
      if (roster.error) throw roster.error;
      profile=p.data;
      lessons=bookings.data;
      feedback=reviews.error ? null : reviews.data;
      tutor=tutorData.data;
      students=roster.data||[];
      const count=Number(unread.data?.total)||0;
      $('badge').hidden=!count;
      $('badge').textContent=count>99?'99+':count;
      $('notice').textContent='';
      await showTutorProfile();
      render();
      await loadAvailability();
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
  function ukToUtc(day,time) {
    const guess=Date.parse(day+'T'+time+':00Z');
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
    const local=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);
    const out=new Date(guess-(local-guess));
    const check=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(out);
    const q=Object.fromEntries(check.map(p=>[p.type,p.value]));
    if (`${q.year}-${q.month}-${q.day}`!==day || `${q.hour}:${q.minute}`!==time) throw new Error('Invalid UK time due to clock change.');
    return out.toISOString();
  }
  async function loadAvailability(){
    const {data,error}=await db.rpc('teacher_availability_mine'); if(error) throw error;
    const list=$('availability-list'); list.replaceChildren();
    if(!data.length) list.append(node('p','No availability published yet · 暂无空闲时间','muted'));
    for(const a of data){
      const row=node('div','','student-row');
      row.append(node('span',date(a.starts_at,uk,true)+' – '+date(a.ends_at,uk,true)+' UK'));
      const remove=node('button','Remove · 删除'); remove.type='button';
      remove.onclick=async()=>{if(!confirm('Remove this availability? 删除这个空闲时段？'))return; const r=await db.rpc('teacher_availability_remove',{p_id:a.id}); $('availability-message').textContent=r.error?.message||'Removed · 已删除'; await loadAvailability();};
      row.append(remove); list.append(row);
    }
  }
  $('availability-form').onsubmit=async e=>{
    e.preventDefault(); const button=e.target.querySelector('button'); button.disabled=true;
    try { const f=new FormData(e.target); const start=ukToUtc(f.get('day'),f.get('start')); const end=ukToUtc(f.get('day'),f.get('end'));
      const {error}=await db.rpc('teacher_availability_save',{p_start:start,p_end:end}); if(error) throw error;
      $('availability-message').textContent='Availability published · 空闲时间已发布'; await loadAvailability();
    } catch(error){$('availability-message').textContent=error.message;} finally{button.disabled=false;}
  };
  const saveProfile=async patch=>{
    const {data:{user}}=await db.auth.getUser();
    const {data,error}=await db.from('teacher_profiles').upsert({teacher_id:user.id,...patch},{onConflict:'teacher_id'}).select().single();
    if (error) throw error;
    tutor=data;
    return data;
  };
  $('profile-form').onsubmit=async e=>{
    e.preventDefault();
    const button=e.target.querySelector('button');button.disabled=true;
    try {
      const form=new FormData(e.target);
      await saveProfile({headline:String(form.get('headline')).trim(),bio:String(form.get('bio')).trim(),cv_summary:String(form.get('cv_summary')).trim()});
      $('profile-message').textContent=tr('Profile saved.','资料已保存。');
    } catch(e) {$('profile-message').textContent=e.message} finally {button.disabled=false}
  };
  $('rates-form').onsubmit=async e=>{
    e.preventDefault();
    const button=e.target.querySelector('button');button.disabled=true;
    try {
      const form=new FormData(e.target);
      await saveProfile({rate_talk:Number(form.get('talk')),rate_general:Number(form.get('general')),rate_ielts:Number(form.get('ielts'))});
      $('profile-message').textContent=tr('Rates saved.','报价已保存。');
    } catch(e) {$('profile-message').textContent=e.message} finally {button.disabled=false}
  };
  async function upload(inputId,buttonId,bucket,types,maxBytes,column) {
    const file=$(inputId).files[0],button=$(buttonId);
    if (!file || !types.includes(file.type) || file.size>maxBytes) {
      $('profile-message').textContent=tr('Choose a supported file within the size limit.','请选择符合格式和大小要求的文件。');return;
    }
    button.disabled=true;
    try {
      const {data:{user}}=await db.auth.getUser();
      const ext=file.type==='application/pdf'?'pdf':file.type.split('/')[1].replace('jpeg','jpg');
      const path=user.id+'/'+crypto.randomUUID()+'.'+ext;
      const {error}=await db.storage.from(bucket).upload(path,file,{contentType:file.type,upsert:false});
      if (error) throw error;
      await saveProfile({[column]:path});
      await showTutorProfile();
      $('profile-message').textContent=tr('File uploaded.','文件已上传。');
    } catch(e) {$('profile-message').textContent=e.message} finally {button.disabled=false}
  }
  $('upload-photo').onclick=()=>upload('photo-file','upload-photo','teacher-photos',['image/jpeg','image/png','image/webp'],5*1024*1024,'photo_path');
  $('upload-cv').onclick=()=>upload('cv-file','upload-cv','teacher-cvs',['application/pdf'],10*1024*1024,'cv_path');
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
  setInterval(()=>{if(!document.hidden)refresh()},30000);
  labels();
  refresh();
})();
