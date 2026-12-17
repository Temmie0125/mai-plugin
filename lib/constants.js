/**
 * 常量表（源 constants.py 整表直译，设计 §5.1）
 * 迁移自 nonebot-plugin-maimaidx（Yuri-YuzuChaN），字段与数值逐项对照源文件。
 */

// 投票
export const VOTE_URL = 'https://www.yuzuchan.moe/maimaidx/aliases'

export const SONGS_PER_PAGE = 25

export const FORTUNE = [
  '拼机', '推分', '越级', '下埋', '夜勤', '练底力', '练手法',
  '打旧框', '干饭', '抓绝赞', '收歌', '打大歌', '推AP',
]

/** 评价小写枚举（顺序 = ACHIEVEMENT_LIST 阈值顺序） */
export const RANK_SP = [
  'd', 'c', 'b', 'bb', 'bbb', 'a', 'aa', 'aaa', 's', 'sp', 'ss', 'ssp', 'sss', 'sssp',
]

export const STATISTICS_KEYS = [
  'clear', 's', 'sp', 'ss', 'ssp', 'sss', 'sssp', 'sync',
  'fc', 'fcp', 'ap', 'app', 'fs', 'fsp', 'fsd', 'fsdp',
]

/** 评价大写形式（p → +） */
export const RANK_PLUS = RANK_SP.map(k => k.replace('p', '+'))

/** 小写评价 → 图标名（sp → Sp、sssp → SSSp） */
export const RANK_MAP = Object.fromEntries(
  RANK_SP.map(k => [k, k.endsWith('p') ? k.slice(0, -1).toUpperCase() + 'p' : k.toUpperCase()])
)

export const COMBO_SP = ['fc', 'fcp', 'ap', 'app']
/**
 * ⚠️ 源 constants.py:67 是**显式字面量**而非对 COMBO_SP 做 `.replace("p","+")` ——
 * 因为 `'ap'.replace('p','+')` 会得到 `'a+'`（替换的是 'ap' 里的那个 p，不是后缀），
 * 于是 'ap'/'app' 全部丢失。曾据此写错过：`plate 13 ap` 会被守卫拒、`progress 13 ap`
 * 取 PLAN_MAP 得到 undefined。RANK_PLUS/SYNC_PLUS 由 replace 派生是安全的
 * （那些键里除后缀外不含 'p'），唯独 COMBO 必须照抄源的字面量。
 */
export const COMBO_PLUS = ['fc', 'fc+', 'ap', 'ap+']
/** fc 小写 → 图标名（FC/FCp/AP/APp） */
export const COMBO_MAP = Object.fromEntries(
  COMBO_SP.map(k => [k, k.length > 2 && k.endsWith('p') ? k.toUpperCase().slice(0, -1) + 'p' : k.toUpperCase()])
)

export const SYNC_D_SP = ['fs', 'fsp', 'fsd', 'fsdp']
export const SYNC_SP = ['fs', 'fsp', 'fdx', 'fdxp']
export const SYNC_PLUS = SYNC_SP.map(k => k.replace('p', '+'))
export const SYNC_MAP = {
  fs: 'FS', fsp: 'FSp', fsd: 'FSD', fdx: 'FSD',
  fsdp: 'FSDp', fdxp: 'FSDp', sync: 'Sync',
}

/**
 * 完成表计划字 → 达成状态组（源 constants.py CB_SYNC_MAP，源 efa55a9 新增）
 *
 * 定数完成表「13fs完成表」类计划不再只是 fc/ap 布尔：键是计划字面（可带 +），
 * 值是「算作达成该计划」的状态集合（含自身与更高档）。如 fc → fc/fcp/ap/app：
 * 成绩状态为 fc、fc+、ap、app 任一都算「fc 已达成」。
 * 键序即组内档位序（`plan.indexOf(status)` 作全清徽章判定阈值）。
 */
export const CB_SYNC_MAP = {
  fc: ['fc', 'fcp', 'ap', 'app'],
  'fc+': ['fcp', 'ap', 'app'],
  ap: ['ap', 'app'],
  'ap+': ['app'],
  fs: ['fs', 'fsp', 'fsd', 'fsdp'],
  'fs+': ['fsp', 'fsd', 'fsdp'],
  fdx: ['fsd', 'fsdp'],
  'fdx+': ['fsdp'],
}

/** 连击/同步状态 → 图标名（完成表计划组用；源 `(COMBO_MAP | SYNC_MAP)` 合并查表） */
export const CB_ICON_MAP = { ...COMBO_MAP, ...SYNC_MAP }

export const DIFFS = ['Basic', 'Advanced', 'Expert', 'Master', 'Re:Master']

export const LEVEL_LIST = [
  '1', '2', '3', '4', '5', '6', '7', '7+', '8', '8+', '9', '9+',
  '10', '10+', '11', '11+', '12', '12+', '13', '13+', '14', '14+', '15',
]

export const LEVEL_INDEX_MAP = Object.fromEntries(LEVEL_LIST.map((lv, i) => [lv, i]))

export const ACHIEVEMENT_LIST = [
  50.0, 60.0, 70.0, 75.0, 80.0, 90.0, 94.0, 97.0, 98.0,
  99.0, 99.5, 100.0, 100.5,
]

export const BASE_RA_SPP = [
  7.0, 8.0, 9.6, 11.2, 12.0, 13.6, 15.2, 16.8, 20.0,
  20.3, 20.8, 21.1, 21.6, 22.4,
]

export const SD_VERSION = {
  '初': 'maimai',
  '真': 'maimai PLUS',
  '超': 'maimai GreeN',
  '檄': 'maimai GreeN PLUS',
  '橙': 'maimai ORANGE',
  '暁': 'maimai ORANGE PLUS',
  '晓': 'maimai ORANGE PLUS',
  '桃': 'maimai PiNK',
  '櫻': 'maimai PiNK PLUS',
  '樱': 'maimai PiNK PLUS',
  '紫': 'maimai MURASAKi',
  '菫': 'maimai MURASAKi PLUS',
  '堇': 'maimai MURASAKi PLUS',
  '白': 'maimai MiLK',
  '雪': 'MiLK PLUS',
  '輝': 'maimai FiNALE',
  '辉': 'maimai FiNALE',
}

export const DX_VERSION = {
  ...SD_VERSION,
  '熊': 'maimai でらっくす',
  '華': 'maimai でらっくす PLUS',
  '华': 'maimai でらっくす PLUS',
  '爽': 'maimai でらっくす Splash',
  '煌': 'maimai でらっくす Splash PLUS',
  '宙': 'maimai でらっくす UNiVERSE',
  '星': 'maimai でらっくす UNiVERSE PLUS',
  '祭': 'maimai でらっくす FESTiVAL',
  '祝': 'maimai でらっくす FESTiVAL PLUS',
  '双': 'maimai でらっくす BUDDiES',
  '宴': 'maimai でらっくす BUDDiES PLUS',
  '镜': 'maimai でらっくす PRiSM',
  '彩': 'maimai でらっくす PRiSM PLUS',
  '丸': 'maimai でらっくす CiRCLE',
  '廻': 'maimai でらっくす CiRCLE PLUS',
}

export const DX_CN_VERSION = {
  '舞萌DX': ['熊&华', 'maimai でらっくす'],
  '舞萌DX 2021': ['爽&煌', 'maimai でらっくす Splash'],
  '舞萌DX 2022': ['宙&星', 'maimai でらっくす UNiVERSE'],
  '舞萌DX 2023': ['祭&祝', 'maimai でらっくす FESTiVAL'],
  '舞萌DX 2024': ['双&宴', 'maimai でらっくす BUDDiES'],
  '舞萌DX 2025': ['镜', 'maimai でらっくす PRiSM'],
  '舞萌DX 2026': ['彩', 'maimai でらっくす PRiSM PLUS'],
  '舞萌DX 2027': ['丸&廻', 'maimai でらっくす CiRCLE'],
}

/** 全版本英文名去重列表（保持插入序） */
export const ALL_VERSION = [...new Set(Object.values(DX_VERSION))]

export const VERSION_MAP = {
  '真': [[SD_VERSION['真'], SD_VERSION['初']], '真'],
  '超': [[SD_VERSION['超']], '超'],
  '檄': [[SD_VERSION['檄']], '檄'],
  '橙': [[SD_VERSION['橙']], '橙'],
  '暁': [[SD_VERSION['暁']], '暁'],
  '桃': [[SD_VERSION['桃']], '桃'],
  '櫻': [[SD_VERSION['櫻']], '櫻'],
  '紫': [[SD_VERSION['紫']], '紫'],
  '菫': [[SD_VERSION['菫']], '菫'],
  '白': [[SD_VERSION['白']], '白'],
  '雪': [[SD_VERSION['雪']], '雪'],
  '輝': [[SD_VERSION['輝']], '輝'],
  '霸': [[...new Set(Object.values(SD_VERSION))], '舞'],
  '舞': [[...new Set(Object.values(SD_VERSION))], '舞'],
  '熊': [[DX_VERSION['熊']], '熊&华'],
  '华': [[DX_VERSION['熊']], '熊&华'],
  '華': [[DX_VERSION['熊']], '熊&华'],
  '爽': [[DX_VERSION['爽']], '爽&煌'],
  '煌': [[DX_VERSION['爽']], '爽&煌'],
  '宙': [[DX_VERSION['宙']], '宙&星'],
  '星': [[DX_VERSION['宙']], '宙&星'],
  '祭': [[DX_VERSION['祭']], '祭&祝'],
  '祝': [[DX_VERSION['祭']], '祭&祝'],
  '双': [[DX_VERSION['双']], '双&宴'],
  '宴': [[DX_VERSION['双']], '双&宴'],
  '镜': [[DX_VERSION['镜']], '镜'],
  '彩': [[DX_VERSION['彩']], '彩'],
  '丸': [[DX_VERSION['丸']], '丸&廻'],
  '廻': [[DX_VERSION['丸']], '丸&廻'],
}

/**
 * 简繁归一表（源 PLATE_CN）。
 * ⚠️ 与源方向**相反**：源上游把牌名统一到官方繁体（源 efa55a9/db8d8b1，PRiSM 官方牌名是「鏡」），
 * 而本地 VERSION_MAP / plate_data.json 键 / DX_CN_VERSION 全是简体「镜」，
 * 故本地归一方向是「繁体输入 → 简体键」——键成员自动进 VERSION_CHARS，繁体写法即被识别。
 */
export const PLATE_CN = { '晓': '暁', '樱': '櫻', '堇': '菫', '辉': '輝', '华': '華', '鏡': '镜' }

/**
 * 版本字表（牌子表与随心配变体**共用同一份**，勿各自维护）
 *
 * 成员 = `VERSION_MAP` 的键 ∪ `PLATE_CN` 的键（简繁双写都在内），故它天然覆盖
 * 需求文档里那份「止于宴」的旧列表，并含实测曲库已有的 `镜`/`彩`/`丸`/`廻`。
 * 用途：① 牌子表正则的字符类；② 随心配 `<版本>50` 的 token 表。
 */
export const VERSION_CHARS = Object.keys({ ...VERSION_MAP, ...PLATE_CN }).join('')
/** 称号字（真极/真神…）+ 两字词「舞舞」「大将」另行处理 */
export const PLAN_CHARS = '極极将神者'

/**
 * 曲目分类 → info_xxx.png 切图名
 *
 * 前半是**水鱼口径**中文名（合并库 `Song.genre` 的取值域），后半是**落雪内部串**——
 * 后者只作防御：正常路径上落雪独有曲的 genre 已在合并时归一成中文（`LXNS_GENRE_CN`），
 * 留着是为了万一漏归一，图标至少不退化（`|| 'game'` 兜底会把图标画成「其他游戏」）。
 */
export const CATEGORY = {
  '流行&动漫': 'anime',
  '舞萌': 'maimai',
  'niconico & VOCALOID': 'niconico',
  '东方Project': 'touhou',
  '其他游戏': 'game',
  '音击&中二节奏': 'ongeki',
  'POPSアニメ': 'anime',
  'maimai': 'maimai',
  'niconicoボーカロイド': 'niconico',
  '東方Project': 'touhou',
  'ゲームバラエティ': 'game',
  'オンゲキCHUNITHM': 'ongeki',
  '宴会場': '宴会场',
}

/**
 * 落雪 genre（LXNS 内部串）→ 合并库通行的**水鱼口径中文分类名**
 *
 * ⚠️ 合并库的 `Song.genre` 一律是水鱼口径（上面 `CATEGORY` 前半那批中文名）。落雪独有曲
 * （水鱼曲库滞后、尚未收录）若直接把 `raw.genre` 落库，会带进 `maimai` /
 * `オンゲキCHUNITHM` 这类内部串：图面上的分类文字（`views.js:486/573/655` 直接渲染
 * `song.genre`）、猜歌提示（`guess.js`）跟着串味，按 genre 精确比对的消费方也会漏判。
 * 实测 2026-09-16：水鱼滞后于落雪 8 曲（合并后 10 个条目，例：11820 Xaleid◆scopiX）。
 *
 * 映射口径 = **图标**：每行左右两项在 `CATEGORY` 里指向同一个 `info_xxx.png`，
 * 故按分类筛选（`variantSpec.js` 的 `GENRE_BY_ICON`）行为不变，只是把显示与数据口径归一到中文。
 * 表内未收录的串保持原样——宁可显示日文，也不要错归到别的分类。
 * 覆盖性与图标一致性由 `tests/merge.test.js` 对着落雪 `genres` 表逐条断言。
 */
export const LXNS_GENRE_CN = {
  'POPSアニメ': '流行&动漫',
  'niconicoボーカロイド': 'niconico & VOCALOID',
  '東方Project': '东方Project',
  'ゲームバラエティ': '其他游戏',
  'maimai': '舞萌',
  'オンゲキCHUNITHM': '音击&中二节奏',
  '宴会場': '宴会場',
}
