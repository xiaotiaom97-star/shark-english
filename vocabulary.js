(() => {
'use strict';
const words=[
['allocate','分配；拨给','The school will allocate more funds to language support.'],
['alternative','替代方案；可供选择的','Public transport offers an alternative to driving.'],
['analyse','分析','Researchers analyse the results before drawing conclusions.'],
['approach','方法；处理','A practical approach can improve study habits.'],
['assess','评估','The report assesses the effects of urban growth.'],
['assumption','假设','The argument depends on an untested assumption.'],
['benefit','益处；使受益','Regular exercise can benefit mental health.'],
['capacity','容量；能力','The hospital has limited capacity during winter.'],
['challenge','挑战','Climate change remains a global challenge.'],
['circumstance','情况；环境','The outcome may change under different circumstances.'],
['coherent','连贯的','A coherent essay has a clear central argument.'],
['consequence','后果','One consequence of pollution is poorer air quality.'],
['considerable','相当大的','The project requires considerable investment.'],
['consistent','一致的；稳定的','Consistent practice helps learners remember vocabulary.'],
['contribute','促成；贡献','Education can contribute to economic development.'],
['decline','下降；衰退','The number of visitors declined last year.'],
['demonstrate','证明；展示','The experiment demonstrates a clear pattern.'],
['derive','源自；获得','Many English words derive from Latin.'],
['diverse','多样的','The city has a diverse population.'],
['emerge','出现；显现','New evidence may emerge during the study.'],
['emphasis','重点；强调','The course places emphasis on speaking practice.'],
['evidence','证据','The claim needs stronger evidence.'],
['factor','因素','Cost is an important factor in the decision.'],
['fluctuate','波动','Energy prices can fluctuate throughout the year.'],
['framework','框架','The framework helps compare different policies.'],
['generate','产生','Wind farms generate electricity without burning fuel.'],
['impact','影响','Tourism has an impact on local communities.'],
['implement','实施','The city plans to implement new recycling rules.'],
['indicate','表明；指示','The figures indicate steady growth.'],
['inevitable','不可避免的','Some change is inevitable as technology develops.'],
['infrastructure','基础设施','Reliable infrastructure supports business activity.'],
['interpret','解释；解读','People may interpret the same data differently.'],
['justify','证明合理','The benefits must justify the cost.'],
['maintain','保持；维护','It is difficult to maintain progress without practice.'],
['obtain','获得','Students can obtain feedback from their teachers.'],
['perceive','察觉；认为','Some people perceive the change as a risk.'],
['policy','政策','The policy aims to reduce waste.'],
['proportion','比例','A large proportion of residents use the bus.'],
['reliable','可靠的','Reliable sources make an argument stronger.'],
['significant','显著的；重要的','The study found a significant difference.']
].map(([word,meaning,example])=>({id:word,word,meaning,example}));
const $=s=>document.querySelector(s),cfg=window.SHARK_ACCOUNT_CONFIG;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true}});
let user,goal=10,progress=[],mode='new',current,revealed=false;
const inBeijing=value=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day};
const day=()=>inBeijing(new Date());
const plus=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const say=(t,c='note')=>{$('#status').textContent=t;$('#status').className=c};
const pmap=()=>new Map(progress.map(p=>[p.word_id,p]));
function render(){
 const today=day(),map=pmap(),learnedToday=progress.filter(p=>p.learned_at&&inBeijing(p.learned_at)===today).length;
 const due=words.filter(w=>map.has(w.id)&&map.get(w.id).next_review_on<=today);
 const available=words.filter(w=>!map.has(w.id));
 $('#learned').textContent=progress.length;$('#today').textContent=learnedToday;$('#due').textContent=due.length;
 $('#new-tab').className=mode==='new'?'active':'secondary';$('#review-tab').className=mode==='review'?'active':'secondary';
 const queue=mode==='new'?(learnedToday>=goal?[]:available):due;
 current=queue[0];revealed=false;
 $('#bar').firstElementChild.style.width=(mode==='new'?Math.min(100,learnedToday/goal*100):(due.length?0:100))+'%';
 const area=$('#word-area');area.replaceChildren();
 if(!current){const empty=document.createElement('div');empty.className='empty';empty.textContent=mode==='new'?(available.length?'今天的新詞目標已完成！':'首批詞彙已學完，請到複習頁鞏固。'):'目前沒有到期的複習詞。';area.append(empty);return}
 const title=document.createElement('div');title.className='word';title.textContent=current.word;
 const hint=document.createElement('p');hint.className='note';hint.textContent=mode==='review'?'先回想中文意思，再點「顯示釋義」。':'先猜意思，再顯示釋義。';
 const reveal=document.createElement('button');reveal.textContent='顯示釋義';reveal.onclick=()=>{revealed=true;meaning.classList.remove('hidden');example.classList.remove('hidden');actions.classList.remove('hidden');reveal.remove()};
 const meaning=document.createElement('div');meaning.className='meaning hidden';meaning.textContent=current.meaning;
 const example=document.createElement('div');example.className='example hidden';example.textContent=current.example;
 const actions=document.createElement('div');actions.className='actions hidden';
 for(const [label,known] of [['還沒記住',false],['記住了',true]]){const b=document.createElement('button');b.textContent=label;if(!known)b.className='secondary';b.onclick=()=>mark(known);actions.append(b)}
 area.append(title,hint,reveal,meaning,example,actions);
}
async function mark(known){
 if(!current||!revealed)return;
 const old=pmap().get(current.id),reps=known?(old?.repetitions||0)+1:0;
 const interval=known?[1,3,7,14,30][Math.min(reps-1,4)]:1;
 const entry={user_id:user.id,word_id:current.id,learned_at:old?.learned_at||new Date().toISOString(),repetitions:reps,reviewed_at:new Date().toISOString(),next_review_on:plus(day(),interval)};
 const {error}=await db.from('vocab_progress').upsert(entry);
 if(error){say(error.message,'error');return}
 const index=progress.findIndex(p=>p.word_id===current.id);
 if(index<0)progress.push({...entry,learned_at:new Date().toISOString()});else progress[index]={...progress[index],...entry};
 render();say(known?'很好，已安排下一次複習。':'明天再複習這個詞。','ok');
}
$('#new-tab').onclick=()=>{mode='new';render()};$('#review-tab').onclick=()=>{mode='review';render()};
$('#goal').onchange=async e=>{const value=Number(e.target.value);const {error}=await db.from('vocab_settings').upsert({user_id:user.id,daily_goal:value});if(error){say(error.message,'error');return}goal=value;render()};
(async()=>{const {data:{user:u}}=await db.auth.getUser();if(!u){location.replace('account.html');return}user=u;
 const [{data:settings,error:sErr},{data:rows,error:pErr}]=await Promise.all([db.from('vocab_settings').select('daily_goal').eq('user_id',u.id).maybeSingle(),db.from('vocab_progress').select('word_id,learned_at,reviewed_at,next_review_on,repetitions').eq('user_id',u.id)]);
 if(sErr||pErr)throw Error(sErr?.message||pErr?.message);goal=settings?.daily_goal||10;$('#goal').value=String(goal);progress=rows||[];render();say('學習進度已同步到你的帳號。')})().catch(e=>say(e.message,'error'));
})();
