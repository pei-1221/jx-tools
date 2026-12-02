# 支付宝沙箱 · 单模块月卡

此目录用于单独联调，现有账号服务、商品目录及权益发放函数直接来自 PR #34 主线。用户站和正式服务均不加载这里的脚本。测试范围是电脑网站支付、单笔 19.90 元、下单账号对应模块 30 天。测试数据库在运行账号的主目录下单独创建。

## 本地回归

在 code/source 用 Node 24 执行 `node --test scripts/alipay-sandbox/payment.test.mjs`。用临时密钥生成模拟支付通知，经过 HTTP、签名核对、SQLite、既有会员接口，检查重复通知、重启、关闭支付页面后服务端自动发放以及账号隔离。此项使用模拟通知。

## 支付宝网关联调

在能访问支付宝沙箱的测试机本地设置以下环境变量。凭证由测试机持有人通过本机或私密配置渠道提供。

| 环境变量 | 含义 |
| --- | --- |
| JX_SB_APP_ID | 沙箱应用 ID |
| JX_SB_SELLER_ID | 对应沙箱商家 PID |
| JX_SB_PRIVATE_KEY_FILE | 本机沙箱应用 RSA2 私钥 PEM 文件路径 |
| JX_SB_ALIPAY_PUBLIC_KEY_FILE | 用于验证通知的沙箱支付宝公钥 PEM 文件路径 |
| JX_SB_NOTIFY_URL | 专用测试服务 HTTPS 通知地址，路径为 /sandbox/alipay/notify |
| JX_SB_ACCOUNT_SECRET | 本机固定测试密钥，64 个十六进制字符，运行期间和重启后复用 |

1. 运行 `node scripts/alipay-sandbox/run.mjs listen`。将测试环境 HTTPS 通知路径转发至本机 19845 端口的同一路径，回调接收器持续运行。
2. 在同一测试机、同一系统用户下运行 `node scripts/alipay-sandbox/run.mjs checkout cleaning-month`，在浏览器打开输出的沙箱收银台链接。考勤测试使用 attendance-month。每次 checkout 创建独立订单。
3. 使用支付宝沙箱买家付款，关闭付款页。执行 `node scripts/alipay-sandbox/run.mjs status`，查看 moduleUntil 中相应模块的毫秒时间戳与 trial 的次数。若通知尚未到达，可再次运行 status。未付款或取消时，权益保持原值。
4. 如付款后权益仍未到账，核对沙箱交易记录和通知投递结果。此原型依赖成功通知或平台重试，尚未加入主动查单补发。

本机账号仅用于测试。运行脚本和数据库保持在受信任的测试机上，测试私钥、账号密钥及会话文件请勿上传。

## CloudBase 独立沙箱

云函数 `jx-alipay-sandbox-notify` 仅访问环境 `jianxu-tools-d7ggoxvsq472cd602` 的 `jx_alipay_sandbox` 集合。集合权限为 ADMINONLY。沙箱订单的主键格式为 JXSB 加 32 个小写十六进制字符。先通过管理员控制台建立待支付订单和测试账户的钱包，再生成收银台链接。订单必须绑定测试账户和模块，通知不能指定受益人。重复成功通知返回 success，同一订单只延长一次。写入失败时两个文档一起回滚并返回 failure。

函数使用 JX_SB_APP_ID（沙箱应用 ID）、JX_SB_SELLER_ID（沙箱卖家 PID）和 JX_SB_ALIPAY_PUBLIC_KEY（沙箱支付宝公钥）。在线验签不需要应用私钥。私钥保存在本机，收银台脚本使用 JX_SB_PRIVATE_KEY_FILE 指定文件，原始字符串使用 PKCS8 格式，带 PEM 头的 RSA 私钥也可以使用。

首次云端测试订单为 `JXSB670a09fa81a64928a3cf9d420264fed7`，测试账户为 `sb_acceptance`，商品为 `cleaning-month`。在配置好沙箱商户参数并确认公网回调可用后，可在 code/source 使用 Node 24 运行：

```sh
node scripts/alipay-sandbox/cloud-checkout.mjs JXSB670a09fa81a64928a3cf9d420264fed7 cleaning-month
```

使用沙箱买家付款后，查看同一集合的订单状态、交易号和 wallet_sb_acceptance.cleaningUntil。考勤的 attendanceUntil 应保持原值。已支付的订单用于核对重复通知，新付款测试需新建独立订单。脚本不会把本机 SQLite 订单当作云端订单。

本地运行 `node --test scripts/alipay-sandbox/cloud.test.cjs scripts/alipay-sandbox/payment.test.mjs`。云部署包以 cloud 为根目录，执行 npm ci 后将 index.js、package.json 和 node_modules 打包为 ZIP。触发路径为默认测试域名下的 /sandbox/alipay/notify。云函数测试面板只验证函数调用，网关联调需另行核验公网响应。
