[[ 简体中文 ]](https://sun-panel-doc.enianteam.com/zh_cn/introduce/project.html) |
[[ English ]](https://sun-panel-doc.enianteam.com/introduce/project.html)

<div align=center>

<img src="./doc/images/logo.png" width="100" height="100" />

# Sun-Panel

[![Github](https://img.shields.io/badge/Github-123456?logo=github&labelColor=242424)](https://github.com/hslr-s/sun-panel)
[![Gitee](https://img.shields.io/badge/Gitee-123456?logo=gitee&labelColor=c71d23)](https://gitee.com/hslr/sun-panel)
[![docker](https://img.shields.io/badge/docker-123456?logo=docker&logoColor=fff&labelColor=1c7aed)](https://hub.docker.com/r/hslr/sun-panel) 
[![Bilibili](https://img.shields.io/badge/Bilibili-123456?logo=bilibili&logoColor=fff&labelColor=fb7299)](https://space.bilibili.com/27407696/channel/collectiondetail?sid=2023810)
[![YouTube](https://img.shields.io/badge/YouTube-123456?logo=youtube&labelColor=ff0000)](https://www.youtube.com/channel/UCKwbFmKU25R602z6P2fgPYg)
<br>
[![GitHub User's stars](https://img.shields.io/github/stars/hslr-s%2Fsun-panel?style=flat&logo=github)](https://github.com/hslr-s/sun-panel)
[![github downloads](https://img.shields.io/github/downloads/hslr-s/sun-panel/total.svg?logo=github)](https://github.com/hslr-s/sun-panel/releases)
[![docker pulls](https://img.shields.io/docker/pulls/hslr/sun-panel.svg?logo=docker)](https://hub.docker.com/r/hslr/sun-panel)

[[ 中文文档 ]](https://sun-panel-doc.enianteam.com/zh_cn) |
[[ Document ]](https://sun-panel-doc.enianteam.com) |
[[ Demo ]](http://sunpaneldemo.enianteam.com) 

A server, NAS navigation panel, Homepage, Browser homepage.
<br>
一个服务器、NAS导航面板、Homepage、浏览器首页。

</div>


![](./doc/images/main-dark.png)

> [!IMPORTANT]
> In order to maintain the livelihood, the author added some [`PRO`] (https://pro.sun-panel.top) function, so the project temporarily entered a closed source state.; At present, the latest version of the open source is `v1.3.0`, [Please see the latest version of closed source](https://github.com/hslr-s/sun-panel/releases).; When the modular technology is developed, the separation of the PRO and the programs will be opened again, and the closed source will have no effect on ordinary users.; Let's look forward to open source again, and at the same time, we are welcome to supervise and review the security of the program.
> 
> 作者为了维持生计，增加了一些 [`PRO`](https://pro.sun-panel.top) 功能，所以项目暂时进入闭源状态。目前开源最新版本为`v1.3.0`，[闭源最新版本请查看](https://github.com/hslr-s/sun-panel/releases)。待开发出模块化技术，然后对PRO和主程序进行分离会再次开源，闭源对普通用户没有任何影响。我们一起期待再次开源吧，同时也欢迎各位大佬对程序的安全性进行监督和审查。

## 😎 Features

- 🍉 Clean interface, powerful functionality, low resource consumption
- 🍊 Easy to use, visual operation, zero-code usage
- 🍠 One-click switch between internal and external network modes
- 🍵 Supports Docker deployment (compatible with Arm systems)
- 🎪 Supports multi-account isolation
- 🎏 Supports viewing system status
- 🫙 Supports custom JS, CSS
- 🍻 Simple usage without the need to connect to an external database
- 🍾 Rich icon styles for free combination, supports [Iconify icon library](https://icon-sets.iconify.design/)
- 🚁 Supports opening small windows in the webpage (some third-party websites may block this feature)

## 🖼️ Preview Screenshots

**Various styles, freely combined**

![](./doc/images/icon-small-new.png)
![](./doc/images/transparent-info.png)
![](./doc/images/transparent-small.png)
![](./doc/images/solid-color-info.png)
![](./doc/images/full-color-small.jpg)

**Built-in small windows**

![](./doc/images/window-ssh.png)
![](./doc/images/window-xunlei.png)



## ☁️ Cloudflare-native deployment

The Cloudflare edition is a single Worker serving Vue static assets, API routes, D1 data, and R2 uploads. It does not require the Go service, Docker, a VPS, a tunnel, or a writable production filesystem.

### First deployment

```bash
git clone https://github.com/hslr-s/sun-panel.git
cd sun-panel
pnpm install
pnpm exec wrangler login
pnpm run cf:setup
pnpm exec wrangler secret put BOOTSTRAP_SECRET
pnpm run cf:deploy
```

Open the Worker URL. The first visit shows Setup and creates the administrator; there is no default production password. `cf:setup` creates/checks the D1 database and R2 bucket, writes the D1 id into `wrangler.jsonc`, and applies numbered migrations.

### Local development and verification

```bash
cp .dev.vars.example .dev.vars
pnpm run build:cloudflare
pnpm exec wrangler d1 migrations apply sun-panel-db --local
pnpm run cf:dev
pnpm run cf:test
```

`wrangler dev` uses local D1/R2 state. `pnpm run cf:deploy` stops before deployment if build, type-check, tests, or remote migration fails.

### Secrets and settings

`BOOTSTRAP_SECRET` is optional for the normal first-visit Setup flow and protects repeated bootstrap attempts when explicitly configured. `SSO_GITHUB_CLIENT_SECRET` and `SSO_GOOGLE_CLIENT_SECRET` are required only for their respective enabled providers. Generic providers use `SSO_<PROVIDER>_CLIENT_SECRET`. Never put these values in D1 or source control. Normal runtime settings are Wrangler vars or D1 settings; user configuration is stored as validated JSON in D1; uploaded binaries are stored in R2.

### Legacy migration, backup and upgrade

```bash
python3 scripts/migrate-legacy.py --db service/database/database.db --uploads-dir uploads --report migration-report.json
python3 scripts/migrate-legacy.py --db service/database/database.db --uploads-dir uploads --apply
```

The first command is a dry run. The migration is idempotent, records source mappings, reports failures by object, and uploads legacy files to R2 when `--apply` is used. Back up D1 with `wrangler d1 export sun-panel-db --remote --output backup.sql`; back up R2 with the Cloudflare R2 dashboard or `wrangler r2 object get` in a manifest-driven backup. To upgrade, pull the new code, run `pnpm run cf:setup` to apply migrations, then run `pnpm run cf:deploy`. Restore D1 with `wrangler d1 execute sun-panel-db --remote --file backup.sql` and restore each R2 object from the backup manifest.

### API and compatibility

The legacy `/api` method/body/response envelope is retained. Both `token` and `Authorization: Bearer` are accepted. See [CLOUDFLARE_API_CONTRACT.md](./CLOUDFLARE_API_CONTRACT.md) for the route matrix and [CLOUDFLARE_ACCEPTANCE_REPORT.md](./CLOUDFLARE_ACCEPTANCE_REPORT.md) for the verified feature/test report.

The original Docker/Go implementation and its attribution remain in the repository for source compatibility and historical reference; production deployment for this edition is the Worker defined by `wrangler.jsonc`.

## 🍵 Donate

> Open-source development is not easy. If you feel that my project has helped you, you are welcome to [donate](./doc/donate.md) or buy me a cup of tea☕ (please leave your nickname or name in the note if possible). Your support is my motivation, thank you.


<a href="https://www.paypal.me/hslrs">
<img height="60" src="./doc/images/donate/paypal.png" target="_blank"></img> 
</a>


|   |   |
| ------------ | ------------ |
| <img height="300" src="./doc/images/donate/weixin.png"/> |  <img height="300" src="./doc/images/donate/alipay.png" /> |

## 🏖️ Communication group & community

Author：**[红烧猎人](https://blog.enianteam.com/u/sun/content/11)**

[Github Discussions](https://github.com/hslr-s/sun-panel/discussions)

QQ交流群，进不去可以点上方连接联系作者

<img src="./doc/images/qq_group_qr2.png"  height="350" />

## ❤️ Thanks

- [Roc](https://github.com/RocCheng)
- [jackloves111](https://github.com/jackloves111)
- [Rock.L](https://github.com/gitlyp)


---

[![Star History Chart](https://api.star-history.com/svg?repos=hslr-s/sun-panel&type=Date)](https://star-history.com/#hslr-s/sun-panel&Date)
