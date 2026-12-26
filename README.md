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
- 独立联系页与表单，提交后写入 PostgreSQL；管理台支持搜索、状态筛选、分页、批量已读/归档与邮件回复，可选 SMTP 新留言通知
- 独立管理台（Passkey-only）：一次性绑定链接、多管理员、会话与审计日志
- 管理台内容管理：作品 / 消息 / 团队使用独立工作草稿，保存草稿不会下架线上版本；支持显式发布/下架、排序与版本冲突检测；页面按区块可视化编辑，支持列表增删排序与站点信息同步
- 媒体处理管线：校验并解码 PNG / JPEG / WebP，自动纠正方向、重编码为 WebP、移除 EXIF、按 SHA-256 去重，生成 480/1280px 响应式变体并入库 `media`
- 图库与页面主视觉：管理台可上传并管理有限数量的图片，支持按时间/大小/名称排序、显示名称修改与批量导入前预检；超过 2MB 可选择自动压缩或跳过，不合规文件直接拒绝；整体可视化工作台可切换主页、消息、作品、关于与成员页，通过缩略图点选背景，直接拖动大预览或使用方向键调整构图，放大图片后可获得更大的移动范围，并可拖动预览中的竖线调整左侧文字渐变范围；首屏默认图直接写入 HTML 并预加载，自定义选择优先从本地缓存恢复
- 品牌规范页：按钮、开关、徽标、chip、表单控件状态展示
- 作品详情支持项目图集（最多 12 张，复用图库、响应式图片与超限压缩）及多份 PDF 项目计划书下载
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
│   ├── media.py             # 图片重编码、响应式变体、去重、孤儿清理
│   ├── notifications.py     # 联系留言异步 SMTP 通知
│   ├── migrations/          # 编号 SQL 迁移（启动时自动应用）
│   ├── schema.sql           # 旧 SQLite schema（已废弃）
│   ├── requirements.txt
│   ├── Dockerfile
│   └── tests/               # API、认证、内容仓储与媒体回归测试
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
├── scripts/                 # dev/test 的 Windows 与 POSIX 一键脚本
├── instance/                # 运行时目录（上传/旧 SQLite，gitignore）
├── compose.yaml             # PostgreSQL + Flask + Vite + 测试服务
├── wsgi.py                  # gunicorn 入口
├── .env.example
└── .gitignore
```

## 快速开始

### Docker Compose 一键环境（推荐）

首次运行会构建前后端镜像、启动 PostgreSQL 18、自动迁移并加载种子内容：

```powershell
# Windows，可双击 scripts\dev.cmd，或执行：
.\scripts\dev.ps1
```

```bash
# Linux / macOS
sh scripts/dev.sh
```

打开 `http://localhost:5173`。后端监听 `127.0.0.1:5000`，PostgreSQL 仅监听 `127.0.0.1:5432` 并使用本地 trust 认证，上传媒体保存在 Docker 命名卷 `ites_instance`。该组合仅用于本地开发，生产环境必须使用密码/更强认证。按 `Ctrl+C` 停止；`docker compose down -v` 可彻底重置本地数据库和上传文件。

一键运行完整后端测试（自动创建隔离的 `ites_test` 数据库，并先构建 `frontend/dist`）：

```powershell
.\scripts\test.ps1
```

```bash
sh scripts/test.sh
```

### 环境要求

- Docker Desktop / Docker Engine + Compose（推荐），或手工安装 Python 3.10+ 与 Node.js 22+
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
- 站点根支持 `/www/wwwroot/<域名>` 等独立生产目录托管；部署模式按实际路径自动判定，路径为 `frontend/dist` 时用 `inplace`，其它独立目录用 `copy`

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
| `sudo ites backup` | 用 `pg_dump` 备份数据库，并把 `instance/uploads` 打包为 `tar.gz` 到 `/var/backups/ites`（各保留最近 20 份） |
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
| `ITES_DEPLOY_MODE` | `copy` 或 `inplace`；实际模式以 `ITES_WEB_ROOT` 是否指向 `frontend/dist` 为准，配置冲突时自动纠正并提示 |
| `ITES_ADMIN_HOST` / `ITES_ADMIN_PORT` | 管理台域名与回源端口；未设置时从 `.env` 的 `ADMIN_BASE_URL` / `WEBAUTHN_ORIGINS` 推导 |
| `ITES_WEBAUTHN_RP_ID` / `ITES_WEBAUTHN_ORIGINS` / `ITES_ADMIN_BASE_URL` | 管理台鉴权配置；显式设置时同步到 `.env` |
| `ITES_GALLERY_LIMIT` | 图库最多保存的图片数量，默认 `100`，同步为 `.env` 的 `GALLERY_LIMIT` |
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
| `GALLERY_LIMIT` | `100` | 图库最多保存的图片数量；由 `ITES_GALLERY_LIMIT` 或 `.env` 值同步 |
| `SMTP_HOST` | 空 | SMTP 服务器；为空时禁用留言邮件通知，留言仍正常入库 |
| `SMTP_PORT` / `SMTP_SECURITY` | `0` / `starttls` | 端口为 0 时按安全模式取 587/465/25；安全模式支持 `starttls`、`ssl`、`none` |
| `SMTP_USERNAME` / `SMTP_PASSWORD` / `SMTP_FROM` | 空 | SMTP 认证与发件人；未设置 `SMTP_FROM` 时使用用户名 |
| `CONTACT_NOTIFY_TO` | 空 | 新留言通知收件人，可用逗号分隔多个邮箱 |
| `SMTP_TIMEOUT` / `SMTP_MAX_PENDING` | `10` / `100` | 单次 SMTP 连接超时秒数 / 同时排队与发送中的通知上限，超限记录日志并丢弃通知任务 |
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
| GET | `/api/heroes` | 五个核心页面的背景配置；未选择图库图片时返回默认背景的焦点位置、渐变范围与缩放比例 |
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
| POST | `/api/contact` | 创建留言，写入 PostgreSQL；配置 SMTP 后异步发送新留言通知 |
| POST | `/api/admin/webauthn/register/options` | 用一次性绑定链接开始注册通行密钥 |
| POST | `/api/admin/webauthn/register/verify` | 完成注册并建立会话 |
| POST | `/api/admin/webauthn/login/options` | 开始登录；默认发现式凭据，请求体可省略，非空时必须是 JSON 对象；`handle` 不参与登录 |
| POST | `/api/admin/webauthn/login/verify` | 完成登录并建立会话 |
| GET | `/api/admin/session` | 当前管理员、CSRF token、会话信息 |
| GET | `/api/admin/sessions` | 当前管理员的会话列表 |
| GET | `/api/admin/admins` | 管理员列表（owner） |
| GET | `/api/admin/audit` | 审计日志（owner） |
| GET | `/api/admin/messages` | 留言分页与筛选：`status=inbox/unread/read/archived/all`、`q=`、`page`、`page_size` |
| GET/PATCH | `/api/admin/messages/<id>` | 留言详情 / 更新已读、未读、归档状态 |
| PATCH | `/api/admin/messages/bulk` | 批量更新最多 100 条留言的 `read` / `archived` 状态 |
| POST | `/api/admin/uploads` | 校验并重编码图片，返回 WebP 主地址、尺寸、哈希、响应式变体与 `srcset` |
| GET | `/api/admin/gallery` | 图库列表、使用情况、数量上限与页面背景选择状态（owner / editor） |
| PATCH | `/api/admin/gallery/<id>` | 修改图库图片的显示名称，最长 120 字符（owner / editor） |
| DELETE | `/api/admin/gallery/<id>` | 删除未被正文、封面或页面背景引用的图库图片（owner / editor） |
| PUT | `/api/admin/heroes/<page>` | 为 `home/news/works/about/team` 选择背景并保存 `position_x`、`position_y`、`mask_width`、`zoom`；`media_id: null` 使用默认背景并保存其构图（owner / editor） |
| GET/POST | `/api/admin/works` | 作品列表 / 新建 |
| GET/PUT/DELETE | `/api/admin/works/<id>` | 作品详情 / `action: draft / publish / archive` / 软删除 |
| DELETE | `/api/admin/works/<id>/draft` | 丢弃作品工作草稿，恢复为当前线上版本 |
| GET/POST | `/api/admin/news` | 消息列表 / 新建 |
| GET/PUT/DELETE | `/api/admin/news/<id>` | 消息详情 / `action: draft / publish / archive` / 软删除 |
| DELETE | `/api/admin/news/<id>/draft` | 丢弃消息工作草稿，恢复为当前线上版本 |
| GET/POST | `/api/admin/team` | 团队列表 / 新建 |
| GET/PUT/DELETE | `/api/admin/team/<id>` | 成员详情 / `action: draft / publish / archive` / 软删除 |
| DELETE | `/api/admin/team/<id>/draft` | 丢弃成员工作草稿，恢复为当前线上版本 |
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
- 图库：正文、封面与页面背景共用 `media`；默认上限 100 张，单张不超过 2MB。被正文、封面或页面背景引用的图片禁止删除，`cleanup-media` 也会将其视为有效引用
- 页面背景：管理台“图库与背景”顶部为整体可视化配置工作台，可切换五个核心页面，右侧缩略图直接选择图库图片或恢复默认，左侧大预览按公开页抬头的真实宽高比、居中容器与文字比例缩放，并支持浅色/深色预览切换；可直接拖动图片调整构图（跟手移动、方向键微调、Shift 加速、恢复默认），水平/垂直位置 0–100% 对应原图从一侧边缘到另一侧边缘的完整可展示范围，通过 105%–220% 缩放滑块进一步放大图片，并拖动粉色竖线调整左侧文字渐变范围（25%–95%，方向键微调）；水平/垂直位置、渐变范围与缩放比例均持久化到 `page_heroes`，默认背景同样可调；默认照片直接写入 HTML 首屏并使用 `<link rel="preload">`，自定义选择及构图通过本地缓存优先显示并与 `/api/heroes` 同步
- 内容编辑：作品/消息正文为富文本，服务端用 bleach 白名单清洗 HTML 与内联样式；编辑器提供字体、字号、行距、加粗、列表、对齐等格式工具。作品、消息和成员的工作草稿保存在独立 `draft_data`，保存或预览不会修改已发布列；只有显式“发布”才切换线上内容，“下架”只改变公开状态并保留工作草稿
- 页面编辑：页面按区块可视化编辑；保存草稿只写 `draft_data`，不改变公开页面，发布后才写回 `data`；草稿可通过 10 分钟 Token 在主站预览
- 网页预览：编辑器“保存并预览”会先保存工作草稿，再由管理 API 签发 10 分钟预览 Token，在主站对应详情页读取草稿；已发布内容的公开接口在预览期间继续返回旧线上版本，预览接口不缓存，Token 只读

## 联系表单

- 服务端校验（字段必须是字符串）、隐藏 honeypot、5 次/分钟/IP 限流
- 限流计数存放在 PostgreSQL，多个 gunicorn worker 共享同一份计数；蜜罐和校验失败请求同样计数
- 超限返回 `429`，`Retry-After` 给出真实剩余窗口秒数
- 配置 `SMTP_HOST`、`SMTP_FROM`、`CONTACT_NOTIFY_TO` 后，新留言提交成功会在有界后台线程池异步发送通知；失败或队列已满只写服务日志，不影响访客提交
- 管理台留言页支持关键字搜索、收件箱/未读/已读/已归档筛选、分页、批量已读/未读/归档/取消归档、未读数角标和 `mailto:` 邮件回复
- 已归档留言可按保留期清理：`prune-messages --days 365` 默认只预演，追加 `--delete` 才真正删除

CLI：

```bash
.venv/bin/flask --app backend init-db
.venv/bin/flask --app backend list-messages
.venv/bin/flask --app backend prune-messages --days 365
```

## 媒体处理与清理

- 上传接口只接受 PNG / JPEG / WebP 静态图片，限制单文件 2MB 与 2400 万像素；Pillow 完整解码后按 EXIF 方向摆正，再重新编码为 WebP，不保留 EXIF/GPS 等元数据
- 主图最长边不超过 1920px，并按需生成 `sm`（480px）和 `md`（1280px）变体；主文件与变体都以原始文件 SHA-256 命名，响应携带 `srcset`
- `media` 表记录原始 MIME/大小、输出尺寸、文件大小和变体信息；相同 SHA-256 的重复上传直接复用已有文件和数据库记录
- 作品封面、消息封面、成员头像的公开 API 会附带响应式 `srcset`，前端在卡片与详情页直接使用
- 上传文件保存在 `ITES_INSTANCE_PATH/uploads`，`ites backup` 会同时打包数据库与上传目录
- 图库上限由 `GALLERY_LIMIT` 控制（默认 100），上传按 SHA-256 去重，重复上传不会占用新名额
- 图库支持按上传时间、文件大小、文件名称升降序排列；批量上传会先校验真实文件头、可解码性与像素数，不合规文件不予上传。超过 2MB 的合规图片会弹出选择：自动缩到 1920px 内并压缩到 2MB 以下后上传，或跳过全部超限图片继续上传其余文件
- 清理未被任何线上/草稿内容引用且超过宽限期的媒体：`flask --app backend cleanup-media --grace-hours 24` 默认只预演，追加 `--delete` 实际删除数据库记录、主文件和变体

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

推荐直接使用 Docker Compose 一键测试（会构建前端、创建隔离测试库并运行全部后端测试）：

```powershell
.\scripts\test.ps1
```

```bash
sh scripts/test.sh
```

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
