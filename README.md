<div align="center">
  <img src="resources/icons/plugin_icon.png" width="128" alt="mai-plugin">
  <h3>TRSS-Yunzai 舞萌DX插件
  </h3>

<img alt="GitHub issues" src="https://img.shields.io/github/issues/Temmie0125/mai-plugin?style=flat-square"/>
<img alt="GitHub license" src="https://img.shields.io/github/license/Temmie0125/mai-plugin?style=flat-square"/>
<img alt="GitHub stars" src="https://img.shields.io/github/stars/Temmie0125/mai-plugin?style=social"/>

[![version](https://img.shields.io/badge/插件版本-0.1.0-9cf?style=flat-square)](./)
[![version](https://img.shields.io/badge/舞萌DX-2027-9cf?style=flat-square)](./)
[![TrssYunzai](https://img.shields.io/badge/TRSS--Yunzai-v3.0-9cf?style=flat-square&logo=dependabot)](../../TimeRainStarSky/Yunzai)


</div>

---

## 简介

TRSS-Yunzai v3 舞萌DX（maimai DX）查询插件 —— 移植自 [nonebot-plugin-maimaidx](https://github.com/Yuri-YuzuChaN/nonebot-plugin-maimaidx)（Yuri-YuzuChaN）开源项目，按 Yunzai 生态习惯本地化重写。

有任何问题/建议/反馈请及时在[Issues](https://github.com/Temmie0125/mai-plugin/issues)提出。欢迎[PR](https://github.com/Temmie0125/mai-plugin/pulls)。

同时兼容 **OneBot（QQ 号）** 与 **官方 QQBot（openid）** 两种事件协议：绑定与查询以平台用户标识原样落库。官方 QQBot 环境也可直接发送 `#mai bind df` 通过 OAuth 绑定水鱼（无需先补充 QQ，水鱼以本地用户标识的 sha256 摘要定位授权账号）；`#mai bind qq <你的QQ号>` 仅用于别名申请/投票及按 QQ 公开查询（`bind qq clear` 解除）；落雪数据源同样无需 QQ、全功能可用。

---

## 命令总览

指令前缀 `#` 或 `/` 均可触发；命令头默认 `mai`，可在配置中修改。发送 `#mai help` 查看完整帮助图。

<details>
<summary><strong>命令列表</strong></summary>

```
#mai b50 / ap50 / 拟合b50 / 随心配b50 / score <曲名> / ginfo <曲名> / rank <用户名|页码> / myrank
#   随心配b50：按条件定制的 B50（可 @他人）—— FC50 / FC+50 / 单刷50 / 拼机50(SP50) / FS50 / FDX50(FSD50)
#   / nb50 / 越级50(丢人50) / 寸50 / 锁50 / 仅SS50 / 东方50(车万) / v家50 / 辉50(白代50) / DX50 / 红谱50
#   / mai-Star50 / 全13b50(全红b50) / 歌50 紫茄子 … 全部分支见「#mai 随心配 帮助」（出专题图）
#   歌50 可加模拟参数（达成率/评级 + 顺序随意的 同步/DX/标志），例如：
#     歌50 白潘 理论 / 歌50 白潘 100.1145% / 歌50 799 紫 SS+ / 歌50 白潘 99.00 1星 FC+
#     歌50 白潘 理论 FDX+ 5星 AP+ / 歌50 白潘 99.00 FDX dx1145 AP
#   给了达成率或评级即为**纯模拟**（不再看你的实际成绩，没打过的曲也能出图）；
#   DX 分数必须带 dx 前缀（dx1145 / dx99%），星数写 N星。缺省：理论 → FDX+/5星/AP+，其余 → FDX/3星/FC+
#mai song <曲名|ID> / search <关键词> / what <词>
#   检索语法：search 定数14+ / 定数14-15 / bpm200-300 / 物量300-500（区间用 - 或 ~，尾部数字为页码）
#   曲名/别名检索支持模糊匹配（日文曲名打错部分假名仍可命中）；官方QQBot 文本候选列表为可点击蓝色指令链（点击填命令到输入框）
#mai fsline [难度色]<曲名|ID|别名> [达成率]
#   分数线成图（四张表全由物量推出）；难度色与曲名顺序可互换，达成率可省略
#mai table <定数> / plate <条件或版本称号> / plateinfo / progress / list
#   list 除定数外还支持关键词：list 理论(AP+) / list 新歌 / list 旧版本（纯成绩列表，按 Rating 降序）
#   plate 的称号位支持「大将」：`#mai 堇大将完成表` = 评级 ≥ SSS+ 的完成表（不含「真」——无将牌图）
#mai bind lxns|df|qq / bind fc [好友码] / unbind <lxns|df|qq> / source / theme
#   bind fc：只绑好友码（免 OAuth）——可查 B50 / AP50 / 单曲；不带参数时按 QQ 自动解析；绑定即切到落雪
#   拟合b50、随心配、完成表等**全量成绩**功能需要「bind lxns」授权（开发者接口只给不含达成率的简化成绩）
#mai guess / guessill / letter（开字母）/ fortune（今日舞萌）/ rand / rise / com|calc|计算 <定数> <达成率>
#   rand 定数支持字面/小数/区间：rand 13 / rand 14.9 / rand 13-14（口语「随个」同）
#   游戏进行中：开 <一个字符> 翻开所有该字符 · #mai tips 提示 · #mai ans 答案 · guess on|off|reset 群开关
#   com|calc|计算：单曲 Rating 计算器（免绑定），如 #mai calc 13.6 100.5（第三参数写 AP/AP+ 计入单曲 +1）
#mai suggest [平均|定数] [阈值Rating] —— 推分建议：五个达成率目标档位各推 5 张（含未玩谱面，排除新歌）
#   默认按定数差值(官方−拟合定数)推荐；「平均」按全服平均达成率；各档定数窗口宽 0.3、每降一档上移 0.3
#   （互不重叠，无重复推荐）；阈值 Rating 缺省取当前向上取整到下一 500 档(12500→13000)（@他人可查对方）
#mai alias <词> 查别名 / alias apply <ID> <别名> 申请 / vote <ID> 同意 / votes 当前投票
#   / alias local <ID> <别名> 本地别名 / alias sync 更新别名库
#mai push on|off 群别名推送开关 / push global on|off 全局（仅主人）
#mai 创建机厅 <名称> / 删除机厅 <名|别名> / 添加机厅别名 名->别名 / 删除机厅别名 / 机厅列表（均群管；亦可省命令头直发 #创建机厅）
#   机厅人数互助上报·免前缀口语：机厅j | 机厅几 查人数 · 机厅3 上报 · 机厅+1 / 机厅-2 增减（减到负数拒绝；名与别名群内唯一）
#mai 更新 / 强制更新 / download（资源包）/ sync（曲库）—— 均仅主人
#mai update —— 刷新并缓存本人 B50 与全量成绩（人人可用，非管理命令）
```

</details>

口语指令（无需前缀）保留：`今天mai什么`、`来个紫14`、`今日舞萌`、`XX是什么歌`、`我要上20分`、`XX有什么别名`、`真极完成表`，以及群内建厅后的 `机厅j`（查人数）、`机厅3` / `机厅+1` / `机厅-2`（上报人数）等。

<details>
<summary><strong>相比原插件的行为变化</strong></summary>

> 所有查歌命令统一为 `#mai <子命令>`（`song` 精确查询并返回详情卡，`search` 检索并返回列表——与 phi-plugin 的 search 用法保持一致）；原 `id nnn` 改为 `#mai song <纯数字>`；原「更新定数表/更新完成表」已删除（改为运行时渲染）。

> **`update` 一词的三个归属**（曾一度全面回避该词，现按作用域划清）：`#mai 更新` 更新**插件本体**（仅主人）、`#mai sync` 同步**曲库**（仅主人）、`#mai update` 刷新**本人成绩缓存**（人人可用）。三者正则两两不交，由 `tests/manage.test.js` 与 `tests/fitRules.test.js` 双向锁定。

> **落雪数据源的两种绑定**：`bind lxns`（OAuth 授权，全功能）与 `bind fc [好友码]`（免授权轻量绑定：B50 / AP50 / 单曲）。好友码绑定走落雪**开发者接口**，要求该账号在落雪「账号设置 → 隐私设置」里开启**允许读取玩家信息 / 谱面成绩 / 历史成绩**三项 —— 缺任一项会返回 `404/400`，此时 B50、AP50 都会报错。全量成绩（拟合b50、随心配、完成表、理论列表）开发者接口给不了（只返回不含达成率的简化成绩），必须用 `bind lxns` 授权。
>
> **AP50 的空结果**：若账号**从未 AP 过任何曲目**，落雪接口返回的是 `404 score not found`（不是空数组），插件据此回「还没有符合条件的成绩（AP / AP+）」。若接口因权限/网络失败，会自动**回退到本地全量成绩计算**（需要 OAuth 授权），并打一条含状态码与 URL 的 warn 便于排查。

> **成绩缓存**：`拟合b50`、`随心配b50`、`table`/`plate`/`progress`/`list`/`rise` 等全量成绩消费方共用一份**每日本地缓存**（`data/score/`）——当日首次自动拉取，之后直接读缓存；`#mai update` 可随时强制刷新。`#mai b50` 仍**保证实时**；`ap50` 落雪侧走接口实时、**水鱼侧由本地全量成绩算出**（水鱼没有 AP50 接口），故水鱼的 AP50 同样受每日缓存时效约束。曲库同步（05:30）后新上传的成绩要等次日或手动 `update` 才进完成表/随心配。`拟合b50` 用曲库里的**拟合定数**重算 Rating 并重排 B50（@他人可查对方；不支持用户名方式——缓存按查询者归属，用户名代查会串号）。
>
> **随心配b50**：按条件定制 B50（`FC50`/`单刷50`/`拼机50`/`寸50`/`东方50`/`辉50`/`红谱50`/`全13b50`/`歌50 紫茄子` …）。口径要点：`单刷50`（无同步标识）与 `拼机50`（含 Sync/FS/FSD 各档）互补；`寸`/`锁` 是距上/下一评级档位 ≤0.05%（含）；裸字 `紫`/`白` 指**难度**，版本请写 `紫代`/`白代`。变体**只读缓存、不写盘**（`tests/scoreWriteGuard.test.js` 锁死该不变量）。

> **歌50 模拟成绩**：`#mai 歌50 [难度色]<曲名> [达成率|评级] [同步] [DX] [标志]`，参数顺序任意。`理论` = `101.0000%` = `AP+`；评级（`SS+`/`SSS`/`鸟+` …）取该档**起算线**（SS+=99.5、SSS=100）。给了达成率或评级就是纯模拟——**不读你的实际成绩**，没打过的曲也能出图；没写难度色时取该曲定数最高的谱面。达成率 101 时标志强制 `AP+`。DX 三写法：`dx1145`（绝对分）/ `dx99%`（占 Max DX 百分比）/ `N星`。缺省档位：理论 → `FDX+`/`5星`/`AP+`，其余 → `FDX`/`3星`/`FC+`。横幅会展开全部参数，方便核对。

> `#mai fsline`：单曲分数线成图，内含「分数线 / DX 等级 / 目标评级 / BREAK 等效数量」四张表，全部由谱面物量（各判定音符数）推出、与达成率无关；带达成率时在图外附加一行该达成率下的容错文本。难度色与曲名顺序可互换（`紫799` / `799 紫`），达成率可省略（只出图）。`#mai fsline 帮助` 查看详细用法。

</details>

---

## 安装与资源

### 1. 安装插件

```bash
cd <Yunzai根>/plugins
git clone https://github.com/Temmie0125/mai-plugin mai-plugin   # 或直接解压到 plugins/mai-plugin
```

插件无额外依赖，开箱即用，克隆仓库后重启Bot即可。

### 2. 静态资源包（必需，约 600MB，不入 git 仓库）

资源根固定为 `plugins/mai-plugin/resources/static/`。**首选途径**是装好插件后由主人（超级用户）执行：

```
#mai download      # 或 #mai 下载资源
```

首次执行自动克隆资源仓库 `https://github.com/Temmie0125/mai-plugin-resource-static.git`；之后再次执行即为**增量更新**（已是最新会直接回执，不会重复下载）。若 `resources/static/` 下已手工放好资源包（下方两条迁移途径），命令会**就地更新**该目录，只下载缺失或变更的文件，不会重新下载 600MB；目录内的 `data/` 不会被清除，迁移用户的 `user.db` 与曲库缓存均保留。

<details>
<summary>也可以先手工放好资源包、再执行一次 `#mai download` 接管：</summary>

- **老用户（从 NoneBot 版迁移）**：把 NoneBot 资源包 `static/` 目录**整体复制**过来：

  ```
  xcopy /E /I "NoneBot资源包路径\static" "Yunzai\plugins\mai-plugin\resources\static"
  ```

  要求复制后存在 `static/mai/`、`static/font/`、`static/data/`、`static/echarts.min.js` 同级结构（与源包零差异）。`static/data/user.db` 是旧用户数据库，可一并复制供迁移（P2 提供导入脚本）；不复制则重新绑定。

- **新用户**：下载静态资源包压缩包（请前往[源项目主页](https://github.com/Yuri-YuzuChaN/nonebot-plugin-maimaidx)进行下载），解压到 `plugins/mai-plugin/resources/`，保证目录结构为 `resources/static/mai/...`。

</details>

代理配置：
国内直连 GitHub 不畅时，把配置项 `assetsRepo` 改填代理前缀地址即可，例如 `https://gh-proxy.com/https://github.com/Temmie0125/mai-plugin-resource-static.git`。

启动时自动检测：曲绘数 < 500 会红字警告并引导用户下载完整资源。缺失单项素材渲染时在线回退（取自落雪游戏资源 `assets2.lxns.net/maimai`，DX 曲 id 先对 10000 取余、宴谱除外；可配 `assetsOnline`，关闭后渲染不联网、缺图一律用本地默认图）。在线图下载后缓存于运行时目录 `data/assets/`，不回写 `resources/` 资源包，资源包跟进更新后自动以本地为准。B50 头部的头像与姓名框切图同样本地优先：资源包内 `mai/icon/<id>.webp`、`mai/plate/<id>.webp`（按收藏品 id 命名，不补零）命中即零网络，缺失才在线取并落盘缓存。

---

## 配置

首次启动自动从 `config/default_config/` 生成 `config/config/` 用户副本：

- `config.yaml`：命令头（`cmdhead`）、双查分器凭据、渲染参数、静态资源包地址与自动更新（`assetsRepo` / `autoUpdateAssets`）、绑定授权消息自动撤回（`autoRecallAuthMsg`，默认开启）、每日自动同步（`autoSync` / `autoSyncTime`）、「什么歌」联网反查（`aliasOnlineQuery`，默认开启；别名服务器访问慢时可关闭，反查只用本地别名库）等，修改后重启生效；
- `banGroup.yaml`：封禁群列表。

**官方 QQBot 适配**（`config.yaml`「官方QQBot适配」组，OneBot 用户无需改动）：

- `quoteReply`（默认开启）：关闭后本插件所有回复不再引用用户消息。官方 QQBot 下带图回复的引用在部分设备（如鸿蒙端）无法显示图片，可关闭规避；
- `qqBotButtons`（默认开启，**仅官方 QQBot 生效**，OneBot 不支持按钮）：B50 / 谱面卡 / 帮助图等业务图回复附带常用命令按钮，图鉴/成绩卡还会把歌曲 id 预填进「查成绩 / 分数线」。点击仅把命令预填进输入框，不自动发送，便于先补参数再发出；按钮发出时图后的文字操作提示（「可使用「#mai theme」…」）会自动省去。

装有 Guoba-Plugin 时可在面板中直接修改以上配置项。

> [!NOTE]
> 使用水鱼 OAuth 绑定时，用户发送 `#mai bind df`，BOT 会返回一条授权链接：打开链接并登录水鱼账号，确认页面上显示的绑定身份后点击「同意授权」，再把**页面给出的确认码发回给 BOT**，绑定即告完成。**OneBot 与官方 QQBot（openid）均可直接绑定，无需先执行 `#mai bind qq`**；绑定身份以本地用户标识（QQ 号或 openid）的摘要定位，不要求提供 QQ 号。确认码形如 `BCDF-GHJK-LMNP`，只能使用一次，且只能由发起绑定的本人回填——这一步确认「点同意的人」和「发起绑定的人」是同一个人，请勿使用或转发他人发来的确认码。绑定关系与授权范围保存在水鱼服务端，BOT只保管应用凭据，不保存任何用户令牌；用户可随时在 https://auth.diving-fish.com/apps 撤销授权。未绑定的 OneBot 用户仍可使用 `#mai b50` 指令（公开 QQ 查询）；官方 QQBot 环境完成 `#mai bind df` 后 B50 也通过 OAuth Bearer 查询。
>
> **从旧版本升级的用户请重新执行一次 `#mai bind df`**：旧流程把链接发出去即算完成、并未向水鱼核对，「绑定过」不等于授权已经建立；现在只有收到确认码并兑换成功才会回「授权完成」。**曾通过 `#mai bind qq` 补充 QQ 后再绑定水鱼的官方 QQBot 用户**：新版本改用 openid 摘要作为绑定身份，需重新执行一次 `#mai bind df`（QQBot 用户的旧映射按 qqid 建立）。

> [!WARNING]
> 水鱼查分器已**全面废弃开发者 token**（源上游 v3.1.5，2026-11-02）：本插件不再发送该凭据，也不再调用 `/dev/*`、`/query/plate` 等旧端点。除未授权时的公开 `#mai b50` 外，其余全量成绩功能（完成表、牌子表、进度、单曲成绩、上分推荐等）**必须 OAuth 授权**。请申请 OAuth 应用并配置 `dfClientId` 与 `dfClientSecret`；未配置或未完成「绑定水鱼」的用户（OneBot）仅可使用 `#mai b50`，官方 QQBot 环境需完成 `#mai bind df` 后使用 B50 与全量成绩。官方 QQBot（openid）环境在完成 OAuth 绑定后，B50 等也会通过 `/query/player` 的 Bearer 令牌查询，同样不依赖 QQ 号。
>
> 您在申请水鱼 OAuth 应用时，请至少勾选「读取你在查分器的资料（Rating、姓名框等）」和「读取你的舞萌 DX 成绩」两项权限。`dfScope` 是绑定时向用户申请的范围（默认只申请「读取你的舞萌 DX 成绩」，Guoba 面板中为多选，多个权限用空格隔开），不能超出您申请应用时获得的权限。权限不足本插件对应功能将无法工作。

> [!NOTE]
> 使用落雪 OAuth 绑定时，可在群聊或私聊发送 `#mai bind lxns`，按提示完成授权后发送授权码或完整回调链接；群聊发起的绑定也可以转到同一 Bot 的私聊完成。若设置 `lxnsBindPrivateOnly=true`，群聊只会提示用户添加 Bot 好友后前往私聊。部分 OneBot 实现无法接收陌生人的私聊消息，因此该选项默认关闭。
>
> 您在申请落雪 OAuth 应用时，OAuth 权限范围请选择前三项，不包括「读取个人API秘钥」。权限不足本插件对应功能将无法工作。
>
> 绑定后还需在落雪查分器「账号设置 → 隐私设置」中开启「允许读取玩家信息」「允许读取谱面成绩」「允许读取历史成绩」三项，否则 BOT 无法获取您的落雪数据（查询被拒时回复中也会给出此引导）。

> [!NOTE]
> 插件带有别名更新推送功能，默认关闭全部群组推送，仅白名单群聊会启用。如有需要请在对应群内使用指令 `#mai push on`（需要管理员或群主）；`#mai push global on` 为全局开关（仅主人）。


## 插件更新

仓库已内置 git 远程（`https://github.com/Temmie0125/mai-plugin`）。主人（超级用户）发送：

- `#mai 更新`：`git pull` 拉取远端更新（本地改动冲突时引导强制更新）；
- `#mai 强制更新`：`git fetch --all --prune` → `reset --hard origin/main` → `clean`，**放弃本地未提交改动**（自动保留 `resources/static/`、`data/`、`config/config/`、`tests/` 等运行产物与用户数据）；
- `#mai download` / `#mai 下载资源`：单独下载或更新静态资源包（即下面自动跟进的那一步，可随时手动执行）。

插件更新成功后会按配置项 `autoUpdateAssets`（默认**开启**）自动检查并更新静态资源包——等同 phi-plugin 更新插件时自动拉曲绘。不需要可在锅巴面板或 `config/config/config.yaml` 里关掉。

更新成功会回执最近提交日志；涉及命令/启动逻辑的改动需**重启 Bot** 生效。

自定义分发：改仓库 remote 即可 `git remote set-url origin <你的仓库地址>`；资源包地址同理，改配置项 `assetsRepo`。

---

## 运行数据

- `data/user.json`：用户绑定与主题（自 NoneBot 版 `user.db` JSON 化）；
- `data/group.json`：群开关（猜歌 / 别名推送，**默认全关**，白名单语义——只有显式开过的群才生效）；
- `data/arcade.json`：机厅人数（`#创建机厅` 后的群内互助上报数据，按群分组，行级合并落盘）；
- `data/music/`：曲库/别名/牌子运行时缓存（`#mai sync` 重建）；
- `data/score/`：玩家成绩缓存（`b50/<用户键>.json` 与 `records/<用户键>.json`，每日本地缓存，`#mai update` 强制刷新）。成绩可再生，故不做备份轮转；解绑**不删除**——文件带数据源戳记，切换数据源即自动判定过期重拉。

曲库默认**每日 05:30 自动同步**一次。主人可随时用 `#mai sync`（别名 `更新曲库` / `数据更新`）手动同步；不需要自动同步就把配置项 `autoSync` 关掉，改为纯手动。

> [!IMPORTANT]
> 若在宿主 `config/config/bot.yaml` 里启用了**定时更新**（`update_cron`）或**间隔更新**（`update_time`），请把本插件的 `autoSyncTime` 与之**错开**，避免同步进行到一半被宿主重启打断。特别注意 `update_time` 是「启动后 N 分钟」的间隔模式，触发时刻**随启动时间浮动**，无法通过选定一个固定时间点来规避——因此本插件的写盘一律采用**原子替换**（先写 `.tmp` 再 rename），被任何来源的重启打断都不会留下截断的缓存文件。

---

## 美术与版权声明（必读）

本插件的卡面布局、切图组合与配色方案**派生自 nonebot-plugin-maimaidx（作者 Yuri-YuzuChaN，https://github.com/Yuri-YuzuChaN/nonebot-plugin-maimaidx） 的美术设计**，仅作信息级还原复用，相关权利归原作者所有，感谢其开源贡献。

- 舞萌DX 相关素材版权归 SEGA 等原权利方所有，素材包由用户自行下载，请于 24 小时内自行删除或支持正版；
- 资源包内字体仅限个人学习研究，禁止商用；

---

## 开发

### 调试数据安全（重要）

- 任何离线脚本/调试驱动若 import `lib/database.js`，**必须**先 `setDataRoot(临时目录)`，
  否则会直接读写真机 `data/`，导致用户绑定凭据被旧快照覆盖（lxns 401 刷新后获取的新 refresh_token
  一旦被旧值回退即不可逆失效，服务端已轮换旧token，无法恢复）。
- `lib/database.js` 已内置三道防护：行级 read-merge-write（磁盘为全集，尊重外部新增/删除）、
  凭据空值不回退（accessToken/refreshToken/friendCode）、写前时间戳备份轮转
  （`user.json.<yyyymmddHHmmss>.bak`，保留最近 10 份，可用于人工回溯）。

```bash
cd plugins/mai-plugin
npm test                    # 纯函数单测（node --test "tests/*.test.js"）
# 渲染冒烟三连（须在 Yunzai 根目录；流程与判定见 docs/visual-acceptance.md）：
cd <Yunzai根>
node plugins/mai-plugin/tests/render-pages.mjs     # JS 出图 → tests/out/*.jpg
node plugins/mai-plugin/tests/refs/make_refs.py    # 源 NoneBot PIL 参照图（需 venv python）
node plugins/mai-plugin/tests/refs/compare.py      # 数值比对报告
# 分数线海报：
node plugins/mai-plugin/tests/render-fsline.mjs    # 渲染冒烟 → tests/out/fsline.png
# 四表算法的对照基准由 tests/refs/gen-fsline-ref.mjs 真跑用户样板生成（fsline_ref.json 已入库，无需样板）
```

上游（nonebot-plugin-maimaidx）的同步进度与处置表见 [docs/upstream-sync.md](docs/upstream-sync.md)——复查上游新提交前先读它的「当前锚点」。

---

## 许可

<details>
<summary>点击展开完整项目许可</summary>
本项目 **mai-plugin** 整体以 **GNU General Public License v3.0（GPL-3.0）** 发布，完整许可证文本见仓库根目录 [`LICENSE`](LICENSE)。你可以在 GPL-3.0 条款下使用、修改和分发本项目；分发修改版、衍生作品或打包产物时，必须按 GPL-3.0 提供相应源代码，保留版权与许可声明，并附带 GPL-3.0 全文。

本项目移植自 [nonebot-plugin-maimaidx](https://github.com/Yuri-YuzuChaN/nonebot-plugin-maimaidx)，该源项目采用 **MIT License**。MIT 许可允许商业或非商业使用，但要求在所有副本或重要部分中保留原始版权声明和 MIT 许可声明。MIT 与 GPLv3 兼容；因此，源自该项目的代码部分在被纳入本项目后，整体按 GPL-3.0 分发，同时其原始 MIT 许可与版权声明继续适用，分发时不得移除。原始 MIT 许可与版权声明收录于 [`MIT-nonebot-plugin-maimaidx.txt`](MIT-nonebot-plugin-maimaidx.txt)。

由于本项目作为 **TRSS-Yunzai** 插件运行，而 TRSS-Yunzai 上游采用 GPL-3.0，为满足 GPL 对衍生/组合作品的开源要求，并避免许可不确定性，本项目选择以 GPL-3.0 开源发布。

分发或修改时，请遵守以下要求：

- 附上仓库根目录 `LICENSE` 中的 GPL-3.0 全文；
- 保留 `MIT-nonebot-plugin-maimaidx.txt` 或等价文件中的 MIT 许可与原始版权声明；
- 标明本项目对 `nonebot-plugin-maimaidx` 的移植、修改关系；
- 若分发二进制、打包资源或其他非源码形式，应按 GPL-3.0 向接收者提供对应源代码；
- 可以商业使用，但不得通过闭源方式规避 GPL-3.0 的源码开放要求；MIT 部分仍需保留署名与许可声明；
- 舞萌DX 相关素材、字体等第三方资源的版权限制，详见上文“美术与版权声明”。

本项目按“现状”提供，不提供任何明示或默示担保。以上内容仅为许可证说明，不构成法律意见；如有疑问，请咨询专业律师。
</details>

---

## 贡献指南

欢迎任何形式的贡献！无论是 Bug 反馈、功能建议，还是代码贡献，都请按照以下流程：

### 提交 Issue

- 请先搜索 [Issues](https://github.com/Temmie0125/mai-plugin/issues) 确认是否已有类似问题
- 使用清晰的标题，并详细描述问题或建议
- 如果涉及报错，请提供完整日志和复现步骤

### Pull Request

1. Fork 本仓库并 clone 到本地
2. 创建新的分支：`git checkout -b feature/your-feature`
3. 提交更改，遵循现有代码风格，确保使用E-S Module
4. 确保插件在 Yunzai 环境下测试通过
5. 发起 [Pull Request](https://github.com/Temmie0125/mai-plugin/pulls)，描述改动内容

---

## 反馈与交流

- **GitHub Issues**：[点击反馈](https://github.com/Temmie0125/mai-plugin/issues)
- **作者 QQ**：1179755948（请备注“舞萌DX插件”）
- **官方群**：481221622（也是Hikari-Bot官方群哦~）
- **Yunzai 社区**：欢迎在官方社区交流使用心得

---

## 贡献者

感谢以下贡献者对本项目做出的贡献:

<a href="https://github.com/Temmie0125/mai-plugin/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Temmie0125/mai-plugin" />
</a>

![Alt](https://repobeats.axiom.co/api/embed/d1d8ee6d3a9f98eae8bc7b20a3fd1c532b643a8d.svg "Repobeats analytics image")

## Star History

<a href="https://www.star-history.com/?repos=temmie0125%2Fmai-plugin&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=temmie0125/mai-plugin&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=temmie0125/mai-plugin&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=temmie0125/mai-plugin&type=date&legend=top-left" />
 </picture>
</a>

---

## 鸣谢

- [Yuri-YuzuChaN/nonebot-plugin-maimaidx](https://github.com/Yuri-YuzuChaN/nonebot-plugin-maimaidx) —— 美术设计与功能蓝本
- [Catrong/phi-plugin](https://github.com/Catrong/phi-plugin) —— Yunzai 侧架构范式参考
- [TRSS-Yunzai](https://github.com/TimeRainStarSky/Yunzai) 团队
