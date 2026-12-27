# Sun-Panel 浏览器插件

用于把当前浏览器页面保存到 Sun-Panel 的“网页收藏”，也支持将 Chrome 的完整书签树同步到 Sun-Panel。

## 安装（Chrome / Edge）

1. 打开 `chrome://extensions` 或 `edge://extensions`。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择本目录 `browser-extension/`。
4. 打开插件，在“连接设置”填写 Sun-Panel 地址和 API Token。
5. 如需完整同步 Chrome 书签，点击“同步浏览器书签”；首次使用会请求 Chrome 书签读取权限。
6. 如需将 Sun-Panel 的快照写回 Chrome，点击“从 Sun-Panel 恢复到浏览器”；该操作会先二次确认，并删除目标目录中未包含的节点。

插件默认地址为 `https://home.sundays.ink`。Token 使用 Sun-Panel 登录会话 Token；不要把 Token 分享给他人。插件仅保存在浏览器本地存储中，并通过 HTTPS 请求 `/api/bookmarks` 和 `/api/bookmarks/tree`。同步会保留 Chrome 的嵌套目录、根节点、排序、时间戳和原始书签 ID；跨设备恢复时会按 ID 优先、按标题和 URL 兜底匹配。
