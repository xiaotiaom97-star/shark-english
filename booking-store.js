(() => {
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  const client = window.supabase?.createClient(config.url, config.publishableKey, {
    auth: {persistSession: true, autoRefreshToken: true}
  });
  const assertClient = () => { if (!client) throw new Error('预约服务暂时无法连接'); };
  const user = async () => {
    assertClient();
    const {data, error} = await client.auth.getUser();
    if (error || !data.user) throw new Error('请先登录学生账号，再提交预约');
    return data.user;
  };
  const check = ({data, error}) => {
    if (error) throw new Error(error.message);
    return data;
  };
  window.sharkBookings = {
    async list() {
      const current = await user();
      return check(await client.from('course_bookings')
        .select('id,teacher_name,course_code,course_name,starts_at,duration_minutes,group_id,price_gbp,status,created_at,video_provider')
        .eq('student_id', current.id).order('starts_at', {ascending: true}));
    },
    async create(teacherName, courseCode, starts) {
      await user();
      return check(await client.rpc('create_course_booking', {
        p_teacher_name: teacherName, p_course_code: courseCode, p_starts_at: starts
      }));
    },
    async change(id, action, newStart = null) {
      await user();
      return check(await client.rpc('change_pending_booking', {
        p_booking_id: id, p_action: action, p_new_start: newStart
      }));
    }
  };
})();
