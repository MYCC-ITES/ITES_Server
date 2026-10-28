# 信息技术探索者社官网（ITES）

> 域名：`www.mycc-ites.top` · 类型：校园专业社团 · 设计：孟菲斯（Memphis Design）

## 技术栈

- **前端**：Vite 8 + 原生 HTML / CSS / JS 多页应用（未引入 React / Vue）
- **后端**：Flask 3.1 JSON API
- **数据库**：SQLite（联系表单留言）
- **生产**：Nginx 托管 `frontend/dist`，`/api` 反向代理到 gunicorn
- **字体**：Archivo Black + Archivo（Google Fonts，系统字体兜底）
- **视觉**：CSS / 内联 SVG + 本地社团照片，无外链图片

## 功能

- 首页 Banner、风格信息条、特性卡片、精选作品、最新消息、团队预览与 CTA
- 关于我们、历史成绩、作品列表 / 详情、消息列表 / 详情、团队列表 / 详情
- 独立联系页与表单，提交后写入 SQLite
- 品牌规范页：按钮、开关、徽标、chip、表单控件状态展示
- 深色模式、移动端汉堡菜单、作品/消息筛选、404 页面
- 内容整理自 `docs/实验室资料`，当前为**资料整理版**，页脚标注「资料整理版 · 2026」

## 目录结构

```text
ites-server/
├── backend/
│   ├── __init__.py          # create_app、前端托管、页面路由、安全头
│   ├── api.py               # /api/* JSON 接口、表单校验、限流
│   ├── content.py           # 资料整理内容（站点/作品/消息/团队/成绩）
│   ├── db.py                # SQLite 连接、初始化、CLI
│   ├── schema.sql
│   ├── requirements.txt
│   └── tests/test_api.py
├── frontend/
│   ├── *.html               # 12 个多页入口
│   ├── public/              # favicon、robots、sitemap、主题脚本、media 照片
│   ├── src/
│   │   ├── partials/        # head / header / footer / page-art
│   │   ├── styles/          # tokens / base / components / pages
│   │   └── js/              # api、layout、theme、ui、pages/*
│   ├── vite.config.js
│   └── package.json
├── deploy/
│   ├── nginx.conf
│   └── ites-api.service
├── docs/                    # 原始模板说明，未改动
├── instance/                # SQLite 运行时目录（gitignore）
├── wsgi.py                  # gunicorn 入口
├── .env.example
└── .gitignore
```

## 快速开始

### 环境要求

- Python 3.14+（项目使用项目级 `.venv`）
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

### 4. systemd

```bash
sudo mkdir -p /var/lib/ites-server
sudo chown -R www-data:www-data /var/lib/ites-server

sudo cp deploy/ites-api.service /etc/systemd/system/ites-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now ites-api
```

`/etc/ites-server.env`：

```dotenv
SECRET_KEY=替换为随机长字符串
DATABASE_PATH=/var/lib/ites-server/messages.db
```

> 生产环境必须设置强随机 `SECRET_KEY`，并确保 SQLite 文件仅服务用户可读写。

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `SECRET_KEY` | `dev-secret-change-me` | 生产必须修改 |
| `DATABASE_PATH` | `instance/messages.db` | SQLite 路径；相对路径相对于仓库根目录 |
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
| GET | `/api/site` | 站点名、域名、导航、社团信息 |
| GET | `/api/home` | 首页聚合数据 |
| GET | `/api/about` | 关于页内容 |
| GET | `/api/achievements` | 历史成绩 |
| GET | `/api/works` | 作品列表，支持 `?tag=` |
| GET | `/api/works/<slug>` | 作品详情 |
| GET | `/api/news` | 消息列表，支持 `?category=` |
| GET | `/api/news/<slug>` | 消息详情 |
| GET | `/api/team` | 团队列表 |
| GET | `/api/team/<slug>` | 成员详情 |
| POST | `/api/contact` | 创建留言，写入 SQLite |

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

## SQLite

- 默认路径：`instance/messages.db`（Flask instance 目录）
- 表结构：`id, name, email, subject, message, created_at`
- 开启 WAL 与 `busy_timeout`，使用参数化查询
- 联系表单：服务端校验、隐藏 honeypot、5 次/分钟/IP 限流
- 限流为进程内实现；多 worker 部署下每个 worker 独立计数，如需严格限流可换 Redis / SQLite 共享计数
- 当前只入库，不发送邮件；如需邮件通知可接入 SMTP 或异步任务

CLI：

```bash
.venv/bin/flask --app backend init-db
.venv/bin/flask --app backend list-messages
```

## 内容来源与更新

当前第一版内容整理自 `docs/实验室资料`（只读，未修改原文件）：

- 社团简介：成立时间、定位标语、历年荣誉、QQ 招新群
- 2025 年度总结：30 支队伍、国家级 9 项、省级 50+ 项
- 技能培训总结：5 场培训、200+ 人次、STM32 / 焊接 / PCB / 图像识别
- 高通边缘智能大赛项目书：5 个项目的背景、技术路线与指标
- 成员名单：85 名在册成员、12 位核心成员
- 新闻与活动资料：2026 迎新会、科博会、嵌入式选题评估、年度总结

内容集中在 `backend/content.py`。当前包含 5 个作品、5 条消息、7 位成员（含指导教师）。新增作品 / 消息 / 成员 slug 后，同步更新 `frontend/public/sitemap.xml` 并重新构建。

社团照片已复制到 `frontend/public/media/`，并在复制时移除 EXIF/GPS 信息。

`SITE["mock"]` 字段保留为内容状态标记，当前为 `false`；页脚「资料整理版 · 2026」为静态说明。

> 站点邮箱 `hello@mycc-ites.top` 为域名邮箱占位；正式发布前请确认邮箱是否启用。QQ 招新群 `959471303` 来自社团简介。

## 测试

后端 API 单元测试（临时 SQLite，不污染开发数据库）：

```bash
.venv/bin/python -m unittest discover -s backend/tests -t . -v
```

前端构建校验：

```bash
cd frontend
npm run build
```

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
- Nginx 对任意 `/works/<slug>` 等详情路径返回对应壳页面，slug 无效时由前端展示错误态；Flask 托管模式会直接返回 404
- `docs/` 目录保留原始模板说明，不属于运行时产物
