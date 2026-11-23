# 信息技术探索者社官网（ITES）

> 域名：`www.mycc-ites.top` · 类型：校园专业社团 · 设计：孟菲斯（Memphis Design）（docs/设计资料）

## 技术栈

- **前端**：Vite 8 + 原生 HTML / CSS / JS 多页应用（未引入 React / Vue）
- **后端**：Flask 3.1 JSON API
- **数据库**：PostgreSQL 18（内容、鉴权、联系表单留言）
- **生产**：Nginx 托管 `frontend/dist`，`/api` 反向代理到 gunicorn
- **字体**：Archivo Black + Archivo（Google Fonts，系统字体兜底）
- **视觉**：CSS / 内联 SVG + 本地社团照片，无外链图片

## 功能

- 首页 Banner、风格信息条、特性卡片、精选作品、最新消息、团队预览与 CTA
- 关于我们、历史成绩、作品列表 / 详情、消息列表 / 详情、团队列表 / 详情
- 独立联系页与表单，提交后写入 PostgreSQL
- 独立管理台（Passkey-only）：一次性绑定链接、多管理员、会话与审计日志
- 管理台内容管理：作品 / 消息 / 团队的草稿、发布、排序与版本冲突检测；页面按区块可视化编辑，支持列表增删排序与站点信息同步
- 品牌规范页：按钮、开关、徽标、chip、表单控件状态展示
- 深色模式、移动端汉堡菜单、作品/消息筛选、404 页面
- 内容整理自社团公开资料（原始 `docs/实验室资料` 未随仓库提供；设计资料见 `docs/设计资料`），当前为**资料整理版**，页脚标注「资料整理版 · 2026」

## 目录结构

```text
ites-server/
├── backend/
│   ├── __init__.py          # create_app、前端托管、页面路由、安全头
│   ├── api.py               # /api/* JSON 接口、表单校验、限流
│   ├── content.py           # 资料整理内容（站点/作品/消息/团队/成绩）
│   ├── db.py                # PostgreSQL 连接池、启动迁移、种子、CLI
│   ├── auth.py              # 通行密钥会话、CSRF、审计、管理员 CLI
│   ├── admin_api.py         # /api/admin/* 注册、登录、会话、邀请
│   ├── migrations/          # 编号 SQL 迁移（启动时自动应用）
│   ├── schema.sql           # 旧 SQLite schema（已废弃）
│   ├── requirements.txt
│   └── tests/test_api.py
├── frontend/
│   ├── *.html               # 13 个多页入口（含 console.html）
│   ├── public/              # favicon、robots、sitemap、主题脚本、media 照片
│   ├── src/
│   │   ├── partials/        # head / header / footer / page-art
│   │   ├── styles/          # tokens / base / components / pages / admin
│   │   └── js/              # api、layout、theme、ui、pages/*、admin/*
│   ├── vite.config.js
│   └── package.json
├── deploy/
│   ├── nginx.conf
│   └── ites-api.service
├── docs/                    # 原始模板说明，未改动
├── instance/                # 运行时目录（上传/旧 SQLite，gitignore）
├── wsgi.py                  # gunicorn 入口
├── .env.example
└── .gitignore
```

## 快速开始

### 环境要求

- Python 3.10+（项目使用项目级 `.venv`）
- Node.js 22 LTS + npm
- 可选：nvm（`nvm install 22`）

### 安装依赖

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt

cd frontend
npm install
cd ..
```

### 开发模式

终端 A（Flask API）：

```bash
.venv/bin/flask --app backend run --debug --port 5000
```

终端 B（Vite 前端）：

```bash
cd frontend
npm run dev
```

打开 `http://127.0.0.1:5173`。

- Vite 将 `/api` 代理到 `http://127.0.0.1:5000`
- `/about`、`/works/<slug>` 等 clean URL 在开发环境由 Vite 中间件重写到对应 HTML
- 生产环境由 Nginx 或 Flask 处理同名路由

### 构建前端

```bash
cd frontend
npm run build
```

产物输出到 `frontend/dist`。Flask 在检测到 `frontend/dist` 后会直接托管构建产物。

## 生产部署

### 1. 构建

```bash
cd frontend && npm run build && cd ..
```

### 2. gunicorn

```bash
.venv/bin/gunicorn --workers 3 --bind 127.0.0.1:8000 wsgi:app
```

### 3. Nginx

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/ites-server
sudo ln -s /etc/nginx/sites-available/ites-server /etc/nginx/sites-enabled/ites-server
sudo nginx -t
sudo systemctl reload nginx
```

按实际部署路径修改 `deploy/nginx.conf` 中的 `root` 与 `server_name`。HTTPS 建议使用 certbot 申请证书后补充 443 `server` 块。

标准 Nginx 不会自动安装管理台 vhost（`ites nginx` 仅在宝塔面板下安装）。请把 `deploy/nginx-admin.conf` 复制到 `/etc/nginx/conf.d/ites-admin.conf`，替换 `@ADMIN_HOST@`、`@ADMIN_PORT@`、`@WEB_ROOT@`、`@PUBLIC_HOST@`、`@BACKEND_PORT@` 后执行 `sudo nginx -t && sudo systemctl reload nginx`。该 vhost 只监听回环地址，需由 Cloudflare Tunnel 回源；公网 vhost 中的 `/console.html`、`/console-9f3c2a7e` 返回 404 是预期行为。

### 4. systemd

```bash
sudo mkdir -p /var/lib/ites-server
sudo chown -R www-data:www-data /var/lib/ites-server

sudo cp deploy/ites-api.service /etc/systemd/system/ites-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now ites-api
```

`deploy/ites-api.service` 已设置 `StateDirectory=ites-server` 与
`ITES_INSTANCE_PATH=/var/lib/ites-server/instance`：systemd 启动时自动创建
`/var/lib/ites-server` 并交给 `www-data`，应用把上传文件写到
`/var/lib/ites-server/instance/uploads/`。

从旧版本升级时，先把已有上传迁移到新目录：

```bash
sudo mkdir -p /var/lib/ites-server/instance
sudo rsync -a /var/www/ites-server/instance/ /var/lib/ites-server/instance/
sudo chown -R www-data:www-data /var/lib/ites-server
```

应用默认实例目录是项目根 `instance/`。如果使用自定义部署路径，请确保
`ITES_INSTANCE_PATH` 是服务用户可写的绝对路径；不可写时应用会拒绝启动并给出明确错误。

`/etc/ites-server.env`：

```dotenv
SECRET_KEY=替换为随机长字符串
DATABASE_URL=postgresql://ites_app:替换为密码@127.0.0.1:5432/ites
AUTO_MIGRATE=1
ITES_INSTANCE_PATH=/var/lib/ites-server/instance
# 管理台（标准 Nginx / systemd 手动部署时需要显式填写）
WEBAUTHN_ORIGINS=https://admin.example.com
ADMIN_BASE_URL=https://admin.example.com
```

使用 `ites` 部署时，设置 `ITES_ADMIN_HOST=admin.example.com` 会自动推导 `ADMIN_BASE_URL` 与 `WEBAUTHN_ORIGINS`，无需重复填写。

> 生产环境必须设置强随机 `SECRET_KEY`。应用启动时会自动执行未应用的迁移；迁移失败则拒绝启动。

### 5. 边缘与 DNS 加固（Cloudflare）

以下项只能在 Cloudflare / DNS 控制台完成，部署后逐项确认：

- **强制 HTTPS**：开启 *Always Use HTTPS*（80 端口一律 301/308 到 HTTPS）；否则明文响应中的 HSTS 会被浏览器忽略。
- **HSTS**：`www`、`test`、`admin-panel`、`test-admin-panel` 统一为 `max-age=31536000; includeSubDomains`；确认所有子域均可 HTTPS 后再考虑 `preload`。
- **缓存**：把 *Browser Cache TTL* 改为 *Respect Existing Headers*。Cloudflare Cache Rules 无法按响应状态码匹配，4xx 不进缓存的可靠做法是源站返回 `Cache-Control: no-store`（本项目已对 404 生效）。
- **WAF**：启用 Cloudflare Managed Rules（至少 OWASP Core Ruleset）与请求体检查；对 `/.env`、`/.git/*`、`/wp-login.php` 等路径直接拦截。
- **DNS**：按实际邮件方案配置 SPF / DMARC；评估启用 DNSSEC（DS 需到注册商处添加）。注意：Cloudflare 托管 DNS 时会自动并入其 CA 的 CAA 记录，CAA 无法用于收窄签发范围，如需严格限制需更换 DNS 托管方。
- **编码绕过**：自定义 WAF / 网关规则不要基于未规范化的字面路径。nginx 已对 `%2f`、`%5c` 返回 400，应用层也会拒绝同一类请求。

## 运维工具 ites

仓库根目录的 `ites` 是部署运维 CLI（参考 BEMS 的 `bems` 思路），自动适配两种部署形态：

- **宝塔面板**：站点根 `/www/wwwroot/<域名>`，Python 项目 `backend` 由面板托管，Nginx 自定义块写入 `extension/<域名>/ites-custom.conf`
- **标准 Nginx + systemd**：使用 `deploy/nginx.conf` 与 `ites-api.service`

### 安装

```bash
sudo ./ites install          # 安装到 /usr/local/bin/ites
sudo ites doctor             # 只读自检
```

### 初始化环境

首次部署或切换环境时，用两套模板生成 `/etc/ites/ites.conf` 和项目 `.env`：

```bash
sudo ites init production    # 生产：HTTPS、管理台 vhost、secure cookie
sudo ites init development   # 开发：Flask 5000 + Vite 5173、localhost、HTTP
```

- 模板：`deploy/env/production/`、`deploy/env/development/`
- 已存在配置默认拒绝覆盖；确认覆盖加 `--force`，会先备份到 `/var/backups/ites/init-*`
- 只预览不写文件：`sudo ites init production --dry-run`
- 生产模板会生成独立的 `SECRET_KEY` 与数据库密码占位连接串；可通过 `ITES_SECRET_KEY` / `ITES_DATABASE_URL` 复用已有值
- 跨环境执行 `init --force` 时会忽略旧 profile 的 `ITES_*` 值，避免 dev/prod 数据库、端口、RP ID 串用
- 生产初始化后继续执行 `sudo ites nginx`、`sudo ites update`（或 `restart`）、`sudo ites doctor`
- `deploy` 只同步已有 `frontend/dist`；全新 clone 需先构建，`update` / `restart` 会自动构建

### 命令

| 命令 | 说明 |
|------|------|
| `sudo ites init production\|development` | 按模板生成部署配置与 `.env`（`--force` 覆盖、`--dry-run` 预览） |
| `sudo ites update` | `git pull --ff-only` → 构建前端 → 同步站点 → 重启后端 → 健康检查 |
| `sudo ites restart` | 构建前端 → 同步站点 → 重启后端 |
| `sudo ites deploy` | 只同步现有 `frontend/dist` 到站点根，不构建、不重启 |
| `sudo ites nginx` | 写入 Nginx 自定义块并 reload |
| `sudo ites nginx --diff` | 只对比不写入（1 = 有差异，2 = 未安装） |
| `sudo ites doctor` | 全面自检：配置/权限、`.env` 必需项、RP ID 与 Origin、管理台 vhost/端口/探测、Tunnel 回源、前端产物、数据库迁移 |
| `sudo ites status` | 部署状态、进程、健康检查、构建时间、留言数 |
| `sudo ites logs -f` | 跟随后端日志（`-n N` 指定行数） |
| `sudo ites backup` | 用 `pg_dump` 备份到 `/var/backups/ites`（保留最近 20 份） |
| `sudo ites admin invite --handle <账号> --role owner` | 生成一次性通行密钥绑定链接 |
| `sudo ites admin list` | 列出管理员、角色、密钥数量 |
| `sudo ites admin disable <账号>` | 禁用管理员并吊销其全部会话 |
| `sudo ites install` | 安装/刷新 `/usr/local/bin/ites` |

### Nginx 自定义块

- `deploy/nginx-custom.conf`：**只含 `server {}` 内部指令**，用于宝塔 extension / marker 模式
- `deploy/nginx.conf`：**完整 `server {}`**，用于标准 Nginx

宝塔环境默认写入：

```text
/www/server/panel/vhost/nginx/extension/<域名>/ites-custom.conf
```

写入前自动备份到 `/var/backups/ites/nginx`，写入后执行 `nginx -t`，失败自动回滚。若使用 `--inplace`，需先在站点主配置的 `server {}` 内手工加入：

```nginx
## ITES CUSTOM START ##
## ITES CUSTOM END ##
```

### 配置

推荐用 `sudo ites init <环境>` 生成配置。手工维护时，默认自动探测项目根、运行用户、宝塔项目和站点；需要覆盖时：

```bash
sudo mkdir -p /etc/ites
sudo cp deploy/ites.conf.example /etc/ites/ites.conf
sudo chmod 600 /etc/ites/ites.conf
```

优先级：环境变量 > `/etc/ites/ites.conf` > 项目 `.env`（应用级兜底） > 自动探测。

`/etc/ites/ites.conf` 不存在时，`ites` 会从项目 `.env` 读取 `DATABASE_URL`、`SECRET_KEY`、`WEBAUTHN_*`、`ADMIN_BASE_URL`、`PUBLIC_BASE_URL` 作为兜底；如果只配置了 `ADMIN_BASE_URL` 或 `WEBAUTHN_ORIGINS`，会自动推导管理台域名并在 `ites nginx` 时安装管理台 vhost。只有在显式使用 `ITES_*` 应用配置时，`ites` 才会重写 `.env` 的 managed 块；未显式配置的键保留 `.env` 原值。

常用变量：

| 变量 | 说明 |
|------|------|
| `ITES_PROFILE` | `production` 或 `development`；`init` 会自动写入 |
| `ITES_ROOT` | 项目根目录 |
| `ITES_USER` | 构建/运行身份（默认项目目录属主，本机为 `www`） |
| `ITES_SITE` / `ITES_WEB_ROOT` | 站点域名与站点根 |
| `ITES_DEPLOY_MODE` | `copy` 或 `inplace` |
| `ITES_ADMIN_HOST` / `ITES_ADMIN_PORT` | 管理台域名与回源端口；未设置时从 `.env` 的 `ADMIN_BASE_URL` / `WEBAUTHN_ORIGINS` 推导 |
| `ITES_WEBAUTHN_RP_ID` / `ITES_WEBAUTHN_ORIGINS` / `ITES_ADMIN_BASE_URL` | 管理台鉴权配置；显式设置时同步到 `.env` |
| `ITES_BT_PROJECT` | 宝塔 Python 项目名（默认自动探测，本机为 `backend`） |
| `ITES_NVM_DIR` / `ITES_NODE_BIN` | 非登录用户找不到 node 时指定 |
| `ITES_BACKUP_DIR` / `ITES_BACKUP_KEEP` | 数据库备份目录与保留份数 |

### 典型流程

```bash
# 首次上线（宝塔）
sudo ites nginx --diff
sudo ites nginx
sudo ites deploy
sudo ites doctor

# 日常发布
sudo ites update

# 只改了 Nginx
sudo ites nginx
```

> `ites update` 遇到已跟踪文件有未提交改动会停止；`restart` 不拉代码，只重新构建/同步/重启。

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `SECRET_KEY` | `dev-secret-change-me` | 生产必须修改 |
| `DATABASE_PATH` | 空 | 已废弃；仅保留给旧 SQLite 导入，不再作为运行时数据库 |
| `DATABASE_URL` | 空 | PostgreSQL 连接串；`ites` 优先使用 `ITES_DATABASE_URL`，否则读取 `.env` 现有值 |
| `AUTO_MIGRATE` | `1` | 启动时自动应用迁移；设为 `0` 可关闭 |
| `WEBAUTHN_RP_ID` | `mycc-ites.top` | 通行密钥 RP ID；必须覆盖管理台 Origin（如 `test-admin-panel.mycc-ites.top` 或父域 `mycc-ites.top`） |
| `WEBAUTHN_ORIGINS` | 空 | 允许的管理台 Origin，逗号分隔；设置 `ITES_ADMIN_HOST` 或 `.env` 中 `ADMIN_BASE_URL` 时自动推导 |
| `ADMIN_BASE_URL` | 空 | 管理台根地址，用于生成绑定链接；设置 `ITES_ADMIN_HOST` 或从 `.env` 推导 |
| `PUBLIC_BASE_URL` | 空 | 主站根地址，用于生成草稿预览链接；`ites` 默认按 `ITES_PUBLIC_HOST` 或 `.env` 现有值推导 |
| `SESSION_IDLE_MINUTES` | `30` | 会话空闲超时 |
| `SESSION_ABSOLUTE_HOURS` | `12` | 会话绝对超时 |
| `FLASK_DEBUG` | 未设置 | 生产环境不要开启 |

Flask CLI 安装 `python-dotenv` 后会自动读取项目根目录 `.env`；gunicorn / systemd 通过 `EnvironmentFile` 注入。

## 页面路由

| 路径 | 页面 | 数据来源 |
|------|------|----------|
| `/` | 首页 | `GET /api/home` |
| `/about` | 关于我们 | `GET /api/about` |
| `/achievements` | 历史成绩 | `GET /api/achievements` |
| `/works` | 优秀作品列表 | `GET /api/works` |
| `/works/<slug>` | 作品详情 | `GET /api/works/<slug>` |
| `/news` | 最新消息列表 | `GET /api/news` |
| `/news/<slug>` | 消息详情 | `GET /api/news/<slug>` |
| `/team` | 团队成员列表 | `GET /api/team` |
| `/team/<slug>` | 成员详情 | `GET /api/team/<slug>` |
| `/contact` | 联系我们 | `POST /api/contact` |
| `/brand` | 品牌规范 | 静态 |
| 未匹配 | 404 | 静态 `404.html` |

## API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | 健康检查 |
| GET | `/api/site` | 站点名、域名、导航、社团信息；配置 `ADMIN_BASE_URL` 时附带 `admin_url`，供页头隐藏入口跳转 |
| GET | `/api/home` | 首页聚合数据 |
| GET | `/api/about` | 关于页内容 |
| GET | `/api/achievements` | 历史成绩 |
| GET | `/api/works` | 作品列表，支持 `?tag=` |
| GET | `/api/works/<slug>` | 作品详情 |
| GET | `/api/news` | 消息列表，支持 `?category=` |
| GET | `/api/news/<slug>` | 消息详情 |
| GET | `/api/team` | 团队列表 |
| GET | `/api/team/<slug>` | 成员详情 |
| GET | `/api/preview/<token>` | 凭管理台签发的 10 分钟 Token 读取草稿/已发布内容；页面预览返回 `{kind:"pages", key, data}`；20 次/分钟/IP |
| POST | `/api/contact` | 创建留言，写入 PostgreSQL |
| POST | `/api/admin/webauthn/register/options` | 用一次性绑定链接开始注册通行密钥 |
| POST | `/api/admin/webauthn/register/verify` | 完成注册并建立会话 |
| POST | `/api/admin/webauthn/login/options` | 开始登录；默认发现式凭据，请求体可省略，非空时必须是 JSON 对象；`handle` 不参与登录 |
| POST | `/api/admin/webauthn/login/verify` | 完成登录并建立会话 |
| GET | `/api/admin/session` | 当前管理员、CSRF token、会话信息 |
| GET | `/api/admin/sessions` | 当前管理员的会话列表 |
| GET | `/api/admin/admins` | 管理员列表（owner） |
| GET | `/api/admin/audit` | 审计日志（owner） |
| GET/POST | `/api/admin/works` | 作品列表 / 新建 |
| GET/PUT/DELETE | `/api/admin/works/<id>` | 作品详情 / 更新 / 软删除 |
| GET/POST | `/api/admin/news` | 消息列表 / 新建 |
| GET/PUT/DELETE | `/api/admin/news/<id>` | 消息详情 / 更新 / 软删除 |
| GET/POST | `/api/admin/team` | 团队列表 / 新建 |
| GET/PUT/DELETE | `/api/admin/team/<id>` | 成员详情 / 更新 / 软删除 |
| GET/PUT | `/api/admin/pages/<key>` | 页面读取 / 保存草稿或发布；PUT 用 `action: draft` 或 `action: publish` 区分 |
| DELETE | `/api/admin/pages/<key>/draft` | 丢弃页面草稿，公开页面保持不变 |
| POST | `/api/admin/preview-token` | 为作品/消息/成员/页面签发主站网页预览链接 |

成功响应：

```json
{ "ok": true, "data": {} }
```

失败响应：

```json
{
  "ok": false,
  "error": {
    "code": "validation_error",
    "message": "请检查表单内容",
    "fields": { "email": "请输入有效的邮箱地址" }
  }
}
```

## PostgreSQL

- 连接串由 `DATABASE_URL` 提供；`ites` 从 `/etc/ites/ites.conf` 的 `ITES_DATABASE_URL` 同步到项目 `.env`
- 表结构在 `backend/migrations/`，应用启动时自动迁移（advisory lock + checksum）
- 旧 SQLite 留言可一次性导入：

```bash
.venv/bin/flask --app backend import-sqlite instance/messages.db
```

## 管理台与安全

- 入口：`https://test-admin-panel.mycc-ites.top/console-9f3c2a7e`（生产为 `admin-panel`）；公开页头 logo 左侧保留隐藏热点，连点 5 次跳转管理台，页面不展示可见入口或链接
- 匿名端点（WebAuthn 仪式、预览 Token、联系表单）统一使用 PostgreSQL 共享限流，超限返回 `429` + `Retry-After`
- 同时挂起的 WebAuthn 仪式有全局与 IP 级上限，过期仪式在签发时顺带清理
- 登录无需输入账号：浏览器直接列出该站点已绑定的通行密钥，服务端按 credential ID 识别管理员
- 只接受 WebAuthn 通行密钥，无密码、无 TOTP、无恢复码
- 绑定必须使用 `sudo ites admin invite` 生成的一次性链接；链接 10 分钟有效、单次使用
- 会话为服务端不透明 token，Cookie `__Host-admin_session`（HttpOnly / Secure / SameSite=Strict）
- 所有写请求校验 CSRF token；请求携带 Origin 时同时校验 Origin（浏览器同源写请求会携带）
- 登录/注册接口始终校验 Origin
- 管理台 nginx 仅监听 `127.0.0.1:8080`，由 Cloudflare Tunnel 回源，公网无法直连
- 管理员角色：owner / editor / viewer；审计日志记录登录、绑定、登出、会话吊销等操作
- 内容编辑：作品/消息正文为富文本，服务端用 bleach 白名单清洗 HTML 与内联样式；编辑器提供字体、字号、行距、加粗、列表、对齐等格式工具
- 页面编辑：页面按区块可视化编辑；保存草稿只写 `draft_data`，不改变公开页面，发布后才写回 `data`；草稿可通过 10 分钟 Token 在主站预览
- 网页预览：编辑器“保存并预览”会先保存，再由管理 API 签发 10 分钟预览 Token，在主站对应详情页读取草稿；预览接口不缓存，Token 只读

## 联系表单

- 服务端校验（字段必须是字符串）、隐藏 honeypot、5 次/分钟/IP 限流
- 限流计数存放在 PostgreSQL，多个 gunicorn worker 共享同一份计数；蜜罐和校验失败请求同样计数
- 超限返回 `429`，`Retry-After` 给出真实剩余窗口秒数
- 当前只入库，不发送邮件；如需邮件通知可接入 SMTP 或异步任务

CLI：

```bash
.venv/bin/flask --app backend init-db
.venv/bin/flask --app backend list-messages
```

## 内容来源与更新

当前第一版内容整理自社团公开资料（原始 `docs/实验室资料` 未随仓库提供；设计资料见 `docs/设计资料`）：

- 社团简介：成立时间、定位标语、历年荣誉、QQ 招新群
- 2025 年度总结：30 支队伍、国家级 9 项、省级 50+ 项
- 技能培训总结：5 场培训、200+ 人次、STM32 / 焊接 / PCB / 图像识别
- 高通边缘智能大赛项目书：5 个项目的背景、技术路线与指标
- 成员名单：85 名在册成员、历届核心成员累计 12 位（当前展示 7 位）
- 新闻与活动资料：2026 迎新会、科博会、嵌入式选题评估、年度总结

内容存放在 PostgreSQL，`backend/content.py` 仅作为首启种子（已存在的数据不会被覆盖）。新增作品 / 消息 / 成员 slug 后，同步更新 `frontend/public/sitemap.xml` 并重新构建。

社团照片已复制到 `frontend/public/media/`，并在复制时移除 EXIF/GPS 信息。

`SITE["mock"]` 字段保留为内容状态标记，当前为 `false`；页脚「资料整理版 · 2026」为静态说明。

> 站点邮箱 `hello@mycc-ites.top` 为域名邮箱占位；正式发布前请确认邮箱是否启用。QQ 招新群 `959471303` 来自社团简介。

## 测试

后端 API 单元测试（需要独立 PostgreSQL 测试库）：

```bash
TEST_DATABASE_URL=postgresql://ites_app:密码@127.0.0.1:5432/ites_test \
  .venv/bin/python -m unittest discover -s backend/tests -t . -v
```

前端构建校验：

```bash
cd frontend
npm run build
```

## 持续集成

GitHub Actions 在推送 `main` 和 Pull Request 时运行两条工作流：

- `CI`：先构建前端并上传 `frontend/dist`，再在 PostgreSQL 18 服务上运行后端单元测试
- `Lint`：Ruff（Python 静态检查 + 格式）、ESLint + Prettier（前端 JS / CSS）、ShellCheck（`ites` 脚本）

后端测试会读取已构建的 `frontend/dist`（部分页面断言依赖它），本地运行前先构建前端：

```bash
cd frontend && npm ci && npm run build && cd ..

TEST_DATABASE_URL=postgresql://ites_app:密码@127.0.0.1:5432/ites_test \
  .venv/bin/python -m unittest discover -s backend/tests -t . -v
```

本地执行与 CI 相同的风格检查：

```bash
python -m pip install ruff==0.17.6
ruff check . && ruff format --check .

cd frontend
npm ci
npm run lint
npm run format:check   # 自动修复：npm run format
cd ..

shellcheck --severity=warning ites
```

建议在 GitHub 分支保护中把 `Frontend build`、`Backend tests`、`Python (Ruff)`、`Frontend (ESLint + Prettier)`、`Shell (ShellCheck)` 设为必需检查。

## 设计系统

- 设计 token 位于 `frontend/src/styles/tokens.css`
- 核心：8px 圆角、3px 黑边、硬偏移阴影、0ms 状态切换、8px 间距模数
- 主色 `#111111`；孟菲斯粉 / 黄 / 青 / 紫作为装饰与强调
- 标题使用 Archivo Black，正文使用同族 Archivo；中文由系统字体兜底
- 深色模式通过 `data-theme="dark"` 覆盖变量，`localStorage` 记忆选择
- 按钮/卡片 hover 采用位移 + 阴影塌陷；`prefers-reduced-motion` 下关闭位移
- 图标与插画全部为内联 SVG / CSS，无外链图片

## 无障碍

- skip link、语义化 `header / nav / main / section / footer`
- 所有可交互元素有 `:focus-visible` 焦点环
- 表单 `<label for>` 关联、错误字段 `aria-invalid`、状态区 `role="status"`
- 汉堡菜单 `aria-expanded` / `aria-controls`，支持 Escape 关闭
- 触控目标 ≥44px；375px 宽度无横向滚动
- 深色模式与减弱动效媒体查询

## 说明

- 页面内容由前端请求 `/api/*` 后渲染（CSR）；详情页会动态更新 `title`、description 与 canonical
- 如对 SEO 有更高要求，可在构建期增加预渲染，或把内容改为 Flask 模板首屏输出
- Nginx 将任意 `/works/<slug>` 等详情路径反代给 Flask 校验，slug 无效时返回真实 404；纯 Flask 托管模式行为一致
- `docs/` 目录保留原始模板说明，不属于运行时产物
