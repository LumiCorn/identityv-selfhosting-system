# 长期开发规范

## 目录职责

- `apps/web`：Vue 3、Vite、TypeScript、Capacitor Android 前端。
- `apps/api`：Cloudflare Worker 和 D1 迁移。
- `packages/shared`：前后端共用类型。

## 数据规则

- 每个账号每天的代送上限由账号记录控制，默认 5 单。
- 前端保存时先更新本地缓存，再尝试写入 D1。
- 远程请求失败时保留本地数据，不清空用户已经录入的内容。
- 不把 Cloudflare Token、签名密钥、Access 密钥或其他秘密写入仓库。

## 发布规则

- APK 包名固定为 `com.lumi.identityvselfhosting`。
- 不更换已经发布版本的签名密钥。
- 使用 `v*.*.*` Git 标签触发 GitHub Release 构建。
- 修改前端功能后至少运行 `pnpm build` 和 `pnpm typecheck:api`。
