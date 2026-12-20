# Sun-Panel 浏览器插件

用于把当前浏览器页面保存到 Sun-Panel 的“网页收藏”，支持标题、文件夹、标签和备注。

## 安装（Chrome / Edge）

1. 打开 `chrome://extensions` 或 `edge://extensions`。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择本目录 `browser-extension/`。
4. 打开插件，在“连接设置”填写 Sun-Panel 地址和 API Token。

插件默认地址为 `https://home.sundays.ink`。Token 使用 Sun-Panel 登录会话 Token；不要把 Token 分享给他人。插件仅保存在浏览器本地存储中，并通过 HTTPS 请求 `/api/bookmarks`。
