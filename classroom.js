import { createVideoRoom } from './video-providers.js';

const $ = (id) => document.getElementById(id);
const config = window.SHARK_ACCOUNT_CONFIG;
const client = window.supabase.createClient(config.url, config.publishableKey,
  {auth:{persistSession:true,autoRefreshToken:true}});
const bookingId = new URLSearchParams(location.search).get('booking');
let room;
let microphone = true;
let camera = true;
const say = (message) => { $('status').textContent = message; };

async function token() {
  const {data:{session}} = await client.auth.getSession();
  if (!session) throw new Error('请先登录你的学生或老师账号');
  const response = await fetch(config.url + '/functions/v1/classroom-access', {
    method:'POST', headers:{
      'Content-Type':'application/json',
      'apikey':config.publishableKey,
      'Authorization':'Bearer '+session.access_token
    }, body:JSON.stringify({bookingId})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '课堂暂时无法进入');
  return data;
}

if (!bookingId) say('缺少预约号，请从“我的页面”进入课程。');
else {
  try {
    await token();
    say('课程已确认。点击“进入课堂”后，浏览器会请求摄像头和麦克风权限。');
    $('join').disabled = false;
  } catch(error) { say(error.message); }
}

$('join').onclick = async () => {
  $('join').disabled = true;
  try {
    const access = await token();
    room = await createVideoRoom(access, {local:$('local-video'),remote:$('remote-video')});
    await room.join();
    say('已进入课堂，正在等待对方。');
    $('mic').disabled = $('camera').disabled = $('leave').disabled = false;
  } catch(error) {
    say('入室失败：'+error.message);
    $('join').disabled = false;
  }
};
$('mic').onclick = async () => {
  microphone = !microphone;
  await room.setMicrophone(microphone);
  $('mic').textContent = microphone?'关闭麦克风':'打开麦克风';
};
$('camera').onclick = async () => {
  camera = !camera;
  await room.setCamera(camera);
  $('camera').textContent = camera?'关闭摄像头':'打开摄像头';
};
$('leave').onclick = async () => {
  await room.leave(); room = null;
  $('mic').disabled = $('camera').disabled = $('leave').disabled = true;
  $('join').disabled = false;
  say('已离开课堂。');
};
window.addEventListener('pagehide', () => room?.leave());
