import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import util from 'util'
import { mock } from 'node:test'
import assert from 'assert'
import _ from 'lodash-es'
import WDwdataTweqod from '../src/WDwdataTweqod.mjs'


//規格(sgud/rule/rulebook.md第5節):
//1. 選項以wsemi之getOptReader讀取(只讀自有屬性): opt未給或null視為全部未給, 非一般物件即reject
//2. timeToleranceRemove、七個資料夾、六個函數給了而無效即reject(訊息invalid opt.<鍵>: must be …), undefined與null取預設; keepAllData、useShowLog無效取預設
//3. 七個資料夾任兩個相同或互相包含(依實際位置)即reject, 實際位置無從判定亦reject; 檢查在建立任何資料夾之前
//4. 本套件建立之資料夾建不起來或不是資料夾時reject(invalid <鍵>: can not be created or used as a folder)
//5. 選項與資料夾關係檢測不過時不建立任何資料夾、不下載
//本檔一律以funDownloadEqs提供假數據並以全域fetch替身擋下任何連線, 預設資料夾之案以process.chdir至夾具內, 不動到本庫根之資料夾
describe('opt', function() {

    let fdRoot = path.resolve('./test/_tmp/opt')
    let cwdOri = process.cwd()

    //KEYS, 七個資料夾選項與各自之預設資料夾名稱
    let KEYS = ['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']
    let DEFS = {
        fdTagRemove: '_tagRemove',
        fdDwStorage: '_dwStorage',
        fdDwAttime: '_dwAttime',
        fdDwCurrent: '_dwCurrent',
        fdResult: '_result',
        fdTaskCpActualSrc: '_taskCpActualSrc',
        fdTaskCpSrc: '_taskCpSrc',
    }
    let KEYS_FUN = ['funDownloadEqs', 'funDownload', 'funGetCurrent', 'funAdd', 'funModify', 'funRemove']

    let fetchCalls = 0
    let mocks = []

    let msgSame = 'invalid working folders: they must not be the same or contain one another'
    let msgReal = 'invalid working folders: they must be paths whose real location can be read'

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
        mocks.push(mock.method(globalThis, 'fetch', async() => {
            fetchCalls++
            throw new Error('network blocked by test')
        }))
    })

    after(function() {
        _.eachRight(mocks, (m) => m.mock.restore())
        mocks = []
        process.chdir(cwdOri)
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    let mocksLocal = []
    let mockLocal = (...args) => {
        let m = mock.method(...args)
        mocksLocal.push(m)
        return m
    }
    afterEach(function() {
        _.eachRight(mocksLocal, (m) => m.mock.restore())
        mocksLocal = []
        process.chdir(cwdOri)
    })

    //newBase, 建立一個空夾具並切換工作目錄至其內(預設資料夾為相對路徑, 須落於夾具內)
    let newBase = (tag) => {
        let base = path.join(fdRoot, tag)
        fs.rmSync(base, { recursive: true, force: true })
        fs.mkdirSync(base, { recursive: true })
        process.chdir(base)
        return base
    }

    //dirs, 七個資料夾各自獨立之絕對路徑
    let dirs = (base) => {
        return _.fromPairs(_.map(KEYS, (k) => [k, path.join(base, k)]))
    }

    //snap, 列出fd內各項目(不跟隨連結)之相對路徑與內容
    let snap = (fd) => {
        let r = {}
        let walk = (relDir) => {
            _.each(fs.readdirSync(path.join(fd, relDir)).sort(), (name) => {
                let rel = relDir === '' ? name : `${relDir}/${name}`
                let st = fs.lstatSync(path.join(fd, rel))
                if (st.isSymbolicLink()) {
                    r[rel] = '<link>'
                }
                else if (st.isDirectory()) {
                    r[rel] = '<folder>'
                    walk(rel)
                }
                else {
                    r[rel] = fs.readFileSync(path.join(fd, rel), 'utf8')
                }
            })
        }
        walk('')
        return r
    }

    let eqA = { id: '114101', ml: '5.1', depth: '10.1' }
    let eqB = { id: '114102', ml: '5.2', depth: '10.2' }

    //eqsOf, funDownloadEqs假數據, 每輪回傳新陣列
    let eqsOf = (...eqs) => {
        return async() => [...eqs]
    }

    let waitEnd = (ev) => {
        return new Promise((resolve, reject) => {
            let t = setTimeout(() => reject(new Error('end not emitted in 20s')), 20000)
            ev.on('end', (res) => {
                clearTimeout(t)
                resolve(res)
            })
        })
    }

    //runRound, 建構並等本輪結束
    let runRound = async(opt) => {
        let ev = await WDwdataTweqod('test-token', { useShowLog: false, funDownloadEqs: eqsOf(eqA), ...opt })
        return waitEnd(ev)
    }

    //expectReject, 預期建構被reject且訊息為msg; 建構成功時先等該輪結束(免背景寫檔)再失敗
    let expectReject = async(opt, msg) => {
        let ev = null
        let err = null
        try {
            ev = await WDwdataTweqod('test-token', opt)
        }
        catch (e) {
            err = e
        }
        if (ev !== null) {
            await waitEnd(ev)
            assert.fail(`須reject[${msg}], 實際建構成功`)
        }
        assert.strict.deepEqual(err.message, msg)
        return err
    }

    //expectRejectClean, 預期reject, 夾具不變(未新建任何資料夾)且未連線下載
    let expectRejectClean = async(base, opt, msg) => {
        let before = snap(base)
        let n = fetchCalls
        let err = await expectReject({ useShowLog: false, funDownloadEqs: eqsOf(eqA), ...opt }, msg)
        assert.strict.deepEqual(snap(base), before)
        assert.strict.equal(fetchCalls, n)
        return err
    }

    let show = (v) => {
        if (v === undefined) {
            return 'undefined'
        }
        return util.inspect(v, { breakLength: Infinity })
    }

    describe('timeToleranceRemove', function() {

        //invalid, 規格: 非負整數以外拒絕, 不得靜默變0(關閉防抖)或解為他值
        let invalid = [-1, 1.5, '1.5', '-1', '', ' ', '0x10', '0b1', '0o7', 'abc', '1h', '1_000', Infinity, 'Infinity', NaN, true, false, [], [5], {}, 5n, Object(5), 2 ** 53, () => 5]
        _.each(invalid, (v) => {
            it(`test opt: timeToleranceRemove為${show(v)}時reject且不建立任何資料夾`, async function() {
                let base = newBase('tol-invalid')
                await expectRejectClean(base, { ...dirs(base), timeToleranceRemove: v }, 'invalid opt.timeToleranceRemove: must be a non-negative integer')
            })
        })

        //valid, 有效值(含數字字串)照收: 防抖時長大於0時缺漏項寫刪除tag(由排程器延後移除任務狀態), 0時不寫
        //防抖時長取遠大於單輪耗時者, 使tag不在同輪即被補掃移除
        let valid = [[0, 0], ['0', 0], [undefined, 0], [null, 0], [60000, 60000], ['60000', 60000], [' 60000 ', 60000], ['1e5', 100000]]
        _.each(valid, ([v, num]) => {
            it(`test opt: timeToleranceRemove為${show(v)}時照收, ${num > 0 ? '缺漏項寫刪除tag' : '不寫刪除tag'}`, async function() {
                let base = newBase('tol-valid')
                let fds = dirs(base)
                let opt = { ...fds, timeToleranceRemove: v }
                await runRound({ ...opt, funDownloadEqs: eqsOf(eqA, eqB) })
                //預設funDownload累積保存(不因清單缺漏而刪除), 以自訂funDownload使下一輪判定eqA缺漏
                let res = await runRound({ ...opt, funDownload: async() => [{ id: eqB.id, hash: 'x' }] })
                assert.strict.equal(fs.existsSync(path.join(fds.fdTagRemove, eqA.id)), num > 0)
                //防抖只延後移除任務狀態: 不論有無啟用, 偵測到缺漏之當輪即呼叫funRemove而刪除結果
                assert.strict.deepEqual(res.success.remove, [eqA.id])
                assert.strict.equal(fs.existsSync(path.join(fds.fdResult, eqA.id)), false)
            })
        })

    })

    describe('folders', function() {

        //invalid, 規格: 資料夾給了而無效即reject, 不得改用預設
        let invalid = [
            ['', 'must be a non-empty string'],
            ['   ', 'must be a non-blank string'],
            [0, 'must be a non-empty string'],
            [1, 'must be a non-empty string'],
            [true, 'must be a non-empty string'],
            [false, 'must be a non-empty string'],
            [{}, 'must be a non-empty string'],
            [[], 'must be a non-empty string'],
            [['a'], 'must be a non-empty string'],
            [() => 'a', 'must be a non-empty string'],
            [Object('a'), 'must be a non-empty string'],
            ['a\0b', 'must not contain a NUL character'],
        ]
        _.each(KEYS, (k) => {
            _.each(invalid, ([v, desc], i) => {
                it(`test opt: ${k}為${show(v)}時reject且不建立任何資料夾`, async function() {
                    let base = newBase(`fd-invalid-${k}-${i}`)
                    await expectRejectClean(base, { ...dirs(base), [k]: v }, `invalid opt.${k}: ${desc}`)
                })
            })
        })

        //名稱不能建立者(wsemi之winName, 只於Windows判定)於入口拒絕, 先於建立任何資料夾(R-OPT-02)
        let msgWinName = 'must not contain a name that is reserved on Windows or ends with a dot or space'
        let msgChar = 'must not contain a name with control characters or <>:"|?*'
        _.each(KEYS, (k) => {
            _.each([
                ['結尾為點', './a.', msgWinName],
                ['結尾為空白', './a ', msgWinName],
                ['為保留裝置名', './con', msgWinName],
                ['之上層為保留裝置名', './nul/a', msgWinName],
                ['含不允許之字元', './a<b', msgChar],
                ['含冒號', './a:b', msgChar],
                ['之上層含不允許之字元', './a?b/c', 'must not contain a parent folder name with control characters or <>:"|?*'],
            ], ([name, v, desc], i) => {
                it(`test opt: ${k}之名稱${name}時於Windows上reject且不建立任何資料夾`, async function() {
                    if (process.platform !== 'win32') {
                        this.skip() //其他平台為合法名稱
                    }
                    let base = newBase(`fd-name-${k}-${i}`)
                    await expectRejectClean(base, { [k]: v }, `invalid opt.${k}: ${desc}`)
                })
            })
        })

        //未給、undefined、null取預設資料夾名稱
        _.each([['未給', 'omit'], ['undefined', undefined], ['null', null]], ([name, v]) => {
            it(`test opt: 七個資料夾為${name}時使用預設資料夾, 結果寫至_result`, async function() {
                let base = newBase(`fd-default-${name}`)
                let opt = { timeToleranceRemove: 1000 }
                if (v !== 'omit') {
                    _.each(KEYS, (k) => {
                        opt[k] = v
                    })
                }
                let res = await runRound(opt)
                assert.strict.deepEqual(res.success.add, [eqA.id])
                assert.strict.deepEqual(_.sortBy(fs.readdirSync(base)), _.sortBy(_.values(DEFS)))
                assert.strict.deepEqual(fs.readFileSync(path.join(base, '_result', eqA.id, `${eqA.id}.json`), 'utf8'), JSON.stringify(eqA))
            })
        })

        it('test opt: timeToleranceRemove為0時不建立fdTagRemove', async function() {
            let base = newBase('fd-notag')
            await runRound({})
            assert.strict.deepEqual(_.sortBy(fs.readdirSync(base)), _.sortBy(_.values(_.omit(DEFS, 'fdTagRemove'))))
        })

        //valid, 有效值與另一種寫法(相對路徑、結尾有分隔字元、多層尚不存在)
        let forms = [
            ['絕對路徑', (base, k) => path.join(base, k)],
            ['相對路徑', (base, k) => `./${k}`],
            ['結尾有斜線', (base, k) => `${path.join(base, k)}/`],
            ['結尾有平台分隔字元', (base, k) => `${path.join(base, k)}${path.sep}`],
            ['多層尚不存在', (base, k) => path.join(base, 'deep', k, 'x')],
        ]
        _.each(forms, ([name, f], i) => {
            it(`test opt: 七個資料夾以${name}給定時建立並作為資料夾使用, 本輪成功`, async function() {
                let base = newBase(`fd-form-${i}`)
                let opt = _.fromPairs(_.map(KEYS, (k) => [k, f(base, k)]))
                let res = await runRound({ ...opt, timeToleranceRemove: 1000 })
                assert.strict.deepEqual(res.success.add, [eqA.id])
                assert.strict.deepEqual(fs.readFileSync(path.join(path.resolve(opt.fdResult), eqA.id, `${eqA.id}.json`), 'utf8'), JSON.stringify(eqA))
                _.each(KEYS, (k) => {
                    assert.ok(fs.statSync(path.resolve(opt[k])).isDirectory(), k)
                })
            })
        })

    })

    describe('functions', function() {

        let invalid = ['x', 1, true, false, {}, [], new Map(), Promise.resolve()]
        _.each(KEYS_FUN, (k) => {
            _.each(invalid, (v, i) => {
                it(`test opt: ${k}為${show(v)}時reject且不建立任何資料夾`, async function() {
                    let base = newBase(`fun-invalid-${k}-${i}`)
                    await expectRejectClean(base, { ...dirs(base), [k]: v }, `invalid opt.${k}: must be a function`)
                })
            })
        })

        it('test opt: 預設funRemove不因funRemove給錯型別而被使用(結果資料夾不被刪除)', async function() {
            let base = newBase('fun-remove')
            let fds = dirs(base)
            await runRound({ ...fds })
            let fpRes = path.join(fds.fdResult, eqA.id, `${eqA.id}.json`)
            assert.ok(fs.existsSync(fpRes))
            //下一輪若被接受, 自訂funDownload使eqA判定缺漏而由預設funRemove刪除結果
            let ev = null
            let err = null
            try {
                ev = await WDwdataTweqod('test-token', { ...fds, useShowLog: false, funDownload: async() => [{ id: 'other', hash: 'x' }], funRemove: 'x' })
            }
            catch (e) {
                err = e
            }
            if (ev !== null) {
                await waitEnd(ev)
            }
            assert.ok(fs.existsSync(fpRes), '結果資料夾不得被預設funRemove刪除')
            assert.strict.equal(err?.message, 'invalid opt.funRemove: must be a function')
        })

        _.each([['null', null], ['undefined', undefined]], ([name, v]) => {
            it(`test opt: funDownloadEqs、funDownload、funGetCurrent、funAdd、funModify、funRemove為${name}時各使用預設函數`, async function() {
                let base = newBase(`fun-${name}`)
                let fds = dirs(base)
                let none = { funDownload: v, funGetCurrent: v, funAdd: v, funModify: v, funRemove: v }
                let r1 = await runRound({ ...fds, ...none })
                assert.strict.deepEqual(r1.success.add, [eqA.id])
                assert.strict.deepEqual(fs.readFileSync(path.join(fds.fdResult, eqA.id, `${eqA.id}.json`), 'utf8'), JSON.stringify(eqA))

                //funDownloadEqs亦同: 使用預設下載(本檔之fetch替身擋下, 本輪取消)
                let n = fetchCalls
                let r2 = await runRound({ ...fds, ...none, funDownloadEqs: v })
                assert.strict.equal(fetchCalls, n + 1)
                assert.strict.equal(r2.msgCancel, 'error at proc-callfun-download')
            })
        })

        it('test opt: 六個自訂函數(同步與async)皆照收並被呼叫', async function() {
            let base = newBase('fun-custom')
            let fds = dirs(base)
            let calls = []
            let items = (list) => list.map((v) => ({ id: v.id, hash: v.hash }))
            let now = [{ id: 'a', hash: '1' }, { id: 'b', hash: '1' }]
            let cur = []
            let opt = {
                ...fds,
                funDownloadEqs: () => [],
                funDownload: () => {
                    calls.push('download')
                    return items(now)
                },
                funGetCurrent: async() => {
                    calls.push('getCurrent')
                    return items(cur)
                },
                funAdd: (v) => {
                    calls.push(`add ${v.id}`)
                },
                funModify: async(v) => {
                    calls.push(`modify ${v.id}`)
                },
                funRemove: (v) => {
                    calls.push(`remove ${v.id}`)
                },
            }
            await runRound(opt)
            cur = [{ id: 'a', hash: '1' }, { id: 'b', hash: '0' }, { id: 'c', hash: '1' }]
            await runRound(opt)
            assert.strict.deepEqual(calls, ['download', 'getCurrent', 'add a', 'add b', 'download', 'getCurrent', 'remove c', 'modify b'])
        })

    })

    describe('keepAllData and useShowLog', function() {

        //規格: keepAllData無效取預設true; 只有false不保留來源紀錄
        let rec = {
            EarthquakeNo: 114101,
            ReportContent: 'x',
            EarthquakeInfo: {
                OriginTime: '2025-06-15 05:07:13',
                FocalDepth: 10.1,
                Epicenter: { Location: 'loc', EpicenterLongitude: 121.5, EpicenterLatitude: 23.5 },
                EarthquakeMagnitude: { MagnitudeType: 'ML', MagnitudeValue: 5.1 },
            },
        }
        _.each([['未給', 'omit', true], ['undefined', undefined, true], ['null', null, true], ['true', true, true], ['false', false, false], ['\'false\'', 'false', true], ['0', 0, true]], ([name, v, keep]) => {
            it(`test opt: keepAllData為${name}時${keep ? '保留' : '不保留'}來源紀錄`, async function() {
                let base = newBase('keepAll')
                let fds = dirs(base)
                mockLocal(globalThis, 'fetch', async() => ({ ok: true, status: 200, json: async() => ({ records: { Earthquake: [rec] } }) }))
                let opt = { ...fds, funDownloadEqs: null }
                if (v !== 'omit') {
                    opt.keepAllData = v
                }
                await runRound(opt)
                let j = JSON.parse(fs.readFileSync(path.join(fds.fdDwStorage, '114101.json'), 'utf8'))
                assert.strict.equal(_.has(j, 'data'), keep)
            })
        })

        _.each([['未給', 'omit', true], ['undefined', undefined, true], ['null', null, true], ['true', true, true], ['false', false, false], ['\'false\'', 'false', true], ['0', 0, true]], ([name, v, show]) => {
            it(`test opt: useShowLog為${name}時${show ? '輸出' : '不輸出'}錯誤至console`, async function() {
                let base = newBase('showLog')
                let n = 0
                let logOri = console.log
                let funDownload = async() => {
                    throw new Error('download boom')
                }
                let opt = { ...dirs(base), funDownloadEqs: null, funDownload }
                if (v !== 'omit') {
                    opt.useShowLog = v
                }
                let res
                console.log = () => {
                    n++
                }
                try {
                    let ev = await WDwdataTweqod('test-token', opt)
                    res = await waitEnd(ev)
                }
                finally {
                    console.log = logOri
                }
                assert.strict.equal(res.msgCancel, 'error at proc-callfun-download')
                assert.strict.equal(n > 0, show)
            })
        })

        //規格: opt.debug為true時, 無效而取預設之鍵經opt.funLog輸出警告(本套件名稱、鍵名、種類描述與所採之預設, 不含傳入之值)
        it('test opt: debug為true時, keepAllData與useShowLog無效之警告帶本套件名稱、種類描述與預設', async function() {
            let base = newBase('warn-debug')
            let msgs = []
            let res = await runRound({ ...dirs(base), debug: true, funLog: (msg) => msgs.push(msg), keepAllData: 'yes', useShowLog: 'yes' })
            assert.strict.deepEqual(res.success.add, [eqA.id])
            assert.strict.deepEqual(msgs, [
                '[w-dwdata-tweqod WDwdataTweqod] invalid opt.keepAllData: must be a boolean, using default true',
                '[w-dwdata-tweqod WDwdataTweqod] invalid opt.useShowLog: must be a boolean, using default true',
            ])
        })

    })

    describe('opt object', function() {

        //規格: opt未給或null視為全部未給; 非一般物件即reject; 只讀自有屬性
        let notPlain = [
            ['陣列', []],
            ['函數', () => {}],
            ['數字', 1],
            ['字串', 'abc'],
            ['布林', true],
            ['Map', new Map()],
            ['類別實例', new (class Opt {
                constructor() {
                    this.fdResult = 'x'
                }
            })()],
            ['繼承屬性之物件', Object.create({ fdResult: 'x' })],
        ]
        _.each(notPlain, ([name, v], i) => {
            it(`test opt: opt為${name}時reject且不建立任何資料夾`, async function() {
                let base = newBase(`opt-notplain-${i}`)
                let n = fetchCalls
                await expectReject(v, 'invalid opt: must be a readable object')
                assert.strict.deepEqual(snap(base), {})
                assert.strict.equal(fetchCalls, n)
            })
        })

        it('test opt: opt為已撤銷之Proxy時reject且不建立任何資料夾', async function() {
            let base = newBase('opt-revoked')
            let p = Proxy.revocable({}, {})
            p.revoke()
            await expectReject(p.proxy, 'invalid opt: must be a readable object')
            assert.strict.deepEqual(snap(base), {})
        })

        _.each([['未給', undefined], ['null', null]], ([name, v]) => {
            it(`test opt: opt為${name}時全部取預設(預設下載由fetch替身擋下而本輪取消, 使用預設資料夾)`, async function() {
                let base = newBase('opt-none')
                let n = fetchCalls
                let logOri = console.log
                console.log = () => {}
                let res
                try {
                    let ev = v === undefined ? await WDwdataTweqod('test-token') : await WDwdataTweqod('test-token', v)
                    res = await waitEnd(ev)
                }
                finally {
                    console.log = logOri
                }
                assert.strict.equal(res.msgCancel, 'error at proc-callfun-download')
                assert.strict.equal(fetchCalls, n + 1)
                assert.strict.deepEqual(_.sortBy(fs.readdirSync(base)), _.sortBy(_.values(_.omit(DEFS, 'fdTagRemove'))))
            })
        })

        //token於兩個下載函數皆未給時為必須參數
        _.each([['未給', undefined], ['null', null], ['空字串', ''], ['純空白', ' \t'], ['數字', 123], ['物件', {}], ['陣列', ['x']]], ([name, v], i) => {
            it(`test opt: 兩個下載函數皆未給而token為${name}時reject, 不建立任何資料夾且不連線`, async function() {
                let base = newBase(`token-bad-${i}`)
                let n = fetchCalls
                await assert.rejects(WDwdataTweqod(v, { useShowLog: false }), (err) => {
                    assert.strict.equal(err.message, 'invalid token: must be a non-blank string')
                    return true
                })
                assert.strict.deepEqual(snap(base), {})
                assert.strict.equal(fetchCalls, n)
            })
        })

        _.each(['funDownload', 'funDownloadEqs'], (key) => {
            it(`test opt: 只給${key}時不使用token故不檢核, 本輪照常完成`, async function() {
                let base = newBase(`token-${key}`)
                let n = fetchCalls
                let res = await waitEnd(await WDwdataTweqod(undefined, { ...dirs(base), useShowLog: false, [key]: async() => [] }))
                assert.strict.equal(res.msgCancel, 'no data') //下載函數有被採用(回空陣列), 不是以token連線失敗
                assert.strict.equal(fetchCalls, n)
            })
        })

        it('test opt: 選項檢測先於token檢測', async function() {
            newBase('token-order')
            await assert.rejects(WDwdataTweqod('', { timeToleranceRemove: '1h' }), /^Error: invalid opt\.timeToleranceRemove/)
        })

        it('test opt: opt為原型為null之物件時讀其自有屬性', async function() {
            let base = newBase('opt-nullproto')
            let fds = dirs(base)
            let opt = Object.assign(Object.create(null), fds, { useShowLog: false, funDownloadEqs: eqsOf(eqA) })
            let ev = await WDwdataTweqod('test-token', opt)
            let res = await waitEnd(ev)
            assert.strict.deepEqual(res.success.add, [eqA.id])
            assert.ok(fs.existsSync(path.join(fds.fdResult, eqA.id, `${eqA.id}.json`)))
        })

        _.each(['fdResult', 'fdDwStorage', 'timeToleranceRemove'], (k) => {
            it(`test opt: ${k}只存在於原型鏈時不被採用`, async function() {
                let base = newBase(`opt-proto-${k}`)
                let v = k === 'timeToleranceRemove' ? 'abc' : path.join(base, 'polluted')
                Object.prototype[k] = v // eslint-disable-line no-extend-native
                try {
                    let res = await runRound({})
                    assert.strict.deepEqual(res.success.add, [eqA.id])
                }
                finally {
                    delete Object.prototype[k]
                }
                assert.strict.equal(fs.existsSync(path.join(base, 'polluted')), false)
                assert.ok(fs.existsSync(path.join(base, '_result', eqA.id, `${eqA.id}.json`)))
            })
        })

        it('test opt: funRemove只存在於原型鏈時不被呼叫', async function() {
            let base = newBase('opt-proto-fun')
            let calls = 0
            Object.prototype.funRemove = () => { // eslint-disable-line no-extend-native
                calls++
            }
            try {
                await runRound({ funDownloadEqs: eqsOf(eqA) })
                await runRound({ funDownload: async() => [{ id: 'other', hash: 'x' }] })
            }
            finally {
                delete Object.prototype.funRemove
            }
            assert.strict.equal(calls, 0)
            assert.strict.equal(fs.existsSync(path.join(base, '_result', eqA.id)), false)
        })

    })

    describe('folder relation', function() {

        //21組 × (相同、前含後、後含前)
        let pairs = []
        _.each(KEYS, (a, i) => {
            _.each(KEYS.slice(i + 1), (b) => {
                pairs.push([a, b])
            })
        })
        let relations = [
            ['相同', (base) => [path.join(base, 'shared'), path.join(base, 'shared')]],
            ['前含後', (base) => [path.join(base, 'outer'), path.join(base, 'outer', 'inner')]],
            ['後含前', (base) => [path.join(base, 'outer', 'inner'), path.join(base, 'outer')]],
        ]
        _.each(pairs, ([a, b]) => {
            _.each(relations, ([name, f], i) => {
                it(`test opt: ${a}與${b}${name}時reject且不建立任何資料夾`, async function() {
                    let base = newBase(`rel-${a}-${b}-${i}`)
                    let [va, vb] = f(base)
                    await expectRejectClean(base, { ...dirs(base), [a]: va, [b]: vb }, msgSame)
                })
            })
        })

        it('test opt: pairs為21組', function() {
            assert.strict.equal(pairs.length, 21)
        })

        it('test opt: 名稱前綴相同但不包含者放行', async function() {
            let base = newBase('rel-prefix')
            let names = ['data', 'data2', 'data-', 'data_x', 'dat', 'data.bak', 'data 1']
            let opt = _.fromPairs(_.map(KEYS, (k, i) => [k, path.join(base, names[i])]))
            let res = await runRound({ ...opt, timeToleranceRemove: 1000 })
            assert.strict.deepEqual(res.success.add, [eqA.id])
        })

        it('test opt: 經".."正規化後相同者reject', async function() {
            let base = newBase('rel-dotdot')
            let fds = dirs(base)
            await expectRejectClean(base, { ...fds, fdResult: `${base}/x/../${path.basename(fds.fdDwStorage)}` }, msgSame)
        })

        it('test opt: 相對與絕對寫法指向相同位置者reject', async function() {
            let base = newBase('rel-relabs')
            await expectRejectClean(base, { ...dirs(base), fdDwStorage: path.join(base, 'same'), fdResult: './same' }, msgSame)
        })

        it('test opt: Windows上僅大小寫不同者視為相同而reject', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let base = newBase('rel-case')
            await expectRejectClean(base, { ...dirs(base), fdDwStorage: path.join(base, 'abc'), fdResult: path.join(base, 'ABC') }, msgSame)
        })

        it('test opt: 選項檢測先於資料夾關係檢測', async function() {
            let base = newBase('rel-order')
            await expectRejectClean(base, { ...dirs(base), fdDwStorage: path.join(base, 's'), fdResult: path.join(base, 's'), funAdd: 'x' }, 'invalid opt.funAdd: must be a function')
        })

        //mkJunction, 建立目錄連結(junction不需權限)
        let mkJunction = (to, fp) => {
            fs.symlinkSync(path.resolve(to), fp, 'junction')
        }

        //dropJunctions, 拆除連結本身並回驗目標完好
        let dropJunctions = (links, target, before) => {
            _.each(links, (fp) => {
                fs.unlinkSync(fp)
                assert.strict.equal(fs.existsSync(fp), false)
            })
            assert.strict.deepEqual(snap(target), before)
        }

        _.each([
            ['fdResult', 'fdDwAttime'],
            ['fdDwAttime', 'fdResult'],
            ['fdDwStorage', 'fdDwAttime'],
            ['fdTagRemove', 'fdDwCurrent'],
            ['fdTaskCpSrc', 'fdDwCurrent'],
        ], ([linked, holder], i) => {
            it(`test opt: ${linked}為連到${holder}之內之junction時reject, 各資料夾內容不變`, async function() {
                let base = newBase(`rel-junction-in-${i}`)
                let real = path.join(base, 'real')
                let sub = path.join(real, 'sub')
                fs.mkdirSync(sub, { recursive: true })
                fs.writeFileSync(path.join(sub, 'keep.json'), 'keep', 'utf8')
                fs.writeFileSync(path.join(real, 'top.json'), 'top', 'utf8')
                let link = path.join(base, 'link')
                mkJunction(sub, link)
                let beforeReal = snap(real)
                try {
                    await expectRejectClean(base, { ...dirs(base), [linked]: link, [holder]: real }, msgSame)
                    assert.strict.deepEqual(snap(real), beforeReal)
                }
                finally {
                    dropJunctions([link], real, beforeReal)
                }
            })
        })

        it('test opt: 兩個不同之junction指向同一資料夾時reject, 資料夾內容不變', async function() {
            let base = newBase('rel-junction-same')
            let shared = path.join(base, 'shared')
            fs.mkdirSync(shared)
            fs.writeFileSync(path.join(shared, 'keep.json'), 'keep', 'utf8')
            let linkA = path.join(base, 'linkA')
            let linkB = path.join(base, 'linkB')
            mkJunction(shared, linkA)
            mkJunction(shared, linkB)
            let before = snap(shared)
            try {
                await expectRejectClean(base, { ...dirs(base), fdDwStorage: linkA, fdResult: linkB }, msgSame)
                assert.strict.deepEqual(snap(shared), before)
            }
            finally {
                dropJunctions([linkA, linkB], shared, before)
            }
        })

        it('test opt: 工作資料夾為連到他處之junction(不重疊)時照常使用', async function() {
            let base = newBase('rel-junction-ok')
            let real = path.join(base, 'realResult')
            fs.mkdirSync(real)
            let link = path.join(base, 'linkResult')
            mkJunction(real, link)
            try {
                let res = await runRound({ ...dirs(base), fdResult: link })
                assert.strict.deepEqual(res.success.add, [eqA.id])
                assert.strict.equal(fs.readFileSync(path.join(real, eqA.id, `${eqA.id}.json`), 'utf8'), JSON.stringify(eqA))
            }
            finally {
                fs.unlinkSync(link)
            }
        })

        it('test opt: 資料夾為懸空junction時reject(實際位置無從判定), 不建立任何資料夾', async function() {
            let base = newBase('rel-dangling')
            let link = path.join(base, 'link')
            mkJunction(path.join(base, 'no-such'), link)
            try {
                await expectRejectClean(base, { ...dirs(base), fdResult: link }, msgReal)
            }
            finally {
                fs.unlinkSync(link)
            }
        })

        _.each(KEYS, (k) => {
            it(`test opt: ${k}之實際位置讀取遭拒時reject(不得當成沒有重疊), 不建立任何資料夾`, async function() {
                let base = newBase(`rel-denied-${k}`)
                let fds = dirs(base)
                fs.mkdirSync(fds[k], { recursive: true })
                let ori = fs.realpathSync.native
                mockLocal(fs.realpathSync, 'native', function(p, ...rest) {
                    if (path.resolve(String(p)) === path.resolve(fds[k])) {
                        let err = new Error(`EPERM: mock failure, realpath '${p}'`)
                        err.code = 'EPERM'
                        throw err
                    }
                    return ori.call(this, p, ...rest)
                })
                await expectRejectClean(base, fds, msgReal)
            })
        })

    })

    describe('folder creation', function() {

        //規格: 建不起來或不是資料夾時reject, 訊息不帶路徑, 系統錯誤碼於code
        _.each(KEYS, (k) => {
            it(`test opt: ${k}之路徑為檔案時reject, 訊息固定且不帶路徑, code為ENOTDIR, 該檔不變`, async function() {
                let base = newBase(`mk-file-${k}`)
                let fds = dirs(base)
                fs.writeFileSync(fds[k], 'occupied', 'utf8')
                let err = await expectReject({ useShowLog: false, funDownloadEqs: eqsOf(eqA), ...fds, timeToleranceRemove: 1000 }, `invalid ${k}: can not be created or used as a folder`)
                assert.strict.deepEqual(Object.keys(err), ['code'])
                assert.strict.equal(err.code, 'ENOTDIR')
                assert.strict.equal(fs.readFileSync(fds[k], 'utf8'), 'occupied')
            })

            it(`test opt: ${k}之建立遭拒時reject且code為系統錯誤碼`, async function() {
                let base = newBase(`mk-deny-${k}`)
                let fds = dirs(base)
                let ori = fs.mkdirSync
                mockLocal(fs, 'mkdirSync', function(p, ...rest) {
                    if (path.resolve(String(p)) === path.resolve(fds[k])) {
                        let err = new Error(`EPERM: mock failure, mkdir '${p}'`)
                        err.code = 'EPERM'
                        throw err
                    }
                    return ori.call(this, p, ...rest)
                })
                let err = await expectReject({ useShowLog: false, funDownloadEqs: eqsOf(eqA), ...fds, timeToleranceRemove: 1000 }, `invalid ${k}: can not be created or used as a folder`)
                assert.strict.equal(err.code, 'EPERM')
                assert.strict.equal(err.message.includes(base), false)
            })
        })

        it('test opt: timeToleranceRemove為1(啟用防抖之最小值)時fdTagRemove之路徑為檔案即reject', async function() {
            let base = newBase('mk-tag-file-1')
            let fds = dirs(base)
            fs.writeFileSync(fds.fdTagRemove, 'occupied', 'utf8')
            await expectReject({ useShowLog: false, funDownloadEqs: eqsOf(eqA), ...fds, timeToleranceRemove: 1 }, 'invalid fdTagRemove: can not be created or used as a folder')
            assert.strict.equal(fs.readFileSync(fds.fdTagRemove, 'utf8'), 'occupied')
        })

        it('test opt: timeToleranceRemove為0時fdTagRemove之路徑為檔案不影響本輪', async function() {
            let base = newBase('mk-tag-file')
            let fds = dirs(base)
            fs.writeFileSync(fds.fdTagRemove, 'occupied', 'utf8')
            let res = await runRound(fds)
            assert.strict.deepEqual(res.success.add, [eqA.id])
            assert.strict.equal(fs.readFileSync(fds.fdTagRemove, 'utf8'), 'occupied')
        })

        it('test opt: 資料夾為指向檔案之junction時於關係檢測即reject(實際位置無從判定)(Windows)', async function() {
            if (process.platform !== 'win32') {
                this.skip() //junction僅Windows有; 其他平台所建者為指向檔案之符號連結, 其實際位置可判定而不屬本案之情形
            }
            let base = newBase('mk-link-file')
            let fds = dirs(base)
            let fp = path.join(base, 'target.txt')
            fs.writeFileSync(fp, 'target', 'utf8')
            fs.symlinkSync(fp, fds.fdResult, 'junction')
            try {
                await expectReject({ useShowLog: false, funDownloadEqs: eqsOf(eqA), ...fds }, msgReal)
                assert.strict.equal(fs.readFileSync(fp, 'utf8'), 'target')
            }
            finally {
                fs.unlinkSync(fds.fdResult)
            }
        })

        it('test opt: 資料夾上層為檔案時reject', async function() {
            let base = newBase('mk-under-file')
            let fds = dirs(base)
            fs.writeFileSync(path.join(base, 'f.txt'), 'x', 'utf8')
            let err = await expectReject({ useShowLog: false, funDownloadEqs: eqsOf(eqA), ...fds, fdDwStorage: path.join(base, 'f.txt', 'sub') }, 'invalid fdDwStorage: can not be created or used as a folder')
            assert.strict.equal(fs.readFileSync(path.join(base, 'f.txt'), 'utf8'), 'x')
            assert.strict.equal(err.message.includes(base), false)
        })

    })

})
