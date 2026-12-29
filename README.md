# 代送记账

当前版本是一个用于记录第五人格代送订单的 Vue 3 + Vite + TypeScript 网页。

项目按后续 APK 和 D1 接入拆分为：

- `apps/web`：网页和后续 Capacitor 容器
- `apps/api`：Cloudflare Workers + D1 API
- `packages/shared`：前后端共用的 TypeScript 类型
- `apps/web/android`：Capacitor Android 工程

## 当前功能

- 按账号和日期记录代送订单
- 每个账号独立设置每日订单上限，默认 5 单
- 记录昵称、UID、代送道具、回声金额和代送时间
- 粘贴订单文本后自动识别常见字段
- 订单标记已送、修改、删除
- 一键复制昵称或 UID
- 按昵称、UID、道具搜索
- 通过一个数据窗口直接复制、粘贴或编辑 JSON，完成后可覆盖 D1
- 浏览器本地保存，刷新页面后数据仍在
- 首次使用输入访问密码，后续由本机保存；D1 读写接口拒绝无密码请求
- 顶部显示 Cloudflare 可达性和版本检查状态

## 使用方式

推荐在项目根目录执行：

```bash
pnpm install
pnpm dev
```

然后打开 Vite 显示的地址。数据只保存在当前浏览器中，换设备前请先导出 JSON。

如果暂时不想安装依赖，也可以直接打开根目录的 `index.html`，它是保留的单文件演示入口。

## 后续接入 D1

当前网页默认使用 `localStorage`，并会在配置 Worker 地址后同步到 D1；网络失败时继续保留本地缓存。`apps/api` 已经包含 Worker 路由、D1 表结构迁移和每日上限校验。

当前 Worker 地址：`https://identityv-delivery-api.1344998216ss.workers.dev`

APK 构建和 GitHub Releases 更新流程见 [发布与更新](docs/发布与更新.md)。

Android 版本发现新 Release 后会下载 APK 并尝试唤醒系统安装器；系统仍会要求用户确认，普通 APK 无法静默安装。
