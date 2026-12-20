# Sun-Panel Cloudflare 重构验收报告

## 1. 版本与范围

- 基线提交：`eadff7611bee8534542dee7c514cb724faa75fce`
- 功能分支：`codex/cloudflare-deploy`
- 最终代码提交：`cbd1ec3`（完整 SHA 可用 `git rev-parse cbd1ec3` 查询）
- 验收报告随后作为独立文档提交；最终工作树提交以 `git rev-parse HEAD` 为准
- 目标：将原来的 Vue + Go/Gin + SQLite + 本地上传实现迁移为 Cloudflare Workers + TypeScript/Hono + D1 + R2 + Workers Static Assets，并保持现有前端 API 和核心交互兼容。

## 2. 架构结果

| 能力 | 重构后实现 |
| --- | --- |
| Web/API | Cloudflare Worker，TypeScript + Hono |
| 前端静态资源 | Vite 构建产物，通过 Workers Static Assets 提供，SPA fallback |
| 关系数据 | Cloudflare D1，版本化迁移位于 `migrations/` |
| 文件对象 | Cloudflare R2，随机 owner-scoped object key，带 MIME/大小校验 |
| 认证 | D1 sessions，哈希 token；PBKDF2 新密码；兼容旧 triple-MD5 并登录后升级 |
| 邮件 | `MailProvider` 抽象；生产 HTTPS provider 配置；测试 Fake provider |
| SSO | GitHub、Google、通用 OIDC 风格配置，state 一次性校验并哈希存储 |
| 运维 | Wrangler 配置、初始化脚本、GitHub Actions、迁移/备份/升级文档 |

## 3. 功能验收

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 首次访问初始化管理员 | PASS | `/api/setup/status` + `/api/setup`；Playwright fresh-state E2E |
| 登录/退出/会话续期边界 | PASS | Worker integration tests |
| 用户与管理员接口 | PASS | Worker integration tests，含权限校验 |
| 图标组、图标 CRUD、排序、站点 favicon | PASS | Worker integration tests |
| 用户配置、模块配置 | PASS | Worker integration tests，含损坏 JSON 容错 |
| 图片/文件上传、列表、删除 | PASS | R2 mock integration test；随机 key 与 owner 隔离 |
| 自定义 CSS/JS | PASS | D1 持久化 + `/custom/index.css|js` 动态读取 |
| OpenAPI 读取接口 | PASS | session/API key 认证测试 |
| MCP JSON-RPC | PASS | initialize、notifications/initialized、ping、tools/list、全部 3 个工具、Bearer/API key 认证、参数校验、未知方法与错误请求测试 |
| SSO | PASS | mocked GitHub authorization/token/user/callback flow |
| 通知、开放设置、Bing wallpaper | PASS | Worker routes implemented with bounded external fetch |
| 系统监控 | PLATFORM ADAPTED | Worker 不伪造主机 CPU/RAM/磁盘；返回 `hostMonitor:false` 能力声明 |
| 旧 SQLite + 上传目录迁移 | PASS | dry-run、实际本地 D1/R2、重复执行幂等验证 |

## 4. 可复现验证

以下命令均在本地仓库执行并通过：

```text
pnpm install --frozen-lockfile
pnpm lint                         # 0 errors；保留 25 条非阻塞 warning
pnpm type-check
pnpm test                         # 7 tests passed
pnpm run build:cloudflare
pnpm exec wrangler deploy --dry-run --outdir <temp-dir>
```

Wrangler dry-run 正确发现并打包：

- `env.DB` → D1 `sun-panel-db`
- `env.UPLOADS` → R2 `sun-panel-uploads`
- `env.ASSETS` → `dist`
- `APP_NAME`、session TTL、上传大小、注册开关等 Worker variables

本地 Worker 验证包括：

- `/api/health` 返回 Cloudflare Workers runtime 能力信息；
- 首次 setup、login、group edit/list 全链路 HTTP 验证；
- 浏览器登录后进入首页；
- fresh-state 浏览器 setup 后进入首页，console error 为 0。

浏览器证据截图：

- `output/playwright/cloudflare-home.png`
- `output/playwright/cloudflare-setup-home.png`

## 5. 旧数据迁移验收

使用 `scripts/create-legacy-fixture.py` 生成一次性 SQLite fixture，并执行：

```text
python3 scripts/migrate-legacy.py --db <legacy.db> --uploads-dir <uploads> --report <report.json>
python3 scripts/migrate-legacy.py --db <legacy.db> --uploads-dir <uploads> \
  --local --persist-to <state> --apply --report <report.json>
```

结果：

- dry-run 无错误；users=1、item_icon_groups=1、item_icons=1、files=1；
- 实际本地 D1 查询结果相同；
- R2 恢复文件校验为 14 bytes；
- 对同一 state 重复执行迁移，最终 users/groups/icons/files 仍为 1/1/1/1；
- 所有迁移记录使用 `migration_records` 与 `INSERT OR IGNORE` 实现幂等；
- 上传目录中未能匹配的文件会进入报告，不会静默丢弃。

## 6. 安全检查

- SQL 注入：业务 SQL 使用 D1 参数绑定；动态列表只由校验后的整数参数生成。
- XSS：自定义 CSS/JS 是明确的管理员信任功能；普通用户不能写入全局 custom 内容。
- IDOR：用户、组、图标、配置、文件均做 owner/admin 权限校验。
- 访问控制：setup 只允许空库首次初始化；管理员路由统一鉴权。
- SSRF：favicon 与外部 wallpaper 请求限制为 HTTP(S)、超时、响应大小与类型。
- 上传：大小上限、允许 MIME、随机 key、owner namespace；对象操作需要认证。
- token 泄漏：session 只存 SHA-256；API key 只存 hash；密码使用 PBKDF2。
- 旧密码：旧 triple-MD5 仅用于兼容登录，成功后立即升级为 PBKDF2。
- SSO：state 采用一次性哈希记录并校验 redirect origin；client secret 从 Worker secret 读取。
- CSRF/CORS：写操作检查同源 `Origin`；未配置开放 CORS，默认同源部署。
- 限流：登录和验证码发送有 isolate-local best-effort 限流；生产可继续接入 Durable Objects/Rate Limiting 做全局限流。
- 路径穿越：R2 object key 经过安全化处理，不接受 `..`、绝对路径或控制字符。

## 7. 部署与运维

- `wrangler.jsonc` 定义 Worker、D1、R2、Assets 与迁移目录。
- `scripts/cf-setup.mjs` 可检查登录状态、创建/绑定 D1 与 R2、应用远端迁移并提示 secrets。
- `scripts/migrate-legacy.py` 支持 dry-run、local、remote apply、R2 上传和 JSON 报告。
- `.dev.vars.example` 提供本地 bootstrap/SSO/mail 配置模板。
- README 已补充 Cloudflare quickstart、首次 setup、secret、迁移、备份、升级和兼容性说明。
- GitHub Actions 包含 lint、类型检查、Worker 测试、构建、dry-run 和受保护分支部署。
- 已完成真实 Cloudflare 部署：`https://sun-panel.obsidian-universal-sync-staging.workers.dev`。
- 线上 smoke check：`/`、`/api/health`、`/api/setup/status` 均返回 200；当前数据库为空，等待首次 setup。

## 8. 已知平台差异

1. Cloudflare Workers 无法读取原 Go 服务所在主机的 CPU、内存、磁盘和 uptime，因此相关 API 明确返回能力关闭状态，不返回伪造指标；前端应据此隐藏 host monitor。
2. 当前 Worker、D1 和 R2 已部署到授权账号；启用 SSO 前仍需配置对应 Cloudflare secrets，bootstrap secret 也建议在正式环境设置。
3. 为兼容原有 `<img src="/uploads/...">` 直接引用方式，公开读取路径使用不可猜测的随机 R2 object key；删除、列表和元数据操作仍需认证。

除以上明确平台差异外，Cloudflare Worker、D1、R2、静态资源、迁移和测试链路没有留下阻断性 TODO 或占位实现。
