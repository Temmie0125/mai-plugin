/**
 * merge 层单测（设计 §5.3/§十三-3：id 分段与 %10000 规则禁简化，用真实缓存样例锁 schema）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { MusicList } from '../lib/merge/musicList.js'
import { AliasList } from '../lib/merge/aliasList.js'
import { mergeMusicData, mergeAliasData } from '../lib/merge/merge.js'
import { Song, PlayedResult } from '../lib/merge/models.js'
import { CATEGORY, LXNS_GENRE_CN } from '../lib/constants.js'
import { dfToPlayresult, lxnsFormatResult } from '../lib/merge/playResult.js'
import { dfToBest50, dfToPlayer, lxnsToBest50 } from '../lib/merge/player.js'

const STATIC_DATA = path.resolve('resources/static/data')

test('真实缓存 JSON 载入与索引（schema 强一致）', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(STATIC_DATA, 'merge_music_data.json'), 'utf8'))
  const list = MusicList.fromJSON(raw)
  assert.ok(list.root.length > 1000, `曲库量异常：${list.root.length}`)

  // SD 曲（id<10000）与 DX 曲（10000≤id<100000）分段
  const sd = list.byId(8)
  assert.equal(sd.song_name, 'True Love Song')
  assert.equal(sd.type, 'SD')
  assert.equal(sd.difficulties.length, 4)

  const dx = list.root.find(s => s.song_id >= 10000 && s.song_id < 100000)
  assert.equal(dx.type, 'DX')

  // 宴谱（≥100000）特有字段
  const utage = list.root.find(s => s.song_id >= 100000)
  assert.equal(utage.genre, '宴会場')
  assert.ok(utage.difficulties.length >= 1)
  assert.ok('kanji' in utage && 'is_buddy' in utage)

  // 定数映射与 byName/byPlan/byLevelList
  const byName = list.byName(sd.song_name)
  assert.equal(byName.song_id, 8)
  const plan14 = list.byPlan('14')
  assert.ok(plan14.size > 10)
  const levelData = list.byLevelList()
  assert.ok(Object.keys(levelData).includes('14'))
})

test('filter：标题/定数区间/类型过滤（源语义）', () => {
  const list = MusicList.fromJSON(JSON.parse(fs.readFileSync(path.join(STATIC_DATA, 'merge_music_data.json'), 'utf8')))
  // 标题子串（lower）
  const title = list.filter({ title: 'true love' })
  assert.ok(title.some(s => s.song_id === 8))
  // 定数区间
  const ds = list.filter({ level_value: [13.9, 14.0] })
  assert.ok(ds.length > 10)
  for (const s of ds) {
    assert.ok(s.difficulties.some(d => d.level_value >= 13.9 && d.level_value <= 14.0))
  }
  // all_diff=false 裁剪 difficulties
  const trimmed = list.filter({ level_value: [14.9, 15.0], all_diff: false })
  assert.ok(trimmed.every(s => s.difficulties.every(d => d.level_value >= 14.9)))
  // 类型
  const dxOnly = list.filter({ type: 'DX', title: 'true love' })
  assert.equal(dxOnly.length, 0)
})

test('merge：DF id 直入 / LXNS id 分段（10000 内 SD+10000、UTAGE 保留）', () => {
  const dfList = [{
    id: '8',
    title: 'True Love Song',
    type: 'SD',
    ds: [5.0, 7.0],
    level: ['5', '7'],
    // ⚠️ 夹具必须与真实 DF 响应同形：charts[n].notes 是**位置数组**而非对象
    // （SD 4 项 [tap,hold,slide,brk] / DX 5 项 [tap,hold,slide,touch,brk]）。
    // 曾经这里写成对象，照着有 bug 的实现写夹具，于是「notes 全归零」一直没被测出来。
    charts: [
      { notes: [63, 23, 8, 2], charter: '-' },
      { notes: [60, 20, 10, 2], charter: '-' },
    ],
    basic_info: { title: 'True Love Song', artist: 'Kai', genre: '舞萌', bpm: 150, from: 'maimai', is_new: false },
  }]
  const lxnsList = {
    songs: [{
      id: 8,
      title: 'True Love Song',
      artist: 'Kai',
      genre: '舞萌',
      bpm: 150,
      version: 10000,
      difficulties: {
        standard: [
          { type: 'standard', difficulty: 0, level: '5', level_value: 5.0, note_designer: '-', version: 10000, notes: { total: 96, tap: 63, hold: 23, slide: 8, touch: 0, brk: 2 } },
          { type: 'standard', difficulty: 1, level: '7', level_value: 7.0, note_designer: '-', version: 10000, notes: { total: 92, tap: 60, hold: 20, slide: 10, touch: 0, brk: 2 } },
        ],
        dx: [
          { type: 'dx', difficulty: 0, level: '7', level_value: 7.7, note_designer: '-', version: 10000, notes: { total: 100, tap: 70, hold: 20, slide: 6, touch: 0, brk: 4 } },
        ],
      },
    }],
    genres: [],
    versions: [{ id: 1, title: '舞萌DX', version: 10000 }],
  }
  const { list, levelValueMap } = mergeMusicData({ divingFishList: dfList, lxnsList, statsMap: {} })
  // DF 主记录 + LXNS DX 追加为 10008
  assert.ok(list.byId(8))
  const dxSong = list.byId(8 + 10000)
  assert.ok(dxSong, 'LXNS dx 分段未落位 id+10000')
  assert.equal(dxSong.type, 'DX')
  assert.equal(levelValueMap['8-0'], 5.0)
  assert.equal(dxSong.version_str, 'maimai でらっくす', 'DX_CN_VERSION 映射版本字符串')
})

test('merge：LXNS utage（≥100000，BuddyNotes 拆双难度）', () => {
  const lxnsList = {
    songs: [{
      id: 100001,
      title: '[協]Test',
      artist: 'X',
      genre: '宴会場',
      bpm: 120,
      version: 25000,
      difficulties: {
        utage: [{
          type: 'utage', difficulty: 0, level: '13?', level_value: 13.0, note_designer: '-',
          version: 25000, kanji: '宴', description: 'desc', is_buddy: true,
          notes: { left: { total: 10, tap: 5, hold: 5, slide: 0, touch: 0, brk: 0 }, right: { total: 12, tap: 6, hold: 6, slide: 0, touch: 0, brk: 0 } },
        }],
      },
    }],
    genres: [],
    versions: [{ id: 1, title: '舞萌DX 2025', version: 25000 }],
  }
  const { list } = mergeMusicData({ divingFishList: [], lxnsList, statsMap: {} })
  const song = list.byId(100001)
  assert.ok(song, 'utage 未入库')
  assert.equal(song.kanji, '宴')
  assert.equal(song.is_buddy, true)
  assert.equal(song.difficulties.length, 2, 'BuddyNotes 应拆为两个难度')
  assert.equal(song.type, 'DX')
  assert.equal(song.difficulties[0].dx_score, 30, 'dx_score = notes.total*3')
})

test('回归：DF 位置数组 notes 必须如实落入合并库（曾全体归零）', () => {
  // 症状：music_data.json 里 notes 正常，合并库却全是 0 —— 成因是把位置数组当对象读，
  // `.tap/.hold/...` 全取到 undefined。这里直接断言逐项数值与 total/dx_score。
  const dfList = [{
    id: '8', title: 'True Love Song', type: 'SD', ds: [5.0], level: ['5'],
    charts: [{ notes: [63, 23, 8, 2], charter: '-' }], // SD：4 项，第 4 位是 brk
    basic_info: { title: 'True Love Song', artist: 'Kai', genre: '舞萌', bpm: 150, from: 'maimai', is_new: false },
  }, {
    id: '9', title: 'DX 曲', type: 'DX', ds: [7.7], level: ['7+'],
    charts: [{ notes: [97, 11, 6, 4, 8], charter: '-' }], // DX：5 项，第 4 位是 touch、第 5 位是 brk
    basic_info: { title: 'DX 曲', artist: 'A', genre: '舞萌', bpm: 200, from: 'maimai', is_new: false },
  }]
  const { list } = mergeMusicData({ divingFishList: dfList, lxnsList: null, statsMap: {} })

  const sd = list.byId(8).difficulties[0]
  assert.deepEqual(
    { tap: sd.notes.tap, hold: sd.notes.hold, slide: sd.notes.slide, touch: sd.notes.touch, brk: sd.notes.brk },
    { tap: 63, hold: 23, slide: 8, touch: 0, brk: 2 },
    'SD 4 项应按 (tap,hold,slide,brk) 落位，touch 补 0',
  )
  assert.equal(sd.notes.total, 96, 'total 应为五项之和')
  assert.equal(sd.dx_score, 288, 'dx_score = notes.total * 3')

  const dx = list.byId(9).difficulties[0]
  assert.deepEqual(
    { tap: dx.notes.tap, hold: dx.notes.hold, slide: dx.notes.slide, touch: dx.notes.touch, brk: dx.notes.brk },
    { tap: 97, hold: 11, slide: 6, touch: 4, brk: 8 },
    'DX 5 项应按 (tap,hold,slide,touch,brk) 落位',
  )
  assert.equal(dx.notes.total, 126)

  // 全体归零是本 bug 的签名，钉一条「非零」总闸
  for (const s of list.root) {
    for (const d of s.difficulties) assert.ok(d.notes.total > 0, `曲 ${s.song_id} 的 notes.total 不应为 0`)
  }
})

test('merge：LXNS 具名 notes 对象照常解析（break 别名与自带 total）', () => {
  // 两种来源形状不同：DF 是位置数组，LXNS 是具名对象，必须都吃
  const lxnsList = {
    songs: [{
      id: 200, title: 'L', artist: 'A', genre: '舞萌', bpm: 100, version: 10000,
      difficulties: {
        standard: [{
          type: 'standard', difficulty: 0, level: '5', level_value: 5.0, note_designer: '-', version: 10000,
          notes: { total: 100, tap: 70, hold: 20, slide: 6, touch: 0, break: 4 }, // 别名 break
        }],
      },
    }],
    genres: [], versions: [{ id: 1, title: '舞萌DX', version: 10000 }],
  }
  const { list } = mergeMusicData({ divingFishList: null, lxnsList, statsMap: {} })
  const d = list.byId(200).difficulties[0]
  assert.equal(d.notes.brk, 4, 'break 别名应归一到 brk')
  assert.equal(d.notes.total, 100, '落雪自带 total 应以其为准')
})

test('回归：DF 版本串取自 `basic_info.from`（曾读 .version 导致版本图标全坏）', () => {
  // 症状：曲目详情卡版本分类图标的 src 变成 `pic/.png`（全部坏图）。
  // 成因：DF 响应里的键是 `from`（源 pydantic 用 `version: str = Field(alias="from")` 映射），
  // 端口读 `.version` 得到 undefined ⇒ version_str 空。夹具必须用真实键名。
  const mk = (id, basic) => ({
    id, title: 'T', type: 'SD', ds: [5.0], level: ['5'],
    charts: [{ notes: [1, 1, 1, 1], charter: '-' }],
    basic_info: { title: 'T', artist: 'A', genre: '舞萌', bpm: 100, is_new: false, ...basic },
  })
  const { list } = mergeMusicData({
    divingFishList: [mk('8', { from: 'maimai でらっくす' }), mk('9', { version: 'maimai FiNALE' })],
    lxnsList: null,
    statsMap: {},
  })
  assert.equal(list.byId(8).version_str, 'maimai でらっくす', '真实键名是 from')
  assert.equal(list.byId(9).version_str, 'maimai FiNALE', '保留 .version 兜底，不因上游改键而全坏')
  for (const s of list.root) assert.ok(s.version_str, `曲 ${s.song_id} 的 version_str 不应为空`)
})

test('回归：chart_stats 的空对象条目要补默认值（否则宴谱卡显示「擬 - NaN」）', () => {
  // 症状：宴谱卡渲染 `擬 - NaN`（views.js 直接 pyRound2(stats.fit_diff)，undefined → NaN）。
  // 成因：chart_stats 里存在空对象 `{}`（实测本机 1420 个），源侧由 pydantic 补默认值，
  // 端口若直接赋原值就留下一个没有 cnt/fit_diff 的空壳。
  const dfList = [{
    id: '8', title: 'T', type: 'SD', ds: [5.0], level: ['5'],
    charts: [{ notes: [1, 1, 1, 1], charter: '-' }],
    basic_info: { title: 'T', artist: 'A', genre: '舞萌', bpm: 100, from: 'maimai', is_new: false },
  }]
  const { list } = mergeMusicData({ divingFishList: dfList, lxnsList: null, statsMap: { 8: [{}] } })
  const st = list.byId(8).difficulties[0].stats
  assert.ok(st, '空对象也是 stats，不应为 null')
  assert.equal(st.cnt, 0, '空对象应归一为默认值')
  assert.ok(Number.isFinite(st.fit_diff), 'fit_diff 必须是有限数值，否则渲染成 NaN')
  assert.deepEqual(st.dist, [])
})

test('基准比对：合并产物须与源侧自产的 merge_music_data.json 逐字段一致', {
  skip: fs.existsSync(path.join(STATIC_DATA, 'merge_music_data.json'))
    ? false
    : '资源包缺失，跳过（resources/static/data/ 未就位）',
}, () => {
  // 资源包里同时有原始输入与**源侧自己产出的合并库**（NoneBot 版跑出来的），
  // 后者即天然基准：整条合并链（notes 位序 / version 别名 / stats 归一 / id 分段）一次锁死。
  const R = f => JSON.parse(fs.readFileSync(path.join(STATIC_DATA, f), 'utf8'))
  const { list } = mergeMusicData({
    divingFishList: R('music_data.json'),
    lxnsList: R('lxns_music_data.json'),
    statsMap: R('music_chart.json').charts,
  })
  const ref = R('merge_music_data.json')
  assert.equal(list.root.length, ref.length, '曲数应与源侧一致')
  const byId = Object.fromEntries(ref.map(s => [s.song_id, s]))
  for (const s of list.root) {
    const r = byId[s.song_id]
    assert.ok(r, `源侧产物缺曲 ${s.song_id}`)
    assert.deepEqual(s, r, `曲 ${s.song_id} 与源侧产物不一致`)
  }
})

test('merge：DF 缺白谱由 LXNS 补挂（append_missing_difficulty 只补 Re:Master）', () => {
  const mkChart = lv => ({ notes: [10, 0, 0, 0], charter: '-' })
  const dfList = [{
    id: '100', title: 'T', type: 'SD', ds: [3.0, 4.0, 5.0, 6.0], level: ['3', '4', '5', '6'],
    charts: [mkChart(), mkChart(), mkChart(), mkChart()],
    basic_info: { title: 'T', artist: 'A', genre: '舞萌', bpm: 100, from: 'maimai', is_new: false },
  }]
  const mkDiff = (difficulty, level, lv) => ({ type: 'standard', difficulty, level, level_value: lv, note_designer: '-', version: 10000, notes: { total: 10, tap: 10, hold: 0, slide: 0, touch: 0, brk: 0 } })
  const lxnsList = {
    songs: [{
      id: 100, title: 'T', artist: 'A', genre: '舞萌', bpm: 100, version: 10000,
      difficulties: {
        standard: [mkDiff(0, '3', 3.0), mkDiff(1, '4', 4.0), mkDiff(2, '5', 5.0), mkDiff(3, '6', 6.0), mkDiff(4, '9', 9.9)],
      },
    }],
    genres: [], versions: [{ id: 1, title: '舞萌DX', version: 10000 }],
  }
  const { list } = mergeMusicData({ divingFishList: dfList, lxnsList, statsMap: {} })
  // DF 4 难度 + LXNS 5 难度 → 补挂 LXNS 末位 Re:Master，共 5
  const song = list.byId(100)
  assert.equal(song.difficulties.length, 5)
  assert.equal(song.difficulties[4].level_index, 4)
  assert.equal(song.difficulties[4].level_value, 9.9)
})

test('回归：落雪独有曲的 isnew 按最近两个大版本块判定，不按子版本', () => {
  // 症状：水鱼曲库滞后于落雪时才有落雪独有曲；其 `difficulty.version` 是**子版本**
  // （实测 25504），而 `versions[].version` 是**大版本**（25500），源侧 `newVersion === base.version`
  // 恒为假 ⇒ 恰是当期的新曲全被判进旧版池 B35、进不了新曲池（实测 2026-09-16：10 个条目，
  // 例 11820 Xaleid◆scopiX）。口径应与 version_str 一致——都按大版本块（`ver - ver%100`）。
  // 2027 CiRCLE 起 Best15 收录最近两个版本（当期 + 上一期），故大版本块取最近两块。
  const lxSong = (id, title, ver) => ({
    id, title, artist: 'A', genre: 'maimai', bpm: 180, version: ver,
    difficulties: {
      standard: [],
      dx: [{
        type: 'dx', difficulty: 3, level: '14+', level_value: 14.9, note_designer: '-', version: ver,
        notes: { total: 10, tap: 10, hold: 0, slide: 0, touch: 0, brk: 0 },
      }],
    },
  })
  const lxnsList = {
    songs: [
      lxSong(1820, '当期新曲', 25504),
      lxSong(1800, '上期曲', 25004),
      lxSong(1780, '更早曲', 24504),
    ],
    genres: [],
    versions: [
      { id: 21, title: '舞萌DX 2024', version: 24000 },
      { id: 23, title: '舞萌DX 2025', version: 25000 },
      { id: 24, title: '舞萌DX 2026', version: 25500 },
    ],
  }
  const { list } = mergeMusicData({ divingFishList: [], lxnsList, statsMap: {} })
  assert.equal(list.byId(11820).isnew, true, '子版本 25504 属于当期大版本 25500 ⇒ 应进新曲池')
  assert.equal(list.byId(11800).isnew, true, '上一期大版本块 25000 同属 Best15 最近两版 ⇒ 进新曲池')
  assert.equal(list.byId(11780).isnew, false, '更早的大版本块不得进新曲池')
  assert.equal(list.byId(11820).version_str, 'maimai でらっくす PRiSM PLUS', 'version_str 同按大版本块查表')
  assert.equal(list.byId(11820).version_int, 25504, 'version_int 仍存落雪原样的子版本（不改语义）')
})

test('回归：落雪独有曲的 genre 归一到水鱼口径；水鱼已收录曲仍以水鱼为准', () => {
  // 症状：落雪独有曲直接落 `raw.genre`，合并库混进 `maimai` / `オンゲキCHUNITHM` 这类
  // 内部串（其余曲目全是水鱼口径中文名），图面分类文字与猜歌提示跟着串味。
  const lxSong = (id, title, genre) => ({
    id, title, artist: 'A', genre, bpm: 150, version: 10000,
    difficulties: {
      standard: [],
      dx: [{
        type: 'dx', difficulty: 3, level: '12', level_value: 12.0, note_designer: '-', version: 10000,
        notes: { total: 10, tap: 10, hold: 0, slide: 0, touch: 0, brk: 0 },
      }],
    },
  })
  const dfList = [{
    id: '1824', title: '水鱼已收录', type: 'DX', ds: [12.0], level: ['12'],
    charts: [{ notes: [10, 0, 0, 0, 0], charter: '-' }],
    // 水鱼侧同名曲的 genre 是中文、且 is_new 为真——落雪侧不得覆盖这两项（来源不对称，见 b50 §0.3）
    basic_info: { title: '水鱼已收录', artist: 'A', genre: '东方Project', bpm: 150, from: 'maimai でらっくす', is_new: true },
  }]
  const lxnsList = {
    songs: [
      lxSong(1820, 'a', 'maimai'), lxSong(1821, 'b', 'オンゲキCHUNITHM'),
      lxSong(1822, 'c', '未收录串'), lxSong(1824, '水鱼已收录', '東方Project'),
    ],
    genres: [],
    versions: [{ id: 1, title: '舞萌DX', version: 10000 }],
  }
  const { list } = mergeMusicData({ divingFishList: dfList, lxnsList, statsMap: {} })

  assert.equal(list.byId(11820).genre, '舞萌', 'maimai → 舞萌')
  assert.equal(list.byId(11821).genre, '音击&中二节奏', 'オンゲキCHUNITHM → 音击&中二节奏')
  assert.equal(list.byId(11822).genre, '未收录串', '表内未收录的串保持原样（宁可显示日文，不猜不归）')
  assert.equal(list.byId(11824).genre, '东方Project', '水鱼已收录：genre 以水鱼为准，落雪内部串不得覆盖')
  assert.equal(list.byId(11824).isnew, true, '水鱼已收录：isnew 以水鱼 is_new 旗标为准')
})

test('落雪 genre 映射表：覆盖落雪全部分类，且映射前后图标一致', () => {
  // 映射的**口径就是图标**：左右两项在 CATEGORY 里必须指向同一个 info_xxx.png，
  // 否则按分类筛选（variantSpec 的 GENRE_BY_ICON）会跟着变。落雪新增分类时本表必须同步。
  const LIVE = ['POPSアニメ', 'niconicoボーカロイド', '東方Project', 'ゲームバラエティ', 'maimai', 'オンゲキCHUNITHM', '宴会場']
  for (const raw of LIVE) {
    const cn = LXNS_GENRE_CN[raw]
    assert.ok(cn, `落雪 genre「${raw}」未收录进 LXNS_GENRE_CN`)
    assert.ok(CATEGORY[cn], `「${cn}」应能在 CATEGORY 查到图标`)
    assert.equal(CATEGORY[cn], CATEGORY[raw], `「${raw}」→「${cn}」的图标应一致（筛选口径不许变）`)
  }
})

test('落雪 genre 映射表：与落雪真实 genres 表逐条对齐（新增分类即失败）', {
  skip: fs.existsSync(path.join(STATIC_DATA, 'lxns_music_data.json'))
    ? false
    : '资源包缺失，跳过（resources/static/data/ 未就位）',
}, () => {
  const { genres } = JSON.parse(fs.readFileSync(path.join(STATIC_DATA, 'lxns_music_data.json'), 'utf8'))
  assert.ok(genres.length > 0, '落雪 genres 表不应为空')
  for (const g of genres) {
    const cn = LXNS_GENRE_CN[g.genre]
    assert.ok(cn, `落雪 genre「${g.genre}」（${g.title}）未收录进 LXNS_GENRE_CN`)
    assert.equal(CATEGORY[cn], CATEGORY[g.genre], `「${g.genre}」→「${cn}」的图标应一致`)
  }
})

test('别名合并（柚子 + LXNS >1000 加 10000 + 本地，去重保序）', () => {
  const merged = mergeAliasData({
    yuzuAliases: [{ song_id: 8, name: 'True Love Song', alias: ['真爱'] }],
    lxnsAliases: { aliases: [{ song_id: 8, aliases: ['tls'] }, { song_id: 1500, aliases: ['xx'] }] },
    localAliasData: { '8': ['真爱', 'tls2'] },
  })
  assert.ok(merged instanceof AliasList)
  const a8 = merged.byId(8)[0]
  assert.deepEqual(a8.alias, ['真爱', 'tls', 'tls2'])
  assert.equal(merged.byId(11500)[0].alias[0], 'xx', 'LXNS song_id>1000 → +10000')
  assert.equal(a8.song_name, 'True Love Song', '柚子名回填')
  // 排序
  assert.ok(merged.root.every((a, i) => i === 0 || merged.root[i - 1].song_id <= a.song_id))
})

test('回归：别名合并 LXNS 宴谱 id（≥100000）不再偏移（源 bc19b45 修复）', () => {
  const merged = mergeAliasData({
    yuzuAliases: [],
    lxnsAliases: {
      aliases: [
        { song_id: 100001, aliases: ['宴谱别名'] },
        { song_id: 99999, aliases: ['DX别名'] },
        { song_id: 1000, aliases: ['边界 SD'] },
        { song_id: 1001, aliases: ['边界 DX'] },
      ],
    },
  })
  assert.equal(merged.byId(100001)[0].alias[0], '宴谱别名', '宴谱 ≥100000 原样保留（曾错偏成 110001）')
  assert.deepEqual(merged.byId(110001), [], '不得存在错误偏移出的 110001')
  assert.equal(merged.byId(109999)[0].alias[0], 'DX别名', '<100000 仍偏移 +10000')
  assert.equal(merged.byId(1000)[0].alias[0], '边界 SD', '边界值 1000 不偏移')
  assert.equal(merged.byId(11001)[0].alias[0], '边界 DX', '边界值 1001 偏移为 11001')
})

test('回归：落雪行按曲库 knownIds 挂载，SD-only 曲不再偏移出孤儿行', () => {
  // 生产实测「#mai fsline 紫后潘」：SD-only 曲 1819 AFTER PANDORA 被盲偏移出曲库
  // 不存在的 11819 孤儿行，把唯一命中撑成多候选。给 knownIds 后按实际变体挂载。
  const lxns = { aliases: [
    { song_id: 1819, aliases: ['后潘'] },       // SD-only：曲库只有 1819
    { song_id: 1102, aliases: ['封焰'] },       // DX 独有：曲库只有 11102
    { song_id: 1500, aliases: ['双谱'] },       // SD+DX 双行（id>1000 才进变体逻辑）：两个变体都挂
    { song_id: 99998, aliases: ['查无此曲'] },  // 两变体都不在：丢弃（孤儿行只会虚增计数）
  ] }
  const knownIds = new Set([1819, 11102, 1500, 11500])
  const merged = mergeAliasData({ yuzuAliases: [], lxnsAliases: lxns, knownIds })

  assert.equal(merged.byId(1819)[0].alias[0], '后潘', 'SD-only 曲挂原 id（顺带修复：落雪别名曾整体挂上幽灵行而查不到）')
  assert.deepEqual(merged.byId(11819), [], '不得再产出孤儿行 11819')
  assert.equal(merged.byId(11102)[0].alias[0], '封焰', 'DX 独有曲仍 +10000 挂载')
  assert.equal(merged.byId(1500)[0].alias[0], '双谱', 'SD 变体挂载')
  assert.equal(merged.byId(11500)[0].alias[0], '双谱', 'DX 变体也挂载（SD/DX 是不同谱面，留给多选让用户挑）')
  assert.deepEqual(merged.byId(99998), [], '曲库两变体皆无 → 行丢弃')
  assert.deepEqual(merged.byId(109998), [])
})

test('成绩转换：DF/LXNS → PlayedResult / Best50', () => {
  // DF 单曲（dev/player/record 响应形态）
  const dfRecord = [{ song_id: 8, title: 'True Love Song', level: '7', level_index: 1, achievements: 99.1234, fc: 'ap', fs: 'fs', rate: 'sss', dxScore: 200, ra: 180, ds: 7.0, type: 'SD', level_label: '7' }]
  const song = Song({ song_id: 8, song_name: 'True Love Song', artist: '', genre: '', bpm: 0, version_str: 'maimai', type: 'SD', difficulties: [{ level_index: 0, level: '5', level_value: 5.0, note_designer: '', notes: {}, dx_score: 288 }, { level_index: 1, level: '7', level_value: 7.0, note_designer: '', notes: {}, dx_score: 276 }] })
  const r = dfToPlayresult(dfRecord, song)
  assert.equal(r.length, 2)
  assert.equal(r[0].notPlayed, true, '未游玩难度占位')
  assert.equal(r[1].rating, 180)
  assert.equal(r[1].dx_score, 200)

  // DF b50
  const userinfo = {
    nickname: 'test', rating: 15000, additional_rating: 5, plate: null,
    charts: {
      sd: [{ id: 8, title: 'x', level: '7', level_index: 1, achievements: 100, fc: '', fs: '', rate: 'sss', dxScore: 1, ra: 100, ds: 7, type: 'SD' }],
      dx: [],
    },
  }
  const [player, b50] = [dfToPlayer(userinfo), dfToBest50(userinfo)]
  assert.equal(player.name, 'test')
  assert.equal(player.course_rank, 5)
  assert.equal(b50.sd_total, 100)

  // LXNS score → song_id 映射
  const score = { id: 8, song_name: 'x', level: '7', level_index: 1, fc: '', fs: '', rate: 'sss', type: 'dx', achievements: 100, dx_score: 10, dx_star: 3, dx_rating: 123.0 }
  const pr = lxnsFormatResult(score, { '10008-1': 7.7 })
  assert.equal(pr.song_id, 10008, 'dx type → id+10000')
  assert.equal(pr.rating, 123)
  assert.equal(pr.level_value, 7.7)

  const lxB50 = lxnsToBest50({ standard_total: 10, dx_total: 5, standard: [score], dx: [] }, { '10008-1': 7.7 })
  assert.equal(lxB50.sd_total, 10)
  assert.equal(lxB50.sd[0].song_id, 10008)
})

test('PlayedResult 归一化（type/fc/fs/rate 空串）', () => {
  const pr = PlayedResult({ type: 'standard', fc: '', fs: '', rate: '', dx_score: 0 })
  assert.equal(pr.type, 'SD')
  assert.equal(pr.fc, null)
  assert.equal(pr.rate, null)
  const utg = PlayedResult({ type: 'utage' })
  assert.equal(utg.type, 'DX')
})
