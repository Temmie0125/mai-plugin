/**
 * 曲名模糊匹配（参照 phi-plugin `model/game/fCompute.js:jaroWinklerDistance`
 * 与 `model/game/getInfo.js:fuzzysongsnick`）
 *
 * 用途：曲目检索在精确/子串匹配落空时兜底，让日文曲名打错部分假名（多/少一个长音、
 * 促音、浊点等）仍能命中。与 phi 同口径：
 * - 先 trim，去掉空白与常见标点、转小写；完全相同（含仅标点差异）直接 1；
 * - Jaro 距离 > 0.7 才叠加 Winkler 前缀加成（前缀最多 4 字符，p=0.1）；
 * - 阈值默认 0.85（phi `fuzzysongsnick` 默认值）；
 * - 结果按相似度降序、按曲目 id 去重；若存在相似度 1 的命中，则只保留相似度 1 的
 *   （phi `if (result[0].dis == 1 && i.dis < 1) break` 同语义）。
 */
export const FUZZY_THRESHOLD = 0.85

/** phi-plugin 同款标点/空白归一（保持逐字符一致，勿随意增删字符类） */
const PUNCT_RE = /[\s~`!@#$%^&*()\-=_+\[\]「」『』{}|;:'",<.>/?！￥…（）—【】、；‘’：“”，《。》？↑↓←→]/g

/** 与 phi-plugin 完全一致的 Jaro-Winkler 相似度（0-1） */
export function jaroWinklerDistance(s1, s2) {
  s1 = String(s1 ?? '').trim()
  s2 = String(s2 ?? '').trim()
  if (s1 === s2) return 1

  s1 = s1.replace(PUNCT_RE, '').toLowerCase()
  s2 = s2.replace(PUNCT_RE, '').toLowerCase()
  if (s1.length === 0 || s2.length === 0) return 0
  if (s1 === s2) return 1

  let m = 0
  const range = Math.floor(Math.max(s1.length, s2.length) / 2) - 1
  const s1Matches = new Array(s1.length)
  const s2Matches = new Array(s2.length)

  for (let i = 0; i < s1.length; i++) {
    const low = i >= range ? i - range : 0
    const high = i + range <= s2.length - 1 ? i + range : s2.length - 1
    for (let j = low; j <= high; j++) {
      if (s1Matches[i] !== true && s2Matches[j] !== true && s1[i] === s2[j]) {
        ++m
        s1Matches[i] = s2Matches[j] = true
        break
      }
    }
  }
  if (m === 0) return 0

  let k = 0
  let nTrans = 0
  for (let i = 0; i < s1.length; i++) {
    if (s1Matches[i] !== true) continue
    let j = k
    for (; j < s2.length; j++) {
      if (s2Matches[j] === true) {
        k = j + 1
        break
      }
    }
    if (s1[i] !== s2[j]) ++nTrans
  }

  let weight = (m / s1.length + m / s2.length + (m - nTrans / 2) / m) / 3
  if (weight > 0.7) {
    let l = 0
    while (l < 4 && s1[l] === s2[l]) ++l
    weight += l * 0.1 * (1 - weight)
  }
  return weight
}

/**
 * 模糊检索曲目：对别名与曲名分别算 Jaro-Winkler，返回相似度降序的 Song[]。
 * 曲库中不存在的孤儿别名行会被跳过（与 pickSong 同口径）。
 * @param {string} query 用户输入
 * @param {{totalList?: object, totalAliasList?: object, threshold?: number}} [deps]
 * @returns {Array} 曲目对象数组
 */
export function fuzzySearchSongs(query, {
  totalList,
  totalAliasList,
  threshold = FUZZY_THRESHOLD,
} = {}) {
  const mic = String(query ?? '').trim()
  if (!mic) return []

  /** @type {{id:number, dis:number}[]} */
  const result = []
  const consider = (id, text) => {
    const dis = jaroWinklerDistance(mic, text)
    if (dis >= threshold) result.push({ id, dis })
  }

  for (const row of totalAliasList?.root ?? []) {
    for (const alias of row.alias ?? []) consider(row.song_id, alias)
  }
  for (const song of totalList?.root ?? []) {
    consider(song.song_id, song.song_name)
  }
  if (!result.length) return []

  result.sort((a, b) => b.dis - a.dis)
  const topScore = result[0].dis
  const byId = typeof totalList?.byId === 'function'
    ? id => totalList.byId(id)
    : id => (totalList?.root ?? []).find(s => s.song_id === id)

  const seen = new Set()
  const songs = []
  for (const { id, dis } of result) {
    // phi 同语义：存在完全命中（归一后相同）时，不再附带相似度更低的候选
    if (topScore === 1 && dis < 1) break
    if (seen.has(id)) continue
    const song = byId(id)
    if (!song) continue
    seen.add(id)
    songs.push(song)
  }
  return songs
}
