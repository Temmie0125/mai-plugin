/**
 * 交互体验优化单测：
 * ① 口语「XX有什么别名」：id/曲名/别名反查别名列表（含 id 与空格可省）；
 * ② 「您要找的是不是」文本多选列表在 QQBot 下写成 Markdown 蓝色指令链
 *    （mqqapi://aio/inlinecmd，点击只填输入框不自动发送）；OneBot 保持纯文本。
 */
import { test, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

if (!global.logger) {
  const base = console.log.bind(console)
  global.logger = new Proxy(base, {
    get(t, p) {
      if (p in console) return console[p].bind(console)
      return (...a) => a.join(' ')
    },
  })
}

const service = await import('../lib/service.js')
const database = await import('../lib/database.js')
const { AliasList } = await import('../lib/merge/aliasList.js')
const {
  MaiAliasSay, MaiSong, songCandidateLines, resolveAliasTargets,
} = await import('../apps/song.js')
const { commandLink } = await import('../lib/qqbot.js')

const SONGS = [
  { song_id: 799, song_name: 'QZKago Requiem', difficulties: [] },
  { song_id: 30, song_name: 'ネコ日和。', difficulties: [] },
  { song_id: 10030, song_name: 'ネコ日和。', difficulties: [] },
]
const YUZU = [
  { song_id: 799, name: 'QZKago Requiem', alias: ['茄子', 'qz'] },
  { song_id: 30, name: 'ネコ日和。', alias: ['同名', 'ネコ日和'] },
  { song_id: 10030, name: 'ネコ日和。', alias: ['同名'] },
]

let root
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-interact-'))
  service.setDataRoot(root)
  database.setDataRoot(root)
  await database.load()
  const byId = id => SONGS.find(s => s.song_id === id) ?? null
  service.mai.ready = true
  service.mai.totalList = {
    root: SONGS,
    byId,
    byName: name => SONGS.find(s => s.song_name === name) ?? null,
    filter: ({ title } = {}) => SONGS.filter(s =>
      title == null || s.song_name.toLowerCase().includes(String(title).toLowerCase())),
  }
  service.mai.totalAliasList = AliasList.fromJSON(
    YUZU.map(a => ({ song_id: a.song_id, song_name: a.name, alias: [...a.alias] })),
  )
})

after(() => {
  service.setDataRoot(path.resolve('data'))
  database.setDataRoot(path.resolve('data'))
})

const mkSay = () => {
  const inst = new MaiAliasSay()
  const replies = []
  inst.reply = async m => replies.push(String(m))
  return { inst, replies }
}
const fakeE = (msg, extra = {}) => ({
  msg,
  user_id: 'u1',
  reply: async () => {},
  ...extra,
})

// ===== ① 口语「XX有什么别名」 =====

test('口语规则命中：曲名 / 纯 id / id+数字（空格可省）/ 别称 / 问号', () => {
  const reg = new RegExp(new MaiAliasSay().rule[0].reg)
  for (const msg of [
    '茄子有什么别名',
    '799有什么别名',
    'id 799有什么别名',
    'id799有什么别名',
    'ID 799 有什么别称？',
    ' 茄子有什么别名？ ',
  ]) {
    assert.match(msg, reg, `应命中：${msg}`)
  }
  for (const msg of [
    '有什么别名',
    '茄子有什么别名吗',
    '茄子是啥歌',
    '#mai alias 茄子',
  ]) {
    assert.doesNotMatch(msg, reg, `不应命中：${msg}`)
  }
})

test('口语「有什么别名」：别名/曲名/id 三种反查都出同一曲的别名列表', async () => {
  for (const msg of ['茄子有什么别名', 'QZKago Requiem有什么别名', '799有什么别名', 'id 799有什么别名', 'id799有什么别名']) {
    const { inst, replies } = mkSay()
    const handled = await inst.aliasSay(fakeE(msg))
    assert.equal(handled, true, `${msg} 应消费消息`)
    assert.match(replies[0], /「799」QZKago Requiem/, `${msg} 应命中 799`)
    assert.match(replies[0], /别名：茄子、qz/, `${msg} 应列出别名`)
  }
})

test('口语「有什么别名」：未命中时给可见错误而非静默', async () => {
  const { inst, replies } = mkSay()
  await inst.aliasSay(fakeE('不存在的曲有什么别名'))
  assert.match(replies[0], /未找到「不存在的曲」对应的曲目或别名/)
})

test('resolveAliasTargets：id 前缀空格可选', () => {
  assert.deepEqual(resolveAliasTargets('id 799').map(s => s.song_id), [799])
  assert.deepEqual(resolveAliasTargets('id799').map(s => s.song_id), [799])
  assert.deepEqual(resolveAliasTargets('799').map(s => s.song_id), [799])
  assert.deepEqual(resolveAliasTargets('茄子').map(s => s.song_id), [799])
  assert.deepEqual(resolveAliasTargets('QZKago Requiem').map(s => s.song_id), [799])
})

// ===== ② QQBot Markdown 蓝色指令链 =====

test('commandLink：生成 mqqapi inlinecmd 蓝色链接，enter=false 只填输入框；方括号转全角', () => {
  const link = commandLink('「100001」[協]Test', '#mai song 100001')
  assert.equal(
    link,
    '[「100001」［協］Test](mqqapi://aio/inlinecmd?command=%23mai%20song%20100001&enter=false&reply=false)',
  )
  // 点击只预填、不自动发送
  assert.match(link, /enter=false/)
  assert.doesNotMatch(link, /enter=true/)
})

test('songCandidateLines：QQBot 为蓝色指令链（命令 #mai song <id>），OneBot 保持纯文本', () => {
  const songs = [SONGS[0]]
  const qq = songCandidateLines(songs, { adapter_name: 'QQBot' })[0]
  assert.match(qq, /^\[「799」\s+QZKago Requiem\]\(mqqapi:\/\/aio\/inlinecmd\?command=%23mai%20song%20799&enter=false&reply=false\)$/)
  const onebot = songCandidateLines(songs, { adapter_name: 'OneBotv11' })[0]
  assert.equal(onebot, '「799」   QZKago Requiem')
  assert.doesNotMatch(onebot, /mqqapi/)
})

test('检索文本多选列表：未触发图片列表（≤5）时 QQBot 输出蓝色链接 + 「您要找的是不是」', async () => {
  const inst = new MaiSong()
  const replies = []
  inst.reply = async m => replies.push(m)
  const e = fakeE('#mai search ネコ日和。', { adapter_name: 'QQBot' })
  await inst.search(e)
  const msg = replies[0]
  assert.equal(typeof msg, 'string')
  assert.match(msg, /您要找的是不是：/)
  assert.match(msg, /\[「30」\s+ネコ日和。\]\(mqqapi:\/\/aio\/inlinecmd\?command=%23mai%20song%2030&enter=false&reply=false\)/)
  assert.match(msg, /\[「10030」\s+ネコ日和。\]\(mqqapi:\/\/aio\/inlinecmd\?command=%23mai%20song%2010030&enter=false&reply=false\)/)

  // OneBot 同场景保持纯文本，不带 markdown 链接
  const inst2 = new MaiSong()
  const replies2 = []
  inst2.reply = async m => replies2.push(m)
  await inst2.search(fakeE('#mai search ネコ日和。', { adapter_name: 'OneBotv11' }))
  assert.match(replies2[0], /「30」\s+ネコ日和。/)
  assert.doesNotMatch(replies2[0], /mqqapi/)
})

test('什么歌多 aliases 文本列表：QQBot 同样输出蓝色链接', async () => {
  const inst = new MaiSong()
  const replies = []
  inst.reply = async m => replies.push(String(m))
  await inst.whatIs(fakeE('同名是什么歌', { adapter_name: 'QQBot' }))
  assert.match(replies[0], /找到2个相同别名的曲目/)
  assert.match(replies[0], /command=%23mai%20song%2030&enter=false&reply=false/)
  assert.match(replies[0], /command=%23mai%20song%2010030&enter=false&reply=false/)
})
