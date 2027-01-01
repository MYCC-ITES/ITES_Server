<div align="center">
  <img src="docs/readme/banner.svg" alt="信息技术探索者社 ITES 官网横幅" width="100%" />
</div>

<p align="center">
  <a href="https://www.mycc-ites.top"><img src="https://img.shields.io/badge/官网-www.mycc--ites.top-ff71ce?style=flat-square" alt="官方网站" /></a>
  <a href="https://github.com/MYCC-ITES/ITES_Server/actions/workflows/ci.yml"><img src="https://github.com/MYCC-ITES/ITES_Server/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/MYCC-ITES/ITES_Server/actions/workflows/lint.yml"><img src="https://github.com/MYCC-ITES/ITES_Server/actions/workflows/lint.yml/badge.svg" alt="Lint" /></a>
  <img src="https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/Node.js-22-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22" />
  <img src="https://img.shields.io/badge/License-MIT-111111?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <strong>信息技术探索者社官网与内容管理平台</strong><br />
  一个面向校园专业社团的多页门户、作品档案与内容运营系统。
</p>

---

## 项目简介

**信息技术探索者社（ITES）官网**是绵阳城市学院人工智能学院信息技术探索者社的官方门户与内容管理平台。项目围绕「以赛促学、以项目为载体、老带新传承」的社团培养方式，集中展示社团介绍、历史成绩、优秀作品、最新消息、核心成员与招新联系方式。

它不是单一展示页，而是一套完整的轻量内容平台：

- **访客侧**：响应式门户、统一站内搜索、招新报名与进度查询、作品图集、PDF 项目计划书、消息与团队成员档案。
- **管理侧**：Passkey-only 管理台、OCGA 内容预处理助手、独立草稿、预览链接、发布/下架、图库与页面主视觉配置。
- **工程侧**：原生多页前端、Flask JSON API、PostgreSQL 迁移、媒体处理管线与生产运维 CLI。

### 在线入口

| 入口 | 地址 | 说明 |
|------|------|------|
| 官方网站 | <https://www.mycc-ites.top> | 公开门户与作品、消息、团队内容 |
| 健康检查 | <https://www.mycc-ites.top/api/health> | 返回 API 与数据库健康状态 |
| 管理台 | 独立管理域名 | Passkey-only，仅授权管理员可访问 |

> 管理台不提供公开密码登录，也不在公开导航中展示入口。

## 页面与社团活动

<p align="center">
  <img src="frontend/public/media/activity-2026-07.jpg" alt="社团成员在实验室调试智能车项目" width="49%" />
  <img src="frontend/public/media/welcome-2026-09.jpg" alt="信息技术探索者社 2026 迎新会" width="49%" />
</p>

<p align="center">
  <sub>左：实验室智能车项目调试　右：2026 迎新与社团分享</sub>
</p>

门户采用**孟菲斯设计（Memphis Design）**视觉语言，将粗黑描边、硬偏移阴影、点阵纸背景、几何图形与高饱和色块融入校园工程社团气质，而不是套用通用企业模板。

页面跳转使用跨文档 View Transitions，并在不支持的环境提供入场、卡片错峰、滚动显现与顶部导航进度反馈；所有动效均尊重系统的减弱动效设置。

### 设计系统

| 项目 | 规范 |
|------|------|
| 主文字 / 描边 | `#111111` |
| 页面底色 | `#FFF9EE` |
| 孟菲斯粉 | `#FF71CE` |
| 柠檬黄 | `#FFCE5C` |
| 湖水青 | `#86CCCA` |
| 蓝紫 | `#6A7BB4` |
| 标题字体 | Archivo Black，中文回退到系统黑体 |
| 正文字体 | Archivo + PingFang SC / Microsoft YaHei |
| 圆角 | `8px` |
| 描边 | `3px solid var(--line)` |
| 阴影 | 4 / 6 / 8px 无模糊硬偏移阴影 |
| 间距 | 8px 模数 |

设计 token 集中在 [`frontend/src/styles/tokens.css`](frontend/src/styles/tokens.css)，并提供独立品牌规范页 `/brand`。

## 核心能力

### 门户内容

| 模块 | 能力 |
|------|------|
| 首页 | Hero、核心数据、社团信息条、培养特色、精选作品、最新消息、团队成员与招新 CTA |
| 关于与成绩 | 社团理念、发展时间线、竞赛数据和历史奖项 |
| 优秀作品 | 标签筛选、列表、详情、相关作品、项目图集和多份计划书下载 |
| 最新消息 | 分类筛选、日期视觉块、详情正文、相关消息 |
| 团队成员 | 成员列表、头像/缩写色块、技能标签、参与项目与详情页 |
| 站内搜索 | 统一搜索作品、消息、成员与竞赛成绩，支持类型、标签、年份、分类筛选与分页 |
| 招新与培养 | 加入流程、培养方向、培训日程、常见问题、在线报名表与报名进度查询 |
| 联系我们 | 表单校验、蜜罐、PostgreSQL 共享限流、可选 SMTP 持久化 outbox 与自动重试通知 |
| 品牌规范 | 按钮、表单、开关、徽标、字体、色彩与阴影展示 |

### 作品图集与项目文档

- 每个作品最多维护 **12 张项目图集**，支持图注、替代文本、排序与灯箱查看。
- 图片自动生成响应式 `srcset`，桌面双列、移动端单列。
- 图集上传复用图库流程：超过 2MB 时可选择降分辨率压缩上传或取消上传超限图片。
- 每个作品最多维护 **12 份 PDF 项目计划书**，支持独立标题、说明、排序、预览和下载。
- 单份 PDF 最大 **10MB**，按 SHA-256 去重；下载接口强制以附件返回。

### 媒体中心

- 支持 PNG / JPEG / WebP 静态图片，单张不超过 2MB、2400 万像素。
- Pillow 校验并解码后自动纠正 EXIF 方向、移除元数据、重编码为 WebP。
- 输出主图与 480px / 1280px 响应式变体，按文件哈希去重。
- 全局图库默认上限 **100 张图片**；PDF 文档不计入图片图库名额。
- 支持批量上传、压缩、排序、重命名、引用锁定和孤儿媒体清理。
- 页面背景工作台可调整首页、消息、作品、关于、成员、站内搜索与招新培养页的适配方式、焦点位置、渐变范围与缩放，并可将当前构图设为该页默认构图；恢复默认和后续更换图片都会复用该默认，未设置时更换图片自动完整适配整张图片。

### 管理台与发布流程

- 仅支持 WebAuthn / Passkey，无密码、TOTP 或恢复码。
- 一次性绑定邀请、管理员角色、会话管理与审计日志。
- 作品、消息、团队成员与页面都采用独立工作草稿。
- 作品、消息、团队成员共用同一套富文本正文编辑器，支持格式、图片、表格、代码块与目录导航。
- 编辑作品、消息、团队成员或结构化页面时，可上传项目计划书、人员简介、公众号文章等资料，由内容预处理助手按当前编辑页字段生成可回填的草稿内容。
- 预处理在后台任务中执行，管理台实时显示上传、文件解析、OCGA 生成、字段整理和回填进度，避免长请求在代理层超时后只留下模糊的网络错误。
- 文件上传阶段显示已上传大小、实时速度和预计剩余时间；较大的 TXT / Markdown / HTML 会在浏览器中自动 gzip 压缩后再上传。
- PDF 与 DOCX 会优先在浏览器本地提取文字，只向服务器上传提取后的文本；扫描版或加密 PDF 会在上传前给出明确提示，避免白等大文件传输。
- OCGA 默认等待 120 秒，单次请求最多送入 32,000 字；超时后可使用“重新生成（无需重新上传）”，复用已解析文本重试。
- 预处理模型默认输出上限为 32,000 token，可通过 `OCGA_MAX_TOKENS` 调整，最高允许 131,072 token。
- 预处理结果只写入当前编辑表单并标记为未保存，必须由管理员人工核对、修改后显式保存草稿或发布；助手不会自动发布内容。
- 保存草稿或生成预览不会修改线上版本；只有显式发布才更新公开内容。
- 支持版本冲突检测、显式下架、工作草稿保留与 10 分钟只读预览 Token。
- 富文本正文由服务端白名单清洗，列表、表格、代码块、Mermaid 图表与图片可安全渲染。
- 联系留言邮件通知使用 PostgreSQL 持久化 outbox，支持多 worker 安全领取、指数退避重试、进程重启恢复，以及管理台状态查看与手动重试。
- 统一搜索索引保存在 `search_documents`，通过 `pg_trgm` GIN 索引匹配；作品、消息、成员、成绩发布、更新、下架或删除后自动同步，无需手工重建。
- 招新页面、报名设置、流程、方向、日程与 FAQ 可在管理台“页面 → 招新与培养”维护；管理员在“招新申请”中按状态筛选、查看详情并写入进度时间线，报名人凭报名编号与邮箱查询。
- 隐藏彩蛋页可在管理台“彩蛋页”中编辑首屏、照片墙和结尾文案，并支持从图库选图、直接上传、排序、填写标题与说明；草稿、预览、发布及图库引用保护与其他页面一致。

## 系统架构

```mermaid
flowchart TB
    Visitor["访客浏览器"] --> Edge["Cloudflare / Nginx"]
    Admin["管理员浏览器<br/>Passkey"] --> AdminNginx["管理台 Nginx<br/>127.0.0.1:8080"]

    Edge --> Static["多页前端<br/>frontend/dist"]
    Edge --> API["Flask JSON API<br/>Gunicorn 127.0.0.1:8000"]
    Static -->|"fetch /api/*"| API

    AdminNginx --> AdminAPI["/api/admin/*<br/>WebAuthn + CSRF + 审计"]
    AdminAPI --> API

    API --> PG[("PostgreSQL 18<br/>内容 / 草稿 / 鉴权 / 留言")]
    API --> Uploads[("实例上传目录<br/>图片与 PDF")]
    API -.->|"可选"| SMTP["SMTP 新留言通知"]
```

### 内容发布流程

```mermaid
flowchart LR
    Source["项目计划书 / 人员简介<br/>公众号文章"] --> Assistant["OCGA 内容预处理助手<br/>按编辑页字段生成并回填"]
    Assistant --> Edit["管理员人工核对与修改"]
    Edit --> Draft["保存工作草稿<br/>draft_data"]
    Draft --> Preview["签发 10 分钟预览 Token"]
    Draft --> Publish["显式发布"]
    Publish --> Live["更新公开字段<br/>版本号 +1"]
    Live --> Public["公开 API / 门户页面"]
    Preview -.->|"只读预览，不影响线上"| Public
```

### 媒体处理管线

```mermaid
flowchart LR
    Upload["上传文件"] --> Inspect["类型 / 大小 / 解码校验"]
    Inspect --> Image{"图片?"}
    Image -->|"PNG / JPEG / WebP"| WebP["纠正方向、移除 EXIF<br/>重编码 WebP"]
    WebP --> Variants["生成 480 / 1280 变体"]
    Variants --> Hash["SHA-256 去重写入 media"]
    Image -->|"PDF 项目计划书"| PDF["校验 PDF 头尾与 10MB 上限"]
    PDF --> DocHash["SHA-256 去重写入 media"]
```

## 技术栈

| 层级 | 技术 | 说明 |
|------|------|------|
| 前端 | Vite 8、原生 HTML / CSS / JavaScript | 多页入口，无 React / Vue 运行时 |
| 交互 | DOMPurify、Mermaid | 富文本清洗与代码块图表渲染 |
| 后端 | Python 3.10+、Flask 3.1、Gunicorn | JSON API 与前端托管 |
| 数据库 | PostgreSQL 18 | 内容、草稿、鉴权、限流、留言、审计 |
| 鉴权 | WebAuthn / Passkey | 无密码登录与管理会话 |
| 媒体 | Pillow | 校验、WebP 转码、响应式变体 |
| 富文本 | Bleach + DOMPurify | 服务端和客户端双重清洗 |
| 生产 | Nginx、Cloudflare Tunnel、宝塔或 systemd | 静态资源与反向代理 |
| 运维 | `ites` CLI、Docker Compose、GitHub Actions | 发布、备份、自检与 CI |

## 项目结构

```text
ITES_Server/
├── backend/
│   ├── __init__.py          # 应用工厂、页面路由、安全头、文件下载
│   ├── api.py               # 公开 JSON API 与联系表单
│   ├── admin_api.py         # 管理台 API、内容校验与上传接口
│   ├── auth.py              # Passkey、会话、CSRF、审计
│   ├── content_assistant.py # OCGA 内容预处理、文档解析与字段规范化
│   ├── content.py           # 首次启动的内容种子
│   ├── content_repo.py      # 内容读取、草稿、发布与聚合查询
│   ├── db.py                # PostgreSQL 连接池与迁移
│   ├── media.py             # 图片/PDF 处理、去重与孤儿清理
│   ├── migrations/          # 编号 SQL 迁移
│   ├── notifications.py     # SMTP 留言通知
│   ├── recruitment.py       # 招新报名、进度查询与管理员审核
│   └── tests/               # API、鉴权、内容仓储与媒体回归测试
├── frontend/
│   ├── *.html               # 门户、详情页、品牌规范与管理台入口
│   ├── public/              # 本地媒体、robots、主题初始化
│   └── src/
│       ├── partials/        # 公共 head / header / footer
│       ├── styles/          # tokens、base、components、pages、admin
│       └── js/              # 页面渲染、媒体、滚动条与管理端编辑器
├── deploy/                  # Nginx、systemd 与环境模板
├── docs/
│   ├── readme/              # README 项目横幅
│   └── 设计资料/             # 设计模板与视觉参考
├── scripts/                 # Windows / POSIX 开发与测试脚本
├── compose.yaml             # PostgreSQL + Flask + Vite + 测试服务
├── ites                     # 生产部署、备份与自检 CLI
└── wsgi.py                  # Gunicorn 入口
```

## 快速开始

### 环境要求

| 工具 | 推荐版本 |
|------|----------|
| Python | 3.10+ |
| Node.js | 22 LTS |
| PostgreSQL | 18 |
| Docker / Docker Compose | 可选，但推荐用于本地一键环境 |

### Docker Compose 一键启动

首次运行会构建前后端、启动 PostgreSQL 18、自动应用迁移并加载初始内容。

```bash
# Linux / macOS
sh scripts/dev.sh
```

```powershell
# Windows
.\scripts\dev.ps1
```

启动后访问：

- 前端：<http://localhost:5173>
- 后端 API：<http://127.0.0.1:5000/api/health>
- PostgreSQL：`127.0.0.1:5432`

停止服务：

```bash
docker compose down
```

彻底重置本地数据库与上传卷：

```bash
docker compose down -v
```

> Compose 配置仅用于本地开发，使用本地 trust 认证，不应直接用于生产环境。

### 手工开发

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt

cd frontend
npm install
cd ..
```

终端 A 启动 Flask：

```bash
.venv/bin/flask --app backend run --debug --port 5000
```

终端 B 启动 Vite：

```bash
cd frontend
npm run dev
```

Vite 会把 `/api`、`/uploads` 代理到 Flask，并将 `/about`、`/works/<slug>` 等 clean URL 重写到对应 HTML 入口。

### 构建与测试

```bash
# 构建前端
cd frontend
npm run build
cd ..

# 前端检查
cd frontend
npm run format:check
npm run lint
cd ..

# 后端测试（将占位符替换为本地测试库连接串）
TEST_DATABASE_URL='<postgresql-test-dsn>' \
  .venv/bin/python -m unittest discover -s backend/tests -t . -v
```

也可使用项目脚本运行隔离测试：

```bash
# Linux / macOS
sh scripts/test.sh
```

```powershell
# Windows
.\scripts\test.ps1
```

## 配置说明

项目根目录 `.env` 用于本地与 Flask 应用配置；生产环境通常由 `/etc/ites/ites.conf` 管理并由 `ites` 同步。

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `SECRET_KEY` | `dev-secret-change-me` | 生产必须替换为强随机值 |
| `DATABASE_URL` | 空 | PostgreSQL 连接串 |
| `AUTO_MIGRATE` | `1` | 启动时自动应用迁移 |
| `GALLERY_LIMIT` | `100` | 全局图片图库上限，不统计 PDF 文档 |
| `WEBAUTHN_RP_ID` | `mycc-ites.top` | WebAuthn RP ID |
| `WEBAUTHN_ORIGINS` | 空 | 允许的管理台 Origin，逗号分隔 |
| `ADMIN_BASE_URL` | 空 | 管理台公开地址 |
| `PUBLIC_BASE_URL` | 空 | 主站地址，用于草稿预览链接 |
| `SESSION_IDLE_MINUTES` | `30` | 会话空闲超时 |
| `SESSION_ABSOLUTE_HOURS` | `12` | 会话绝对超时 |
| `OCGA_API_BASE` | `https://ocga.wennie99s.top/v1` | OCGA 中转站 API Base |
| `OCGA_API_KEY` | 空 | OCGA 密钥，仅保存于服务端；未配置时禁用预处理请求 |
| `OCGA_MODEL` | `deepseek-v4.1-flash` | 预处理模型，也可配置为 `deepseek-v4.1-flash-fast` |
| `SMTP_HOST` / `SMTP_PORT` | 空 / `0` | 可选留言通知 SMTP |
| `CONTACT_NOTIFY_TO` | 空 | 新留言通知收件人 |
| `SMTP_MAX_ATTEMPTS` | `6` | 邮件通知最大尝试次数 |
| `SMTP_RETRY_BASE_SECONDS` | `30` | 首次重试等待秒数，之后指数退避 |
| `SMTP_RETRY_MAX_SECONDS` | `3600` | 单次重试等待上限 |
| `SMTP_POLL_SECONDS` | `15` | 后台 outbox 轮询间隔 |
| `SMTP_BATCH_SIZE` | `20` | 每轮最多处理的通知数量 |

完整模板见 [`.env.example`](.env.example) 与 [`deploy/env/`](deploy/env/)。

### 启用内容预处理助手

在服务端 `.env`（或部署密钥配置）中设置 `OCGA_API_KEY`，按需调整 `OCGA_API_BASE` 与 `OCGA_MODEL`，然后重启后端即可。

- 首次部署或升级现有环境时，先执行 `.venv/bin/pip install -r backend/requirements.txt`，安装新增的 PDF 文本解析依赖。
- 支持上传 PDF、DOCX、TXT、Markdown、HTML；默认最多 4 个文件、单文件 10MB、总计 20MB。
- 扫描版 PDF 不包含可提取文字，需先进行 OCR，或改传 DOCX / TXT / Markdown。
- 预处理会保留当前编辑中的封面、头像、图集和项目计划书引用，只生成或更新对应编辑页的文字字段。
- 文件内容会发送到所配置的 OCGA 中转站；生成说明会提示缺失信息与需人工核实项。
- 生产环境请重新执行 `sudo ites nginx` 以同步 24MB 上传与 100 秒回源超时；由宝塔托管的 Python 项目还需确保 Gunicorn 启动参数包含 `--timeout 120`。

### 启用留言邮件通知

在服务端配置 `SMTP_HOST`、`SMTP_PORT`、`SMTP_SECURITY`、`SMTP_USERNAME`、`SMTP_PASSWORD`、`SMTP_FROM` 与 `CONTACT_NOTIFY_TO`，然后执行 `sudo ites restart`。

- 留言与待发通知在同一数据库事务中写入；进程重启不会丢失待发送任务。
- 后台 worker 使用 `FOR UPDATE SKIP LOCKED` 领取任务，多 Gunicorn worker 不会重复发送。
- 失败默认最多尝试 6 次，按 30 秒起指数退避，单次等待上限 1 小时。
- 管理台留言列表和详情会显示未启用、待发送、重试中、已发送或发送失败状态，并支持手动重新发送。
- 未配置 SMTP 时留言仍会正常保存，通知状态记录为“未启用”。

## 页面与 API

### 公开页面

| 路径 | 页面 |
|------|------|
| `/` | 首页 |
| `/about` | 关于我们 |
| `/achievements` | 历史成绩 |
| `/works`、`/works/<slug>` | 作品列表与作品详情 |
| `/news`、`/news/<slug>` | 消息列表与消息详情 |
| `/team`、`/team/<slug>` | 团队成员列表与成员详情 |
| `/search` | 统一站内搜索 |
| `/join` | 招新与培养专区、报名与进度查询 |
| `/contact` | 联系我们 |
| `/brand` | 品牌规范 |
| 其他 | 自定义 404 页面 |

### API 分组

| 分组 | 主要接口 |
|------|----------|
| 健康与站点 | `GET /api/health`、`GET /api/site`、`GET /api/heroes` |
| 统一搜索 | `GET /api/search?q=&type=&tag=&year=&category=&page=` |
| 站点地图 | `GET /sitemap.xml`（按已发布内容动态生成） |
| 门户内容 | `/api/home`、`/api/about`、`/api/achievements` |
| 作品与消息 | `/api/works`、`/api/works/<slug>`、`/api/news`、`/api/news/<slug>` |
| 团队 | `GET /api/team`、`GET /api/team/<slug>` |
| 招新 | `GET /api/recruitment`、`POST /api/recruitment/applications`、`POST /api/recruitment/progress` |
| 联系表单 | `POST /api/contact` |
| 草稿预览 | `GET /api/preview/<token>` |
| 文件下载 | `GET /api/work-files/<filename>` |
| 管理台鉴权 | `/api/admin/webauthn/*`、`/api/admin/session` |
| 内容管理 | `/api/admin/works`、`/api/admin/news`、`/api/admin/team`、`/api/admin/pages` |
| 招新管理 | `GET/PATCH /api/admin/recruitment/applications`、`GET /api/admin/recruitment/applications/<id>` |
| 内容预处理 | `POST /api/admin/content-assistant/preprocess`、`GET /api/admin/content-assistant/jobs/<job_id>` |
| 媒体与文档 | `/api/admin/uploads`、`/api/admin/work-plan`、`/api/admin/gallery`、`/api/admin/heroes` |
| 留言管理 | `/api/admin/messages` 与批量状态更新 |

成功和失败响应统一使用 JSON 信封：

```json
{
  "ok": true,
  "data": {}
}
```

```json
{
  "ok": false,
  "error": {
    "code": "validation_error",
    "message": "请检查表单内容"
  }
}
```

## 数据库与迁移

- 迁移文件位于 [`backend/migrations/`](backend/migrations/)，文件名使用四位编号。
- 应用启动时在 PostgreSQL advisory lock 下按顺序执行未应用迁移，并校验历史文件 checksum。
- 本地与测试环境可设置 `AUTO_MIGRATE=1`；生产环境由健康检查和 `ites doctor` 校验迁移版本。
- 上传文件位于 `ITES_INSTANCE_PATH/uploads`，数据库中只保存哈希文件名、尺寸、大小、变体与引用。
- 相同 SHA-256 的图片或 PDF 自动复用已有记录，不重复占用存储或图库名额。
- `0022_search_index_metadata.sql` 为统一搜索补充副标题、跳转地址、标签、年份、分类与筛选索引；`0023_recruitment.sql` 增加招新页面键、报名主表和进度事件表。
- 搜索索引会随内容写入事务同步刷新；招新报名进度采用追加事件记录，便于管理员回看每次状态变更。

安装或查看自动维护定时器：

```bash
# 每日 03:15 备份数据库与上传目录
# 每周日 04:20 清理超过 24 小时的无引用媒体
# 每月 1 日 05:10 清理超过 365 天的已归档留言
sudo ites timers

# 只读查看定时器与下次执行时间
sudo ites timers --status
```

也可以手动执行维护命令，清理命令默认仅预演：

```bash
# 预演清理超过 24 小时且未被引用的媒体
.venv/bin/flask --app backend cleanup-media --grace-hours 24

# 实际删除
sudo ites cleanup-media --grace-hours 24 --delete

# 预演清理过期归档留言
.venv/bin/flask --app backend prune-messages --days 365

# 实际删除
sudo ites prune-messages --days 365 --delete
```

## 安全与质量

- **Passkey-only 管理台**：不提供密码、TOTP 或恢复码。
- **一次性邀请**：绑定链接 10 分钟有效且只能使用一次。
- **服务端会话**：不透明 token，Cookie 使用 `HttpOnly`、`Secure`、`SameSite=Strict`。
- **CSRF 与 Origin**：所有管理写请求校验 CSRF token 与允许的 Origin。
- **共享限流**：联系表单、搜索、招新提交与进度查询、预览 Token、WebAuthn 与上传限流存放在 PostgreSQL，多 worker 共享。
- **内容清洗**：后端 Bleach 白名单与前端 DOMPurify 双重处理。
- **预处理边界**：OCGA 密钥只保存在服务端环境变量；上传文档作为不可信资料发送，模型输出经 JSON 解析、字段白名单与内容清洗后才会回填，且不会自动保存或发布。
- **上传防护**：校验文件头、解码能力、像素数、大小与 PDF 结束标记；移除图片 EXIF/GPS。
- **引用保护**：被正文、封面、图集、计划书或页面背景引用的媒体不能直接删除。
- **安全响应头**：CSP、HSTS、`nosniff`、`X-Frame-Options`、Referrer Policy 与权限策略。
- **无障碍**：语义化结构、skip link、可见焦点环、44px 触控目标、深色模式与减弱动效支持。

## 生产部署

仓库提供两种部署路径：

1. **宝塔面板 + Cloudflare Tunnel**（当前生产环境）
2. **标准 Nginx + systemd**

推荐使用根目录的 [`ites`](ites) 运维 CLI 统一构建、部署、备份与检查。

### 使用 `ites`

```bash
# 安装命令
sudo ./ites install

# 首次初始化生产配置
sudo ites init production

# 写入或更新 Nginx
sudo ites nginx

# 构建前端、同步站点、重启后端并应用迁移
sudo ites restart

# 查看部署状态
sudo ites status

# 只读全面自检
sudo ites doctor

# 日常更新
sudo ites update

# 备份数据库与上传目录
sudo ites backup

# 安装每日备份、每周媒体清理、每月留言清理定时器
sudo ites timers

# 查看定时器状态
sudo ites timers --status
```

### 常用命令

| 命令 | 说明 |
|------|------|
| `sudo ites update` | Git 快进、构建前端、同步站点、重启后端 |
| `sudo ites restart` | 不拉代码，仅重建、同步并重启 |
| `sudo ites deploy` | 仅同步现有 `frontend/dist` |
| `sudo ites nginx --diff` | 只读比较 Nginx 模板差异 |
| `sudo ites logs -f` | 跟随后端日志 |
| `sudo ites backup` | 备份 PostgreSQL 与上传文件 |
| `sudo ites cleanup-media --grace-hours 24 --delete` | 清理超过 24 小时的无引用媒体 |
| `sudo ites prune-messages --days 365 --delete` | 清理超过 365 天的归档留言 |
| `sudo ites timers` | 安装并启用备份、媒体清理、留言清理定时器 |
| `sudo ites admin invite --handle <账号> --role owner` | 生成管理员绑定链接 |

### 生产检查清单

- 使用独立域名和 HTTPS，管理台仅通过回环地址或 Cloudflare Tunnel 暴露。
- 设置强随机 `SECRET_KEY`、独立数据库密码与最小权限账号。
- 配置 `WEBAUTHN_ORIGINS`、`ADMIN_BASE_URL` 与 `PUBLIC_BASE_URL`。
- 设置 `GALLERY_LIMIT=100`，确认上传目录可写并纳入备份。
- 运行 `sudo ites timers`，确认备份、媒体清理和归档留言清理定时器均已启用。
- 开启 HSTS、WAF、缓存策略与 404 `no-store`。
- 部署后执行 `sudo ites doctor`，确认迁移、管理台 vhost、端口与健康检查。

## 持续集成

GitHub Actions 包含两条工作流：

| 工作流 | 内容 |
|--------|------|
| [CI](.github/workflows/ci.yml) | 构建前端；在 PostgreSQL 18 服务上运行后端单元测试 |
| [Lint](.github/workflows/lint.yml) | Ruff、ESLint、Prettier 与 ShellCheck |

建议把以下检查设为 `main` 分支保护的必需项：

- `Frontend build`
- `Backend tests`
- `Python (Ruff)`
- `Frontend (ESLint + Prettier)`
- `Shell (ShellCheck)`

## 内容说明

当前内容整理自社团公开资料与年度总结，仓库不包含原始 `docs/实验室资料`。`backend/content.py` 仅作为首次启动的种子数据，之后的内容维护全部通过管理台写入 PostgreSQL。

`/sitemap.xml` 由后端根据已发布的作品、消息、成员及基础页面实时生成，包含 `/search` 与 `/join`，新增、下架或删除内容后无需手工维护。统一搜索索引会在应用启动和内容变更时自动重建对应类型，无需额外定时任务。站点邮箱目前为域名邮箱配置项，正式对外使用前请确认其是否启用。

## 贡献指南

欢迎提交问题、设计建议与代码改进。

1. Fork 仓库并从 `main` 创建功能分支。
2. 保持改动聚焦，避免在同一 PR 中混入无关重构。
3. 新功能或缺陷修复请补充对应测试。
4. 提交前运行：

   ```bash
   cd frontend
   npm run format:check
   npm run lint
   npm run build
   cd ..

   TEST_DATABASE_URL='<postgresql-test-dsn>' \
     .venv/bin/python -m unittest discover -s backend/tests -t . -v
   ```

5. 在 PR 中说明变更范围、数据库迁移、验证方式与可能的上线影响。

## 许可证

本项目采用 [MIT License](LICENSE)。

## 联系与社区

- 官方网站：<https://www.mycc-ites.top>
- GitHub Issues：<https://github.com/MYCC-ITES/ITES_Server/issues>
- QQ 招新群：`959471303`
- 所属单位：绵阳城市学院人工智能学院信息技术探索者社

---

<p align="center">
  <strong>创新无限 · 育才报国</strong><br />
  <sub>Built and maintained by ITES.</sub>
</p>
