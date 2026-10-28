# 孟菲斯设计（TPL_2027044）

| 项目 | 值 |
|------|-----|
| 分类 | 官网页 |
| 项目类型 | 静态 |
| 生成模型 | qwen3.7-plus |
| 优先级 | 1 |
| 启用 | 是 |

## 简介

孟菲斯设计（Memphis Design）风格网站模板。粗黑边框、硬偏移阴影（如4px 4px 0 #000）、0ms瞬时过渡、超粗大写标题、高饱和色块。适合：Creative agencies, music sites, youth brands, event promotion, artistic portfolios, entertainment。复杂度Medium，可访问性⚠ Check contrast。

## 表单字段

| 字段 | 标签 | 类型 | 必填 | 默认值 | 可选项 |
|------|------|------|------|--------|--------|
| `domain` | 网站域名 | input | 是 | （空） | — |
| `siteName` | 公司/网站名称 | input | 是 | （空） | — |
| `siteType` | 网站类型 | select | 否 | 企业官网 | 企业官网、SaaS产品、文档站、创意工作室 |
| `sections` | 网站模块 | checkbox | 是 | 首页Banner、关于我们、产品/服务展示、团队成员 | 首页Banner、关于我们、产品/服务展示、团队成员、联系我们 |
| `primaryColor` | 主色调 | select | 否 | #111111 | #111111、#FFF9EE、#FF71CE、#FFCE5C |

## 预览图

![预览图 1](previews/01.png)

![预览图 2](previews/02.png)

![预览图 3](previews/03.png)

![预览图 4](previews/04.png)

![预览图 5](previews/05.png)

原始地址：

- https://dg1.bt.cn/src/agent/templates/images/buildsite/TPL_2027044_1.png
- https://dg1.bt.cn/src/agent/templates/images/buildsite/TPL_2027044_2.png
- https://dg1.bt.cn/src/agent/templates/images/buildsite/TPL_2027044_3.png
- https://dg1.bt.cn/src/agent/templates/images/buildsite/TPL_2027044_4.png
- https://dg1.bt.cn/src/agent/templates/images/buildsite/TPL_2027044_5.png

## 提示词

见 [`prompt.md`](prompt.md)，原文如下：

```text
为域名{{domain}}生成企业官网，名称为{{siteName}}，类型为{{siteType}}。网站需包含用户选择的以下模块：{{sections}}。

<网页模板提示词>

## 【风格定位】

本模板采用「孟菲斯设计」（Memphis Design）设计风格，源自1980s Postmodern，复杂度Medium。核心视觉语言：粗黑边框、硬偏移阴影（如4px 4px 0 #000）、0ms瞬时过渡、超粗大写标题、高饱和色块。关键设计关键词：80s, geometric, playful, postmodern, shapes, patterns, squiggles, triangles, neon, abstract, bold。整体呈现野兽派/新野兽派的独特气质，在同类风格中具备鲜明的辨识度。

## 【实体页面落地要求】

- 必须为模板中提到的全部页面、导航菜单、栏目、列表项、详情内容创建可访问的实体页面/路由，不能只在首页做锚点或 Demo 占位。
- 导航栏、页脚快捷链接、CTA、卡片"了解更多/查看详情"等所有按钮都必须链接到对应实体页面；如涉及产品、服务、案例、文章等列表，必须同时提供列表页和至少一个对应详情页。
- 禁止使用"敬请期待""Coming Soon""Demo 页面""占位链接""#"等未落地内容；所有路由应具备完整页面结构、真实内容层次、导航返回路径和移动端适配。
- 在提示词中输出清晰的页面路由规划，列出首页、列表页、详情页、表单页和每个导航菜单对应页面的路径与页面目标。

## 【内容模块】

### 模块一：顶部导航栏
- 品牌标识（内联SVG图标 + {{siteName}}）+ 3-4 个导航链接 + 主CTA按钮，粘性置顶

### 模块二：首屏 Hero 区域
- 小标签 eyebrow（大写、宽松字距、次级色）+ 超大主标题（字重800-900）+ 副标题 + 主/次按钮
- 可配纯CSS装饰视觉（契合野兽派/新野兽派风格），左右分栏或居中布局

### 模块三：风格信息条
- 一排 chip 标签展示「类别/年代/复杂度/最适合」，chip 外观体现风格

### 模块四：特性卡片区
- 小节标题 + 3 张卡片：内联SVG图标 + h3标题 + 说明，卡片外观体现野兽派/新野兽派风格，hover 有反馈

### 模块五：按钮与控件展示区
- 主/次/幽灵按钮 + 开关 toggle + 徽标 badge，展示 hover/active/disabled 各交互态

### 模块六：表单示例区
- 2-3 个输入框 + textarea，可见 label 关联，focus-visible 焦点环，提交按钮

### 模块七：页脚
- 品牌 + 次级链接 + 版权行，背景色与正文区形成收束

---

## 【排版逻辑】

### 页面整体结构
- 页面最大宽度：1200px（内容区），居中；移动端单列自适应
- 模块间以清晰的视觉手段（边框/留白/背景色变化）分隔，保持视觉节奏

### 网格与间距
- 基础间距单位：8px 的倍数，所有模块内边距遵循统一模数
- 卡片内边距：16-24px
- 模块内元素间距：8-16px；段落最大宽度约 34em 保证可读性

### 字体层级表（Archivo Black 为主字体）
| 用途 | 字号 | 字重 | 行高 |
|------|------|------|------|
| 显示级/Hero标题 | clamp(2rem,5vw,4rem) | 800-900 | 1.1 |
| 章节标题 | 1.5-2rem | 700 | 1.2 |
| 卡片标题 | 18px | 700 | 1.3 |
| 正文 | 16px | 400 | 1.6 |
| 次级文字 | 14-15px | 400 | 1.5 |
| 标签/小字 | 13px | 500 | 1.4 |

### 圆角规范
- 核心圆角：8px（本风格的关键视觉指纹，需严格遵循，不可随意更改）

### 阴影/深度规范
- 依据野兽派/新野兽派风格特征处理：粗黑边框、硬偏移阴影（如4px 4px 0 #000）、0ms瞬时过渡、超粗大写标题、高饱和色块。阴影/深度的使用需服务于风格表达，避免与风格冲突的通用阴影。

---

## 【设计系统变量】

以下为该风格的核心 CSS 设计变量（集中于 `:root`），生成代码时应沿用其语义命名，确保风格一致性：

| 变量 | 参考值 |
|------|--------|
| `--memphis-pink` | `#FF71CE` |
| `--memphis-yellow` | `#FFCE5C` |
| `--memphis-teal` | `#86CCCA` |
| `--memphis-purple` | `#6A7BB4` |
| `--ink` | `#111111` |
| `--paper` | `#FFF9EE` |
| `--pattern-size` | `20px` |
| `--shape-rotation` | `15deg` |
| `--border` | `3px solid var(--ink)` |
| `--shadow-pink` | `8px 8px 0 var(--memphis-pink)` |

关键技术要点：clip-path: polygon() for shapes, background: repeating patterns, transform: rotate() for tilted elements, mix-blend-mode for overlays, border: dashed/dotted patterns, bold sans-serif
框架兼容性：Tailwind 9/10, CSS 10/10

---

## 【UI风格定义】

### 整体风格定位：孟菲斯设计 · 野兽派/新野兽派
**主题：浅色（✓ Full / 深色：✓ Full）**

粗黑边框、硬偏移阴影（如4px 4px 0 #000）、0ms瞬时过渡、超粗大写标题、高饱和色块。该风格最适合：Creative agencies, music sites, youth brands, event promotion, artistic portfolios, entertainment。不建议用于：Corporate finance, healthcare, legal, elderly users, conservative brands。可访问性表现：⚠ Check contrast。设计系统由契合风格的色彩、字体、圆角、阴影与动效共同构成，传达一致而鲜明的品牌气质。

### 色彩体系

| 色名 | 色值 | 用途 |
|------|------|------|
| 主文字色 | `#111111` | 正文与标题 |
| 页面背景 | `#FFF9EE` | 整体底色 |
| 辅助色3 | `#FF71CE` | 装饰与点缀 |
| 辅助色4 | `#FFCE5C` | 装饰与点缀 |
| 辅助色5 | `#86CCCA` | 装饰与点缀 |
| 辅助色6 | `#6A7BB4` | 装饰与点缀 |

主色调：#FF71CE (Hot Pink), #FFCE5C (Yellow), #86CCCA (Teal), #6A7BB4 (Blue Purple)
辅助色：Complementary geometric colors, pattern fills, contrasting accent shapes

### 字体体系

**Archivo Black**（主字体）——用于标题、正文与交互元素，通过字重与字号变化建立完整层级。
- 加载方式：Google Fonts，`family=Archivo+Black&display=swap`
- 字重：400（正文）、500（标签）、700（标题）、800-900（Hero显示级）
- 字号范围：13px ~ clamp(2rem,5vw,4rem)
- 行高：标题 1.1-1.25，正文 1.6

### 组件规范

**主填充按钮**：强调色背景、对比色文字、符合本风格圆角（8px）与阴影特征，hover 态颜色/阴影明确变化，active 态有按压反馈，最小高度44px。
**次级按钮**：描边或浅色背景，视觉权重低于主按钮，hover 态清晰。
**幽灵按钮**：无边框或下划线文字，低优先级操作，hover 变色。
**输入框**：清晰边框、契合风格的圆角、focus-visible 焦点环、可见 label 关联，内边距充足。
**卡片**：体现野兽派/新野兽派风格的外观（圆角/阴影/边框/背景），内边距一致，hover 有微妙反馈。
**开关 Toggle**：轨道 + 滑块，选中态颜色变化，过渡自然。
**徽标 Badge**：小面积强调标识，大写或紧凑字距，契合风格配色。
**chip 标签**：信息条中的轻量标签，边框或浅底，字号13px。

### 设计原则（Do's）
- 忠实还原孟菲斯设计风格的核心视觉指纹（圆角/阴影/色彩/字体），而非套通用模板换颜色
- 保持清晰的字体层级与一致的间距节奏（8px 模数）
- 确保正文对比度达标（⚠ Check contrast），关键文字可读性优先
- 图标一律内联 SVG（描边风格统一），禁止 emoji 当图标，图标按钮加 aria-label
- 语义化标签（header/nav/main/section/footer），标题层级 h1→h2→h3 不跳级
- 移动优先响应式，375px 无横向滚动，触控目标≥44px

### 设计禁忌（Don'ts）
- 不偏离本风格的核心视觉特征，尤其不可更改标志性的圆角（8px）与阴影语言
- 不使用与风格冲突的装饰元素或额外字体
- 不使用外链图片，视觉一律用 CSS/SVG/渐变/几何图形实现
- 避免过度动画，动效时长与缓动取自风格定义，尊重 prefers-reduced-motion
- 不堆砌高饱和色彩，保持配色克制与层次清晰

### 图片规范
优先使用纯 CSS 几何图形、渐变与内联 SVG 线性图标表达视觉。若需位图，应契合野兽派/新野兽派风格气质，置于符合风格圆角（8px）的容器内，装饰性 SVG 添加 aria-hidden="true"。

### 布局规范
采用限定宽度布局（max-width:1200px）居中，Hero 区突出主视觉，特性区网格化，表单区清晰分列。整体密度契合风格定位，留白作为结构性元素。移动端降为单列，保持可读性与触控友好。

---

## 【配色方案】

主色调按用户选择：{{primaryColor}}。

### 方案一：标准配色（推荐首选）
- 基于该风格的原始主色调：#FF71CE (Hot Pink), #FFCE5C (Yellow), #86CCCA (Teal), #6A7BB4 (Blue Purple)

### 方案二：辅助色变体
- 引入辅助色作为强调与点缀：Complementary geometric colors, pattern fills, contrasting accent shapes

### 方案三：明暗模式
- 浅色模式（✓ Full）与深色模式（✓ Full）切换，保持对比度达标

### 方案四：高对比强化
- 在标准配色基础上提升主文字与背景对比，强化可读性与 CTA 显著性

---

## 【响应式与无障碍】

### 响应式适配
- 移动优先，375px 宽度无横向滚动；桌面用 max-width 容器居中
- 移动端适配表现：✓ Good；网格降为单列，导航折叠为汉堡菜单，卡片垂直堆叠
- 触控目标≥44px，表单输入框在移动端高度≥48px

### 无障碍要求
- 可访问性标准：⚠ Check contrast；正文对比度≥4.5:1，大字号≥3:1
- 所有可交互元素有 :focus-visible 可见焦点环；表单 `<label for>` 关联
- 语义化标签与标题层级；装饰性 SVG 加 aria-hidden="true"，图标按钮加 aria-label
- 性能表现：⚡ Excellent；动画使用 transform/opacity，避免触发重排

---

## 【交互提示】

1. **动效基调**：transform: rotate(), clip-path: polygon(), mix-blend-mode, repeating patterns, bold shapes。所有过渡时长与缓动需契合风格定义，避免突兀。
2. **按钮悬停**：主按钮 hover 时颜色/阴影/位移的明确反馈，active 态有按压感，过渡自然。
3. **卡片悬停**：特性卡片 hover 有微妙背景/阴影/位移变化，增强可交互感知。
4. **焦点可见**：所有可交互元素 focus-visible 有清晰焦点环，支持键盘导航。
5. **平滑滚动**：页面内锚点跳转使用平滑滚动，导航点击后平滑定位至对应区块。
6. **尊重减弱动效**：`@media (prefers-reduced-motion: reduce)` 时关闭非必要动画与平滑滚动。

</网页模板提示词>
```
