import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// ---- 授权消息撤回（apps/bind.js：收码后清理授权链接/授权码）----
test('authCleanupHint：撤到什么程度说什么，配置关闭只提醒', async () => {
  const { authCleanupHint } = await import('../apps/bind.js')
  assert.match(
    authCleanupHint({ configured: true, linkRecalled: true, codeRecalled: true }),
    /已自动撤回授权链接与授权码消息/,
  )
  assert.match(
    authCleanupHint({ configured: true, linkRecalled: true, codeRecalled: false }),
    /已自动撤回授权链接；请及时撤回上面那条含授权码的消息/,
  )
  assert.match(
    authCleanupHint({ configured: true, linkRecalled: false, codeRecalled: true }),
    /已自动撤回授权码消息；授权链接未能撤回/,
  )
  assert.match(
    authCleanupHint({ configured: true, linkRecalled: false, codeRecalled: false }),
    /都没能撤回，请及时手动撤回/,
  )
  // 配置关闭：不撤也要提醒（且文案里不出现"已自动撤回"）
  const off = authCleanupHint({ configured: false, linkRecalled: true, codeRecalled: true })
  assert.match(off, /请及时撤回上面那条含授权码的消息/)
  assert.doesNotMatch(off, /已自动撤回/)
  // 本轮没有链接可撤（直接 `#mai bind <码>` 交码、或重启后登记丢了）→ 不提"授权链接"
  assert.equal(
    authCleanupHint({ configured: true, hadLink: false, codeRecalled: true }),
    '※ 已自动撤回授权码消息',
  )
  assert.match(
    authCleanupHint({ configured: true, hadLink: false, codeRecalled: false }),
    /^※ 请及时撤回上面那条含授权码的消息$/,
  )
  assert.doesNotMatch(authCleanupHint({ configured: false, hadLink: false }), /授权链接/)
})

test('settleAuthMessages：撤回链接；绑定成功且 Bot 是群管时才撤授权码', async () => {
  const { rememberAuthLink, settleAuthMessages } = await import('../apps/bind.js')
  const Config = (await import('../lib/config.js')).default
  /** 只改 Config 内存缓存（多进程并行跑测试，写用户 yaml 会互相覆盖） */
  const withCfg = async (patch, fn) => {
    try {
      Config.config.config = { ...Config.getConfig('config'), ...patch }
      return await fn()
    } finally {
      delete Config.config.config
    }
  }
  const makeE = ({ isAdmin = true } = {}) => {
    const recalled = []
    const e = {
      self_id: '10000', user_id: '20000', group_id: '30000', isGroup: true,
      group: { is_admin: isAdmin, is_owner: false, recallMsg: async id => recalled.push(id) },
      recall: async () => recalled.push('code'),
    }
    return { e, recalled }
  }

  await withCfg({ autoRecallAuthMsg: true }, async () => {
    // ① 群管 + 成功：链接与授权码都撤
    const a = makeE({})
    rememberAuthLink(a.e, { message_id: 'link-1' })
    const hintA = await settleAuthMessages(a.e, { success: true })
    assert.deepEqual(a.recalled, ['link-1', 'code'])
    assert.match(hintA, /已自动撤回授权链接与授权码消息/)

    // ② 非群管：撤不动授权码 → 提醒（链接照撤）
    const b = makeE({ isAdmin: false })
    rememberAuthLink(b.e, { message_id: 'link-2' })
    const hintB = await settleAuthMessages(b.e, { success: true })
    assert.deepEqual(b.recalled, ['link-2'], '无管理权限不得尝试撤回他人消息')
    assert.match(hintB, /请及时撤回上面那条含授权码的消息/)

    // ③ 绑定失败：授权码留着（可能还能重发），链接照撤
    const c = makeE({})
    rememberAuthLink(c.e, { message_id: 'link-3' })
    const hintC = await settleAuthMessages(c.e, { success: false })
    assert.deepEqual(c.recalled, ['link-3'])
    assert.match(hintC, /请及时撤回上面那条含授权码的消息/)

    // ④ 登记被消费：同一用户第二次收码不再重复撤，文案也不再提那条已经不存在的链接
    const d = makeE({})
    const hintD = await settleAuthMessages(d.e, { success: true })
    assert.deepEqual(d.recalled, ['code'], '没有登记时只可能撤当前那条码消息')
    assert.equal(hintD, '※ 已自动撤回授权码消息')
  })

  await withCfg({ autoRecallAuthMsg: false }, async () => {
    const { e, recalled } = makeE({})
    rememberAuthLink(e, { message_id: 'link-4' })
    const hint = await settleAuthMessages(e, { success: true })
    assert.deepEqual(recalled, [], '配置关闭：一条都不撤')
    assert.match(hint, /请及时撤回上面那条含授权码的消息/)
  })
})

test('rememberAuthLink：无 message_id 不登记；再发一次链接时旧链接顺手撤回', async () => {
  const { rememberAuthLink } = await import('../apps/bind.js')
  const recalled = []
  const e = {
    self_id: '1', user_id: '2', group_id: '3', isGroup: true,
    group: { is_admin: true, recallMsg: async id => recalled.push(id) },
  }
  rememberAuthLink(e, {})                      // 平台没回 message_id（部分适配器如此）
  rememberAuthLink(e, { message_id: 'first' })
  await new Promise(r => setTimeout(r, 10))
  rememberAuthLink(e, { message_id: 'second' })  // 旧的应立即被撤
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(recalled, ['first'])
})

// ---- 落雪 OAuth 纯函数（lib/lxnsOauth.js）----
test('lxnsOauth：授权码三形态提取 + 拒收', async () => {
  const { extractAuthorizationCode } = await import('../lib/lxnsOauth.js')
  // 裸码 XXXX-XXXX-XXXX
  assert.equal(extractAuthorizationCode('AB12-CD34-EF56'), 'AB12-CD34-EF56')
  // 长 base64url 形态
  const long = 'a'.repeat(16) + '_-'
  assert.equal(extractAuthorizationCode(long), long)
  // 前缀与全角冒号
  assert.equal(extractAuthorizationCode('授权码：AB12-CD34-EF56'), 'AB12-CD34-EF56')
  assert.equal(extractAuthorizationCode('授权码: ab12_cdef_ABCDEFGH_ijklmnop'), 'ab12_cdef_ABCDEFGH_ijklmnop')
  // 完整回调 URL
  assert.equal(
    extractAuthorizationCode('https://example.com/cb?code=AB12-CD34-EF56&state=x'),
    'AB12-CD34-EF56',
  )
  // 拒收
  assert.equal(extractAuthorizationCode('AB12-CD34-EF5'), null)
  assert.equal(extractAuthorizationCode('授权码：not-a-code'), null)
  assert.equal(extractAuthorizationCode('随便聊聊'), null)
})

test('lxnsOauth：授权 URL 构造（query 键序与 scope）', async () => {
  const { buildAuthorizeUrl } = await import('../lib/lxnsOauth.js')
  const url = buildAuthorizeUrl('cid-123', 'https://bot.example/cb')
  const parsed = new URL(url)
  assert.equal(parsed.origin, 'https://maimai.lxns.net')
  assert.equal(parsed.pathname, '/oauth/authorize')
  assert.equal(parsed.searchParams.get('response_type'), 'code')
  assert.equal(parsed.searchParams.get('client_id'), 'cid-123')
  assert.equal(parsed.searchParams.get('redirect_uri'), 'https://bot.example/cb')
  assert.equal(parsed.searchParams.get('scope'), 'read_player read_user_profile write_player')
})

// ---- 水鱼 OAuth 纯函数（client/divingfishOauth.js）----
test('divingfishOauth：subjectRef/bindingLabel/TokenCache', async () => {
  const { subjectRef, bindingLabel, TokenCache } = await import('../lib/client/divingfishOauth.js')
  const ref = subjectRef(114514)
  assert.match(ref, /^[0-9a-f]{64}$/) // sha256 hex
  // OneBot 用户键是数字串，与旧版按数字 qqid 计算的摘要完全一致（存量绑定不失效）
  assert.equal(ref, subjectRef('114514'))
  assert.equal(bindingLabel(114514), 'QQ 11**14')
  assert.equal(bindingLabel(123), 'QQ 123')
  // 非数字身份（官方 QQBot openid）：同样生成 64 位摘要，展示串脱敏且不超过 64 字符
  const openidRef = subjectRef('OPENID-ABCDEFGH-123456')
  assert.match(openidRef, /^[0-9a-f]{64}$/)
  assert.notEqual(openidRef, ref)
  const openidLabel = bindingLabel('OPENID-ABCDEFGH-123456')
  assert.match(openidLabel, /^用户 /)
  assert.ok(openidLabel.length <= 64)
  assert.ok(!openidLabel.includes('ABCDEFGH'))

  // clock 注入口：过期判定含 30s 余量
  let now = 1000
  const cache = new TokenCache(() => now)
  cache.set('ref', { access_token: 'tok', expires_in: 100 })
  assert.equal(cache.get('ref'), 'tok')
  now = 1000 + 100 - 30 + 1 // 余量边界后
  assert.equal(cache.get('ref'), null)
})

test('水鱼设备授权：openid 作为 subject_ref，请求不含 qq 字段', async () => {
  const Config = (await import('../lib/config.js')).default
  const { subjectRef } = await import('../lib/client/divingfishOauth.js')
  const { bindDivingfish } = await import('../lib/handler.js')
  const orig = Config.config.config
  const origFetch = globalThis.fetch
  const calls = []
  Config.config.config = { ...Config.getConfig('config'), dfClientId: 'cid-dev', dfClientSecret: 'sec-dev' }
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? String(init.body) : '' })
    return {
      status: 200,
      ok: true,
      url: String(url),
      text: async () => JSON.stringify({
        verification_uri_complete: 'https://auth.diving-fish.com/device?user_code=BCDF-GHJK',
        expires_in: 600,
      }),
    }
  }
  try {
    const res = await bindDivingfish('OPENID-BIND-1')
    assert.match(res.verification_uri_complete, /auth\.diving-fish\.com/)
    const call = calls.find(c => c.url.includes('/oauth/device_authorization'))
    assert.ok(call, '应调用 device_authorization')
    const form = new URLSearchParams(call.body)
    assert.equal(form.get('subject_ref'), subjectRef('OPENID-BIND-1'))
    assert.match(form.get('binding_label'), /^用户 /)
    assert.equal(form.get('handoff'), 'code')
    assert.equal(form.has('qq'), false)
    assert.ok(!call.body.includes('OPENID-BIND-1'), '原始 openid 不得发送给水鱼')
  } finally {
    globalThis.fetch = origFetch
    if (orig === undefined) delete Config.config.config
    else Config.config.config = orig
  }
})

test('bindDfCmd：QQBot openid 用户无需 qqid 即可直接发起水鱼授权', async () => {
  const Config = (await import('../lib/config.js')).default
  const database = await import('../lib/database.js')
  const { MaiBind } = await import('../apps/bind.js')
  const { subjectRef } = await import('../lib/client/divingfishOauth.js')
  const dir = mkdtempSync(path.join(tmpdir(), 'mai-bind-df-'))
  database.setDataRoot(dir)
  await database.load()
  const orig = Config.config.config
  const origFetch = globalThis.fetch
  const calls = []
  Config.config.config = { ...Config.getConfig('config'), dfClientId: 'cid-bind-df', dfClientSecret: 'sec-bind-df' }
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? String(init.body) : '' })
    return {
      status: 200,
      ok: true,
      url: String(url),
      text: async () => JSON.stringify({
        verification_uri_complete: 'https://auth.diving-fish.com/device?user_code=BCDF-GHJK',
        expires_in: 600,
      }),
    }
  }
  const openid = 'OPENID-DF-BIND-1'
  const e = {
    self_id: '10000', user_id: openid, isGroup: false, isPrivate: true,
    msg: '#mai bind df', message: [],
  }
  const inst = new MaiBind()
  const replies = []
  inst.e = e
  inst.reply = async msg => { replies.push(String(msg)); return { message_id: 'auth-link-1' } }
  try {
    await inst.bindDfCmd(e)
    const text = replies.join('\n')
    assert.match(text, /auth\.diving-fish\.com\/device/)
    assert.match(text, /「用户 /)
    assert.doesNotMatch(text, /bind qq/, '不应再要求先补充 QQ')
    assert.equal(database.getUser(openid).qqid, undefined)
    const call = calls.find(c => c.url.includes('/oauth/device_authorization'))
    assert.ok(call, '应直接发起水鱼设备授权')
    const form = new URLSearchParams(call.body)
    assert.equal(form.get('subject_ref'), subjectRef(openid))
    assert.ok(!call.body.includes(openid), '原始 openid 不得发送给水鱼')
  } finally {
    inst.finish('waitDfCode')
    inst.finish('waitLxnsCode')
    globalThis.fetch = origFetch
    if (orig === undefined) delete Config.config.config
    else Config.config.config = orig
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 水鱼确认码提取（源 extract_confirmation_code；bc19b45 前的 a841433 引入）----
test('divingfishOauth：确认码提取（容错 + 拒收）', async () => {
  const { extractConfirmationCode } = await import('../lib/client/divingfishOauth.js')
  // 标准形态 XXXX-XXXX-XXXX
  assert.equal(extractConfirmationCode('BCDF-GHJK-LMNP'), 'BCDF-GHJK-LMNP')
  // 小写 / 连字符丢失 / 空格 / 全角破折号 / 下划线
  assert.equal(extractConfirmationCode('bcdf-ghjk-lmnp'), 'BCDF-GHJK-LMNP')
  assert.equal(extractConfirmationCode('BCDFGHJKLMNP'), 'BCDF-GHJK-LMNP')
  assert.equal(extractConfirmationCode('BCDF GHJK LMNP'), 'BCDF-GHJK-LMNP')
  assert.equal(extractConfirmationCode('BCDF—GHJK—LMNP'), 'BCDF-GHJK-LMNP')
  assert.equal(extractConfirmationCode('BCDF_GHJK_LMNP'), 'BCDF-GHJK-LMNP')
  // 「确认码/授权码」前缀（半/全角冒号、带不带空格）
  assert.equal(extractConfirmationCode('确认码：BCDF-GHJK-LMNP'), 'BCDF-GHJK-LMNP')
  assert.equal(extractConfirmationCode('授权码:BCDFGHJKLMNP'), 'BCDF-GHJK-LMNP')
  assert.equal(extractConfirmationCode('  确认码 BCDF-GHJK-LMNP  '), 'BCDF-GHJK-LMNP')
  // 拒收：字母表外的字符（元音 AEIOU、数字 0/1；L 在字母表内——源示例码 BCDF-GHJK-LMNP 本身就含 L）
  assert.equal(extractConfirmationCode('ABCDE-GHJK-LMNP'), null)
  assert.equal(extractConfirmationCode('BCDF-GHIK-LMNP'), null, '含 I 应拒收')
  assert.equal(extractConfirmationCode('BCDF-GHJK-0MNP'), null, '含 0 应拒收')
  assert.equal(extractConfirmationCode('BCDF-GHJK-LMN1'), null, '含 1 应拒收')
  assert.equal(extractConfirmationCode('BCDF-GHJK-LLNP'), 'BCDF-GHJK-LLNP', 'L 合法')
  // 拒收：长度不对 / 夹在句子里
  assert.equal(extractConfirmationCode('BCDF-GHJK-LMN'), null)
  assert.equal(extractConfirmationCode('BCDF-GHJK-LMNPP'), null)
  assert.equal(extractConfirmationCode('我的码是 BCDFGHJKLMNP 请查收'), null, '不从句子中抠码')
  assert.equal(extractConfirmationCode('随便聊聊'), null)
})

test('divingfishOauth：tokenSubject 只解不验 / resolveDfScope 兜底', async () => {
  const { tokenSubject, resolveDfScope, DEFAULT_DF_SCOPE } = await import('../lib/client/divingfishOauth.js')
  const b64u = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = [b64u({ alg: 'none' }), b64u({ sub: 'df-114514', exp: 1 }), 'sig'].join('.')
  assert.equal(tokenSubject(jwt), 'df-114514')
  assert.equal(tokenSubject([b64u({ alg: 'none' }), b64u({ exp: 1 }), 'sig'].join('.')), null, '无 sub → null')
  assert.equal(tokenSubject('not-a-jwt'), null)
  assert.equal(tokenSubject(null), null)

  // scope：缺省回退 / 字符串 / 数组（Guoba 多选写回）/ 未知项回退
  assert.equal(DEFAULT_DF_SCOPE, 'prober.records.read')
  assert.equal(resolveDfScope(undefined), DEFAULT_DF_SCOPE)
  assert.equal(resolveDfScope(''), DEFAULT_DF_SCOPE)
  assert.equal(resolveDfScope('prober.records.read  prober.profile.read'), 'prober.records.read prober.profile.read')
  assert.equal(resolveDfScope(['profile', 'email']), 'profile email')
  assert.equal(resolveDfScope('prober.records.read typo-scope'), DEFAULT_DF_SCOPE, '未知权限名回退默认')
  // 原型链上的名字不算已知权限（曾用 `in`，'constructor' 会被当合法权限发出去）
  for (const bad of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(resolveDfScope(bad), DEFAULT_DF_SCOPE, `${bad} 应回退默认`)
    assert.equal(resolveDfScope(['profile', bad]), DEFAULT_DF_SCOPE, `${bad} 混在数组里也应回退`)
  }
})

// ---- service/theme 索引辅助（merge/models.js）----
test('models：source/theme 索引映射与帮助文本', async () => {
  const { serviceNameByIndex, serviceHelp, themeNameByIndex, themeHelp } =
    await import('../lib/merge/models.js')
  assert.equal(serviceNameByIndex('0'), 'df')
  assert.equal(serviceNameByIndex('1'), 'lxns')
  assert.equal(serviceNameByIndex('2'), null)
  assert.equal(themeNameByIndex('0'), 'prism_plus')
  assert.equal(themeNameByIndex('1'), 'circle')
  assert.equal(themeNameByIndex(''), null)
  assert.match(serviceHelp(), /「0」：Diving-Fish\n「1」：Lxns-Network/)
  assert.match(themeHelp(), /「0」：prism_plus\n「1」：circle/)
})

// ---- bind 规则与绑定错误三档分类（apps/bind.js）----
test('bind 规则：命中/拒收样例', async () => {
  const { MaiBind, classifyBindError } = await import('../apps/bind.js')
  const { LXNSOAuthError, LXNSTooManyRequestsError, LXNSNotFoundError } =
    await import('../lib/client/errors.js')
  const { ApiError } = await import('../lib/client/errors.js')
  const { UnknownError } = await import('../lib/client/errors.js')

  const inst = new MaiBind()
  const regs = inst.rule.map(r => ({ reg: new RegExp(r.reg), fnc: r.fnc }))
  const hit = msg => regs.filter(r => r.reg.test(msg)).map(r => r.fnc)
  for (const msg of [
    '#mai bind lxns', '#mai bind df', '#mai source 0', '#mai theme 1',
    '#mai lxbind', '#mai 绑定水鱼', '#mai dfbind', '#mai 数据源', '#mai 主题',
  ]) {
    assert.ok(hit(msg).length === 1, `应唯一命中：${msg}`)
  }
  for (const msg of ['#maibindlxns', '#mai sourcex', 'bind lxns', '#mai song 1', '#mai bind qqabc']) {
    assert.equal(hit(msg).length, 0, `不应命中：${msg}`)
  }
  // 裸 bind / 绑定（不带参数）→ 绑定类型引导（此前该形态不匹配任何规则、无回复）
  assert.deepEqual(hit('#mai bind'), ['bindGuide'])
  assert.deepEqual(hit('#mai 绑定'), ['bindGuide'])
  // bind qq（官方QQBot 补充游戏 QQ）
  for (const msg of ['#mai bind qq 114514', '#mai 绑定QQ 114514', '#mai bind qq', '#mai 绑定qq 1']) {
    assert.deepEqual(hit(msg), ['bindQqCmd'], `应命中 bindQqCmd：${msg}`)
  }
  // 三档分类：落雪 HTTP 族 → 一档；404 且 apiMessage 为玩家档案缺失 → 引导去落雪绑玩家；网络/未知 → 二档
  assert.match(classifyBindError(new LXNSOAuthError()), /授权码可能已使用、已过期/)
  assert.match(classifyBindError(new LXNSTooManyRequestsError()), /授权码可能已使用、已过期/)
  // 404 细分：OAuth 授权成功但落雪账号下无 maimai 玩家档案（apiMessage 原文以日志实测为准，匹配做小写归一）
  const noPlayer = new LXNSNotFoundError()
  noPlayer.apiMessage = 'player not found'
  assert.match(classifyBindError(noPlayer), /maimai 玩家数据/)
  const noPlayerUpper = new LXNSNotFoundError()
  noPlayerUpper.apiMessage = 'Player Not Found'
  assert.match(classifyBindError(noPlayerUpper), /maimai 玩家数据/, 'apiMessage 大小写不敏感')
  // 未识别 apiMessage 的 404（如 score not found 之外的其它 404）→ 维持授权码失效档
  assert.match(classifyBindError(new LXNSNotFoundError()), /授权码可能已使用、已过期/)
  assert.match(classifyBindError(new ApiError('网络请求失败')), /暂时失败/)
  assert.match(classifyBindError(new UnknownError()), /暂时失败/)
  assert.match(classifyBindError(new Error('写盘失败')), /暂时失败/)
})

// ---- 裸 bind 引导与落雪授权隐私三选项 ----
test('bindGuide 行为：裸 #mai bind 回绑定类型引导', async () => {
  const { MaiBind } = await import('../apps/bind.js')
  const inst = new MaiBind()
  const replies = []
  inst.reply = async m => replies.push(String(m))
  await inst.bindGuide({ msg: '#mai bind' })
  const text = replies.join('\n')
  for (const kw of ['bind lxns', 'bind df', 'bind qq', 'unbind', 'source']) {
    assert.match(text, new RegExp(kw.replace(/ /g, '\\s+')), `引导应包含 ${kw}`)
  }
})

test('落雪授权文案：隐私设置三选项齐全（绑定期就提醒，而非报错后才知）', async () => {
  const { authorizeMsg } = await import('../apps/bind.js')
  const text = authorizeMsg({ lxClientId: 'cid-123', lxRedirectUri: 'https://bot.example/cb' })
  assert.match(text, /maimai\.lxns\.net\/oauth\/authorize/)
  assert.match(text, /账号设置 → 隐私设置/, '隐私设置入口路径应写明')
  for (const opt of ['允许读取玩家信息', '允许读取谱面成绩', '允许读取历史成绩']) {
    assert.ok(text.includes(opt), `授权文案缺少选项：${opt}`)
  }
})

// ---- 水鱼确认码绑定（a841433 同步）----
test('水鱼授权文案：确认码三步走，不再「无需回复授权码」', async () => {
  const { divingfishAuthorizeMsg } = await import('../apps/bind.js')
  const text = divingfishAuthorizeMsg(
    { dfAuthUrl: '' },
    { verification_uri_complete: 'https://auth.diving-fish.com/oauth?k=v', expires_in: 600, binding_label: 'QQ 11**14' },
  )
  assert.match(text, /auth\.diving-fish\.com\/oauth\?k=v/, '应包含授权链接')
  assert.match(text, /「QQ 11\*\*14」/, '应展示绑定身份')
  assert.match(text, /3\. 复制页面给出的确认码，回到 QQ 发送给 BOT/, '第三步为回填确认码')
  assert.match(text, /本次绑定 10 分钟内有效，确认码只能使用一次/, '有效期按分钟取整')
  assert.ok(!text.includes('无需回复授权码'), '旧流程「无需回复授权码」文案必须移除')
  assert.match(text, /请勿转发他人/, '防转发提示保留')
  assert.match(text, /auth\.diving-fish\.com\/apps/, '撤销页保留')
  // expires_in 不足一分钟也要显示 1 分钟
  const short = divingfishAuthorizeMsg({ dfAuthUrl: '' }, { verification_uri_complete: 'u', expires_in: 30, binding_label: 'QQ 1' })
  assert.match(short, /本次绑定 1 分钟内有效/)
})

test('classifyDfBindError：三档映射（源 complete_divingfish except 分支）', async () => {
  const { classifyDfBindError } = await import('../apps/bind.js')
  const { DivingFishBindingMismatchError, DivingFishConfirmationCodeError } =
    await import('../lib/client/errors.js')
  assert.match(classifyDfBindError(new DivingFishBindingMismatchError()), /不属于您的账号/)
  assert.match(classifyDfBindError(new DivingFishConfirmationCodeError()), /确认码可能已使用、已过期/)
  assert.match(classifyDfBindError(new Error('网络异常')), /暂时失败/)
})

test('waitDfCode 上下文：非确认码消息放行（不触碰数据库）', async () => {
  const { MaiBind } = await import('../apps/bind.js')
  const inst = new MaiBind()
  // 宿主上下文范式：方法无参，当前消息经 Object.assign(new cls(e), { e }) 注入 this.e
  const run = msg => inst.waitDfCode(Object.assign(inst, { e: { msg } }))
  assert.equal(await run('随便聊聊'), 'continue')
  assert.equal(await run('#mai b50'), 'continue', '等码期间正常指令不受影响')
  assert.equal(await run('AB12-CD34-EF56'), 'continue', '落雪形态授权码不是水鱼码')
})

// ---- rank 文本纯函数（lib/handler.js）----
test('rank：列表页/名次文本锁值', async () => {
  const { rankListText, rankNameText, fmtRankTime } = await import('../lib/handler.js')
  const rows = Array.from({ length: 102 }, (_, i) => ({ username: `u${i}`, ra: 15000 - i }))
  const time = '2026-09-09 12:00:00'
  const list = rankListText({ rows, time, page: 3 })
  assert.equal(list.page, 3)
  assert.equal(list.totalPages, 3)
  assert.match(list.text, /^截止至「2026-09-09 12:00:00」，查分器已注册用户 RA 排行：/)
  assert.match(list.text, /No\.101\.「14900」 u100\nNo\.102\.「14899」 u101/)
  assert.match(list.text, /第「3 \/ 3」页，共「102」名玩家$/)
  // 页越界夹取
  assert.equal(rankListText({ rows, time, page: 99 }).page, 3)
  // 名次文本（lowercase 匹配）
  assert.equal(
    rankNameText({ rows, time, name: 'U1' }),
    '截止至「2026-09-09 12:00:00」玩家「u1」\n在查分器已注册用户 RA 排行第「2」位',
  )
  assert.match(rankNameText({ rows, time, name: 'nobody' }), /^未在查分器排行榜前「102」名中找到玩家「nobody」/)
  // 时间格式
  assert.equal(fmtRankTime(new Date(2026, 8, 9, 1, 2, 3)), '2026-09-09 01:02:03')
})

// ---- migrate-userdb 幂等（临时 sqlite fixture）----
test('migrate-userdb：导入映射 + 幂等 + 只补空字段', async () => {
  const { migrateUserDb } = await import('../scripts/migrate-userdb.mjs')
  const { DatabaseSync } = await import('node:sqlite')
  const dir = mkdtempSync(path.join(tmpdir(), 'mai-mig-'))
  const dbPath = path.join(dir, 'user.db')
  const userJsonPath = path.join(dir, 'user.json')

  const db = new DatabaseSync(dbPath)
  db.exec('CREATE TABLE user (qqid INTEGER PRIMARY KEY, friend_code INTEGER, access_token TEXT, refresh_token TEXT, service TEXT, theme TEXT)')
  db.prepare('INSERT INTO user VALUES (?, ?, ?, ?, ?, ?)').run(111, 555, 'ak1', 'rk1', 'LXNS', 'CIRCLE')
  db.prepare('INSERT INTO user VALUES (?, ?, ?, ?, ?, ?)').run(222, null, null, null, 'DIVINGFISH', 'PRISM_PLUS')
  db.close()

  writeFileSync(userJsonPath, JSON.stringify({
    users: { '222': { qqid: 222, service: 'lxns', theme: 'circle' } }, // 预置：字段非空应不被覆盖
  }))

  const first = migrateUserDb({ dbPath, userJsonPath })
  const second = migrateUserDb({ dbPath, userJsonPath })
  assert.equal(first.imported, 1)
  assert.equal(second.imported + second.updated, 0)

  const users = JSON.parse(await import('node:fs/promises').then(fs => fs.readFile(userJsonPath, 'utf8'))).users
  // 新导入行全字段映射
  assert.deepEqual(users['111'], {
    qqid: 111, service: 'lxns', theme: 'circle', friendCode: 555,
    accessToken: 'ak1', refreshToken: 'rk1',
  })
  // 预置行保留（只补空字段方向不被违反）
  assert.deepEqual(users['222'], { qqid: 222, service: 'lxns', theme: 'circle' })
  rmSync(dir, { recursive: true, force: true })
})

// ---- unbind：绑定闭环（lxns 清凭据+切源 / df 撤销页+切源 / qq 清除 / 帮助）----
test('unbind 规则：命中与拒收', async () => {
  const { MaiBind } = await import('../apps/bind.js')
  const rules = new MaiBind().rule.map(r => ({ reg: new RegExp(r.reg), fnc: r.fnc }))
  const hit = msg => rules.filter(r => r.reg.test(msg)).map(r => r.fnc)
  for (const msg of ['#mai unbind lxns', '#mai unbind df', '#mai unbind qq', '#mai解绑 落雪', '#mai unbind']) {
    assert.deepEqual(hit(msg), ['unbindCmd'], `应命中 unbindCmd：${msg}`)
  }
  for (const msg of ['#mai unbound', '#mai unbindx 1', '#mai unbind lxns extra', 'unbind lxns']) {
    assert.equal(hit(msg).length, 0, `不应命中：${msg}`)
  }
})

test('unbind 行为：lxns 清凭据并切回水鱼；df 给出撤销页并切落雪；qq 清除', async () => {
  const database = await import('../lib/database.js')
  const { MaiBind } = await import('../apps/bind.js')
  const dir = mkdtempSync(path.join(tmpdir(), 'mai-unbind-'))
  database.setDataRoot(dir)
  await database.load()
  const openid = 'OPENID-UNBIND-1'
  const mkE = (msg, uid = openid) => ({ msg, message: [], user_id: uid, isGroup: false, isPrivate: true, reply: async () => {} })
  const inst = new MaiBind()
  const replies = []
  inst.reply = async m => replies.push(typeof m === 'string' ? m : '…')

  // lxns：有凭据 + 指针在落雪 → 清空 + 切回 df
  database.updateUser(openid, {
    service: 'lxns', accessToken: 'AK', refreshToken: 'RK', friendCode: 123, qqid: 114514,
  })
  await inst.unbindCmd(mkE('#mai unbind lxns'))
  let row = database.getUser(openid)
  assert.equal(row.accessToken, undefined)
  assert.equal(row.refreshToken, undefined)
  assert.equal(row.friendCode, undefined)
  assert.equal(row.service, 'df')
  assert.match(replies.join('\n'), /已解除落雪绑定/)
  assert.match(replies.join('\n'), /自动切回水鱼/)
  await database.load()
  assert.equal(database.getUser(openid).accessToken, undefined, '磁盘同步清除')

  // df：指针在水鱼且已持落雪凭据 → 自动切落雪 + 撤销页链接
  replies.length = 0
  database.updateUser(openid, { service: 'df', accessToken: 'AK2', refreshToken: 'RK2' })
  await inst.unbindCmd(mkE('#mai unbind df'))
  row = database.getUser(openid)
  assert.equal(row.service, 'lxns')
  assert.equal(row.accessToken, 'AK2', 'df 解绑不得动落雪凭据')
  assert.match(replies.join('\n'), /auth\.diving-fish\.com\/apps/)

  // qq：清除补充的游戏 QQ
  replies.length = 0
  await inst.unbindCmd(mkE('#mai unbind qq'))
  assert.equal(database.getUser(openid).qqid, undefined)
  assert.match(replies.join('\n'), /已解除游戏 QQ 绑定/)

  // 未知平台 → 帮助
  replies.length = 0
  await inst.unbindCmd(mkE('#mai unbind 不存在'))
  assert.match(replies.join('\n'), /用法：#mai unbind/)
  rmSync(dir, { recursive: true, force: true })
})

// ---- effectiveService：service 缺失兜底（历史写入丢失场景）----
test('user.effectiveService：显式值优先 / 凭据兜底 / 缺省 df', async () => {
  const { effectiveService } = await import('../lib/user.js')
  assert.equal(effectiveService({ service: 'lxns' }), 'lxns')
  assert.equal(effectiveService({ service: 'df' }), 'df')
  assert.equal(effectiveService({ accessToken: 'ak' }), 'lxns')   // 有落雪凭据且 service 缺失
  assert.equal(effectiveService({ refreshToken: 'rk' }), 'lxns')
  assert.equal(effectiveService({}), 'df')
  assert.equal(effectiveService(null), 'df')
})
