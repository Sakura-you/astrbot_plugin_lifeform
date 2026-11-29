# 生命体 · LifeForm

给 AstrBot 里那个"只会回答问题的机器人"装上一副会过日子的身体：**人格、记忆、情绪、生活、语音、翻唱、表情包**。

它不改变 AstrBot 的对话主流程，只做三件事：

1. 在每次请求前后补上下文 —— 她记得你、她有自己的心情和作息；
2. 在发送前做装饰 —— 该发语音时发语音，该配表情包时配表情包；
3. 在生活系统里维护时间线 —— 什么时候在睡觉、什么时候可以主动找你。

## 功能

| 模块 | 做什么 | 相关指令 |
| --- | --- | --- |
| 人格 | 身份、性格、说话方式、口头禅、边界，拼进 system prompt | `/人格` |
| 记忆 | 近期对话 + 长期事实，SQLite 持久化，按相关度检索注入 | `/记忆` `/记住` `/忘记` |
| 情绪 | PAD 三维模型，随消息冲击、随时间按半衰期回落 | `/心情` |
| 生活 | 作息表 + 体力值，供回复和主动消息使用 | `/在干嘛` |
| 语音 | 把回复交给 AstrBot 已配置的 TTS 提供商合成语音 | 自动触发 |
| 翻唱 | 对接外部翻唱服务，点歌后回一段音频 | `/翻唱` `/点歌` |
| 表情包 | 本地图库，按情绪或关键词匹配 | `/表情` |

## 她的房间（WebUI 3D 视图）

装好插件后，WebUI 插件详情页会出现「她的房间」视图：一间 **3D 公寓**（Three.js，拖拽旋转、滚轮缩放），卧室 / 客厅 / 厨房 / 卫生间四间连通，墙体真实开洞开门开窗。她按作息表在四间房里换位置换姿势：

| 时段 | 她在哪 | 姿势 |
| --- | --- | --- |
| 00–07、13–14 | 卧室 | 躺床上盖被子只露头，头顶冒 Zzz |
| 07–08、23–24 | 卧室 | 靠床头刷手机（手机亮屏）|
| 08–09 | 卫生间 | 站洗手台前洗漱（手臂会动）|
| 09–10、18–19 | 厨房 | 站灶台前做饭（锅里冒热气）|
| 10–12、14–18 | 卧室 | 坐书桌前打字（手臂会动）|
| 12–13 | 厨房 | 坐餐桌边吃饭（嘴巴开合）|
| 19–22 | 客厅 | 窝沙发看番 / 地毯上打游戏（掌机会晃）|
| 22–23 | 卫生间 | 泡在浴缸里（水面飞沫、小黄鸭）|

窗外天色、日月星、挂钟指针、吊灯开关都跟随时区时间变化；头顶活动气泡跟随 3D 位置。右上角「全景 / 卧室 / 客厅 / 厨房 / 卫生间」可手动切镜头（45 秒内不会被自动跟焦抢回来）。右侧面板同步展示 PAD 心情条、体力、今日作息时间轴、长期记忆和表情包库存，每 10 秒自动刷新。

### 家具模型

家具全部是 **Quaternius「Ultimate House Interior Pack」** 的真实 GLB 模型（Public Domain / CC0，可商用、无需署名），共 45 件，总计约 1.2 MB，放在 `views/room/models/`：

- 卧室：双人床、床头柜、台灯、斗柜、书桌、椅子、地毯、盆栽
- 客厅：大沙发、茶几、壁炉、书架、落地灯、绿植、垃圾桶
- 厨房：冰箱、水槽、烤箱、连续操作台、圆餐桌、餐椅
- 卫生间：浴缸、马桶、洗手台、洗衣机、毛巾架、卷纸、地垫

模型原始单位是「米 ×2」，加载时统一 `scale = 0.5` 还原真实尺寸（门 2.10 m、双人床 1.53 × 1.98 m、浴缸 1.95 m 长），底部自动贴地，材质统一转成 `MeshToonMaterial` 与程序化部分同风格。若某个模型缺失，会自动降级为半透明占位盒而不是让房间空一块。

补模型：把新的 `.glb` 丢进 `views/room/models/`，在 `scene3d.js` 的 `buildApartment()` 里照现有 `spawn("文件名", x, y, z, 旋转, 缩放)` 加一行即可。

人物是程序化生成的「鲸鱼娘」风格 Q 版小人（蓝发 + 鱼鳍呆毛 + 小鲸尾 + 蓝白裙），无需任何模型文件；后续计划支持放入自定义 VRM 模型替换。3D 库（three.module.js、OrbitControls.js、GLTFLoader.js）已随插件内置，页面离线可用。

对应后端接口：`GET /api/plug/astrbot_plugin_lifeform/room`（房间状态）、`GET /api/plug/astrbot_plugin_lifeform/sessions`（会话列表）。

## 安装

把整个 `astrbot_plugin_lifeform` 目录放进 AstrBot 的 `data/plugins/`，然后在 WebUI 的插件页点「重载插件」。依赖 `aiosqlite`、`aiohttp` 会按 `requirements.txt` 自动安装。

要求 AstrBot `>=4.16,<5`，Python `>=3.12`。

## 数据都放在哪

```
data/plugin_data/astrbot_plugin_lifeform/
├── lifeform.db       # 消息、事实、摘要、情绪、生活状态
├── stickers/         # 表情包图库，按分类放
│   ├── happy/
│   ├── sad/
│   ├── angry/
│   ├── shy/
│   ├── calm/
│   └── surprise/
└── covers/           # 翻唱音频缓存
```

**不要**把数据放进插件目录，插件更新/重装会覆盖掉。

表情包的分类目录名和文件名都会参与关键词匹配：用户说「猫猫」时，`happy/猫猫点头.gif` 就能命中。

## 配置说明

### 人格 `persona.*`

`identity` / `personality` / `speech_style` 是最影响观感的三项，写得越具体，模型越不容易演出"AI 味"。
`taboo` 建议保留，避免角色被聊到政治、真实人物或做出现实承诺。

### 记忆 `memory.*`

- `max_recent`：每轮注入多少条近期消息，多了费 token，8 条够。
- `fact_inject`：每轮注入多少条长期事实，默认 5。
- `extract_every`：每多少轮抽一次事实，默认 6，设为 0 关闭自动抽取。
- `record_group_all`：群聊里没被叫到时是否也记录，默认关。

检索没有用向量库，而是**中文二字组（bigram）重合度 + 时间衰减 + 权重**。几百条记忆的量级足够，零额外 API 成本。

### 情绪 `emotion.*`

`baseline_*` 是她平静时的底色。把 `baseline_pleasure` 调高会得到更爱笑的角色，调到 `-0.2` 会得到一个常年冷淡的角色。

`decay_half_life_minutes` 控制情绪回落速度：默认 180 分钟，也就是三小时后情绪浓度减半。

内置中文情绪词典走的是**规则判断**，够快但不理解反讽。想要更准可以打开 `llm_appraisal`——每轮多一次 LLM 调用，换更细腻的情绪理解。

### 生活 `life.*`

`schedule` 留空就用内置作息表，格式：

```json
[
  {"from": 9, "to": 12, "activity": "在图书馆看书", "kind": "work"},
  {"from": 23, "to": 24, "activity": "准备睡了", "kind": "sleepy"}
]
```

`from`/`to` 是小时（0-24），跨零点写成 `{"from": 23, "to": 7}` 也支持。

主动消息默认**关闭**，因为不少平台对主动推送有限制。开启后：只在醒着的时间发、每天最多 `proactive_max_per_day` 条、两次之间至少隔 `proactive_min_minutes` 分钟，而且最近五分钟刚聊过就不打扰。

### 语音 `voice.*`

依赖 AstrBot 里已经配好的 TTS 提供商，插件自己不接 TTS 服务。

- `mode = append`：文字 + 语音都发（推荐，兼容性最好）
- `mode = replace`：只发语音

部分平台（如 Telegram）对语音格式有要求，TTS 输出不是 ogg/opus 时可能发不出去，这时用 `append` 更稳。

### 翻唱 `cover.*`

插件不内置歌声合成模型。填一个你自己的翻唱服务地址即可，契约很简单：

**请求**

```http
POST {endpoint}
Content-Type: application/json
Authorization: Bearer {api_key}   # 配了才带

{"song": "起风了", "format": "mp3"}
```

**响应（二选一）**

1. 直接返回音频流：`Content-Type: audio/mpeg`
2. 返回 JSON，音频地址放在以下任一字段：

```json
{"url": "https://example.com/cover.mp3"}
```

也兼容 `{"data": {"url": ...}}` 这种包一层的形式，字段名支持 `url` / `audio_url` / `file` / `path` / `audio`。

### 表情包 `sticker.*`

`probability` 是每条回复随机附带的概率，`keyword_probability` 是命中关键词时强塞的概率。

## 调试

插件是运行时注入的，改完代码在 WebUI 插件页点「重载插件」即可，不用重启 AstrBot。加载失败会出现在「加载失败插件」列表，点重载能看到完整 traceback。

### 本地跑一份 AstrBot

```bash
git clone https://github.com/AstrBotDevs/AstrBot
cd AstrBot
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt        # Windows
# .venv/bin/pip install -r requirements.txt          # Linux / macOS
```

插件本体放在 `AstrBot/data/plugins/astrbot_plugin_lifeform`（必须是**真实目录**，WebUI 的视图发现会用 `Path.resolve()` 校验插件目录没有越出 `data/plugins/`，符号链接/目录联接会被穿透导致「插件 View 不存在」）。想在别处维护独立仓库时，把联接建在**外围路径**、指向 `data/plugins/` 里的真实目录：

```powershell
# Windows（不需要管理员权限）：真实目录在 data/plugins，外围开发路径是联接
New-Item -ItemType Junction `
  -Path "G:\bot\astrbot_plugin_lifeform" `
  -Target "G:\bot\AstrBot\data\plugins\astrbot_plugin_lifeform"
```

```bash
# Linux / macOS
ln -s /path/to/AstrBot/data/plugins/astrbot_plugin_lifeform ~/dev/astrbot_plugin_lifeform
```

之后在联接路径里照常 `git push`、编辑代码，AstrBot 读到的是真实目录。

启动，然后打开 `http://127.0.0.1:6185`：

```bash
python main.py
```

如果 6185 被占用（比如你有一条 SSH 隧道转发到线上实例），改 `data/cmd_config.json` 里的 `dashboard.port` 再启动；首次启动的初始密码会打印在控制台，忘了可以 `python main.py --reset-password`。

### 单元测试

不依赖 AstrBot 本体，纯逻辑可以直接跑：

```bash
python tests/test_logic.py
```

覆盖情绪衰减与词典、记忆相关度打分、作息表选段、表情库匹配、SQLite 读写。

## Roadmap

- [ ] 记忆的向量化检索（可选后端，默认仍走本地 bigram）
- [ ] 情绪联动表情包分类的自动打标
- [ ] 翻唱服务的参考实现（so-vits-svc / RVC 封装）
- [ ] 多角色支持（一个 bot 里跑多个生命体）

## License

MIT
