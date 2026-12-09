import { createClient } from 'npm:@supabase/supabase-js@2';
import TLSSigAPIv2 from 'npm:tls-sig-api-v2@1.0.2';

const origin = 'https://sharkenglish.com';
const cors = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};
const reply = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: cors });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST' || request.headers.get('origin') !== origin)
    return reply(403, { error: '请求来源无效' });
  const token = request.headers.get('authorization')?.replace(/^Bearer /i, '');
  if (!token) return reply(401, { error: '请先登录' });
  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  const serverKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY');
  const appId = Number(Deno.env.get('TRTC_SDK_APP_ID'));
  const secret = Deno.env.get('TRTC_SECRET_KEY');
  if (!url || !publicKey || !serverKey || !appId || !secret)
    return reply(503, { error: '课堂服务尚未配置' });
  const auth = createClient(url, publicKey);
  const { data: { user }, error: authError } = await auth.auth.getUser(token);
  if (authError || !user) return reply(401, { error: '登录已过期，请重新登录' });
  let bookingId: string;
  try { bookingId = String((await request.json()).bookingId || ''); }
  catch { return reply(400, { error: '请求格式无效' }); }
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return reply(400, { error: '预约号无效' });
  const db = createClient(url, serverKey);
  const { data: booking, error } = await db.from('course_bookings')
    .select('id,student_id,teacher_id,starts_at,duration_minutes,status,video_provider')
    .eq('id', bookingId).single();
  if (error || !booking) return reply(404, { error: '找不到预约' });
  if (booking.status !== 'confirmed' || !booking.teacher_id)
    return reply(403, { error: '付款、老师和档期尚未完成确认' });
  if (booking.video_provider && booking.video_provider !== 'tencent')
    return reply(409, { error: '此课程使用其他课堂服务' });
  if (user.id !== booking.student_id && user.id !== booking.teacher_id)
    return reply(403, { error: '只有本节课的学员和老师可以入室' });
  const start = new Date(booking.starts_at).getTime();
  const now = Date.now();
  if (now < start - 15 * 60000 || now > start + (booking.duration_minutes + 15) * 60000)
    return reply(403, { error: '课堂仅在开课前 15 分钟至课程结束后 15 分钟开放' });
  const rtcUserId = user.id.replaceAll('-', '');
  const sig = new TLSSigAPIv2.Api(appId, secret)
    .genPrivateMapKeyWithStringRoomID(rtcUserId, 3600, booking.id, 255);
  return reply(200, {
    provider: 'tencent', roomId: booking.id, sdkAppId: appId,
    userId: rtcUserId, userSig: sig
  });
});
