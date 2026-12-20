/**
 * 曲目检索模糊匹配单测（lib/fuzzy.js + apps/song.js 接入）
 *
 * 口径参照 phi-plugin `fuzzysongsnick`：Jaro-Winkler ≥ 0.85、相似度降序、
 * 按曲目 id 去重、完全命中（归一后相同）时不再附带低分候选。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

if (!global.logger) {
  const base = console.log.bind(console)
  global.logger = new Proxy(base, {
    get(t, p) {
      if (p in console) return console[p].bind(console)
      return (...a) => a.join(' ')
    },
  })
}

const { jaroWinklerDistance, fuzzySearchSongs, FUZZY_THRESHOLD } = await import('../lib/fuzzy.js')

test('jaroWinklerDistance：phi 同口径归一、完全相同与低相似拒收', () => {
  assert.equal(jaroWinklerDistance('ハッピーシンセサイザ', 'ハッピーシンセサイザ'), 1)
  // 仅标点差异 → 归一后完全相同
  assert.equal(jaroWinklerDistance('ネコ日和。', 'ネコ日和'), 1)
  // 多打一个长音（日文曲名常见错假名）仍高于默认阈值
  assert.ok(jaroWinklerDistance('ハッピーシンセサイザー', 'ハッピーシンセサイザ') >= FUZZY_THRESHOLD)
  assert.ok(jaroWinklerDistance('マトリョーシカ', 'マトリョシカ') >= FUZZY_THRESHOLD)
  // 完全不相关 / 空串
  assert.ok(jaroWinklerDistance('完全に違う曲名', 'True Love Song') < FUZZY_THRESHOLD)
  assert.equal(jaroWinklerDistance('', 'x'), 0)
  assert.equal(jaroWinklerDistance('   ', 'x'), 0)
})

test('fuzzySearchSongs：完全命中只返回该曲、孤儿别名行跳过、按 id 去重', () => {
  const songs = [
    { song_id: 1, song_name: 'ネコ日和。' },
    { song_id: 2, song_name: 'ネコ日和とは' },
  ]
  const totalList = {
    root: songs,
    byId: id => songs.find(s => s.song_id === id) ?? null,
  }
  const totalAliasList = {
    root: [
      { song_id: 999, alias: ['ネコ日和'] }, // 曲库不存在的孤儿行
      { song_id: 1, alias: ['ネコ日和'] },   // 与标题重复命中，应去重
    ],
  }
  assert.deepEqual(
    fuzzySearchSongs('ネコ日和', { totalList, totalAliasList }).map(s => s.song_id),
    [1],
    '归一后完全命中（相似度 1）时不再附带低分候选，且孤儿行不进入候选',
  )
})

test('fuzzySearchSongs：阈值以下为空；结果保持曲库对象', () => {
  const songs = [{ song_id: 3, song_name: 'ジングルベル' }]
  const totalList = { root: songs, byId: id => songs.find(s => s.song_id === id) ?? null }
  assert.deepEqual(fuzzySearchSongs('完全无关系', { totalList, totalAliasList: { root: [] } }), [])
  const hit = fuzzySearchSongs('ジングルベルー', { totalList, totalAliasList: { root: [] } })
  assert.equal(hit.length, 1)
  assert.equal(hit[0], songs[0])
})

test('parseSongQuery：日文曲名打错假名走模糊兜底（source=fuzzy）', async (t) => {
  const { parseSongQuery } = await import('../apps/song.js')
  const { mai } = await import('../lib/service.js')
  if (!mai.ready) await mai.init({ network: false }).catch(() => false)
  if (!mai.ready) return t.skip('无 data/music 曲库缓存，跳过真实曲库断言')

  // 多打一个长音：标题子串 0 命中，模糊匹配命中 SD/DX 两行
  const fuzzy = parseSongQuery('ハッピーシンセサイザー')
  assert.equal(fuzzy.source, 'fuzzy')
  assert.ok(fuzzy.result.some(s => s.song_id === 44), '应命中 SD 行')
  assert.ok(fuzzy.result.some(s => s.song_id === 10044), '应命中 DX 行')

  // 精确标题仍走原有通道（该曲标题同时被别名库收录时走 alias，否则走 title），不改变原有行为
  const exact = parseSongQuery('ハッピーシンセサイザ')
  assert.ok(['title', 'alias'].includes(exact.source))
  assert.ok(exact.result.some(s => s.song_id === 44))

  // 前缀过滤不受影响
  assert.equal(parseSongQuery('定数14').source, 'filter')

  // 别名反查也有模糊兜底
  const { resolveAliasTargets } = await import('../apps/song.js')
  assert.ok(resolveAliasTargets('ハッピーシンセサイザー').some(s => s.song_id === 44))
})

test('parseSongQuery：带空格的模糊标题也保留页码解析', async (t) => {
  const { parseSongQuery } = await import('../apps/song.js')
  const { mai } = await import('../lib/service.js')
  if (!mai.ready) await mai.init({ network: false }).catch(() => false)
  if (!mai.ready) return t.skip('无 data/music 曲库缓存')

  // 模糊兜底发生在标题解析之后，尾部数字仍作为页码（不混进模糊查询词）
  const r = parseSongQuery('炎歌 -ほむらうた 2')
  assert.equal(r.page, 2)
})
