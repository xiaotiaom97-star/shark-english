# 鲨鱼英语预约与课堂操作

## 预约与付款

- 学生用已验证的账号在网站提交预约后，记录写入 Supabase `public.course_bookings`，初始状态是 `pending_payment`。课程价格由数据库函数计算，浏览器不能把状态改成已付款。
- 网站展示的老师是意向选择，尚未自动绑定到真实老师账号。付款前先人工核实老师档期和人民币应付金额。
- 微信个人收款码无法自动回传支付结果。收到预约号和凭证后，必须到微信账单核实实际到账，再在 Supabase Table Editor 中处理对应记录。
- 核实到账后，确定老师的 `profiles.role` 为 `teacher`，将该老师的 UUID 填入该记录的 `teacher_id`，再将 `status` 设为 `confirmed`。未设置老师 UUID 的记录即使状态误设为 `confirmed`，课堂函数仍会拒绝入室。
- 套餐的每节课是一条记录，共用同一个 `group_id`。核款和分配老师时要逐条检查并处理整个套餐。
- 已核款课程的取消、退款、改期由运营者人工处理。不要仅在数据库修改状态而忘记实际退款。

## 腾讯 RTC 国际版

1. 在 Tencent RTC 国际版控制台创建 **RTC Engine** 应用，取得 `SDKAppID` 和应用的 `SDKSecretKey`。确认免费分钟与超额付费设置。
2. 在 Supabase 项目 **Edge Functions → Secrets** 中创建 `TRTC_SDK_APP_ID` 和 `TRTC_SECRET_KEY`。密钥只放这里，不能写进 GitHub、网页或聊天。
3. 已部署的 `classroom-access` 函数只为该课程的学生和已分配老师签发入室凭证，且要求状态为 `confirmed`、时间在开课前 15 分钟至课程结束后 15 分钟内。函数使用腾讯的房间权限签名，房间号是预约 UUID。
4. 用一个真实的已付款、已分配老师的测试预约，在两端浏览器实际测试麦克风、摄像头、音视频和离开课堂。没有真实测试前不要把课程告知为已开通。

## 更换视频服务商

预约和支付状态留在 Supabase。`video_provider` 可标记新服务商；更换时实现 `video-providers.js` 中对应的浏览器适配器，并在 `classroom-access` 函数增加该服务商的安全令牌分支。已有预约、学生账号和评价无需迁移。
