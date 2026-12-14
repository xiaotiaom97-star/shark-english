(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const booking = new URLSearchParams(location.search).get('booking');
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const cfg = window.SHARK_ACCOUNT_CONFIG;
  const valid = /^https:\/\/(?:voovmeeting\.com|www\.voovmeeting\.com|meeting\.tencent\.com)\/(?:s|dm|r|d)\/[A-Za-z0-9_-]+(?:\?[A-Za-z0-9%_=&.-]+)?$/;
  let client, busy=false, current=null;
  function hide() {
    $('enter').hidden=true;
    $('enter').removeAttribute('href');
    $('setup').hidden=true;
    $('saved').textContent='';
    current=null;
  }
  function display(data) {
    hide();
    $('course').textContent=({'日常英语':'日常英语 · Everyday English','雅思口语':'雅思口语 · IELTS Speaking'})[data.course] || data.course;
    $('times').replaceChildren();
    for (const [zone,label] of [['Europe/London','UK'],['Asia/Shanghai','北京 Beijing']]) {
      const p=document.createElement('div');
      p.textContent=label+' · '+new Date(data.start).toLocaleString('en-GB',{timeZone:zone,dateStyle:'medium',timeStyle:'short'});
      $('times').append(p);
    }
    current=data.link && valid.test(data.link) ? data.link : null;
    if (data.manage) {
      $('setup').hidden=false;
      $('remove').hidden=!current;
      $('saved').textContent=current ? '已绑定 · Linked  '+current : '尚未绑定 · No meeting linked';
    }
    if (data.ended) $('state').textContent='本节课的入会时间已结束。The joining window has closed.';
    else if (!data.open) $('state').textContent='课堂将在开课前 15 分钟开放。Join from 15 minutes before the lesson.';
    else if (!current) $('state').textContent='等待老师或管理员添加会议链接。Waiting for the tutor or admin to add the invitation.';
    else {
      $('state').textContent='课程已确认，请准时入会。Your lesson is confirmed.';
      $('enter').href=current;
      $('enter').hidden=false;
    }
  }
  async function load(link=null) {
    if (busy) return;
    busy=true;
    for (const id of ['save','remove','reload']) $(id).disabled=true;
    $('notice').textContent='';
    try {
      const {data,error}=await client.rpc('lesson_meeting',{p_booking:booking,p_link:link});
      if (error) throw error;
      display(data);
      if (link!==null) {
        $('invite').value='';
        $('result').textContent=link?'会议已保存 · Meeting saved':'已解除绑定，原会议需在腾讯会议中取消。Unlinked. Cancel the original meeting in VooV separately.';
      }
    } catch(e) {
      if (link===null) {
        hide();
        $('state').textContent='无法进入，请登录并确认已核款、已分配老师。Sign in and check that payment and tutor assignment are confirmed.';
      }
      $('notice').textContent=e.code==='23505'?'该链接已绑定其他课程。Use a unique meeting for each lesson.':
        link!==null?'保存失败，请刷新后重试。Save failed. Refresh and try again.':'暂时无法核验课程。Please refresh or return to your account.';
    } finally {
      busy=false;
      for (const id of ['save','remove','reload']) $(id).disabled=false;
    }
  }
  $('setup').onsubmit=e=>{
    e.preventDefault();
    const links=($('invite').value.match(/https:\/\/[^\s，。；、）】”"'<>]+/g)||[]).map(s=>s.replace(/[.,;)]+$/,'')).filter(s=>s.length<=512 && valid.test(s));
    const unique=[...new Set(links)];
    if (unique.length!==1) {
      $('result').textContent='请粘贴一个腾讯会议或 VooV 官方入会链接。Paste one official meeting link.';
      return;
    }
    if (current && current!==unique[0] && !confirm('替换本节课的会议链接？Replace this meeting link?')) return;
    $('result').textContent='';
    load(unique[0]);
  };
  $('remove').onclick=()=>{if(confirm('解除本节课的会议绑定？Unlink this meeting?'))load('')};
  $('reload').onclick=()=>location.reload();
  if (!preview && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(booking||'')) {
    $('state').textContent='请从个人课表进入。Open a lesson from your schedule.';
    return;
  }
  if (!window.supabase || !cfg?.url) {
    $('state').textContent='连接失败，请刷新。Connection failed. Please refresh.';
    return;
  }
  client=window.supabase.createClient(cfg.url,cfg.publishableKey);
  if (preview) {
    (async()=>{
      const {data:{user}}=await client.auth.getUser();
      if (!user || user.email?.toLowerCase()!=='zy382@exeter.ac.uk') return location.replace('account.html');
      const {data:profile}=await client.from('profiles').select('role').eq('id',user.id).single();
      if (profile?.role!=='admin') return location.replace('account.html');
      display({course:'雅思口语',start:new Date(Date.now()+86400000).toISOString(),link:null,manage:false,open:true,ended:false});
      $('state').textContent='课堂页面预览：真实预约核款并分配老师后，老师或管理员绑定腾讯会议链接，学生在开课前 15 分钟看到入会按钮。';
      $('reload').hidden=true;
    })().catch(()=>{$('state').textContent='无法加载课堂预览，请刷新重试。'});
    return;
  }
  client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){hide();location.replace('account.html')}});
  $('reload').onclick=()=>load();
  load();
  setInterval(()=>{if(!document.hidden)load()},30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
  window.addEventListener('pageshow',e=>{if(e.persisted){hide();load()}});
})();
