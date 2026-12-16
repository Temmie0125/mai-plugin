/**
 * 算分函数（源 core/utils/calc.py 逐函数直译，设计 §5.2）
 * 迁移自 nonebot-plugin-maimaidx（Yuri-YuzuChaN）。浮点取整用 Math.floor 对齐 Python math.floor。
 */
import { ACHIEVEMENT_LIST, BASE_RA_SPP } from './constants.js'

export function getBaseRa(achievements) {
  for (let i = 0; i < ACHIEVEMENT_LIST.length; i++) {
    if (achievements < ACHIEVEMENT_LIST[i]) return BASE_RA_SPP[i]
  }
  return BASE_RA_SPP[BASE_RA_SPP.length - 1]
}

/**
 * 今日舞萌运势哈希（源 core/tool.py qqhash 逐位直译，勿改动否则同人不同签）
 * @param {number} qq
 * @param {Date} [date] 日期注入口（默认当前时间；单测锁值用固定日期）
 */
export function qqhash(qq, date = new Date()) {
  const days = date.getDate() + 31 * (date.getMonth() + 1) + 77
  // Python int 为任意精度；QQ 号与 days 均在 2^53 内，乘积可能溢出——用 BigInt 对齐再截断
  return Number((BigInt(days) * BigInt(qq)) >> 8n)
}

/**
 * DX 评分星星数量（dx 为 dx 分数百分比）
 * 边界为 `<`（源 246bbd8 修复）：恰好压线 85/90/93/95/97% 判高一档，官方口径
 */
export function dxStar(dx) {
  if (dx < 85) return 0
  if (dx < 90) return 1
  if (dx < 93) return 2
  if (dx < 95) return 3
  if (dx < 97) return 4
  return 5
}

/**
 * 是否达成 AP / AP+（`fc` 字段的 ap / app 两态，均享受单曲 Rating +1）
 * @param {string|null|undefined} fc
 */
export function isAllPerfect(fc) {
  if (typeof fc !== 'string') return false
  const v = fc.toLowerCase()
  return v === 'ap' || v === 'app'
}

/**
 * 计算底分/评价（源 compute_rating 三态重载合一）
 *
 * 2027（CiRCLE）起 AP / AP+ 单曲 Rating 额外 +1（取整后直接加 1，AP 与 AP+ 同额；
 * FC/FC+ 无加成）。由调用方传入成绩的 `fc` 状态（或显式 `ap: true`）才会加成——
 * 仅凭达成率无法区分 AP 与非 AP（非 AP 也可能超过 100.5%）。
 *
 * @param {number} ds 定数
 * @param {number} achievement 达成率
 * @param {{onlyrate?: boolean, israte?: boolean, fc?: string|null, ap?: boolean}} opts
 *   onlyrate → 只返回评价字符串；israte → 返回 [底分, 评价]；
 *   fc → 成绩连击状态（'ap' / 'app' 触发 +1）；ap → 直接指定 AP 加成
 */
export function computeRating(ds, achievement, { onlyrate = false, israte = false, fc = null, ap = false } = {}) {
  let baseRating
  let rate
  if (achievement < 50) { baseRating = 7.0; rate = 'D' }
  else if (achievement < 60) { baseRating = 8.0; rate = 'C' }
  else if (achievement < 70) { baseRating = 9.6; rate = 'B' }
  else if (achievement < 75) { baseRating = 11.2; rate = 'BB' }
  else if (achievement < 80) { baseRating = 12.0; rate = 'BBB' }
  else if (achievement < 90) { baseRating = 13.6; rate = 'A' }
  else if (achievement < 94) { baseRating = 15.2; rate = 'AA' }
  else if (achievement < 97) { baseRating = 16.8; rate = 'AAA' }
  else if (achievement < 98) { baseRating = 20.0; rate = 'S' }
  else if (achievement < 99) { baseRating = 20.3; rate = 'Sp' }
  else if (achievement < 99.5) { baseRating = 20.8; rate = 'SS' }
  else if (achievement < 100) { baseRating = 21.1; rate = 'SSp' }
  else if (achievement < 100.5) { baseRating = 21.6; rate = 'SSS' }
  else { baseRating = 22.4; rate = 'SSSp' }

  let rating = Math.floor(ds * (Math.min(100.5, achievement) / 100) * baseRating)
  if (ap || isAllPerfect(fc)) rating += 1

  if (israte) return [rating, rate]
  if (onlyrate) return rate
  return rating
}
