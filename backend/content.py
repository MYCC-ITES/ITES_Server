"""Content for the ITES club portal.

The material in this module was adapted from the club's public materials
(``docs/实验室资料`` was not shipped with the repository; see
``docs/设计资料`` for design assets) on 2026-10-28. Contact details, member
profiles and project descriptions should be verified by the club before a
public launch.
"""

from __future__ import annotations

from typing import Any

SITE: dict[str, Any] = {
    "name": "信息技术探索者社",
    "full_name": "绵阳城市学院人工智能学院信息技术探索者社",
    "short_name": "ITES",
    "school": "绵阳城市学院",
    "college": "人工智能学院",
    "slogan": "创新无限 · 育才报国",
    "domain": "www.mycc-ites.top",
    "base_url": "https://www.mycc-ites.top",
    "tagline": "以赛促学，以项目为载体",
    "description": (
        "绵阳城市学院人工智能学院信息技术探索者社成立于 2023 年 9 月，"
        "围绕嵌入式、智能汽车、人工智能与物联网开展培训、竞赛与项目实践。"
    ),
    "email": "hello@mycc-ites.top",
    "qq_group": "959471303",
    "location": "创新创业中心（博训楼） · 305 / 308（主） / 309 实验室",
    "office_hours": "培训与晚自习安排以社团群通知为准",
    "founded": "2023-09",
    "founded_label": "2023 年 9 月",
    "member_count": 85,
    "core_member_count": 12,
    "majors": "8+",
    "mock": False,
}

NAV = [
    {"label": "关于我们", "href": "/about"},
    {"label": "优秀作品", "href": "/works"},
    {"label": "最新消息", "href": "/news"},
    {"label": "团队成员", "href": "/team"},
]

FOOTER_LINKS = [
    {"label": "关于我们", "href": "/about"},
    {"label": "历史成绩", "href": "/achievements"},
    {"label": "优秀作品", "href": "/works"},
    {"label": "最新消息", "href": "/news"},
    {"label": "团队成员", "href": "/team"},
    {"label": "联系我们", "href": "/contact"},
    {"label": "品牌规范", "href": "/brand"},
]

HERO: dict[str, Any] = {
    "eyebrow": "EST. 2023 · 人工智能学院 · 信息技术探索者社",
    "title_lines": ["创新无限", "育才报国"],
    "subtitle": (
        "信息技术探索者社成立于 2023 年 9 月，以「创新无限·育才报国」为定位，"
        "带学生从基础培训走向嵌入式、智能汽车、人工智能与物联网的真实项目。"
    ),
    "primary_cta": {"label": "查看项目成果", "href": "/works"},
    "secondary_cta": {"label": "了解社团", "href": "/about"},
    "stats": [
        {"value": "30+", "label": "2025 参赛队伍"},
        {"value": "9", "label": "国家级奖项"},
        {"value": "50+", "label": "省级奖项"},
        {"value": "200+", "label": "培训人次"},
    ],
}

INFO_CHIPS = [
    {"label": "类别", "value": "人工智能学院专业社团"},
    {"label": "成立", "value": "2023.09"},
    {"label": "方向", "value": "嵌入式 · 智能车 · AI"},
    {"label": "规模", "value": "85 名成员 · 历届核心 12 位"},
    {"label": "覆盖", "value": "8+ 专业"},
]

FEATURES = [
    {
        "icon": "code",
        "accent": "pink",
        "title": "以赛促学",
        "description": (
            "2025 年组织 30 支队伍参与嵌入式、智能车、蓝桥杯、高通与智能装备等赛事，"
            "获国家级奖项 9 项、省级奖项 50+ 项。"
        ),
    },
    {
        "icon": "trophy",
        "accent": "teal",
        "title": "项目制培养",
        "description": (
            "从培训、组队到项目书与答辩，完整跑通智能购物车、激光雕刻机、水库养殖系统等真实项目。"
        ),
    },
    {
        "icon": "share",
        "accent": "yellow",
        "title": "老带新传承",
        "description": (
            "一学期 5 场技能培训、200+ 人次参与；培训手册、微课与竞赛复盘持续沉淀，"
            "让新成员快速上手。"
        ),
    },
]

ABOUT: dict[str, Any] = {
    "eyebrow": "ABOUT ITES",
    "title": "从培训，到赛场，再到真实项目",
    "lead": (
        "人工智能学院信息技术探索者社成立于 2023 年 9 月，以「创新无限·育才报国」"
        "为定位，围绕嵌入式系统、智能汽车、人工智能与物联网开展培训、竞赛和项目实践。"
    ),
    "paragraphs": [
        (
            "社团以「以赛促学、以学促产、以项目为载体」为培养路径，形成基础培训、"
            "专项集训、竞赛备赛与项目孵化四个阶段。2025 年组织 30 支队伍参与五大核心赛事，"
            "获国家级奖项 9 项、省级奖项 50+ 项。"
        ),
        (
            "2025-2026 学年第一学期，社团开展 5 场系列技能培训，覆盖 STM32、硬件焊接、"
            "嘉立创 EDA、图像识别与竞赛指导，累计参与 200+ 人次；同时通过企业参观、"
            "科博会、微课与开源分享，把校园学习与产业现场连接起来。"
        ),
    ],
    "stats": [
        {"value": "85", "label": "在册成员"},
        {"value": "12", "label": "历届核心成员"},
        {"value": "30+", "label": "2025 参赛队伍"},
        {"value": "200+", "label": "培训人次"},
    ],
    "values": [
        {
            "number": "01",
            "title": "以赛促学",
            "description": "把竞赛当作高强度项目训练，用真实赛题检验技能。",
        },
        {
            "number": "02",
            "title": "以项目为载体",
            "description": "从需求、方案到原型与答辩，完整跑通一个可展示的作品。",
        },
        {
            "number": "03",
            "title": "老带新传承",
            "description": "高年级成员主讲培训、带队备赛，经验以文档和微课沉淀。",
        },
    ],
    "timeline": [
        {
            "year": "2023.09",
            "title": "社团成立",
            "description": "由人工智能学院发起，定位「创新无限·育才报国」。",
        },
        {
            "year": "2023",
            "title": "首次参赛",
            "description": (
                "全国大学生嵌入式芯片与系统设计竞赛省级 1 项、国家级 1 项；"
                "智能汽车竞赛省级 4 项、国家级 1 项。"
            ),
        },
        {
            "year": "2024",
            "title": "竞赛突破",
            "description": (
                "嵌入式竞赛省级 6 项、国家级 1 项、最佳工程奖 1 项；"
                "蓝桥杯省级 15 项；全球人工智能算法精英大赛省级 6 项、国家级 1 项。"
            ),
        },
        {
            "year": "2025",
            "title": "规模增长",
            "description": (
                "组织 30 支队伍参与五大核心赛事，国家级奖项 9 项、省级奖项 50+ 项；"
                "5 支高通队伍入围国赛。"
            ),
        },
        {
            "year": "2026",
            "title": "年度计划",
            "description": (
                "目标 150 名意向同学、40 人留存；嵌入式 10 支队伍、智能车 8 支队伍；"
                "蓝桥杯报名冲刺 200 人次。"
            ),
        },
    ],
    "cta": {
        "title": "想加入我们？",
        "description": "加入 QQ 招新群 959471303，关注培训与竞赛通知。",
        "label": "加入招新群",
        "href": "/contact",
    },
}

ACHIEVEMENTS: dict[str, Any] = {
    "eyebrow": "TRACK RECORD",
    "title": "把每一次比赛，变成下一次的起点",
    "lead": (
        "数据来自社团年度总结与竞赛资料：2025 年组织 30 支队伍参与五大核心赛事，"
        "获国家级奖项 9 项、省级奖项 50+ 项。"
    ),
    "stats": [
        {"value": "9", "label": "2025 国家级奖项"},
        {"value": "50+", "label": "2025 省级奖项"},
        {"value": "30", "label": "2025 参赛队伍"},
        {"value": "200+", "label": "培训人次"},
    ],
    "items": [
        {
            "year": "2025",
            "accent": "pink",
            "title": "全国大学生嵌入式芯片与系统设计竞赛",
            "award": "国家级 2 项 · 省级一等奖 2 项",
            "detail": "全校 21 支队伍参赛、13 支获奖；社团 7 支队伍全部获奖。",
        },
        {
            "year": "2025",
            "accent": "teal",
            "title": "全国大学生智能汽车竞赛",
            "award": "5 支队伍全部完赛获奖",
            "detail": "全校 7 支队伍覆盖摄像头、电磁组别；社团 5 支队伍全部完成比赛并获奖。",
        },
        {
            "year": "2025",
            "accent": "yellow",
            "title": "高通边缘智能创新应用大赛",
            "award": "5 支队伍入围国赛",
            "detail": "2024 年 4 支队伍获 2 金 1 银 1 特别奖；2025 年 5 支队伍入围全国总决赛。",
        },
        {
            "year": "2025",
            "accent": "purple",
            "title": "蓝桥杯全国软件和信息技术专业人才大赛",
            "award": "报名 150+ 人次",
            "detail": "省级一等奖数量同比增长 150%，总体获奖率超过 53%。",
        },
        {
            "year": "2025",
            "accent": "pink",
            "title": "中国大学生智能装备创新设计大赛",
            "award": "全国二等奖",
            "detail": "首次参赛 5 支队伍，1 支入围全国总决赛并获全国二等奖。",
        },
        {
            "year": "2024",
            "accent": "teal",
            "title": "全国大学生嵌入式芯片与系统设计竞赛",
            "award": "省级 6 项 · 国家级 1 项 · 最佳工程奖",
            "detail": "省级奖项 6 项，国家级奖项 1 项，并获「最佳工程奖」。",
        },
        {
            "year": "2024",
            "accent": "yellow",
            "title": "蓝桥杯 · 全球人工智能算法精英大赛",
            "award": "省级 15 项 · 国家级 1 项",
            "detail": "蓝桥杯省级 15 项；全球校园人工智能算法精英大赛省级 6 项、国家级 1 项。",
        },
        {
            "year": "2023",
            "accent": "purple",
            "title": "全国大学生智能汽车竞赛",
            "award": "省级 4 项 · 国家级 1 项",
            "detail": "第十八届全国大学生智能汽车竞赛省级 4 项、国家级 1 项。",
        },
    ],
}

WORKS: list[dict[str, Any]] = [
    {
        "slug": "ai-laser-engraver",
        "title": "基于人工智能的激光雕刻机",
        "summary": "把文本/PDF 变成雕刻路径，用视觉定位实现免定位雕刻。",
        "tags": ["边缘AI", "机器视觉", "CoreXY", "GRBL"],
        "year": "2025",
        "featured": True,
        "cover": "grid",
        "accent": "pink",
        "meta": [
            {"label": "年份", "value": "2025"},
            {"label": "赛事", "value": "高通边缘智能创新应用大赛"},
            {"label": "奖项", "value": "创新奖"},
            {"label": "团队", "value": "工位划水队 · 5 人"},
            {"label": "技术", "value": "边缘AI · 视觉定位 · GRBL"},
        ],
        "body": [
            {
                "heading": "背景",
                "paragraphs": [
                    (
                        "传统激光雕刻机需要手动编程、物料严格定位，操作门槛高。"
                        "团队希望让个人工作室、小型实验室也能快速把创意变成实物。"
                    ),
                ],
            },
            {
                "heading": "做法",
                "paragraphs": [
                    (
                        "团队在本地部署轻量化文生图模型，输入文本即可生成雕刻专用 SVG；"
                        "用全景视觉构建自主坐标系，支持物料任意摆放；"
                        "通过 PyMuPDF 解析 PDF 颜色元素，并基于 GRBL 做实时误差补偿。"
                    ),
                ],
                "bullets": [
                    "AI 生成 + 视觉定位 + 路径规划，减少传统雕刻机的定位步骤。",
                    "支持木材、亚克力、皮革、金属、竹木、陶瓷等材料。",
                    "CoreXY 结构 + ESP32 主控，整机成本约为同类产品的 60%。",
                ],
            },
            {
                "heading": "结果",
                "paragraphs": [
                    (
                        "预研阶段完成视觉定位、AI-SVG 转换、PDF 解析与误差补偿验证，"
                        "雕刻精度与视觉定位精度均达到 ±0.05mm，AI 生成速度 2–10 秒/张。"
                    ),
                ],
            },
        ],
        "results": ["±0.05mm 定位/雕刻精度", "2–10 秒生成雕刻图", "免定位、PDF 自动解析"],
    },
    {
        "slug": "smart-aquaculture",
        "title": "智能水库养殖系统",
        "summary": "多传感器融合 + 边缘控制，让水库养殖的喂食、换水、温控自动运转。",
        "tags": ["物联网", "STM32", "FreeRTOS", "多传感器"],
        "year": "2025",
        "featured": True,
        "cover": "rings",
        "accent": "teal",
        "meta": [
            {"label": "年份", "value": "2025"},
            {"label": "赛事", "value": "高通边缘智能创新应用大赛"},
            {"label": "团队", "value": "管他干啥队 · 3 人"},
            {"label": "技术", "value": "STM32F103ZET6 · FreeRTOS · MQTT"},
        ],
        "body": [
            {
                "heading": "背景",
                "paragraphs": [
                    (
                        "水库与家庭水族箱的水质、水温和水位变化依赖人工巡检，"
                        "喂食、换水与温控难以保持稳定。团队希望用多传感器与边缘控制降低管理成本。"
                    ),
                ],
            },
            {
                "heading": "做法",
                "paragraphs": [
                    (
                        "系统以 STM32F103ZET6 为主控，传感器阵列实时采集 pH、溶氧、氨氮、"
                        "水温与水位数据，FreeRTOS 负责任务调度，Wi-Fi/MQTT 把数据同步到手机 APP 与网页端。"
                    ),
                ],
                "bullets": [
                    "多传感器融合 + 自校准，减少长期运行误差。",
                    "喂食器、换水泵、加热棒联动控制，支持远程参数设置。",
                    "水下摄像头结合边缘视觉，观察鱼群状态并识别异常动作。",
                ],
            },
            {
                "heading": "结果",
                "paragraphs": [
                    (
                        "系统完成硬件、软件与系统集成测试，可实时监测水质并自动控制喂食、"
                        "换水与温控，支持手机 APP 远程监控和管理。"
                    ),
                ],
            },
        ],
        "results": ["pH 6.0–8.5", "水温 ±0.5℃", "喂食误差 <1 分钟", "水位 ±1mm"],
    },
    {
        "slug": "smart-outfit",
        "title": "智能穿搭推荐系统",
        "summary": "用 CatVTON 与 AI 智能体，把穿搭推荐、虚拟试衣和衣物检索串成一条流程。",
        "tags": ["AIGC", "虚拟试衣", "边缘部署", "AI智能体"],
        "year": "2025",
        "featured": True,
        "cover": "squiggle",
        "accent": "yellow",
        "meta": [
            {"label": "年份", "value": "2025"},
            {"label": "赛事", "value": "高通边缘智能创新应用大赛"},
            {"label": "团队", "value": "闪电芦苇 · 2 人"},
            {"label": "技术", "value": "CatVTON · Stable Diffusion · Gradio"},
        ],
        "body": [
            {
                "heading": "背景",
                "paragraphs": [
                    (
                        "线上购物缺少虚拟试衣，线下试穿又耗时费力；"
                        "穿搭建议、衣物检索和试穿体验彼此割裂。团队希望把这几步整合成一条完整体验。"
                    ),
                ],
            },
            {
                "heading": "做法",
                "paragraphs": [
                    (
                        "系统基于 CatVTON 轻量级虚拟试衣扩散模型，结合 AI 智能体与智能寻物模块，"
                        "支持上衣、裙子、套装等多种品类的虚拟换装，并根据天气、气温与用户信息给出穿搭建议。"
                    ),
                ],
                "bullets": [
                    "CatVTON 0.9B 本地化部署，1024×768 分辨率下显存占用低于 8G。",
                    "L1-norm 剪枝与动态批处理，降低端侧推理负载。",
                    "「查询 → 建议 → 试穿 → 寻物」一体化流程。",
                ],
            },
            {
                "heading": "结果",
                "paragraphs": [
                    (
                        "完成虚拟试衣、AI 穿搭推荐、衣物查询与 UI 联调，"
                        "验证了在边缘设备上本地部署轻量扩散模型的可行性。"
                    ),
                ],
            },
        ],
        "results": ["CatVTON 0.9B 本地部署", "1024×768 下 <8G 显存", "穿搭 + 试衣 + 寻物一体化"],
    },
    {
        "slug": "smart-shopping-cart",
        "title": "基于端侧大模型的智能购物小车",
        "summary": "端侧大模型 + 多传感器融合，完成找货、导航、称重与自动结算。",
        "tags": ["端侧大模型", "YOLO", "智能零售", "A*导航"],
        "year": "2025",
        "featured": False,
        "cover": "grid",
        "accent": "purple",
        "meta": [
            {"label": "年份", "value": "2025"},
            {"label": "赛事", "value": "高通边缘智能创新应用大赛"},
            {"label": "奖项", "value": "商业潜力奖"},
            {"label": "团队", "value": "王牌菜鸟 · 3 人"},
            {"label": "技术", "value": "RWKV · YOLO · 激光雷达 · A*"},
        ],
        "body": [
            {
                "heading": "背景",
                "paragraphs": [
                    (
                        "大型商超里找货难、排队结账耗时，现有智能购物设备又依赖云端，"
                        "存在响应延迟与数据隐私问题。团队希望把智能交互、导航与结算放到端侧完成。"
                    ),
                ],
            },
            {
                "heading": "做法",
                "paragraphs": [
                    (
                        "小车以端侧 RWKV 大模型负责自然语言交互，激光雷达、IMU 与深度相机"
                        "构建环境感知，基于 A* 算法做动态路径规划；扫码 + 称重 + YOLO 完成商品识别与结算。"
                    ),
                ],
                "bullets": [
                    "端侧大模型本地部署，降低云端依赖。",
                    "多传感器融合 + 动态避障，适应商超复杂环境。",
                    "大字号、高对比度界面，兼顾老年用户。",
                ],
            },
            {
                "heading": "结果",
                "paragraphs": [
                    (
                        "完成机械、电路与软件模块联调，商品识别准确率达到 95%，"
                        "避障响应 ≤0.5s，定位精度 ≤0.1m，续航 24h。"
                    ),
                ],
            },
        ],
        "results": ["商品识别 95%", "避障响应 ≤0.5s", "定位精度 ≤0.1m", "续航 24h"],
    },
    {
        "slug": "pcb-stencil-engraver",
        "title": "PCB 钢网雕刻机",
        "summary": "上传 DXF 即可自动生成路径，完成 0.2mm 孔径的 PCB 钢网雕刻。",
        "tags": ["精密制造", "GRBL", "DXF解析", "边缘计算"],
        "year": "2025",
        "featured": False,
        "cover": "rings",
        "accent": "teal",
        "meta": [
            {"label": "年份", "value": "2025"},
            {"label": "赛事", "value": "高通边缘智能创新应用大赛"},
            {"label": "团队", "value": "芯星之火 · 3 人"},
            {"label": "技术", "value": "MeiG Pi-QCS8550 · AidLux · GRBL"},
        ],
        "body": [
            {
                "heading": "背景",
                "paragraphs": [
                    (
                        "PCB 钢网打样通常需要专业设备和复杂编程，"
                        "小型创客工作室、教育实验室与小批量研发团队难以快速完成。"
                    ),
                ],
            },
            {
                "heading": "做法",
                "paragraphs": [
                    (
                        "系统以 MeiG Pi-QCS8550 + AidLux 为核心，自动解析 PCB 阻焊层 DXF 文件，"
                        "优化走刀路径并生成 G 代码，通过 GRBL 二次开发控制三轴运动。"
                    ),
                ],
                "bullets": [
                    "上传 DXF 即可自动完成解析、路径规划与雕刻，无需二次编程。",
                    "自适应材料硬度与刀具负载，动态匹配主轴转速与进给速度。",
                    "铝型材 + 光轴 + 滚珠丝杆方案，降低整机硬件成本。",
                ],
            },
            {
                "heading": "结果",
                "paragraphs": [
                    (
                        "完成机械、电路与软件联调，雕刻精度与误差控制均达到 ±0.05mm，"
                        "支持最小 0.2mm 孔径与 0402 封装，钢网尺寸覆盖 10mm×10mm 至 200mm×200mm。"
                    ),
                ],
            },
        ],
        "results": ["精度 ±0.05mm", "最小 0.2mm 孔径", "支持 0402 封装", "钢网 10–200mm"],
    },
]

NEWS: list[dict[str, Any]] = [
    {
        "slug": "2026-welcome",
        "title": "2026 迎新会：新一届成员见面",
        "date": "2026-09-11",
        "category": "招新",
        "summary": "新成员了解社团沿革、竞赛方向与培训安排，现场完成答疑与初步交流。",
        "featured": True,
        "accent": "pink",
        "image": "/media/welcome-2026-09.jpg",
        "image_alt": "2026 迎新会现场，社团成员在教室交流",
        "image_caption": "2026 年 9 月迎新会现场",
        "body": [
            {
                "heading": "活动内容",
                "paragraphs": [
                    (
                        "迎新会向新同学介绍社团沿革、组织架构与招新培训宗旨，"
                        "并梳理嵌入式芯片与系统设计、智能汽车、蓝桥杯等主要赛事的方向与赛项。"
                    ),
                ],
                "bullets": [
                    "介绍社团主要参与的竞赛与训练流程。",
                    "说明培训内容、时间地点、考核标准与异议反馈方式。",
                    "指导教师与往届成员现场答疑。",
                ],
            },
            {
                "heading": "接下来",
                "paragraphs": [
                    (
                        "新成员将从软件安装、基础代码与硬件入门开始，"
                        "经过培训与任务考核后进入竞赛小组。具体安排以社团群通知为准。"
                    ),
                ],
            },
        ],
    },
    {
        "slug": "2025-annual-review",
        "title": "2025 年度总结：30 支队伍、9 项国奖、50+ 项省奖",
        "date": "2025-12-22",
        "category": "成绩",
        "summary": "社团完成年度总结与 2026 年计划答辩，竞赛规模与国家级奖项数量继续增长。",
        "featured": True,
        "accent": "teal",
        "body": [
            {
                "heading": "2025 年数据",
                "paragraphs": [
                    (
                        "全年参与全国大学生嵌入式芯片与系统设计竞赛、全国大学生智能汽车竞赛、"
                        "蓝桥杯、高通边缘智能创新应用大赛、中国大学生智能装备创新设计大赛等核心赛事，"
                        "参赛队伍 30 支，获国家级奖项 9 项、省级奖项 50+ 项。"
                    ),
                ],
            },
            {
                "heading": "重点赛事",
                "paragraphs": [
                    (
                        "嵌入式竞赛全校 21 支队伍参赛、13 支获奖，社团 7 支队伍全部获奖；"
                        "智能车竞赛社团 5 支队伍全部完赛获奖；高通大赛 5 支队伍入围国赛；"
                        "智能装备大赛首次参赛即获全国二等奖。"
                    ),
                ],
            },
            {
                "heading": "2026 计划",
                "paragraphs": [
                    (
                        "2026 年计划吸引 150 名意向同学、最终留存 40 人；"
                        "嵌入式队伍扩到 10 支、智能车队到 8 支；蓝桥杯报名冲刺 200 人次。"
                    ),
                ],
            },
        ],
    },
    {
        "slug": "2025-training-review",
        "title": "技能培训与微课总结完成：5 场培训、200+ 人次",
        "date": "2025-12-15",
        "category": "培训",
        "summary": "从 STM32、焊接到 PCB 与图像识别，一学期的技能培训完成收官。",
        "featured": True,
        "accent": "yellow",
        "body": [
            {
                "heading": "5 场系列培训",
                "paragraphs": [
                    (
                        "2025-2026 学年第一学期，社团围绕 STM32 开发、硬件电路、"
                        "嘉立创 EDA 电路板绘制、图像识别与竞赛指导开展 5 场培训，累计参与 200+ 人次。"
                    ),
                ],
                "bullets": [
                    "STM32 开发基础：35 名成员参与。",
                    "硬件电路与焊接：28 名成员参与。",
                    "PCB 绘制、图像识别与竞赛指导：采用「老带新」结对帮扶。",
                ],
            },
            {
                "heading": "培训成果",
                "paragraphs": [
                    (
                        "90% 以上成员掌握 STM32 基础编程、焊接、嘉立创 EDA 与电路设计流程；"
                        "部分成员已能独立完成简单电路板、基础图像处理或手写数字识别项目。"
                    ),
                ],
            },
            {
                "heading": "微课沉淀",
                "paragraphs": [
                    (
                        "社团同步完成系列 10 分钟微课，覆盖竞赛入门、蓝桥杯、智能汽车、"
                        "高通边缘智能、嵌入式竞赛与开发环境安装等主题，方便新成员反复学习。"
                    ),
                ],
            },
        ],
    },
    {
        "slug": "2025-embedded-selection",
        "title": "嵌入式竞赛 12 月选题评估：首支队伍通过选题",
        "date": "2025-12-07",
        "category": "竞赛",
        "summary": "社团组织 12 月第 1 次嵌入式比赛选题评估，1 支队伍通过选题并进入后续开发。",
        "featured": False,
        "accent": "purple",
        "body": [
            {
                "heading": "选题评估",
                "paragraphs": [
                    (
                        "社团组织 12 月第 1 次嵌入式比赛选题评估指导，"
                        "对参赛队伍的题目方向、技术路线与可行性进行集中讨论，1 支队伍通过选题。"
                    ),
                ],
            },
            {
                "heading": "后续安排",
                "paragraphs": [
                    (
                        "12 月还将进行第 2、3 次选题评估，持续跟进已确定题目的队伍进度；"
                        "同时完成智能车竞赛训练任务验收与赛道铺设。"
                    ),
                ],
            },
        ],
    },
    {
        "slug": "2025-science-expo",
        "title": "科博会参观：61 名同学带着问题逛展",
        "date": "2025-09-25",
        "category": "活动",
        "summary": "社团组织科博会参观，要求成员带着问题观展，一天收集 20 项前沿技术体验。",
        "featured": False,
        "accent": "pink",
        "body": [
            {
                "heading": "活动安排",
                "paragraphs": [
                    (
                        "2025 年 9 月 25 日，社团组织 61 名同学前往绵阳科博会参观。"
                        "出发前完成出行交通、展区准入、展项参观与应急处理安全教育。"
                    ),
                ],
            },
            {
                "heading": "带着问题逛展",
                "paragraphs": [
                    (
                        "社团要求成员带着问题观展，一天下来收集了 20 项前沿技术体验。"
                        "2025 年社团还组织 40 多名成员参观成都 2 家头部通信企业，"
                        "两类活动共服务 80+ 人次。"
                    ),
                ],
            },
        ],
    },
]

RECRUITMENT: dict[str, Any] = {
    "eyebrow": "JOIN & GROW",
    "title": "从零基础，到把想法做成作品",
    "lead": (
        "不设技术门槛，先看学习意愿与行动力。报名后完成基础培训、任务考核和组队实践，"
        "逐步进入嵌入式、智能车、人工智能、物联网等竞赛与项目方向。"
    ),
    "application": {
        "open": True,
        "deadline": "秋季招新进行中 · 长期接受咨询",
        "note": "填写后请保存报名编号；审核进度可使用报名编号和邮箱随时查询。",
    },
    "process": [
        {
            "step": "01",
            "title": "提交报名表",
            "description": "填写年级、专业、兴趣方向和基础情况，不需要提前准备作品。",
        },
        {
            "step": "02",
            "title": "加入招新群",
            "description": "关注培训、实验室开放和考核通知，及时确认时间与地点。",
        },
        {
            "step": "03",
            "title": "完成基础培训",
            "description": "参加工具使用、安全规范和基础技能训练，建立共同的知识底座。",
        },
        {
            "step": "04",
            "title": "任务考核与交流",
            "description": "通过一个小任务展示学习过程和协作习惯，再选择适合的项目方向。",
        },
        {
            "step": "05",
            "title": "进入项目组",
            "description": "加入老带新项目组，参与真实赛题、阶段汇报与作品沉淀。",
        },
    ],
    "directions": [
        {
            "key": "embedded",
            "title": "嵌入式与硬件",
            "summary": "围绕单片机、电路设计和硬件调试，完成从原理图到可运行原型的全过程。",
            "skills": "STM32 · 电路设计 · 焊接 · 传感器调试",
            "accent": "pink",
        },
        {
            "key": "smart-car",
            "title": "智能汽车与控制",
            "summary": "学习视觉识别、运动控制和整车联调，在赛道任务中理解算法与系统的配合。",
            "skills": "控制算法 · 机器视觉 · 运动控制",
            "accent": "teal",
        },
        {
            "key": "ai",
            "title": "人工智能与软件",
            "summary": "从 Python、数据处理和 Web 工具出发，尝试边缘 AI、模型部署与交互应用。",
            "skills": "Python · 边缘 AI · Web · 数据",
            "accent": "yellow",
        },
        {
            "key": "iot",
            "title": "物联网与系统集成",
            "summary": "把传感器、通信、结构与应用连接起来，完成能够稳定运行的完整系统。",
            "skills": "物联网 · 通信 · 结构 · 系统联调",
            "accent": "purple",
        },
    ],
    "schedule": [
        {
            "date": "第 1 周",
            "time": "周六 14:00",
            "title": "社团介绍与安全规范",
            "location": "305 实验室",
            "note": "介绍培养路径、实验室规则与常用工具。",
        },
        {
            "date": "第 2 周",
            "time": "周六 14:00",
            "title": "嵌入式基础与 C 语言实践",
            "location": "305 实验室",
            "note": "完成第一个最小系统与基础外设任务。",
        },
        {
            "date": "第 3 周",
            "time": "周六 14:00",
            "title": "电路设计与焊接训练",
            "location": "308 实验室",
            "note": "学习安全焊接、元器件识别与基础测量。",
        },
        {
            "date": "第 4 周",
            "time": "周六 14:00",
            "title": "Python 与智能应用入门",
            "location": "309 实验室",
            "note": "体验数据采集、简单模型与可视化。",
        },
        {
            "date": "第 5 周",
            "time": "周六 14:00",
            "title": "项目方向体验与任务说明",
            "location": "305 实验室",
            "note": "按兴趣体验嵌入式、智能车、AI 与物联网任务。",
        },
        {
            "date": "第 6 周",
            "time": "周六 14:00",
            "title": "阶段展示与项目组双选",
            "location": "305 实验室",
            "note": "展示学习成果，确定后续项目与老带新安排。",
        },
    ],
    "faq": [
        {
            "question": "零基础可以报名吗？",
            "answer": "可以。基础培训从工具使用和安全规范开始，更看重持续投入、沟通和动手意愿。",
        },
        {
            "question": "哪些年级和专业可以参加？",
            "answer": "以人工智能学院各专业为主，也欢迎对嵌入式、软件和硬件感兴趣的其他专业同学。",
        },
        {
            "question": "培训时间会与课程冲突吗？",
            "answer": "培训通常安排在周末或晚自习时段，具体安排会结合成员课表并在招新群内确认。",
        },
        {
            "question": "需要自己准备电脑或开发板吗？",
            "answer": "基础培训以实验室设备和社团公共器材为主，个人电脑可用于编写代码和整理文档。",
        },
        {
            "question": "多久可以查询报名进度？",
            "answer": "提交后即可使用报名编号和邮箱查询；每次审核状态更新都会写入进度记录。",
        },
    ],
}

EASTER_EGG: dict[str, Any] = {
    "eyebrow": "SECRET FOUND · 05 / 05",
    "title": "你发现了",
    "title_highlight": "隐藏彩蛋",
    "lead": (
        "在右上角连续点五下的人，才看得到这间秘密照片室。"
        "这里收藏着实验室的普通一天、活动散场后的笑声，"
        "以及那些没有写进正式新闻的小小瞬间。"
    ),
    "hero_primary_label": "看看照片墙",
    "shuffle_label": "重新排列记忆",
    "stamp_top": "ITES · SECRET ARCHIVE",
    "stamp_number": "05",
    "stamp_bottom": "CLICKS TO OPEN",
    "wall_eyebrow": "PRIVATE MEMORY WALL",
    "wall_title": "秘密照片墙",
    "wall_note": "点击任意照片查看大图与说明",
    "outro_eyebrow": "KEEP THE SECRET",
    "outro_title": "嘘，别把入口告诉太多人。",
    "outro_note": "真正的彩蛋，只留给愿意多点几下的人。",
    "outro_button": "带着秘密回到主页",
    "photos": [
        {
            "media_id": None,
            "url": "/media/activity-2026-07.jpg",
            "srcset": "",
            "width": 1280,
            "height": 720,
            "alt": "社团成员在实验室围坐调试智能车项目",
            "caption": "实验室的普通下午",
            "note": "桌面摊着工具和代码，一个问题被拆成了好几个小步骤。",
        },
        {
            "media_id": None,
            "url": "/media/welcome-2026-09.jpg",
            "srcset": "",
            "width": 1280,
            "height": 960,
            "alt": "2026 迎新会现场，社团成员在教室交流",
            "caption": "迎新会散场之前",
            "note": "第一次见面的人，很快就聊到了想做的项目和想学的技术。",
        },
        {
            "media_id": None,
            "url": "/media/activity-2026-07-02.jpg",
            "srcset": "",
            "width": 1280,
            "height": 720,
            "alt": "社团成员在实验室协作讨论项目方案",
            "caption": "把想法做成作品",
            "note": "正式分享里没有拍下来的讨论、返工和击掌，都留在这里。",
        },
    ],
}


TEAM: list[dict[str, Any]] = [
    {
        "slug": "yu-yiru",
        "name": "余意如",
        "role": "社团负责人 / 嵌入式开发",
        "grade": "2023 级 · 物联网工程",
        "initials": "YYR",
        "accent": "pink",
        "bio": (
            "2023 级物联网工程，社团负责人。参与基于人工智能的激光雕刻机项目，"
            "负责 AI 生图本地部署与算法优化；在 2025 年度总结中汇报社团竞赛与培训工作。"
        ),
        "skills": ["嵌入式开发", "边缘AI", "Python", "项目管理"],
        "project_slugs": ["ai-laser-engraver"],
    },
    {
        "slug": "wang-ruohan",
        "name": "王若涵",
        "role": "核心成员 / 项目负责人",
        "grade": "2023 级 · 物联网工程",
        "initials": "WRH",
        "accent": "teal",
        "bio": (
            "2023 级物联网工程，核心成员。基于端侧大模型的智能购物小车项目负责人，"
            "负责项目规划与硬件工作，长期参与嵌入式与创新创业竞赛。"
        ),
        "skills": ["物联网", "项目管理", "Python", "硬件开发"],
        "project_slugs": ["smart-shopping-cart"],
    },
    {
        "slug": "li-chenghong",
        "name": "李诚宏",
        "role": "核心成员 / AI 与前端",
        "grade": "2024 级 · 电子信息工程",
        "initials": "LCH",
        "accent": "yellow",
        "bio": (
            "2024 级电子信息工程，核心成员。智能穿搭推荐系统项目负责人，"
            "负责 AI 大模型搭建、外设部署与前端开发，长期参与嵌入式与创新创业竞赛。"
        ),
        "skills": ["Python", "Django", "Gradio", "嵌入式"],
        "project_slugs": ["smart-outfit"],
    },
    {
        "slug": "hou-yaodong",
        "name": "侯耀东",
        "role": "核心成员 / 嵌入式与系统",
        "grade": "2022 级 · 物联网工程",
        "initials": "HYD",
        "accent": "purple",
        "bio": (
            "2022 级物联网工程，核心成员。工位划水队成员，负责上位机软件算法设计与"
            "系统逻辑优化；获嵌入式竞赛国家级一等奖、最佳工程奖等。"
        ),
        "skills": ["嵌入式", "上位机", "系统优化", "C/C++"],
        "project_slugs": ["ai-laser-engraver"],
    },
    {
        "slug": "zhang-xijia",
        "name": "张熙佳",
        "role": "核心成员 / 硬件设计",
        "grade": "2024 级 · 电气工程及其自动化",
        "initials": "ZXJ",
        "accent": "pink",
        "bio": (
            "2024 级电气工程及其自动化，核心成员。管他干啥队成员，"
            "负责硬件模块设计与调试，参与智能水库养殖系统的传感器、通信与电路优化。"
        ),
        "skills": ["电路设计", "嵌入式硬件", "传感器", "调试"],
        "project_slugs": ["smart-aquaculture"],
    },
    {
        "slug": "qin-renhao",
        "name": "覃仁豪",
        "role": "核心成员 / 控制与硬件",
        "grade": "2022 级 · 电气工程及其自动化",
        "initials": "QRH",
        "accent": "teal",
        "bio": (
            "2022 级电气工程及其自动化，核心成员。工位划水队成员，"
            "负责底层控制系统设计与控制逻辑优化；获智能车、机器人大赛等多项省级奖项。"
        ),
        "skills": ["硬件开发", "控制逻辑", "单片机", "电路"],
        "project_slugs": ["ai-laser-engraver"],
    },
    {
        "slug": "wu-hong",
        "name": "吴鸿",
        "role": "指导教师 / 副教授",
        "grade": "人工智能学院 · 物联网工程教研室",
        "initials": "WH",
        "accent": "purple",
        "bio": (
            "人工智能学院物联网工程教研室主任、副教授。指导社团参与嵌入式、智能汽车、"
            "高通边缘智能与创新创业等竞赛，推动「以赛促学、以项目为载体」的培养模式。"
        ),
        "skills": ["物联网工程", "嵌入式系统", "硬件集成", "竞赛指导"],
        "project_slugs": ["smart-shopping-cart"],
    },
]


def _find(items: list[dict[str, Any]], slug: str) -> dict[str, Any] | None:
    return next((item for item in items if item["slug"] == slug), None)


def get_work(slug: str) -> dict[str, Any] | None:
    return _find(WORKS, slug)


def get_news(slug: str) -> dict[str, Any] | None:
    return _find(NEWS, slug)


def get_team(slug: str) -> dict[str, Any] | None:
    return _find(TEAM, slug)


def work_summary(work: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": work["slug"],
        "title": work["title"],
        "summary": work["summary"],
        "tags": work["tags"],
        "year": work["year"],
        "cover": work["cover"],
        "accent": work["accent"],
        "featured": work.get("featured", False),
    }


def news_summary(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": item["slug"],
        "title": item["title"],
        "date": item["date"],
        "category": item["category"],
        "summary": item["summary"],
        "accent": item["accent"],
        "featured": item.get("featured", False),
        "image": item.get("image", ""),
    }


def team_summary(member: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": member["slug"],
        "name": member["name"],
        "role": member["role"],
        "grade": member["grade"],
        "initials": member["initials"],
        "avatar_url": member.get("avatar_url", ""),
        "accent": member["accent"],
        "skills": member["skills"][:3],
    }


def work_detail(slug: str) -> dict[str, Any] | None:
    work = get_work(slug)
    if work is None:
        return None
    scored: list[tuple[int, dict[str, Any]]] = []
    for other in WORKS:
        if other["slug"] == slug:
            continue
        score = len(set(other["tags"]) & set(work["tags"]))
        scored.append((score, other))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    related = [work_summary(other) for _, other in scored[:2]]
    plans = work.get("plans")
    if not isinstance(plans, list):
        plans = [work["plan"]] if isinstance(work.get("plan"), dict) and work["plan"] else []
    return {
        **work,
        "cover_image": work.get("cover_image", ""),
        "cover_image_srcset": "",
        "gallery": work.get("gallery", []),
        "plan": plans[0] if plans else work.get("plan", {}),
        "plans": plans,
        "related": related,
    }


def news_detail(slug: str) -> dict[str, Any] | None:
    item = get_news(slug)
    if item is None:
        return None
    related = [
        news_summary(other)
        for other in NEWS
        if other["slug"] != slug and other["category"] == item["category"]
    ]
    if len(related) < 2:
        related += [
            news_summary(other)
            for other in NEWS
            if other["slug"] != slug and other["category"] != item["category"]
        ]
    return {**item, "related": related[:2]}


def team_detail(slug: str) -> dict[str, Any] | None:
    member = get_team(slug)
    if member is None:
        return None
    projects = [
        work_summary(work)
        for project_slug in member.get("project_slugs", [])
        if (work := get_work(project_slug)) is not None
    ]
    return {**member, "body": member.get("body", []), "projects": projects}


def site_payload() -> dict[str, Any]:
    return {**SITE, "nav": NAV, "footer_links": FOOTER_LINKS}


def home_payload() -> dict[str, Any]:
    return {
        "hero": HERO,
        "chips": INFO_CHIPS,
        "features": FEATURES,
        "works": [work_summary(work) for work in WORKS if work.get("featured")][:3],
        "news": [news_summary(item) for item in NEWS[:3]],
        "team": [team_summary(member) for member in TEAM[:4]],
        "achievements": ACHIEVEMENTS["stats"],
        "cta": ABOUT["cta"],
    }


def works_payload(tag: str | None = None) -> dict[str, Any]:
    items = WORKS
    if tag:
        items = [work for work in items if tag in work["tags"]]
    tags = sorted({tag_name for work in WORKS for tag_name in work["tags"]})
    return {
        "items": [work_summary(work) for work in items],
        "tags": tags,
    }


def news_payload(category: str | None = None) -> dict[str, Any]:
    items = NEWS
    if category:
        items = [item for item in items if item["category"] == category]
    categories = sorted({item["category"] for item in NEWS})
    return {
        "items": [news_summary(item) for item in items],
        "categories": categories,
    }


def team_payload() -> list[dict[str, Any]]:
    return [team_summary(member) for member in TEAM]
