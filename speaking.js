(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const prompts = window.SHARK_SPEAKING_PROMPTS || [];
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  const db = window.supabase?.createClient(config.url, config.publishableKey, {
    auth:{persistSession:true,autoRefreshToken:true}
  });
  let user, goal = 10, progress = [], mode = 'new', current, answered = false;
  const make = (tag,text,className) => {
    const element=document.createElement(tag);
    if(text!=null)element.textContent=String(text);
    if(className)element.className=className;
    return element;
  };
  const say=(text,type='note')=>{$('#status').textContent=text;$('#status').className=type};
  const beijingDay=value=>{
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
      timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'
    }).formatToParts(new Date(value)).map(part=>[part.type,part.value]));
    return parts.year+'-'+parts.month+'-'+parts.day;
  };
  const addDays=(date,count)=>{
    const d=new Date(date+'T12:00:00Z');
    d.setUTCDate(d.getUTCDate()+count);
    return d.toISOString().slice(0,10);
  };
  const normalize=text=>String(text).toLowerCase().replace(/’/g,"'")
    .replace(/\bi'm\b/g,'i am').replace(/\bit's\b/g,'it is')
    .replace(/\bthat's\b/g,'that is').replace(/\blet's\b/g,'let us')
    .replace(/\bcan't\b/g,'cannot').replace(/\bdon't\b/g,'do not')
    .replace(/\bdoesn't\b/g,'does not').replace(/\bhaven't\b/g,'have not')
    .replace(/\bhasn't\b/g,'has not').replace(/[^a-z0-9 ]/g,'')
    .replace(/\s+/g,' ').trim();
  const knownIds=new Set(prompts.map(item=>item.id));
  const entries=()=>new Map(progress.map(item=>[item.word_id,item]));
  function speak(text){
    if(!('speechSynthesis' in window)){say('这个浏览器暂不支持朗读。','error');return}
    speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang='en-GB';utterance.rate=.88;speechSynthesis.speak(utterance);
  }
  function reveal(input){
    if(answered||!current)return;
    answered=true;
    const typed=input.trim();
    const exact=typed&&[current.answer,current.alternative]
      .some(answer=>normalize(answer)===normalize(typed));
    const panel=make('div',null,'feedback');
    panel.append(make('h2',exact?'你的表达与参考说法一致 ✓':
      typed?'看看这句可以怎么自然地说':'参考表达'));
    panel.append(make('strong','自然说法'));
    panel.append(make('div',current.answer,'english'));
    panel.append(make('strong','也可以说'));
    panel.append(make('div',current.alternative,'english'));
    panel.append(make('p',current.tip,'hint'));
    const actions=make('div',null,'actions');
    const audio=make('button','▶ 听英语发音','secondary');
    audio.type='button';audio.onclick=()=>speak(current.answer);actions.append(audio);
    for(const [label,remembered] of [['还不熟，明天复习',false],['我会说了，下一句',true]]){
      const button=make('button',label,remembered?'':'secondary');
      button.type='button';button.onclick=async()=>{button.disabled=true;await save(remembered)};
      actions.append(button);
    }
    panel.append(actions);
    $('#exercise').append(panel);
    $('#submit-answer').disabled=true;
    $('#show-answer').disabled=true;
    say(exact?'说得很好！读出参考句，再进入下一题。':'不同说法不一定是错的；对照例句，试着开口读出来。',exact?'ok':'note');
  }
  function render(){
    const day=beijingDay(new Date());
    const map=entries();
    const todayCount=progress.filter(item=>beijingDay(item.learned_at)===day).length;
    const due=prompts.filter(item=>map.has(item.id)&&map.get(item.id).next_review_on<=day);
    const fresh=prompts.filter(item=>!map.has(item.id));
    $('#learned').textContent=progress.length;
    $('#today').textContent=todayCount;
    $('#due').textContent=due.length;
    $('#new-tab').className=mode==='new'?'active':'secondary';
    $('#review-tab').className=mode==='review'?'active':'secondary';
    $('#progress-bar').style.width=Math.min(100,todayCount/goal*100)+'%';
    current=mode==='new'?(todayCount>=goal?null:fresh[0]):due[0];
    answered=false;
    const area=$('#exercise');area.replaceChildren();
    if(!current){
      area.append(make('div',mode==='new'
        ?fresh.length?'今天的新句目标完成了！明天继续。':'首批日常句子都练过了，请切换到复习。'
        :'目前没有到期的复习句。','empty'));
      return;
    }
    area.append(make('div',current.scene+' · '+(mode==='new'?'新句':'复习'),'scene'));
    const illustration=window.SHARK_SPEAKING_ART?.(current);
    if(illustration){
      const picture=make('div',null,'scene-picture');
      picture.setAttribute('role','img');
      picture.setAttribute('aria-label',illustration.label);
      picture.innerHTML=illustration.svg;
      area.append(picture);
    }
    area.append(make('div',current.chinese,'prompt'));
    area.append(make('p','请先自己组织英文。输入完整句子后提交，也可以先看参考表达。','instruction'));
    const form=make('form');
    const input=make('textarea');input.id='answer-input';input.className='answer-box';
    input.placeholder='在这里输入你会怎么说…';input.setAttribute('aria-label','输入英文口语表达');
    input.maxLength=300;
    input.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();form.requestSubmit()}
    });
    const actions=make('div',null,'actions');
    const submit=make('button','提交表达');submit.id='submit-answer';submit.type='submit';
    const show=make('button','先看参考表达','secondary');show.id='show-answer';show.type='button';
    show.onclick=()=>reveal('');
    actions.append(submit,show);
    form.append(input,actions);
    form.onsubmit=event=>{event.preventDefault();if(!input.value.trim()){input.focus();say('先输入一句英文，或点“先看参考表达”。','error');return}reveal(input.value)};
    area.append(form,make('p','快捷键：Ctrl + Enter 提交','key'));
    input.focus();
  }
  async function save(remembered){
    if(!current||!answered)return;
    const existing=entries().get(current.id);
    const repetitions=remembered?(existing?.repetitions||0)+1:0;
    const interval=remembered?[1,3,7,14,30][Math.min(repetitions-1,4)]:1;
    const entry={
      user_id:user.id,word_id:current.id,
      learned_at:existing?.learned_at||new Date().toISOString(),
      reviewed_at:new Date().toISOString(),
      next_review_on:addDays(beijingDay(new Date()),interval),repetitions
    };
    const {error}=await db.from('vocab_progress').upsert(entry);
    if(error){say('进度保存失败：'+error.message,'error');return}
    const index=progress.findIndex(item=>item.word_id===current.id);
    if(index>=0)progress[index]={...progress[index],...entry};
    else progress.push(entry);
    render();say(remembered?'已记录，下次会按间隔复习。':'已加入明天的复习。','ok');
  }
  $('#new-tab').onclick=()=>{mode='new';render()};
  $('#review-tab').onclick=()=>{mode='review';render()};
  $('#goal').onchange=async event=>{
    const value=Number(event.target.value);
    const {error}=await db.from('vocab_settings').upsert({user_id:user.id,daily_goal:value});
    if(error){say('目标保存失败：'+error.message,'error');return}
    goal=value;render();say('每日目标已保存。','ok');
  };
  (async()=>{
    if(!db)throw Error('账号服务暂时无法连接。');
    const {data:{user:account}}=await db.auth.getUser();
    if(!account){location.replace('account.html');return}
    user=account;
    const [settingsResult,progressResult]=await Promise.all([
      db.from('vocab_settings').select('daily_goal').eq('user_id',user.id).maybeSingle(),
      db.from('vocab_progress').select('word_id,learned_at,next_review_on,repetitions')
        .eq('user_id',user.id).order('learned_at',{ascending:true})
    ]);
    if(settingsResult.error||progressResult.error)
      throw Error(settingsResult.error?.message||progressResult.error?.message);
    goal=settingsResult.data?.daily_goal||10;
    $('#goal').value=String(goal);
    progress=(progressResult.data||[]).filter(item=>knownIds.has(item.word_id));
    render();say('练习进度已与账号同步。');
  })().catch(error=>say('练习无法加载：'+error.message,'error'));
})();
