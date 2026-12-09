# 鲨鱼英语账号接入

这套页面需要 Supabase 项目才能让不同设备的学生和老师登录。当前 `index.html` 的预约仍保存在浏览器 localStorage；它不会自动进入账号中心。上线账号中心前，应把预约、付款人工核验和老师审核流程接到同一个数据库，并完成实际端到端测试。

1. 在 Supabase 创建项目，启用 Email 登录和邮箱验证。
2. 在 SQL Editor 运行 `account-schema.sql`。老师身份初始为 `teacher_pending`，必须在可信任的管理环境审核后改为 `teacher`。
3. 在 Authentication → URL Configuration 设置正式网站 URL，并把 `https://sharkenglish.com/account.html` 加入 Redirect URLs。若使用其他域名，填实际地址。
4. `account-config.js` 已填入 Shark English 项目 URL 和 publishable key。只能在网站中放公开密钥，绝不能填 `service_role`、secret key 或数据库密码。
5. 项目已启用邮箱验证，并设置 `https://sharkenglish.com/account.html` 为回跳地址。正式开放注册前，仍须配置独立 SMTP 邮件服务，并测试注册验证、忘记密码和邮件到达情况。Supabase 默认邮件只能发给项目团队邮箱。
6. 用两个测试邮箱分别注册学生和老师，检查未满 18 岁会被拒绝、待审核老师看不到授课列表、普通用户不能修改自己的角色或付款状态。
7. 建立后台或可信任的服务端接口，核实老师档期和课程价格后写入预约，再由人工核实微信到账，才把状态改为 `paid` 或 `confirmed`。浏览器账号没有直接创建或修改预约的数据库权限，不能在网页 JavaScript 中放管理密钥。

密码通过注册邮箱重置。手机号只作联系信息，不发送短信。自报出生日期只是一项年龄声明，如平台需要可靠年龄核验，还需另接验证服务。
