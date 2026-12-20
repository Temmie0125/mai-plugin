/**
 * 水鱼查分器客户端（源 core/clients/divingfish/client.py 直译，设计 §7.1）
 * 迁移自 nonebot-plugin-maimaidx（Yuri-YuzuChaN）。
 * 源 efa55a9（v3.1.5）：开发者 token 与 /dev/*、/query/plate 端点全面废弃——
 * 一切成绩查询统一走 OAuth GET /player/records（筛选由服务端完成）；
 * B50（POST /query/player）仍支持公开 qq/username 查询，也支持 Bearer 令牌
 * （无 qq/username 时按令牌定位用户，供 QQBot openid 等无数字 QQ 场景使用）。
 * 未 OAuth 绑定的用户此后只能用 b50（index.js 启动警告已提示）。
 */
import Config from '../config.js'
import { ApiClient } from './http.js'
import { getAccessToken } from './divingfishOauth.js'
import {
  DivingFishNotAuthorizedError,
  DivingFishTokenDisableError,
  DivingFishTokenError,
  DivingFishTokenNotFoundError,
  DivingFishTooManyRequestsError,
  DivingFishUserDisabledQueryError,
  DivingFishUserNotFoundError,
  UnknownError,
  UserNotExistsError,
} from './errors.js'

const PROXY_URL = 'https://proxy.yuzuchan.site'
const BASE_URL = 'https://maimai.diving-fish.com/api/maimaidxprober'

const logger = global.logger || console

/**
 * 成绩查询筛选条件（源 RecordsQueryRequest 字段；undefined 项不上送）
 * @typedef {object} RecordsQuery
 * @property {number} [song_id] 单曲 ID
 * @property {string} [level] 等级字面（"13" / "13+"）
 * @property {number} [level_index] 难度下标
 * @property {number} [ds] 定数
 * @property {string|string[]} [fc] 达标类型（"fc"/"fcp"/"ap"/"app"）
 * @property {string|string[]} [fs] 同步类型（"fs"/"fsp"/"fsd"/"fsdp"）
 * @property {string} [plate] 牌子名
 * @property {string[]} [version] 版本名列表
 */

export class DivingFishAPI extends ApiClient {
  /**
   * @param {number|string|object|null} qqid 数字 QQ（公开查询用）；或 options 对象
   * @param {string|null} [username] 水鱼用户名（公开查询用）
   * @param {string|null} [subject] OAuth 用户标识（应用侧 user.key：数字 QQ 串或 openid）
   *
   * 身份用法：
   * - { qqid } / 位置参数 qqid：公开接口按 QQ 查询（B50 / 玩家头部 / 我的排名）
   * - { username } / 第二个位置参数：公开接口按水鱼用户名查询
   * - { subject }：OAuth 授权身份（/player/* 与 OAuth 模式 /query/player 只用它换票）
   */
  constructor(qqid = null, username = null, subject = null) {
    if (qqid && typeof qqid === 'object') {
      ({ qqid = null, username = null, subject = null } = qqid)
    }
    const cfg = Config.getUserCfg('config')
    const oauthEnabled = Boolean(cfg.dfClientId && cfg.dfClientSecret)
    // username 查询走公开接口，不做 OAuth；否则 subject 缺省取 qqid 字符串（兼容旧调用）
    const oauthSubject = username ? null : (subject ?? (qqid != null ? String(qqid) : null))
    super({
      baseUrl: cfg.proberProxy ? `${PROXY_URL}/maimaidxprober` : BASE_URL,
      timeout: 180000,
    })
    this.oauth = oauthEnabled && oauthSubject != null
    /** OAuth 身份（数字 QQ 字符串或 openid；username 查询为 null） */
    this.subject = oauthSubject
    this.qqid = qqid
    this.username = username
    /** 无 qq/username、只能靠 OAuth Bearer 定位用户（QQBot openid 环境） */
    this.oauthOnly = oauthEnabled && qqid == null && !username && oauthSubject != null
    /** 查询载体：qq 或 username（互斥，源构造器语义）；OAuth-only 时为空 */
    this.json = {}
    if (qqid) this.json.qq = qqid
    if (username) {
      this.json.username = username
      delete this.json.qq
    }
  }

  /**
   * 代用户请求（源 client.py _request_oauth）：每次调用现取 5 分钟缓存令牌注入
   * Bearer——构造期不注入，缓存会过期失效；查询成功后的头部残留与源同款（实例级粘滞）
   */
  async _requestOAuth(method, endpoint, kwargs = {}) {
    if (this.subject == null) throw new DivingFishTokenNotFoundError()
    const token = await getAccessToken(this.subject)
    // 写实例头（源 self.headers 粘滞语义）：401 重试时 _onUnauthorized 换新头能覆盖旧值；
    // 若放进 kwargs.headers，http.js 合并时 kwargs 优先，会带着过期令牌重试第二次
    this.headers = { ...(this.headers || {}), Authorization: `Bearer ${token}` }
    return await this._request(method, endpoint, kwargs)
  }

  /** 401 钩子（http.js 自动单次重试）：oauth 分支丢弃缓存强制换新，非 oauth 放行 _handleError */
  async _onUnauthorized() {
    if (!this.oauth || this.subject == null) return false
    const token = await getAccessToken(this.subject, { refresh: true })
    this.headers = { ...(this.headers || {}), Authorization: `Bearer ${token}` }
    return true
  }

  async _handleError(resp) {
    if (resp.status === 200) return
    if (resp.status === 400) {
      // 400 错误体在 message/msg 字段，源 _handle_400 文案分流
      let error = {}
      try { error = await resp.json() } catch { /* 保持空体 */ }
      this._handle400(error)
      return
    }
    if (resp.status === 401) throw new DivingFishTokenError()
    if (resp.status === 403) {
      /**
       * 403 的来源，用户可见文案完全不同，按端点/凭据区分：
       * ・`/query/*` 公开查询（不带任何凭据，见 queryUserB50）：目标用户没开「允许他人查询」→ 403。
       * ・`/player/*` 代用户端点：源 efa55a9 后**必然携带 Bearer**（成绩查询已 OAuth-only），
       *   403 即令牌没覆盖该权限（授权被撤销或范围不足）→ 确实该报未授权。
       * ・`/query/player` 携带 Bearer（oauthOnly）：403 可能是令牌缺 scope（未授权档）
       *   或用户未同意用户协议（公开查询档），按响应体文案细分。
       */
      const url = String(resp.url || '')
      let detail = ''
      try { detail = (await resp.text()).slice(0, 200) } catch { /* 无响应体 */ }
      logger.warn(`[mai-plugin] 水鱼 403：${url || '(未知 URL)'}（oauth=${this.oauth}）${detail ? `｜${detail}` : ''}`)
      if (url.includes('/player/')) throw new DivingFishNotAuthorizedError()
      if (this.oauthOnly && /access token|缺少权限/i.test(detail)) throw new DivingFishNotAuthorizedError()
      throw new DivingFishUserDisabledQueryError()
    }
    if (resp.status === 429) throw new DivingFishTooManyRequestsError()
    throw new UnknownError()
  }

  _handle400(error) {
    const msg = error.message || error.msg
    if (msg != null) {
      if (msg === 'no such user') throw new DivingFishUserNotFoundError()
      if (msg === 'user not exists') throw new UserNotExistsError()
      if (msg === '开发者token有误') throw new DivingFishTokenError()
      if (msg === '开发者token被禁用') throw new DivingFishTokenDisableError()
      if (msg === '请先联系水鱼申请开发者token') throw new DivingFishTokenNotFoundError()
    }
    throw new UnknownError()
  }

  /** 曲目数据 */
  async musicData() {
    return await this._request('GET', '/music_data')
  }

  /** 单曲全服统计 */
  async chartStats() {
    return await this._request('GET', '/chart_stats')
  }

  /**
   * 玩家 B50：
   * - 有 qq/username：公开查询（POST /query/player，无需授权）
   * - 仅 subject（openid 环境）：带 Bearer 令牌，请求体不带 qq/username，
   *   查询对象由令牌决定（官方 API 文档 3.1.7：/query/player 支持 Bearer）
   */
  async queryUserB50() {
    this.json.b50 = true
    if (this.oauthOnly) {
      return await this._requestOAuth('POST', '/query/player', { json: this.json })
    }
    if (this.qqid == null && this.username == null) {
      throw new DivingFishTokenNotFoundError()
    }
    return await this._request('POST', '/query/player', { json: this.json })
  }

  /**
   * 用户成绩查询（源 efa55a9 后的唯一成绩端点，OAuth-only GET /player/records）
   *
   * 旧版的三条路（qq 模式 GET /dev/player/records、POST /dev/player/record、
   * /query/plate）随开发者 token 一并废弃，故只保留 OAuth 通道；筛选走 params，
   * 服务端完成后只返回命中的成绩（含 records 包裹层，此处解包）。
   * @param {RecordsQuery|null} [query] 筛选条件；null/缺省 = 全量成绩
   * @returns {Promise<Array>} records 原始条目（Record 形状，含 level_label）
   */
  async queryUserRecords(query = null) {
    // undefined 项不上送（源 model_dump(exclude_none=True)）
    const params = query
      ? Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined))
      : undefined
    const result = await this._requestOAuth('GET', '/player/records', { params })
    return result?.records ?? []
  }

  /** 查分器 RA 排行（按 ra 降序） */
  async ratingRanking() {
    const result = await this._request('GET', '/rating_ranking')
    return result
      .map(u => ({ username: u.username, ra: u.ra }))
      .sort((a, b) => b.ra - a.ra)
  }
}
