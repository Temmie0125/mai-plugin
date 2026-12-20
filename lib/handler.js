/**
 * 编排层（源 core/handler.py P1 函数子集直译，设计 §5.4）
 * 迁移自 nonebot-plugin-maimaidx（Yuri-YuzuChaN）。
 * P1 范围：getBest50 / drawBest50 / drawPlayData / getMaiWhat / drawChartInfo /
 *          drawSongGlobalData / drawSongList / getRows。
 * 差异：源返回 PIL 图 + MessageSegment，此处返回「回复载荷」——
 *   Buffer | string(错误文案) | [Buffer, string](图 + 附言)，经 picmodle.toSegment 包装发送。
 */
import { mai } from './service.js'
import { DivingFishAPI } from './client/divingfish.js'
import { LxnsAPI, OAuth2 } from './client/lxns.js'
import { MusicNotPlayError, NotMusicRecommendationError } from './client/errors.js'
import * as database from './database.js'
import { effectiveService } from './user.js'
import { Player, serviceDisplay } from './merge/models.js'
import { dfToBest50, dfToPlayer, lxnsToBest50 } from './merge/player.js'
import { dfToPlayresult, lxnsToPlayresult } from './merge/playResult.js'
import { handleErrors } from './handlerError.js'
import { fitBest50 } from './fit.js'
import { variantBest50 } from './variantB50.js'
import { AP_SPEC, repeatSpec } from './variantSpec.js'
import { defaultLevelIndex, simErrorText, simRecord } from './simScore.js'
import * as scoreCache from './scoreCache.js'
import {
  b50View, playDataView, chartInfoView, chartInfoBanquetView,
  songListView, songListPaging, globalDataView, voteListView, suggestView,
  songChartSrc, dxStarIcon, DIFF_BG_NAMES,
} from './render/views.js'
import {
  renderBest50, renderPlayData, renderChartInfo, renderSongList, renderGlobalData,
  renderPanel, renderVoteList, renderFsline, renderSuggest, botName,
} from './render/picmodle.js'
import { buildSuggestList, defaultRatingThreshold } from './suggest.js'
import { computeFsline } from './fsline.js'
import { ratingTableView, plateTableView } from './render/tableViews.js'
import { levelCategoryView, levelPlanView, levelScoreListView, plateProgressView, riseView } from './render/scoreViews.js'
import {
  PLAN_MAP, getRiseScoreList, processLevelProgress, processLevelScoreList, processPlateTable,
  processRatingTableData,
} from './tableData.js'
import { levelPlanHeights, levelScoreListLayout } from './tableLayout.js'
import {
  ACHIEVEMENT_LIST, CATEGORY, COMBO_PLUS, COMBO_SP, DIFFS, RANK_PLUS, SYNC_D_SP, SYNC_PLUS,
  SYNC_SP, VERSION_MAP,
} from './constants.js'
import Config, { head } from './config.js'
import { pyFloat } from './render/textwidth.js'

const logger = global.logger || console

/** 源 handler.py MESSAGE（图后附言）；命令头按配置动态拼接，函数形态供渲染期调用 */
export const MESSAGE = () => {
  const h = head()
  return `可使用「#${h} theme」指令更换主题，「#${h} source」指令更换指定查分器。`
}

/**
 * 水鱼未授权 / 当前环境无法查询时的引导文案。
 * QQBot（openid）环境也能直接 OAuth 绑定水鱼，不再要求先补充 QQ。
 * ⚠️ 本文案与 lib/qqbot.js 的「绑定水鱼/绑定落雪」按钮组按**全文精确匹配**联动
 * （回复载荷等于本文案时按钮一键换组），改动措辞务必两处同步。
 */
export const DF_QQ_HINT = () => {
  const h = head()
  return '当前尚未完成水鱼授权，或当前环境无法按 QQ 公开查询。\n'
    + `※ 推荐发送「#${h} bind df」直接绑定水鱼查分器（OAuth 授权，无需补充 QQ）；\n`
    + `※ 也可发送「#${h} bind lxns」绑定落雪查分器（免 QQ、全功能）；\n`
    + `※ 也可发送「#${h} b50 <水鱼用户名>」以用户名直接查询。`
}

/**
 * 别名申请/投票的 openid 兜底引导
 * 柚子服务端把 `agree_user`/`apply_uid` 当**整数 QQ** 校验（实测官方 QQBot 环境下发 openid
 * 会 422 `int_parsing`），故与 `#mai bind qq` 补充的 `qqid` 复用同一条路。
 */
export const ALIAS_QQ_HINT = () =>
  `别名申请与投票在柚子服务器按 QQ 号记录（当前官方QQBot 环境仅提供 openid）。\n※ 发送「#${head()} bind qq <你的QQ号>」补充游戏 QQ 后即可参与。`

/** user 行内是否可作水鱼 QQ 凭据（纯数字 QQ 环境） */
function hasNumericQq(user) {
  return Number.isInteger(user?.qqid) && user.qqid > 0
}

export { hasNumericQq }

/** 水鱼 OAuth 应用是否已配置（client_id/client_secret 齐全） */
function dfOAuthEnabled() {
  const cfg = Config.getUserCfg('config')
  return Boolean(cfg.dfClientId && cfg.dfClientSecret)
}

/**
 * 水鱼 OAuth 用户标识：稳定用 user.key（OneBot=数字 QQ 串、QQBot=openid），
 * 不随 #mai bind qq 变化；旧数据若只有 qqid 而缺 key（离线构造的 user 对象）时回退 qqid。
 */
function dfSubject(user) {
  if (user?.key != null && String(user.key) !== '') return String(user.key)
  return hasNumericQq(user) ? String(user.qqid) : null
}

/**
 * 水鱼 B50/玩家头部/我的排名用的 API 实例：
 * - 显式 username → 公开用户名查询
 * - 有数字 QQ → 公开 QQ 查询（未绑定也能查；兼容 @他人）
 * - 无数字 QQ（QQBot openid）→ OAuth Bearer（需已配置 OAuth；未授权由错误文案引导 bind df）
 * 返回 null 表示当前环境与配置都不可查，调用方回 DF_QQ_HINT。
 */
function dfB50Api(user, username = null) {
  if (username) return new DivingFishAPI(null, username)
  if (hasNumericQq(user)) return new DivingFishAPI(user.qqid)
  const subject = dfSubject(user)
  if (subject && dfOAuthEnabled()) return new DivingFishAPI({ subject })
  return null
}

// getRows 已下沉到 lib/tableLayout.js（纯几何，便于单测）；此处转出以保持既有导出面
export { getRows } from './tableLayout.js'
export { PLAN_MAP } from './tableData.js'

// =====================================================================
// 绑定编排（源 handler.py bind_lxns / bind_divingfish 直译）
// ⚠️ 不包 handleErrors：异常由命令层按绑定场景两档文案分类（查询期文案表不适用）
// =====================================================================

/** 完成落雪绑定：授权码换 token → oauth 取 friend_code → 整体落库（源 bind_lxns + 优化） */
export async function bindLxns(user, code) {
  const oauth = new OAuth2()
  const token = await oauth.fetchToken(code)
  // userId=null 防 oauth 401 刷新路径把未完成绑定写进库（lxns.js 守卫语义）
  const api = new LxnsAPI(null, token)
  const player = await api.player()
  // 用户键 = user.key（openid 或数字 QQ 原样），勿当数字处理
  database.updateUser(user.key ?? user.qqid, {
    friendCode: player.friend_code,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    // 优化（源插件没有）：绑定完成自动切到该数据源——新用户默认在水鱼源，
    // 不自动切会第一次查分落在未绑定的水鱼上
    service: 'lxns',
  })
  return '授权完成。'
}

/** 好友码格式：纯数字且 ≥12 位（QQ 号 ≤11 位，二者天然不冲突） */
export const isFriendCodeText = s => /^\d{12,}$/.test(String(s ?? '').trim())

/** 好友码绑定：官方 QQBot 无 QQ 号时的引导 */
export const BIND_FC_NO_QQ = () => {
  const h = head()
  return '当前环境读不到 QQ 号，无法自动解析好友码。\n'
    + `※ 发送「#${h} bind fc <好友码>」手动填写，或先用「#${h} bind qq <你的QQ号>」补充 QQ。`
}

/** 好友码绑定：按 QQ 反查不到时的引导 */
export const BIND_FC_NOT_FOUND = () =>
  '未能从落雪解析到你的好友码：可能未在落雪绑定过 QQ，'
  + '或「账号设置 → 隐私设置」里没开「允许读取玩家信息」。\n'
  + `※ 用「#${head()} bind fc <好友码>」手动填写好友码即可。`

/** 落雪三项隐私设置的提示（开发者接口按好友码取数据，缺任一项即 404）—— 与 authorizeMsg 同口径 */
export const LXNS_PRIVACY_HINT = '落雪「账号设置 → 隐私设置」需开启：允许读取玩家信息 / 谱面成绩 / 历史成绩'

/**
 * 绑定落雪好友码（`#mai bind fc [好友码]`）
 *
 * 与 `bind lxns`（OAuth 授权）互补：好友码只要一个数字，绑好后即可查
 * **B50 / AP50 / 单曲成绩卡**（走落雪开发者 API，要求该账号在落雪开启
 * 「允许第三方获取成绩」allow_third_party_fetch_scores）；
 * **全量成绩系**（拟合b50 / 随心配 / 完成表 / 理论列表…）仍必须 OAuth 授权 ——
 * 开发者 API 只给 SimpleScore（无达成率），喂不了那些消费方，见 lib/client/lxns.js:allBest。
 *
 * 不带参数时用 QQ 号调 `/player/qq/{qq}` 自动解析（需开启 allow_third_party_fetch_player）。
 * 绑定成功**自动切到落雪数据源**（与 bind lxns 同款优化）。
 *
 * ⚠️ 不包 handleErrors：异常由命令层按绑定场景分类文案（本文件既有约定）。
 * @returns {Promise<string>} 用户可见文案
 */
export async function bindFriendCode(user, arg = null) {
  const h = head()
  const text = String(arg ?? '').trim()
  let fc
  let how = '手动填写'
  if (text) {
    if (!isFriendCodeText(text)) {
      return '好友码格式不正确：请发送 12 位以上的纯数字。\n'
        + `※ 好友码是游戏侧的长数字（如 123456789012345），与 QQ 号（≤11 位）不同；`
        + `发送「#${h} bind fc」可尝试用 QQ 自动解析。`
    }
    fc = Number(text)
  } else {
    if (!hasNumericQq(user)) return BIND_FC_NO_QQ()
    const info = await new LxnsAPI().player({ qq: user.qqid })
    fc = Number(info?.friend_code)
    if (!(fc > 0)) return BIND_FC_NOT_FOUND()
    how = '按 QQ 解析'
  }

  database.updateUser(user.key ?? user.qqid, { friendCode: fc, service: 'lxns' })
  return [
    `已绑定落雪好友码「${fc}」（${how}），数据源已切到落雪。`,
    '・现在可查：B50 / AP50 / 单曲成绩卡',
    `・前置条件：${LXNS_PRIVACY_HINT}（缺任一项按好友码的接口会 404）`,
    `・拟合b50、随心配、完成表等全量成绩功能仍需发送「#${h} bind lxns」完成一次授权`,
    `※ 解除绑定：「#${h} unbind lxns」`,
  ].join('\n')
}

/** 发起水鱼绑定（服务端 on-behalf；返回 device_authorization 响应供命令层组链接文案） */
export async function bindDivingfish(identity) {
  const { DivingFishOAuth } = await import('./client/divingfishOauth.js')
  return await new DivingFishOAuth().deviceAuthorization(identity)
}

/**
 * 用用户发回的确认码完成水鱼绑定，并核对这次绑定确实落在发起绑定的用户标识上
 * （源 handler.complete_divingfish_binding）。三道检查的后两道：
 * 第一道（会话按用户隔离、码必须由发起人发回）由命令层 waitDfCode 上下文承担。
 * 1. 兑换时把这个用户标识的 subject_ref 一并送上，由水鱼比对发起绑定时提交的那个
 *    ——权威的一道，且对不上时水鱼不会消费掉那串码；
 * 2. 兑换之后再把这个用户标识换一次票，比对账号 sub 是否同一个——兜底的一道：
 *    换不到票说明这个用户标识根本没完成过授权；换到了但对不上说明码属于另一个人。
 * 失败抛 DivingFishBindingMismatchError / DivingFishConfirmationCodeError 等，文案由命令层分档。
 */
export async function completeDivingfishBinding(identity, code) {
  const oauth = await import('./client/divingfishOauth.js')
  const { DivingFishBindingMismatchError, DivingFishNotAuthorizedError } =
    await import('./client/errors.js')
  const redeemed = await new oauth.DivingFishOAuth().redeem(identity, code)
  let accessToken
  try {
    accessToken = await oauth.getAccessToken(identity, { refresh: true })
  } catch (error) {
    // 兑换成功但换不到票：这个用户标识没完成过授权，多半是用了别人转发来的码
    if (error instanceof DivingFishNotAuthorizedError) throw new DivingFishBindingMismatchError()
    throw error
  }
  if (redeemed.sub && oauth.tokenSubject(accessToken) !== redeemed.sub) {
    throw new DivingFishBindingMismatchError()
  }
}

/**
 * 用户落雪凭据（源 get_token）
 *
 * ⚠️ **取库内当前值，而非入参 user 的快照**。`getUserAndAuth` 返回的是
 * `{...row, key}` 副本，凭据定格在命令开始那一刻；而 401 触发的刷新会把新令牌
 * 写回 user.json。落雪的 refresh_token 是**单次使用、刷新即轮换**的
 * （lib/database.js 文件头：「服务端已轮换 → 旧值失效」），因此同一次命令里
 * 若先后构造两个 LxnsAPI 实例，第二个实例若沿用快照就会：
 *   带**已失效的 access_token** 请求 → 401
 *   → 用**已被轮换掉的 refresh_token** 刷新 → 失败 → LXNSOAuthError
 * 真机表现即「落雪绑定用户首次查询拟合b50 报授权错误，而 update 无问题」
 * （update 只是跑在后面、凭据已被前一次失败顺手刷新过）。
 * 受害命令 = 单次调用里构造 ≥2 个实例的三条：拟合b50 / rise / update。
 *
 * @param {object} user 用户行或含凭据的对象；优先按 key/qqid 回库取当前值
 */
export function getToken(user) {
  const key = user?.key ?? user?.qqid
  const row = (key != null ? database.getUser(key) : null) ?? user ?? {}
  return { access_token: row.accessToken ?? null, refresh_token: row.refreshToken ?? null }
}

/**
 * 获取玩家 B50（源 get_best50：username 显式水鱼用户名流 / service 指针流）
 *
 * ⚠️ **零缓存副作用**：本函数是 b50 家族的**唯一拉取原语**，刻意不碰 scoreCache。
 * 真实 B50 的写穿透只发生在 getBest50WithCache（见下），因此将来的
 * FC50 / FC+50 / FDX50 / 随心配b50 等变体走 `getBest50(user, {...})` 时
 * **结构性不可达**写盘路径——这是 D17 护栏的全部威力，勿在此函数内加写盘分支。
 *
 * @returns {Promise<{dfHint:string} | [Player, Best50]}> 后者在 allPerfect=true 时是 **AP50**
 */
export async function getBest50(user, { username = null, allPerfect = false } = {}) {
  if (username || effectiveService(user) !== 'lxns') {
    // openid 环境无数字 QQ：username 显式流或 OAuth Bearer（/query/player 支持 Bearer）可用
    const api = dfB50Api(user, username || null)
    if (!api) return { dfHint: DF_QQ_HINT() }
    const userinfo = await api.queryUserB50()
    return [dfToPlayer(userinfo), dfToBest50(userinfo)]
  }
  const token = getToken(user)
  const api = new LxnsAPI(user.key ?? String(user.qqid ?? ''), token, { friendCode: user.friendCode })
  const player = Player(await api.player())
  // 好友码优先取本次 player() 的返回值；万一它没带上（或为 0），退回**绑定时存下的**那份
  // （bind lxns 会把 friend_code 落库，见 bindLxns）。仍取不到就是 0 —— 由调用方的回退兜底。
  const friendCode = player.friend_code > 0 ? player.friend_code : (user.friendCode ?? 0)
  const obj = allPerfect
    ? await api.ap50(friendCode)
    : await api.best50()
  return [player, lxnsToBest50(obj, mai.totalLevelValueMap)]
}

/**
 * 真实（无任何限定条件）B50 的拉取 + 写穿透
 *
 * ⚠️ **全仓唯一**允许调用 `scoreCache.writeB50` 的函数，因此刻意**不接受任何选项**：
 *   - username   → 数据属于被点名者，写缓存会串号（缓存按请求者键归属）
 *   - allPerfect → 返回的是 AP50，经 lxnsToBest50 转换后与真 B50 **形状完全一致**
 *                  （/bests 与 /bests/ap 同形态、totals 亦各自自洽）⇒ 静默污染缓存
 *   - 将来的 FC50 / FC+50 / FDX50 / 随心配b50 → 必须走 getBest50(user, { ... })，
 *     因本函数不接受选项而**结构性不可达** ⇒ 不可能写进缓存
 * 不变量由 tests/scoreWriteGuard.test.js 锁定：该测试报错时先修架构，再改测试。
 *
 * @returns {Promise<{dfHint:string} | [Player, Best50]>}
 */
export async function getBest50WithCache(user) {
  const result = await getBest50(user)
  if (!Array.isArray(result)) return result          // dfHint 原样上抛
  const [player, best50] = result
  scoreCache.writeB50(user, player, best50)
  return [player, best50]
}

/**
 * 获取游玩成绩全量（源 handler.py:170 get_player_result）
 *
 * ⚠️ 与源的差异：源按 `user.service` 精确分支，此处走 `effectiveService(user)`——
 * 本插件要覆盖 openid/QQ 双协议（openid 环境 user.service 可能未写而实际应走落雪），
 * 与 drawBest50 / drawPlayData 既有口径保持一致。
 *
 * ⚠️ `version` 分支现已**无生产调用方**：版本牌子表/进度原本靠它走 df 轻接口
 * `/query/plate`，现已统一到全量缓存（D7）。**保留不删**——它是 df 侧「只要某个
 * 版本成绩」的唯一手段，留作非目标能力的后路（如将来做版本限定的榜单）。
 * 唯一约束：`version !== null` 的返回是**版本过滤的子集**，属变体数据，
 * **不得**传给 `scoreCache.writeRecords`（见 lib/scoreCache.js 文件头维护须知）。
 *
 * 源 efa55a9（v3.1.5）：水鱼开发者 token 与 `/dev/*`、`/query/plate` 端点废弃，
 * df 分支无论是否给 version 都走 OAuth `/player/records`（version 由服务端筛选）；
 * 未绑定/未授权的用户在此抛 NotAuthorized，由 handlerError 转授权引导文案。
 *
 * @param {object} user user.json 行
 * @param {string[]|null} version DF 版本名列表（仅水鱼；null 时取全部成绩）
 * @returns {Promise<Array|{dfHint:string}>} PlayedResult[]（缺少可用用户标识时返回引导对象）
 */
export async function getPlayerResult(user, version = null) {
  if (effectiveService(user) !== 'lxns') {
    const subject = dfSubject(user)
    if (!subject) return { dfHint: DF_QQ_HINT() }
    // /player/records 为 OAuth-only：凭 user.key 的 subject_ref 换票，不依赖数字 QQ
    const api = new DivingFishAPI({ subject })
    const data = await api.queryUserRecords(version !== null ? { version } : null)
    return dfToPlayresult(data)
  }
  const api = new LxnsAPI(user.key ?? String(user.qqid ?? ''), getToken(user), { friendCode: user.friendCode })
  return lxnsToPlayresult(await api.allBest(), null, mai.totalLevelValueMap)
}

/**
 * 定数与难度字面一律以**当前曲库**为准
 *
 * 缓存里的这两个字段冻结在拉取时刻（df 侧是查分器当时的 ds、lxns 侧是拉取时的
 * totalLevelValueMap 快照），而定数随每日曲库同步变更 ⇒ 直接消费缓存会让
 * `#mai list 13.5` 漏项/多项，也让完成表统计的比较基准与 `mai.totalLevelData` 错位。
 * 故在**缓存出口**统一对齐：缓存文件保持源侧原值（缓存「源当时说了什么」），
 * 消费侧只认「当前曲库怎么定义」。
 *
 * 原地改写入参对象——调用方传的都是刚 JSON.parse 出来的独立对象，故安全；
 * **但 `writeRecords` 之前不得调用**，否则会把曲库值写进缓存、丢掉源侧原值。
 */
function restampLevels(records) {
  for (const r of records) {
    const diff = mai.totalList.byId(r.song_id)?.difficulties?.[r.level_index]
    if (!diff) continue                       // 曲库未收录：保留原值，勿置 0
    r.level_value = diff.level_value ?? r.level_value
    r.level = diff.level ?? r.level
  }
  return records
}

/**
 * 获取全量成绩（**每日首次**策略：当日已有缓存则直接读缓存）
 *
 * @param {object} user
 * @param {{force?: boolean}} [opts] force=true 跳过新鲜度判定强制实时拉取（`#mai update`）
 * @returns {Promise<Array|{dfHint:string}>} PlayedResult[]（缺少可用用户标识时返回引导对象）
 * @throws 拉取失败且无可回退的缓存时向上抛（D9）
 */
export async function getPlayerResultCached(user, { force = false } = {}) {
  const service = effectiveService(user)
  const cached = scoreCache.readRecords(user.key)
  if (!force && scoreCache.isFresh(cached, service)) return restampLevels(cached.records)
  try {
    const result = await getPlayerResult(user)          // 可能是 { dfHint }
    if (result?.dfHint) return result                   // 无可用用户标识：原样上抛引导
    scoreCache.writeRecords(user, result)               // 落盘保持源侧原值（勿先 restamp）
    return restampLevels(result)
  } catch (error) {
    if (!force && cached) {                             // D9：普通查询回退旧缓存
      logger.warn(`[mai-plugin] 全量成绩拉取失败，回退 ${cached.date} 缓存：${error?.message || error}`)
      return restampLevels(cached.records)
    }
    throw error                                         // update（force）与无缓存时照常抛错
  }
}

/**
 * 绘制定数表（源 handler.py:322 draw_rating_table_text）
 * 纯本地渲染：不查分、不鉴权、不联网 —— 未绑定用户同样可用。
 * @param {string} rating 定数字面（"13" / "13+"）
 * @returns {Promise<Buffer|string>} 图 Buffer 或中文错误文案
 */
export async function drawRatingTableText(rating) {
  const levelData = mai.totalLevelData[rating]
  if (!levelData) return '无法识别的定数。'
  const view = ratingTableView({ rating, levelData, levelText: true, botName: botName() })
  return await renderPanel(`table-${rating}`, view)
}

/**
 * 绘制定数完成表（源 handler.py:496 draw_rating_table）
 * 需全量成绩（源 get_player_result(user)，不带 version）
 * 源 efa55a9：plan 从 fc/ap 布尔升级为 CB_SYNC_MAP 状态组（fc/fc+/ap/ap+/fs/fs+/fdx/fdx+），
 * 组内任一状态都算达成；本地全量缓存已含 fs，无需源侧的 fc/fs 服务端预筛。
 * @param {object} user
 * @param {string} rating 定数字面
 * @param {string[]|null} [plan] CB_SYNC_MAP 计划组（null = 普通评级完成表）
 */
export async function drawRatingTable(user, rating, plan = null) {
  return handleErrors(async () => {
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint
    const levelData = mai.totalLevelData[rating]
    if (!levelData) return '无法识别的定数。'
    const { statistics, playedMap } = processRatingTableData(rating, playResult)
    const view = ratingTableView({ rating, levelData, plan, statistics, playedMap, botName: botName() })
    return await renderPanel(`plate-${rating}${plan ? `-${plan[0]}` : ''}`, view)
  })
}

/**
 * 绘制版本称号完成表（源 handler.py:518 draw_plate_table）
 *
 * 数据源统一走全量缓存（D7）：原先 df 侧按版本列表走 `/query/plate` 轻接口，
 * 现与落雪侧口径统一。`VERSION_MAP` 仍用于取 `versionName`（牌子表的曲目清单来源）,
 * 但**不再**把 versionList 传给拉取层。
 * 正确性：`processPlateTable` 内部以「本地牌子表曲目集」为准做 join，
 * 传入全量 records 只是超集，结果与版本过滤版一致（多出的记录会被丢弃）。
 */
export async function drawPlateTable(user, version, plan, page = 1) {
  return handleErrors(async () => {
    const entry = VERSION_MAP[version]
    if (!entry) return '无法识别的定数。'
    const [, versionName] = entry
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint

    const isWu = version === '舞' || version === '霸'
    const remasterIdSet = isWu ? new Set(mai.totalPlateIdList['舞ReMASTER'] ?? []) : null
    const data = processPlateTable({
      version, versionName, isWu, page, plan, playResult,
      plateIdList: mai.totalPlateIdList, totalList: mai.totalList,
    })
    const view = plateTableView({ version, isWu, page, plan, data, remasterIdSet, botName: botName() })
    return await renderPanel(`plate-${version}-${plan}-${page}`, view)
  })
}

/**
 * 绘制牌子完成进度（源 handler.py:549 draw_plate_progress）
 * 与完成表同数据层，但版式为「每难度未完成清单」；page 仅透传（源进度页不使用分页）
 */
export async function drawPlateProgress(user, version, plan, page = 1) {
  return handleErrors(async () => {
    const entry = VERSION_MAP[version]
    if (!entry) return '无法识别的定数。'
    const [, versionName] = entry
    const playResult = await getPlayerResultCached(user)   // D7：与完成表同口径，见 drawPlateTable
    if (playResult?.dfHint) return playResult.dfHint

    const isWu = version === '舞' || version === '霸'
    const data = processPlateTable({
      version, versionName, isWu, page, plan, playResult,
      plateIdList: mai.totalPlateIdList, totalList: mai.totalList,
    })
    const view = plateProgressView({ version, isWu, plan, data, botName: botName() })
    return await renderPanel(`plateprogress-${version}-${plan}`, view)
  })
}

// PLAN_MAP 定义已下沉到 lib/tableData.js（纯函数，便于离线 fixture 复用）；此处转出保持导出面
/** 源 RISE_ACHIEVEMENT_LIST = ACHIEVEMENT_LIST[-4:] */
export const RISE_ACHIEVEMENT_LIST = ACHIEVEMENT_LIST.slice(-4)

/**
 * 等级进度（源 handler.py:621 draw_level_progress）
 * @param {object} user
 * @param {string} level 定数字面
 * @param {string} plan 评价目标（PLAN_MAP 键）
 * @param {'default'|'completed'|'unfinished'|'notplayed'} category
 * @param {number} page
 */
export async function drawLevelProgress(user, level, plan, category = 'default', page = 1) {
  return handleErrors(async () => {
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint

    const { completed, unfinished, notplayed } = processLevelProgress({
      level, plan, playResult, byPlan: mai.totalList.byPlan(level),
    })

    const heights = levelPlanHeights({ category, completed, unfinished, notplayed, page })
    const serviceName = serviceDisplay(effectiveService(user))
    const common = { serviceName, botName: botName() }
    const view = heights.mode === 'plan'
      ? levelPlanView({
        level, plan, completed, unfinished, notplayed, heights,
        cmdHead: Config.getUserCfg('config', 'cmdhead') || 'mai', ...common,
      })
      : levelCategoryView({
        category,
        data: heights.mode === 'notplayed'
          ? notplayed
          : (category === 'completed' ? completed : unfinished),
        heights,
        ...common,
      })
    return await renderPanel(`progress-${level}-${plan}-${category}-${page}`, view)
  })
}

/**
 * 分数列表（源 handler.py:734 draw_level_score_list）
 * 定数据可为**定数字面**（按 level 匹配）或**数值**（按 level_value 匹配），源同款二选一
 */
export async function drawLevelScoreList(user, rating, page = 1) {
  return handleErrors(async () => {
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint

    const list = processLevelScoreList({ rating, playResult })

    const lay = levelScoreListLayout(list.length, page)
    const view = levelScoreListView({
      rating, playResult: list, page: lay.page, endPage: lay.endPage,
      serviceName: serviceDisplay(effectiveService(user)), botName: botName(),
    })
    return await renderPanel(`scorelist-${rating}-${lay.page}`, view)
  })
}

/**
 * 绘制上分推荐（源 handler.py:581 draw_rise_score_list）
 * 旧/新版本两列（sd 走旧版本池、dx 走最近两个版本的新曲池），两列皆空 → NotMusicRecommendationError
 * @param {object} user
 * @param {string|null} level 目标等级
 * @param {number|null} score 目标涨幅
 */
export async function drawRiseScoreList(user, level = null, score = null) {
  return handleErrors(async () => {
    // ⚠️ 原实现写作 `const [player, best50] = await getBest50(user)`：DF 无可用身份时
    // 返回 {dfHint} 对象，数组解构会**抛 TypeError**（守卫 `best50?.dfHint` 因此不可达）。
    // 与 drawBest50 同一处坑，一并按显式判形态修正。
    const best50Result = await getBest50WithCache(user)
    if (!Array.isArray(best50Result)) return best50Result.dfHint
    const [, best50] = best50Result
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint

    const oldRecords = new Map(playResult.map(v => [`${v.song_id}-${v.level_index}`, v]))
    const deps = { totalList: mai.totalList }
    const sd = getRiseScoreList(oldRecords, 'sd', best50.sd, level, score, deps)
    const dx = getRiseScoreList(oldRecords, 'dx', best50.dx, level, score, deps)
    if (!sd.list.length && !dx.list.length) throw new NotMusicRecommendationError()

    const view = riseView({
      sd: sd.list, sdLow: sd.lowestRa, dx: dx.list, dxLow: dx.lowestRa,
      serviceName: serviceDisplay(effectiveService(user)), botName: botName(),
    })
    return await renderPanel('rise', view)
  })
}

/**
 * 推分建议图（docs/推分建议.md）
 * 算法口径见 lib/suggest.js；此处只做编排：B50（Rating + 缓存写穿透）+
 * 全量成绩（每日缓存）→ 纯函数 → 视图 → 渲染。五档皆空 → NotMusicRecommendationError。
 * @param {object} user
 * @param {'avg'|'diff'} mode 推荐方式（diff=定数差值，avg=平均达成率）
 * @param {number|null} targetRating 阈值 Rating（null = 当前 Rating 向上取整到下一 500 档）
 */
export async function drawSuggest(user, mode = 'diff', targetRating = null) {
  return handleErrors(async () => {
    // 与 drawRiseScoreList 同款形态守卫：DF 无可用身份时返回 {dfHint} 对象而非数组
    const best50Result = await getBest50WithCache(user)
    if (!Array.isArray(best50Result)) return best50Result.dfHint
    const [player, best50] = best50Result
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint

    const currentRating = player.rating > 0
      ? player.rating
      : [...best50.sd, ...best50.dx].reduce((sum, r) => sum + (r.rating || 0), 0)
    if (targetRating != null && targetRating < currentRating) {
      return `阈值 Rating（${targetRating}）不能低于当前 Rating（${currentRating}）！`
    }
    const threshold = targetRating ?? defaultRatingThreshold(currentRating)
    const result = buildSuggestList({ totalList: mai.totalList, records: playResult, mode, thresholdRating: threshold })
    if (!result.tiers.some(t => t.rows.length)) throw new NotMusicRecommendationError()

    const view = suggestView({
      tiers: result.tiers, mode, currentRating, thresholdRating: threshold,
      serviceName: serviceDisplay(effectiveService(user)), botName: botName(),
    })
    return await renderSuggest(view)
  })
}

/** 分数线命令的帮助文本（源走 text_to_bytes_io 转图，设计 §6.4 改发文本；命令示例已改成本插件语法） */
export const FSLINE_HELP = [
  '此功能为查找某首歌分数线设计，输出一张分数线成图，',
  '内含「分数线」「DX 等级」「目标评级」「BREAK 等效数量」四张表。',
  '命令格式：#mai fsline [难度色]<曲名|id|别名> [目标达成率]',
  '难度色（绿/黄/红/紫/白）可放在曲名前，也可作为独立词放在曲名后。',
  '例如：#mai fsline 紫799        （只出图）',
  '      #mai fsline 紫799 100    （出图，并附一行该达成率下的容错文本）',
  '      #mai fsline 799 紫 100   （难度色与曲名顺序可互换）',
  '注：四张表均由物量（TAP/HOLD/SLIDE/TOUCH/BREAK 个数）推出，与达成率无关。',
  '以下为「TAP」「GREAT」的对应表：',
  '        GREAT / GOOD / MISS',
  'TAP         1 / 2.5  / 5',
  'HOLD        2 / 5    / 10',
  'SLIDE       3 / 7.5  / 15',
  'TOUCH       1 / 2.5  / 5',
  'BREAK       5 / 12.5 / 25 (外加200落)',
].join('\n')

/**
 * 分数线参数错误文案（按缺失项精确提示，替代笼统的 FSLINE_FORMAT_ERROR）
 * 示例里的 `#mai` 命令头与 FSLINE_HELP 同一约定：写死默认头（cmdhead 可改，但错误文案
 * 跟帮助页一样按默认头举例，避免每次渲染都拼配置）。
 */
export const FSLINE_ARGS_ERRORS = {
  usage: '缺少参数。命令格式：#mai fsline [难度色]<曲名|id|别名> [目标达成率]\n'
    + '难度色（绿/黄/红/紫/白）可放在曲名前或作为独立词放在曲名后，达成率可省略\n'
    + '例如：#mai fsline 紫799 或 #mai fsline 799 紫 100',
  missingQuery: '缺少曲名：难度色后需要 <曲名|id|别名>\n例如：#mai fsline 紫799 或 #mai fsline 799 紫',
  missingColor: '缺少难度色（绿/黄/红/紫/白）：可放在曲名前或作为独立词放在曲名后\n例如：#mai fsline 紫799 或 #mai fsline 799 紫',
}

/** 分数线格式错误文案（源 mai_score.py:171，含 CJK 引号） */
export const FSLINE_FORMAT_ERROR = '格式错误，输入“分数线 帮助”以查看帮助信息'

/**
 * 分数线换算（源 commands/mai_score.py:139-167 的计算与文案）
 *
 * 纯函数，便于单测。**不做除零保护**：源在 brk==0 时抛 ZeroDivisionError 且不在
 * `except (AttributeError, ValueError)` 内 —— 调用方需自行兜底（见 drawFsline 的 handleErrors）。
 *
 * @param {object} song Song
 * @param {number} levelIndex 0..4
 * @param {number} line 目标达成率
 * @returns {string} 结果文本
 */
export function fslineText(song, levelIndex, line) {
  const chart = song.difficulties[levelIndex]
  if (!chart) return FSLINE_FORMAT_ERROR
  const notes = chart.notes ?? {}
  const tap = Math.trunc(notes.tap ?? 0)
  const slide = Math.trunc(notes.slide ?? 0)
  const hold = Math.trunc(notes.hold ?? 0)
  const touch = Math.trunc(notes.touch ?? 0)
  const brk = Math.trunc(notes.brk ?? 0)

  const reduce = 101 - line
  if (reduce <= 0 || reduce >= 101) return FSLINE_FORMAT_ERROR

  const totalScore = tap * 500 + slide * 1500 + hold * 1000 + touch * 500 + brk * 2500
  // ⚠️ 刻意的偏离：源此处 `0.01/brk` 在 brk==0 时抛 ZeroDivisionError，而它**不在**
  // `except (AttributeError, ValueError)` 名单内 → 异常逃逸到 NoneBot 日志、用户得不到任何回复。
  // JS 里 1/0 只是 Infinity（不抛），会渲染出 "Infinity%" 这种脏文案；故显式退化为格式错误文案。
  // （brk > 0 即保证 totalScore >= 2500 > 0，故无需再判 totalScore。）
  if (brk === 0) return FSLINE_FORMAT_ERROR

  const breakBonus = 0.01 / brk
  const break50Reduce = totalScore * breakBonus / 4

  return `${song.song_name}「${DIFFS[levelIndex]}」\n`
    // 源 line 来自 float()，故整值要打 .0（100 → "100.0%"，与 py str(float) 一致）
    + `分数线「${pyFloat(line)}%」\n允许的最多「TAP」「GREAT」数量为\n`
    + `「${(totalScore * reduce / 10000).toFixed(2)}」(每个-${(10000 / totalScore).toFixed(4)}%),\n`
    + `「BREAK」50落(一共「${brk}」个)\n`
    + `等价于「${(break50Reduce / 100).toFixed(3)}」个「TAP」`
    + `「GREAT」(-${(break50Reduce / totalScore * 100).toFixed(4)}%)`
}

/**
 * 分区名的服务端换行 HTML（模板以 {{@ }} 非转义插值，文本段在此转义）
 *
 * 长分区名「niconico & VOCALOID」须在「&」后断行。断点必须**确定**：不由字宽推断
 * （宽度临界值随字体漂移），也不靠页面内脚本拆文本节点 —— Shotium 等无 JS 渲染器
 * 不执行 <script>，整串一行会压到右侧 BPM。故由服务端把 <br> 直接写进数据。
 * 断点取「&」之后的第一个空格并吃掉该空格，两行均无行首/行尾空白。
 *
 * @param {string} genre 分类名（水鱼口径，取值域见 constants.CATEGORY）
 * @param {boolean} canBreak 是否断行（与 genreClass 同一判定：niconico 类）
 * @returns {string} 已转义的 HTML 片段
 */
export function genreHtml(genre, canBreak) {
  const text = String(genre ?? '')
  const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  if (canBreak) {
    const amp = text.indexOf('&')
    const sp = amp === -1 ? -1 : text.indexOf(' ', amp)
    if (sp !== -1) return `${esc(text.slice(0, sp))}<br>${esc(text.slice(sp + 1))}`
  }
  return esc(text)
}

/**
 * 分数线海报视图（prism_plus 版式，算法见 lib/fsline.js）
 *
 * 版式与数据口径照搬用户样板；**四项表只由物量推出**，与达成率无关。
 * @param {object} song Song
 * @param {number} levelIndex 0..4
 */
export function fslineView(song, levelIndex) {
  const chart = song.difficulties?.[levelIndex]
  const notes = chart?.notes ?? {}
  const data = computeFsline({
    tap: notes.tap, hold: notes.hold, slide: notes.slide, touch: notes.touch, break: notes.brk,
  })
  const isNiconico = CATEGORY[song.genre] === 'niconico'
  return {
    coverSrc: songChartSrc(song.song_id),
    song: {
      title: song.song_name,
      artist: song.artist,
      id: song.song_id,
      genre: song.genre,
      // 长分区名（niconico & VOCALOID）在样板里有更紧凑的行高变体
      genreClass: isNiconico ? ' niconicoVOCALOID' : '',
      // 断行在服务端做死（见 genreHtml）：无 JS 渲染器（Shotium）不执行页面内脚本
      genreHtml: genreHtml(song.genre, isNiconico),
      bpm: song.bpm,
      isDx: song.type === 'DX',
    },
    diff: {
      // 与 chart_info / play_info 卡片同一写法：DIFFS 原样（Master / Re:Master），不再全大写
      name: String(DIFFS[levelIndex] ?? ''),
      value: `${chart?.level ?? ''}(${pyFloat(chart?.level_value ?? 0)})`,
      cls: `dif-${DIFF_BG_NAMES[levelIndex] ?? 'basic'}`,
    },
    counts: data.counts,
    scoreRows: data.scoreRows,
    brk: data.brk,
    // 99%/98% 是文字行、5..1 是星徽章图（样板同款分支）——只有星行才去取图标
    dx: data.dx.map(row => {
      const isPercent = String(row.label).endsWith('%')
      return { ...row, isPercent, iconSrc: isPercent ? '' : dxStarIcon(row.label) }
    }),
    rating: data.rating,
    equiv: data.equiv,
  }
}

/**
 * 绘制分数线海报（版式/算法复用用户样板；四表由物量推出）
 * @returns {Promise<Buffer|string>} 图 Buffer 或失败文案
 */
export async function drawFsline(song, levelIndex) {
  return handleErrors(async () => await renderFsline(fslineView(song, levelIndex)))
}

/** 绘制 B50 / AP50（源 draw_best50） */
export async function drawBest50(user, { username = null, allPerfect = false } = {}) {
  return handleErrors(async () => {
    // AP50 走独立管线（水鱼本地算 / 落雪接口优先+失败回退，见 getAp50）。
    // username 流不支持水鱼 AP50（V12）：records 缓存按请求者归属，用户名代查会串号；
    // 该组合由 apps 层拦下并回引导（见 apps/score.js:queryBest50）。
    if (allPerfect && !username) return await drawAp50(user)
    // 真实 B50 → 走唯一写入口；username / allPerfect 两条**变体流**只走原语、不写缓存（D17）。
    // 变体判定放在**调用点**而非原语内部：这样原语可保持无副作用，未来 FC50 等变体
    // 亦只能走 getBest50(user, {...})，结构性不可达写盘。
    const isVariant = Boolean(username) || allPerfect
    const result = isVariant
      ? await getBest50(user, { username, allPerfect })
      : await getBest50WithCache(user)
    // ⚠️ 原实现写作 `const [player, best50] = …` + `best50?.dfHint`：getBest50 在
    // DF 无可用身份时返回的是 **{dfHint} 对象而非数组**，对对象做数组解构会直接
    // **抛 TypeError**（并非静默得到 undefined），故守卫永不生效——该场景下用户收到的
    // 是「发生未知错误」而不是 DF_QQ_HINT 里的引导文案。
    // 必须显式判形态后才解构。
    if (!Array.isArray(result)) return result.dfHint
    const [player, best50] = result
    const isUsername = Boolean(username)
    const view = b50View({
      theme: isUsername ? 'prism_plus' : (user.theme || 'prism_plus'),
      qqid: isUsername ? null : (hasNumericQq(user) ? user.qqid : null),
      player,
      best50,
      serviceName: serviceDisplay(isUsername ? 'df' : effectiveService(user)),
      botName: botName(),
    })
    const image = await renderBest50(view)
    if (typeof image === 'string') return image
    return [image, MESSAGE()]
  })
}

/**
 * 拟合b50 的玩家头部信息（**实时**，且只要 player 半边）
 *
 * 为什么头部实时而非读缓存：图上要展示**真实** DX Rating，必须与查分器当前值一致
 * （当日第一次查询和晚间查询之间 rating 可能变化）。
 * 为什么不顺手写 b50 缓存：df 侧只能整取 b50，一旦在此写盘，「全仓唯一 b50 写点」
 * 这条可审计性即告破（D17），而收益不过是省一次后续查询——要刷缓存请发 `#mai b50`。
 *
 * @returns {Promise<{dfHint:string} | {player:object}>}
 */
async function getPlayerHeader(user) {
  if (effectiveService(user) !== 'lxns') {
    const api = dfB50Api(user)
    if (!api) return { dfHint: DF_QQ_HINT() }
    const userinfo = await api.queryUserB50()
    return { player: dfToPlayer(userinfo) }
  }
  const api = new LxnsAPI(user.key ?? String(user.qqid ?? ''), getToken(user), { friendCode: user.friendCode })
  return { player: Player(await api.player()) }   // 只调 player，不调 best50（省一次请求）
}

/**
 * 拟合b50 的数据装配（拆分出来便于离线单测 drawFitBest50 的降级分支）
 * @returns {Promise<{dfHint:string} | {empty:true} | {player:object, best50:object, fitTotal:number, candidates:number}>}
 */
export async function getFitBest50(user) {
  const head = await getPlayerHeader(user)
  if (head.dfHint) return { dfHint: head.dfHint }

  const records = await getPlayerResultCached(user)
  if (records?.dfHint) return { dfHint: records.dfHint }

  const { best50, fitTotal, candidates } = fitBest50(records, { totalList: mai.totalList })
  if (candidates === 0) return { empty: true }
  return { player: head.player, best50, fitTotal, candidates }
}

/** 绘制拟合 B50（版式复用 b50View 的 fit 模式；头部为真实值，成绩为拟合值） */
export async function drawFitBest50(user) {
  return handleErrors(async () => {
    const data = await getFitBest50(user)
    if (data.dfHint) return data.dfHint
    if (data.empty) return '未找到可参与拟合排序的成绩。'
    return await renderB50Like({
      user, player: data.player, best50: data.best50, fit: true, fitTotal: data.fitTotal,
    })
  })
}

/**
 * `#mai update`：刷新并缓存**本人**的 b50 + 全量成绩（D6 仅本人）
 *
 * ① 走 getBest50WithCache（唯一写点）→ 落 b50 缓存
 * ② getPlayerResultCached(force) → 强制实时并落 records 缓存（D9：失败不回退，语义就是要新鲜）
 * 回复中的「拟合总分」刻意不在此计算——避免把半套拟合管线塞进 update，引导用户发拟合b50。
 */
export async function updatePlayerCache(user) {
  return handleErrors(async () => {
    const result = await getBest50WithCache(user)
    if (!Array.isArray(result)) return result.dfHint
    const [player, best50] = result

    const records = await getPlayerResultCached(user, { force: true })
    if (records?.dfHint) return records.dfHint   // ①已挡同条件，此处仅防御

    return [
      `已更新并缓存（数据源：${serviceDisplay(effectiveService(user))}）`,
      `・B50：DX Rating ${player.rating}（B35 ${best50.sd_total} + B15 ${best50.dx_total}）`,
      `・全量成绩：${records.length} 条`,
      `※ 今日内拟合b50/完成表等将直接使用本次缓存；拟合总分另见「#${head()} 拟合b50」`,
    ].join('\n')
  })
}

// =====================================================================
// 随心配变体（设计《b50扩展实现设计.md》§4-§6）
//
// 变体一律：**只读 records 缓存 + 实时头部 + 出图**，零写盘 —— b50 缓存的唯一写点
// 仍是 getBest50WithCache（D17）。头部实时而非读缓存：图上要展示真实 DX Rating，
// 必须与查分器当前值一致（与拟合b50 同款理由，见 getFitBest50 注释）。
// =====================================================================

/** 变体出图的公共段（**私有**，不进导出面；拟合b50 亦复用） */
async function renderB50Like({ user, player, best50, variantLabel = null, variantLabelTail = null, fit = false, fitTotal = 0 }) {
  const view = b50View({
    theme: user.theme || 'prism_plus',
    qqid: hasNumericQq(user) ? user.qqid : null,
    player,
    best50,
    fit,
    fitTotal,
    variantLabel,
    variantLabelTail,
    serviceName: serviceDisplay(effectiveService(user)),
    botName: botName(),
  })
  const image = await renderBest50(view)
  if (typeof image === 'string') return image
  return [image, MESSAGE()]
}

/** 变体空结果文案（歌50 与「全Xb50」的措辞不同） */
function emptyVariantText(spec) {
  if (spec?.mode === 'repeat') return '未找到该曲目的成绩。'
  return `没有符合「${spec?.label ?? ''}」条件的成绩。`
}

/**
 * 随心配变体（FC50/单刷50/东方50/全13b50…）：按 spec 过滤全量成绩后重排 B50
 * @param {object} user
 * @param {object} spec lib/variantSpec.js 的变体规格
 * @returns {Promise<Buffer|string|[Buffer,string]|{dfHint:string}>}
 */
export async function drawVariantBest50(user, spec) {
  return handleErrors(async () => {
    const records = await getPlayerResultCached(user)
    if (records?.dfHint) return records.dfHint
    const head = await getPlayerHeader(user)
    if (head.dfHint) return head.dfHint

    const { best50, candidates } = variantBest50(records, spec, { totalList: mai.totalList })
    if (candidates === 0) return emptyVariantText(spec)
    return await renderB50Like({ user, player: head.player, best50, variantLabel: spec.label })
  })
}

/**
 * `#mai 歌50 [难度色]<歌曲> [模拟参数…]`：整张 B50 全是同一首歌（该谱重复填充 B35+B15，V1）
 *
 * 两条路径：
 * - **真实**（没给模拟参数）：默认难度取该曲**玩家已有成绩里 rating 最高**的那一条
 *   （需求原文「不指定则取该歌曲的最高 Rating」；一条成绩都没有 → 回「未找到该曲目的成绩」）。
 * - **模拟**（给了达成率或评级，规格见 lib/simScore.js）：由曲库 + 模拟参数**合成**一条成绩，
 *   **完全不读 records** —— 未指定难度色时取该曲定数最高的谱面，没打过的曲也能模拟。
 *   因此 `getPlayerResultCached` 的消费方计数不变（`tests/scoreWriteGuard.test.js` 的绊线）。
 *
 * 两条路径都要真实头部：图上大数字 DX Rating 与玩家名按 V9 口径恒为真实值。
 *
 * @param {object} song Song
 * @param {number|null} levelIndex 难度色下标；null = 按上面两条路径各自的规则取默认
 * @param {object|null} sim lib/simScore.js 的模拟规格；null = 走真实成绩
 */
export async function drawSong50(user, song, levelIndex = null, sim = null) {
  return handleErrors(async () => {
    let li = levelIndex
    let list = []
    let record = null
    let labelTail = null   // 模拟参数：横幅里**不可被截断**的尾段

    if (sim) {
      li = li ?? defaultLevelIndex(song)
      if (li == null) return `「${song.song_name}」没有可用于模拟的谱面。`
      const chart = song.difficulties?.[li] ?? {}
      const built = simRecord({
        song,
        levelIndex: li,
        // 定数刻意与图上那一行（whiledraw 读 totalLevelValueMap）同源 ⇒ 显示与算分必然自洽
        levelValue: mai.totalLevelValueMap?.[`${song.song_id}-${li}`] ?? chart.level_value,
        dxMax: chart.dx_score,
        sim,
      })
      if (built.error) return simErrorText(built.error, { cmdHead: head() })
      record = built.record
      labelTail = `· 模拟 ${built.summary}`
    } else {
      const records = await getPlayerResultCached(user)
      if (records?.dfHint) return records.dfHint
      list = records ?? []
      if (li == null) {
        const mine = list.filter(r => r.song_id === song.song_id)
        if (!mine.length) return emptyVariantText({ mode: 'repeat' })
        li = mine.reduce((a, b) => (b.rating > a.rating ? b : a)).level_index
      }
    }

    // ⚠️ 局部量叫 hdr 而非 head：本函数要用模块级 head()（命令头）拼错误文案，
    //    同名会因 TDZ 让 head() 直接抛 ReferenceError。
    const hdr = await getPlayerHeader(user)
    if (hdr.dfHint) return hdr.dfHint

    const spec = repeatSpec({ song_id: song.song_id, level_index: li }, `歌50 · ${song.song_name}`, record)
    const { best50, candidates } = variantBest50(list, spec, { totalList: mai.totalList })
    if (candidates === 0) return emptyVariantText(spec)
    return await renderB50Like({
      user, player: hdr.player, best50, variantLabel: spec.label, variantLabelTail: labelTail,
    })
  })
}

/**
 * AP50 的数据装配（拆分出来便于离线单测回退分支，与 getFitBest50 同款）
 *
 * 两条路径：
 * - **落雪**：先用 `/bests/ap` 接口（实时、权威）；**失败则回退本地全量计算**。
 *   为什么要回退：该接口属**开发者 API**，要求玩家账号开启 `allow_third_party_fetch_scores`
 *   且以 friend_code 定位，任一不满足都会 404 —— 真机实测（2026-09-15）用户只拿到一句
 *   「未找到落雪查分器相关资源」。而 OAuth 的 `/scores`（本人授权即可读）藏着同样的信息，
 *   足以算出同一张 AP50 ⇒「接口优先 + 失败回退」既保住实时性，又不会让功能整条不可用。
 * - **水鱼**：没有 AP50 接口，直接本地算（设计 §5 / V4）。
 *
 * 本地算一律取每日本地缓存（与 table/plate/拟合b50 同口径，`#mai update` 可刷新）；头部实时。
 * @returns {Promise<{dfHint:string} | {empty:true} | {player:object, best50:object, source:'lxns-api'|'local'}>}
 */
/** AP50 空结果文案（与随心配变体的措辞一致） */
export const AP50_EMPTY_TEXT = '还没有符合条件的成绩（AP / AP+）。'

export async function getAp50(user) {
  if (effectiveService(user) === 'lxns') {
    try {
      // 接口流：不写任何缓存（D17 护栏 —— allPerfect 是变体，只能走原语 getBest50）
      const result = await getBest50(user, { allPerfect: true })
      if (!Array.isArray(result)) return result            // dfHint 原样上抛
      const [player, best50] = result
      return { player, best50, source: 'lxns-api' }
    } catch (error) {
      /**
       * ⚠️ `404 score not found` 是**空结果**，不是故障：实测「没有任何 AP 成绩的玩家」查 AP50
       * 就会拿到它（好友码有效时不会是 400，见 lib/client/lxns.js:_handleError）。
       * 直接回空结果文案——既不该去拉全量白跑一趟，也不该打 warn 让运维以为接口坏了。
       */
      if (error?.status === 404 && error?.apiMessage === 'score not found') return { empty: true }

      logger.warn(
        `[mai-plugin] 落雪 AP50 接口失败，回退本地全量计算`
        + `（${error?.name || 'Error'}${error?.status ? ` HTTP ${error.status}` : ''}`
        + `${error?.apiMessage ? ` ${error.apiMessage}` : ''}`
        + `${error?.url ? ` @ ${error.url}` : ''}）：${error?.message || error}`
        + '\n※ 常见原因：账号未开启落雪「账号设置 → 隐私设置」的读取权限，或网络/令牌异常',
      )
    }
  }

  const head = await getPlayerHeader(user)
  if (head.dfHint) return { dfHint: head.dfHint }
  const records = await getPlayerResultCached(user)
  if (records?.dfHint) return records.dfHint

  const { best50, candidates } = variantBest50(records, AP_SPEC, { totalList: mai.totalList })
  if (candidates === 0) return { empty: true }
  return { player: head.player, best50, source: 'local' }
}

/** 绘制 AP50（水鱼全走本地；落雪接口优先、失败回退，见 getAp50） */
async function drawAp50(user) {
  const data = await getAp50(user)
  if (data.dfHint) return data.dfHint
  // 「从来没 AP 过」是常见情形（接口 404 与本地 0 条都走这里），文案要说清是**条件**不满足
  if (data.empty) return AP50_EMPTY_TEXT
  return await renderB50Like({ user, player: data.player, best50: data.best50, variantLabel: AP_SPEC.label })
}

/**
 * 列表族（理论 / 新歌 / 旧版本，设计 §6 / V20 / V26 / V28）
 *
 * 三张列表只差「过滤条件 + 页脚标题 + saveId」，故共用一条管线；
 * 排序**刻意偏离** processLevelScoreList 的「达成率降序」——理论值恒为 101%、时间筛选下
 * 达成率也不代表水平，统一按 Rating 降序（同 Rating 用 song_id 升序锁确定序）。
 */
const LIST_PRESETS = {
  theory: { title: '理论', saveId: 'theory', match: r => r.achievements >= 101 },
  new: { title: '新歌', saveId: 'newsong', match: (r, song) => song?.isnew === true },
  old: { title: '旧版本', saveId: 'oldsong', match: (r, song) => song?.isnew === false },
}

/** 列表预设键（apps 层解析后传入；未知键回文案） */
export const LIST_PRESET_KEYS = Object.keys(LIST_PRESETS)

export async function drawFilteredScoreList(user, presetKey, page = 1) {
  return handleErrors(async () => {
    const preset = LIST_PRESETS[presetKey]
    if (!preset) return '无法识别的列表类型。'
    const playResult = await getPlayerResultCached(user)
    if (playResult?.dfHint) return playResult.dfHint

    const list = (playResult ?? [])
      .filter(r => preset.match(r, mai.totalList.byId(r.song_id)))
      .sort((a, b) => (b.rating - a.rating) || (a.song_id - b.song_id))
    if (!list.length) return `未找到「${preset.title}」成绩。`

    const lay = levelScoreListLayout(list.length, page)
    const view = levelScoreListView({
      rating: preset.title,
      playResult: list,
      page: lay.page,
      endPage: lay.endPage,
      serviceName: serviceDisplay(effectiveService(user)),
      botName: botName(),
    })
    return await renderPanel(`${preset.saveId}-${lay.page}`, view)
  })
}

/** 绘制单曲游玩成绩（源 draw_play_data） */
export async function drawPlayData(user, song) {
  return handleErrors(async () => {
    let playResult
    if (effectiveService(user) !== 'lxns') {
      const subject = dfSubject(user)
      if (!subject) return DF_QQ_HINT()
      const api = new DivingFishAPI({ subject })
      // 源 efa55a9：单曲成绩不再走 /dev/player/record，改 OAuth /player/records 服务端筛选
      const data = await api.queryUserRecords({ song_id: song.song_id })
      if (!data || data.length === 0) throw new MusicNotPlayError()
      playResult = dfToPlayresult(data, song)
    } else {
      const token = getToken(user)
      const api = new LxnsAPI(user.key ?? String(user.qqid ?? ''), token, { friendCode: user.friendCode })
      let songType
      if (song.song_id < 10000) songType = 'standard'
      else if (song.song_id < 100000) songType = 'dx'
      else songType = 'utage'
      const data = await api.songBests(song.song_id % 10000, songType)
      if (!data || data.length === 0) throw new MusicNotPlayError()
      playResult = lxnsToPlayresult(data, song, mai.totalLevelValueMap)
    }

    const view = playDataView({
      theme: user.theme || 'prism_plus',
      song,
      playResult,
      serviceName: serviceDisplay(effectiveService(user)),
      botName: botName(),
    })
    const image = await renderPlayData(view)
    if (typeof image === 'string') return image
    return [image, MESSAGE()]
  })
}

/** 随机推分曲目（源 get_mai_what：按 B35/B15 末位 rating 随段推荐） */
export async function getMaiWhat(user) {
  return handleErrors(async () => {
    const result = await getBest50WithCache(user)
    if (!Array.isArray(result)) return null // DF 无可用身份 → 无推荐可给，静默
    const [, best50] = result
    const r = Math.floor(Math.random() * 2)
    let ra = 0
    let ignore = []
    if (r === 0) {
      if (best50.sd.length) {
        ignore = best50.sd.filter(m => m.achievements < 100.5).map(m => m.song_id)
        ra = best50.sd[best50.sd.length - 1].rating
      }
    } else if (best50.dx.length) {
      ignore = best50.dx.filter(m => m.achievements < 100.5).map(m => m.song_id)
      ra = best50.dx[best50.dx.length - 1].rating
    }
    if (ra !== 0) {
      const ds = Math.round((ra / 22.4) * 10) / 10
      let musicList = mai.totalList.filter({ level_value: [ds, ds + 1] })
      musicList = musicList.filter(m => !ignore.includes(m.song_id))
      if (!musicList.length) return null
      return musicList[Math.floor(Math.random() * musicList.length)]
    }
    return null
  })
}

/**
 * 曲目图鉴「拟合上涨」用的 B50：优先读缓存（**仅要求数据源匹配**，不限时长，D4），
 * 未命中则实时拉一次（走唯一写点，顺带落盘）。
 *
 * 异常在此吞掉并返回 null —— 图鉴的拟合上涨只是提示性信息，b50 拉不到时应静默降级、
 * 照常出卡（与改造前 `try { … } catch { calc = false }` 行为等价，且更安静）。
 *
 * @returns {Promise<object|null>} Best50 | null（无数据 / dfHint / 拉取失败）
 */
export async function getB50ForCalc(user) {
  const cached = scoreCache.readB50(user.key)
  if (scoreCache.isServiceMatch(cached, effectiveService(user))) return cached.best50
  try {
    const result = await getBest50WithCache(user)
    // getBest50 在 DF 无可用身份时返回 {dfHint} 对象 → 必须是 null 而非 undefined
    return Array.isArray(result) ? result[1] : null
  } catch {
    return null
  }
}

/** 绘制谱面信息卡（源 draw_chart_info：含用户 B50 拟合上涨计算；宴谱走专用卡） */
export async function drawChartInfo(song, user = null) {
  return handleErrors(async () => {
    if (song.song_id < 100000) {
      let calc = false
      let isFull = false
      let bestList = []
      let theme
      if (user != null) {
        theme = user.theme
        // D4：优先读 b50 缓存（不限时长），未命中兜底实时拉一次并回写缓存。
        // 拉不到 / dfHint 一律返回 null ⇒ 降级为不显示拟合上涨，卡片照出
        // （与改造前 `try { … } catch { calc = false }` 行为等价，且更安静）。
        const best50 = await getB50ForCalc(user)
        if (best50) {
          calc = true
          if (song.isnew) {
            bestList = best50.dx
            isFull = bestList.length === 15
          } else {
            bestList = best50.sd
            isFull = bestList.length === 35
          }
        }
      } else {
        theme = 'prism_plus'
      }
      const view = chartInfoView({ song, calc, isFull, bestList, theme, botName: botName() })
      const image = await renderChartInfo(view)
      if (typeof image === 'string') return image
      return [image, MESSAGE()]
    }

    const view = chartInfoBanquetView({ song, botName: botName() })
    const image = await renderChartInfo(view)
    if (typeof image === 'string') return image
    return [image, MESSAGE()]
  })
}

/** 全服统计饼图 + 统计文本（源 draw_song_global_data + mai_score.py ginfo 附言） */
export async function drawSongGlobalData(song, levelIndex) {
  return handleErrors(async () => {
    const view = globalDataView({ song, levelIndex })
    const image = await renderGlobalData(view)
    if (typeof image === 'string') return image
    return [image, view.text]
  })
}

// =====================================================================
// RA 排行（源 handler.py draw_rating_ranking + mai_base.py my_rating_ranking 直译）
// 列表页源走 text→PNG，本插件按 §6.4 文本规范改宿主合并转发/分段（apps 层决定载体）
// =====================================================================

export function fmtRankTime(date = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ` +
    `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
}

/** 拉取 df 全服 RA 排行（已按 ra 降序） */
export async function getRatingRanking() {
  const api = new DivingFishAPI()
  const rows = await api.ratingRanking()
  return { time: fmtRankTime(), rows }
}

/** 用户名精确名次文本（源 name 分支；lowercase 匹配全表） */
export function rankNameText({ rows, time, name }) {
  const found = rows.findIndex(r => r.username.toLowerCase() === String(name).toLowerCase())
  if (found >= 0) {
    return `截止至「${time}」玩家「${rows[found].username}」\n` +
      `在查分器已注册用户 RA 排行第「${found + 1}」位`
  }
  return `未在查分器排行榜前「${rows.length}」名中找到玩家「${name}」`
}

/** 列表页文本与分页元信息（源 per_page=50 / clamp / No.%02d / 页脚） */
export function rankListText({ rows, time, page = 1 }) {
  const perPage = 50
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage))
  const p = Math.max(1, Math.min(page, totalPages))
  const start = (p - 1) * perPage
  const slice = rows.slice(start, start + perPage)
  const header = `截止至「${time}」，查分器已注册用户 RA 排行：\n`
  const lines = slice.map((r, i) => `No.${String(start + i + 1).padStart(2, '0')}.「${r.ra}」 ${r.username}`)
  const footer = `\n第「${p} / ${totalPages}」页，共「${rows.length}」名玩家`
  return { text: header + lines.join('\n') + footer, page: p, totalPages, perPage }
}

/** 我的排名（源 mai_base my_rating_ranking：/query/player 取 username → 全表精确等值匹配） */
export async function myRatingRankingText(user) {
  // 兼容旧调用（直接传数字 QQ）
  if (typeof user === 'number') user = { qqid: user }
  const api = dfB50Api(user)
  if (!api) return DF_QQ_HINT()
  const userinfo = await api.queryUserB50()
  const username = userinfo.username
  const { time, rows } = await getRatingRanking()
  const idx = rows.findIndex(r => r.username === username)
  if (idx < 0) return '未在查分器排行榜中找到您的记录。'
  return `您的Rating为「${rows[idx].ra}」，排名第「${idx + 1}」名`
}

/**
 * 投票列表排序（**`#N` 编号口径的唯一来源**）
 *
 * 服务端返回顺序未必稳定，而 `#N` 必须在「看图」与「投票」两次独立请求之间指向同一行
 * （两次都会重新 `getStatus()`），故两侧都套用这一个确定性排序：先 song_id 升序、再 tag 升序。
 * 改这里等于改编号口径，务必同步 `apps/song.js:voteAlias` 的解析。
 */
export function sortVotes(votes) {
  return [...(votes ?? [])].sort(
    (a, b) => (a.song_id - b.song_id) || String(a.tag).localeCompare(String(b.tag)),
  )
}

/**
 * 绘制别名投票列表（复用曲目列表版式；源 `mai_alias.py:125-155` 的 text_to_bytes_io 已废除，
 * 但投票行带曲绘信息，出图比转发文本可读得多 ⇒ 保留出图形态）
 * @param {Array} votes 已由 `sortVotes` 排好序的投票数组（编号即此序）
 */
export async function drawVoteList(votes, page = 1) {
  return handleErrors(async () => {
    const { page: p, totalPage, slice } = songListPaging(votes.length, page)
    const view = voteListView({
      votes: votes.slice(slice[0], slice[1]),
      page: p,
      totalPage,
      startIndex: slice[0], // 跨页连续编号：第 2 页从 15 起
      botName: botName(),
    })
    return await renderVoteList(view)
  })
}

/** 绘制曲目列表（源 draw_song_list：14 曲/页，2 列卡片） */
export async function drawSongList(songs, page = 1) {
  return handleErrors(async () => {
    const { page: p, totalPage, slice } = songListPaging(songs.length, page)
    const view = songListView({
      songs: songs.slice(slice[0], slice[1]),
      page: p,
      totalPage,
      botName: botName(),
    })
    return await renderSongList(view)
  })
}
