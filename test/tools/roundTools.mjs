//roundTools, 供各測試檔共用: 建立夾具資料夾、合成地震數據、執行一輪並收集結果、事件、srLog、console與各資料夾內容
import fs from 'fs'
import util from 'util'
import crypto from 'crypto'
import { mock } from 'node:test'
import _ from 'lodash-es'
import WDwdataTweqod from '../../src/WDwdataTweqod.mjs'


//keysFd, 七個工作資料夾之選項鍵
let keysFd = ['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']

//fdsOf, 夾具資料夾base下之七個工作資料夾路徑, 不建立
let fdsOf = (base) => _.fromPairs(_.map(keysFd, (k) => [k, `${base}/${k}`]))

//initFolders, 清空base並建立七個工作資料夾
let initFolders = (base) => {
    fs.rmSync(base, { recursive: true, force: true })
    let fds = fdsOf(base)
    _.each(fds, (fd) => fs.mkdirSync(fd, { recursive: true }))
    return fds
}

//getEq, 合成地震數據; 各欄之值由depth區分
let getEq = (id, depth) => ({ id, ml: `m${depth}`, depth })

//md5, 不經套件之雜湊
let md5 = (c) => crypto.createHash('md5').update(c).digest('hex')

//getRec, 該數據之前次紀錄內容
let getRec = (eq) => ({ id: eq.id, hash: md5(JSON.stringify(eq)) })

//writeRec, 於資料夾fd寫入數據檔<name>.json
let writeRec = (fd, name, rec) => fs.writeFileSync(`${fd}/${name}.json`, JSON.stringify(rec), 'utf8')

//readFileOri, readdirOri, 測試輔助讀取用之原函數, 不受各案對fs之替身影響
let readFileOri = fs.readFileSync
let readdirOri = fs.readdirSync

//readTree, 資料夾內容(相對路徑對內容): 檔案為文字, 資料夾為'<dir>', 連結為'<link>'(不進入); 資料夾不存在時為null
//路徑以原寫法接名稱, 使fd含'..'者讀到系統所到之資料夾(path.join會先依字面消去)
let readTree = (fd) => {
    if (!fs.existsSync(fd)) {
        return null
    }
    let r = {}
    let walk = (rel) => {
        _.each(readdirOri(`${fd}/${rel}`, { withFileTypes: true }), (d) => {
            let k = rel ? `${rel}/${d.name}` : d.name
            if (d.isSymbolicLink()) {
                r[k] = '<link>'
            }
            else if (d.isDirectory()) {
                r[k] = '<dir>'
                walk(k)
            }
            else {
                r[k] = readFileOri(`${fd}/${k}`, 'utf8')
            }
        })
    }
    walk('')
    return r
}

//pickErr, 取錯誤物件之訊息、cause(不得附原錯誤)與全部自有可列舉屬性
let pickErr = (err) => ({ msg: err.message, cause: err.cause, props: { ...err } })

//compareOf, 比對筆數之預期內容
let compareOf = (kp = {}) => ({ numRemove: 0, numAdd: 0, numModify: 0, numSame: 0, ...kp })

//successOf, 成功清單之預期內容
let successOf = (kp = {}) => ({ add: [], modify: [], remove: [], ...kp })

//runRound, 執行一輪; opt為套件選項(useShowLog未給時為true, srLog未給時收集之), 回傳:
//res(本輪結果), evs(全部change事件), errEvs(type為error之事件取event、id、msg、code), warns(srLog.warn收到之紀錄), cons(console之各次輸出), errs(輸出至console之錯誤物件), text(以上全部之文字), 與各資料夾之內容(fd)
let runRound = async(fds, opt = {}) => {
    let cons = []
    let errs = []
    let warns = []
    let logs = []
    let evs = []
    let ms = _.map(['log', 'info', 'warn', 'error', 'debug', 'dir', 'trace'], (k) => mock.method(console, k, (...args) => {
        cons.push(util.inspect(args, { depth: 10 }))
        errs.push(..._.filter(args, (v) => v instanceof Error))
    }))
    let srLog = {
        info: (o) => logs.push(o),
        warn: (o) => {
            warns.push(o)
            logs.push(o)
        },
        error: (o) => logs.push(o),
    }
    let res
    try {
        let ev = await WDwdataTweqod('test-token', { srLog, ...fds, ...opt })
        res = await new Promise((resolve) => {
            ev.on('change', (msg) => evs.push({ ...msg }))
            ev.on('end', resolve)
        })
    }
    finally {
        _.each(ms, (m) => m.mock.restore())
    }
    return {
        res,
        evs,
        errEvs: _.map(_.filter(evs, (v) => v.type === 'error'), (v) => _.pick(v, ['event', 'id', 'msg', 'code'])),
        warns,
        cons,
        errs,
        text: util.inspect([cons, logs, evs, res], { depth: 10 }),
        fd: _.mapValues(fds, readTree),
    }
}

//rejectOf, 取得工廠函數reject之錯誤, 未reject者回傳null
let rejectOf = (opt, token = 'test-token') => WDwdataTweqod(token, opt).then(() => null, (err) => err)


export {
    keysFd,
    fdsOf,
    initFolders,
    getEq,
    md5,
    getRec,
    writeRec,
    readTree,
    pickErr,
    compareOf,
    successOf,
    runRound,
    rejectOf
}
