import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import util from 'util'
import crypto from 'crypto'
import { spawnSync } from 'child_process'
import { mock } from 'node:test'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert'
import WDwdataTweqod from '../src/WDwdataTweqod.mjs'


//規格(sgud/rule/rulebook.md第3節): wsemi之檔案函數(fsCopyFile、fsCleanFolder等)失敗時回傳{ error }而不拋錯, 預設處理函數須檢查回傳, 有error即拋出固定訊息之錯誤(不帶路徑與原錯誤訊息, 原錯誤帶系統錯誤碼者帶出):
//1. 逐項函數(預設funRemove、funAdd、funModify)拋錯: 該項列failed、不進fdDwCurrent, 下輪重試, 排除原因後成功
//2. 階段函數(預設funDownload)拋錯: 取消本輪, 不逐項處理, fdDwCurrent維持前次內容
//3. 選項fdResultTemp已移除(R-FSE-06): 傳入即忽略, 不建立、不清空、不寫入, 指向檔案或連結亦不影響本輪
//4. 預設funRemove對fdResult/<id>(R-FSE-04): 該路徑無任何項目(lstat回報ENOENT、ENOTDIR)視為已刪除、列成功; 實體資料夾刪除之; 其他(檔案、符號連結、目錄連結, 含掛載點型目錄連結與目標已不存在者, 及無法讀取者)列failed, 不刪除亦不跟隨連結
//5. 預設處理函數之主鍵值(R-FSE-05): <id>與<id>.json兩者各平台一律依Windows之規則須為單一名稱(wsemi之isFileName, platform為'win32'且win32Strict: 非空、非'.'與'..'、不含'/'、反斜線、NUL、冒號、Windows檔名不允許之字元與控制字元, 不為保留裝置名、不以點或空白結尾), 檔名至多255個字元, 且<資料夾>/<id>嚴格位於該資料夾內(wsemi之isPathInside); 不符者預設funDownload不寫其檔, 逐項函數列failed(固定訊息, 不帶主鍵值), 不動任何檔案, 本輪不取消
//6. 預設funAdd與funModify清除舊結果(R-FSE-03)時, 非實體資料夾之項目(檔案、連結、掛載點型目錄連結)只移除本身; 掛載點型目錄連結作為結果資料夾時不視為資料夾; fdDwAttime、fdDwCurrent本身為連結者於建構即拒絕(R-OPT-10)
//7. 任務狀態夾(fdTaskCpActualSrc、fdTaskCpSrc)無法建立或使用時(R-FSE-08, 由依賴w-data-scheduler於建構時判定): 本庫工廠函數回傳之Promise以固定訊息(不帶路徑)reject, 不呼叫funDownload、不建立事件流程
//8. 讀不到不當成沒有(R-FSE-03、R-FSE-09): fdResult/<id>有無項目無法判定時, 預設funAdd、funModify不建立亦不寫入而列failed; 預設funDownload、funGetCurrent列舉得空清單而夾內有項目或再次讀取遭拒時取消本輪
//各失敗原因以真實檔案系統狀況製造(來源檔不存在、目的位置被檔案占用、結果位置為連結); 難以決定性製造者(刪除、寫入或讀取被拒)以fs之替身對指定路徑拋出系統錯誤
describe('fsError', function() {

    //fdRoot, 本檔測試資料夾
    let fdRoot = './test/_tmp/fsError'

    let idA = '114101'
    let idB = '114102'

    //getEq, 合成地震數據, 各筆各欄之值相異
    let getEq = (id, depth) => {
        return { id, number: id.slice(3), ml: `5.${id.slice(5)}`, depth }
    }

    //getRec, fdDwCurrent內預期之數據檔內容, 預設funDownload以完整數據JSON之md5作為hash
    let getRec = (eq) => {
        let hash = crypto.createHash('md5').update(JSON.stringify(eq)).digest('hex')
        return { id: eq.id, hash }
    }

    //getRes, fdResult內預期之內容(相對路徑對檔案文字)
    let getRes = (...eqs) => {
        return _.fromPairs(_.map(eqs, (eq) => [`${eq.id}/${eq.id}.json`, JSON.stringify(eq)]))
    }

    //initFolders, 各測試使用獨立資料夾
    let initFolders = (tag) => {
        let base = `${fdRoot}/${tag}`
        fs.rmSync(base, { recursive: true, force: true })
        let fds = {}
        _.each(['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => {
            fds[k] = `${base}/${k}`
            fs.mkdirSync(fds[k], { recursive: true })
        })
        return fds
    }

    //lstatOri, readdirOri, 測試輔助讀取用之原函數, 不受fs之替身影響
    let lstatOri = fs.lstatSync
    let readdirOri = fs.readdirSync

    //readFiles, 讀取資料夾內全部檔案, 回傳相對路徑對檔案文字(連結本身不計, 目標已不存在之連結不致拋錯; 資料夾不存在時回空物件, 使斷言而非逾時呈現差異)
    let readFiles = (fd) => {
        let r = {}
        if (!fs.existsSync(fd)) {
            return r
        }
        let rels = readdirOri(fd, { recursive: true }).map((v) => v.replace(/\\/g, '/')).sort()
        _.each(rels, (rel) => {
            if (lstatOri(`${fd}/${rel}`).isFile()) {
                r[rel] = fs.readFileSync(`${fd}/${rel}`, 'utf8')
            }
        })
        return r
    }

    //readCurrent, 讀取fdDwCurrent內各數據檔, 回傳主鍵值對數據
    let readCurrent = (fd) => {
        let r = {}
        _.each(readFiles(fd), (j) => {
            let o = JSON.parse(j)
            r[o.id] = o
        })
        return r
    }

    //run, 執行一輪偵測, 回傳本輪結果、非info之紀錄與取消紀錄、結束後之fdDwCurrent與fdResult內容; opt.onChange(非套件參數)接收全部change紀錄
    let run = async(fds, opt = {}) => {
        let pm = w.genPm()
        let evs = []
        let { onChange, ...optLib } = opt
        let ev = await WDwdataTweqod('test-token', {
            ...fds,
            useShowLog: false,
            ...optLib,
        })
        ev.on('change', (msg) => {
            if (onChange) {
                onChange(msg)
            }
            if (msg.type !== 'info' || msg.event.startsWith('cancel-stage')) {
                evs.push({ ...msg })
            }
        })
        ev.on('end', (res) => {
            pm.resolve({
                res,
                evs,
                current: readCurrent(fds.fdDwCurrent),
                result: readFiles(fds.fdResult),
            })
        })
        return pm
    }

    //runCapture, 以useShowLog為true執行一輪, 另回傳排程器輸出至console之錯誤物件
    let runCapture = async(fds, opt = {}) => {
        let ms = []
        let consoleLogOri = console.log
        console.log = (...args) => {
            ms.push(args[0])
        }
        try {
            let r = await run(fds, { ...opt, useShowLog: true })
            r.errs = ms.filter((v) => v instanceof Error)
            return r
        }
        finally {
            console.log = consoleLogOri
        }
    }

    //eqsOf, 預設funDownload之funDownloadEqs, 每輪回傳新陣列
    let eqsOf = (...eqs) => {
        return async() => [...eqs]
    }

    //funDownloadOf, 自訂funDownload: 寫fdDwAttime之hash數據檔, 僅idsStorage所列者另寫fdDwStorage之完整數據(未列者即預設funAdd與funModify之複製來源不存在)
    let funDownloadOf = (fds, eqs, idsStorage) => {
        return async() => {
            w.fsCleanFolder(fds.fdDwAttime)
            w.fsCleanFolder(fds.fdDwStorage)
            return eqs.map((eq) => {
                if (idsStorage.includes(eq.id)) {
                    fs.writeFileSync(`${fds.fdDwStorage}/${eq.id}.json`, JSON.stringify(eq), 'utf8')
                }
                fs.writeFileSync(`${fds.fdDwAttime}/${eq.id}.json`, JSON.stringify(getRec(eq)), 'utf8')
                return getRec(eq)
            })
        }
    }

    //mocks, 本測試建立之fs替身, 各測試結束後還原
    let mocks = []

    //mockFail, 令fs[name]於第iArg個引數為路徑fp時拋出代碼code之錯誤(訊息帶路徑, 同Node原生錯誤), 其餘委託原函數; times為拋錯次數上限, skip為先放行之次數, when回傳false時放行; calls()為對fp之呼叫次數
    let mockFail = (name, iArg, fp, code, times = Infinity, skip = 0, when = () => true) => {
        let ori = fs[name]
        let hit = 0
        let calls = 0
        let m = mock.method(fs, name, function(...args) {
            if (typeof args[iArg] === 'string' && path.resolve(args[iArg]) === path.resolve(fp)) {
                calls++
                if (calls > skip && hit < times && when()) {
                    hit++
                    let err = new Error(`${code}: mock failure, ${name} '${args[iArg]}'`)
                    err.code = code
                    throw err
                }
            }
            return ori.apply(this, args)
        })
        let o = {
            restore: () => m.mock.restore(),
            hit: () => hit,
            calls: () => calls,
        }
        mocks.push(o)
        return o
    }

    //deny, 令fp之lstat拋EACCES(無法判定), times為拋錯次數上限, skip為先放行之次數; stat為true時, 首次lstat遭拒起fp之stat亦拋EACCES
    let deny = (fp, { stat = false, times = Infinity, skip = 0 } = {}) => {
        let ml = mockFail('lstatSync', 0, fp, 'EACCES', times, skip)
        let ms = stat ? mockFail('statSync', 0, fp, 'EACCES', Infinity, 0, () => ml.hit() > 0) : null
        return {
            hit: ml.hit,
            calls: ml.calls,
            statHit: () => (ms ? ms.hit() : 0),
            restore: () => {
                _.each(_.compact([ms, ml]), (o) => {
                    o.restore()
                    _.pull(mocks, o)
                })
            },
        }
    }

    //mockListEmpty, 令fs.readdirSync於fp之第skip+1次呼叫回傳空陣列(模擬列舉得空而夾內實有項目); codeAfter有給時其後各次拋該代碼之錯誤
    let mockListEmpty = (fp, { skip = 0, codeAfter = '' } = {}) => {
        let ori = fs.readdirSync
        let calls = 0
        let m = mock.method(fs, 'readdirSync', function(...args) {
            if (typeof args[0] === 'string' && path.resolve(args[0]) === path.resolve(fp)) {
                calls++
                if (calls === skip + 1) {
                    return []
                }
                if (codeAfter && calls > skip + 1) {
                    let err = new Error(`${codeAfter}: mock failure, readdirSync '${args[0]}'`)
                    err.code = codeAfter
                    throw err
                }
            }
            return ori.apply(this, args)
        })
        let o = {
            restore: () => {
                m.mock.restore()
                _.pull(mocks, o)
            },
            calls: () => calls,
        }
        mocks.push(o)
        return o
    }

    //pickErr, 取錯誤物件之訊息、代碼、cause(不得附原錯誤)與可列舉之自有屬性名
    let pickErr = (err) => {
        return { msg: err.message, code: err.code, cause: err.cause, keys: Object.keys(err) }
    }

    //evsItemFail, 單項失敗時預期之紀錄: 該項之error紀錄(訊息為固定詞彙; code為造成該失敗之系統錯誤碼, 未給即原錯誤無代碼而紀錄不得有code欄位)與1筆warn彙總紀錄(不帶code)
    let evsItemFail = (mode, id, msg, code) => {
        let event = { add: 'proc-add-callfun-add', modify: 'proc-diff-callfun-modify', remove: 'proc-remove-callfun-remove' }[mode]
        let item = { id, mode, event, msg: { add: 'funAdd failed', modify: 'funModify failed', remove: 'funRemove failed' }[mode] }
        return [
            { type: 'error', event, id, ...(code === undefined ? {} : { code }), msg },
            { type: 'warn', event: 'fail-items-stage-main', numFail: 1, items: [item], msg: 'some items failed' },
        ]
    }

    //failedOf, 本輪結果之failed預期內容
    let failedOf = (mode, id) => {
        return evsItemFail(mode, id, '')[1].items
    }

    //resOf, 本輪結果預期內容; compare為比對所得之筆數: 各類之筆數為該類成功與失敗之項數, numSame由各案以same給定(未給為0); 因錯誤取消而未完成比對者為null
    let resOf = ({ add = [], modify = [], remove = [], failed = [], msgCancel = '', same = 0 } = {}) => {
        let numOf = (mode, ids) => {
            return ids.length + failed.filter((v) => v.mode === mode).length
        }
        let compare = msgCancel.startsWith('error at ') ? null : { numRemove: numOf('remove', remove), numAdd: numOf('add', add), numModify: numOf('modify', modify), numSame: same }
        return { success: { add, modify, remove }, failed, msgCancel, compare }
    }

    //evsCancelDownload, 下載階段拋錯時預期之紀錄: 取消本輪; code為造成該錯誤之系統錯誤碼, 未給即原錯誤無代碼而紀錄不得有code欄位
    let evsCancelDownload = (msg, code) => {
        return [
            { type: 'error', event: 'proc-callfun-download', ...(code === undefined ? {} : { code }), msg },
            { type: 'info', event: 'cancel-stage-main', msg: 'error at proc-callfun-download' },
            { type: 'info', event: 'cancel-stage-beforeEnd', msg: 'error at proc-callfun-download' },
        ]
    }

    afterEach(function() {
        //同一函數有多個替身時後建者包著先建者, 須反序還原
        _.each(mocks.splice(0).reverse(), (m) => {
            m.restore()
        })
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        if (fs.existsSync('./test/_tmp') && fs.readdirSync('./test/_tmp').length === 0) {
            fs.rmdirSync('./test/_tmp')
        }
    })

    it('test fsError: 預設funAdd之來源檔不存在時, 該項列failed且不進fdDwCurrent, 下輪來源齊備後成功', async () => {
        let fds = initFolders('addSrc')
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')

        //第1輪: idB之完整數據未寫入fdDwStorage
        let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [a, b], [idA]) })
        assert.strict.deepEqual(r1.res, resOf({ add: [idA], failed: failedOf('add', idB) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idB, 'failed to copy result file', 'ENOENT'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r1.result, getRes(a))
        //錯誤物件為固定訊息, 另帶wsemi所給之代碼, 不帶其他屬性
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to copy result file', code: 'ENOENT', cause: undefined, keys: ['code'] }])

        //第2輪: 來源齊備
        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idB], same: 1 }))
        assert.strict.deepEqual(r2.evs, [])
        assert.strict.deepEqual(r2.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r2.result, getRes(a, b))
    })

    it('test fsError: 預設funModify之來源檔不存在時, 該項列failed且fdDwCurrent維持前次內容, 下輪來源齊備後成功', async () => {
        let fds = initFolders('modifySrc')
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        await run(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })

        //第1輪: 兩項皆變更, idA之完整數據未寫入fdDwStorage
        let a2 = getEq(idA, '20.1')
        let b2 = getEq(idB, '20.2')
        let r1 = await run(fds, { funDownload: funDownloadOf(fds, [a2, b2], [idB]) })
        assert.strict.deepEqual(r1.res, resOf({ modify: [idB], failed: failedOf('modify', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to copy result file', 'ENOENT'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b2) })
        //idA之舊結果保留(寫入新結果失敗時不動舊結果)
        assert.strict.deepEqual(r1.result, getRes(a, b2))

        //第2輪: 來源齊備
        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a2, b2], [idA, idB]) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA], same: 1 }))
        assert.strict.deepEqual(r2.current, { [idA]: getRec(a2), [idB]: getRec(b2) })
        assert.strict.deepEqual(r2.result, getRes(a2, b2))
    })

    it('test fsError: 預設funAdd之結果資料夾位置被檔案占用而無法寫入時, 該項列failed, 排除後下輪成功', async () => {
        let fds = initFolders('addTarget')
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        fs.writeFileSync(`${fds.fdResult}/${idB}`, 'occupied', 'utf8')

        let r1 = await run(fds, { funDownloadEqs: eqsOf(a, b) })
        assert.strict.deepEqual(r1.res, resOf({ add: [idA], failed: failedOf('add', idB) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idB, 'failed to create result folder', 'ENOTDIR'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        fs.rmSync(`${fds.fdResult}/${idB}`)
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a, b) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idB], same: 1 }))
        assert.strict.deepEqual(r2.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r2.result, getRes(a, b))
    })

    it('test fsError: 預設funAdd僅建立結果資料夾失敗(一次性EPERM)時, 該項列failed, 錯誤帶code而不帶路徑與原訊息', async () => {
        let fds = initFolders('addCreate')
        let a = getEq(idA, '10.1')
        let m = mockFail('mkdirSync', 0, `${fds.fdResult}/${idA}`, 'EPERM', 1)

        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idA, 'failed to create result folder', 'EPERM'))
        assert.strict.deepEqual(r1.current, {})
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to create result folder', code: 'EPERM', cause: undefined, keys: ['code'] }])
        let s = util.inspect(r1.errs[0])
        assert.ok(!s.includes('mock failure') && !s.includes('_tmp') && !s.includes(idA), '錯誤物件不得帶原錯誤訊息、路徑或主鍵值')

        let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(r2.result, getRes(a))
    })

    it('test fsError: 預設funAdd僅清空結果資料夾失敗(殘留檔無法刪除)時, 該項列failed, 排除後下輪成功', async () => {
        let fds = initFolders('addClean')
        let a = getEq(idA, '10.1')
        fs.mkdirSync(`${fds.fdResult}/${idA}`)
        fs.writeFileSync(`${fds.fdResult}/${idA}/stale.txt`, 'stale', 'utf8')
        let m = mockFail('unlinkSync', 0, `${fds.fdResult}/${idA}/stale.txt`, 'EPERM')

        let r1 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idA, 'failed to clean result folder', 'EPERM'))
        assert.strict.deepEqual(r1.current, {})

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(r2.result, getRes(a))
    })

    it('test fsError: 預設funModify於舊結果資料夾不存在時照常處理成功', async () => {
        let fds = initFolders('modifyNoOld')
        let a = getEq(idA, '10.1')
        await run(fds, { funDownloadEqs: eqsOf(a) })
        fs.rmSync(`${fds.fdResult}/${idA}`, { recursive: true })

        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r1.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a2) })
        assert.strict.deepEqual(r1.result, getRes(a2))
    })

    it('test fsError: 預設funModify僅建立結果資料夾失敗時, 該項列failed, 下輪成功', async () => {
        let fds = initFolders('modifyCreate')
        let a = getEq(idA, '10.1')
        await run(fds, { funDownloadEqs: eqsOf(a) })
        fs.rmSync(`${fds.fdResult}/${idA}`, { recursive: true })
        let m = mockFail('mkdirSync', 0, `${fds.fdResult}/${idA}`, 'EPERM', 1)

        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(m.hit(), 1)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to create result folder', 'EPERM'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r2.result, getRes(a2))
    })

    it('test fsError: 預設funModify刪除舊檔失敗(殘留檔無法刪除)時, 該項列failed且新結果已寫入, 排除後下輪成功', async () => {
        let { fds, a, fd } = await setupOld('modifyClean')
        let m = mockFail('unlinkSync', 0, `${fd}/extra.txt`, 'EBUSY')

        let a2 = getEq(idA, '20.1')
        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a2) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to clean result folder', 'EBUSY'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(_.pick(snapTree(fd, []), [`${idA}.json`, 'extra.txt']), { [`${idA}.json`]: JSON.stringify(a2), 'extra.txt': 'extra old' })
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to clean result folder', code: 'EBUSY', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
    })

    it('test fsError: 預設funRemove刪除結果資料夾失敗時, 該項列failed且不自fdDwCurrent移除, 排除後下輪成功', async () => {
        let fds = initFolders('remove')
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        await run(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })
        let m = mockFail('rmSync', 0, `${fds.fdResult}/${idA}`, 'EPERM')

        //第1輪: 下載數據不含idA, 判定刪除
        let r1 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('remove', idA), same: 1 }))
        assert.strict.deepEqual(r1.evs, evsItemFail('remove', idA, 'failed to delete result folder', 'EPERM'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r1.result, getRes(a, b))

        m.restore()
        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.strict.deepEqual(r2.res, resOf({ remove: [idA], same: 1 }))
        assert.strict.deepEqual(r2.current, { [idB]: getRec(b) })
        assert.strict.deepEqual(r2.result, getRes(b))
    })

    it('test fsError: 預設funDownload清空fdDwAttime失敗時, 取消本輪且fdDwCurrent維持前次內容, 排除後下輪成功', async () => {
        let fds = initFolders('downloadClean')
        let a = getEq(idA, '10.1')
        await run(fds, { funDownloadEqs: eqsOf(a) })
        fs.writeFileSync(`${fds.fdDwAttime}/stale.json`, JSON.stringify({ id: '999999', hash: 'stale' }), 'utf8')
        let m = mockFail('unlinkSync', 0, `${fds.fdDwAttime}/stale.json`, 'EPERM')

        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ msgCancel: 'error at proc-callfun-download' }))
        assert.strict.deepEqual(r1.evs, evsCancelDownload('failed to clean fdDwAttime', 'EPERM'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r1.result, getRes(a))

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r2.current, { [idA]: getRec(a2) })
    })

    it('test fsError: 預設funDownload複製fdDwCurrent至fdDwAttime失敗時, 取消本輪, 本次下載未含之舊項不被判為刪除', async () => {
        let fds = initFolders('downloadCopy')
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        await run(fds, { funDownloadEqs: eqsOf(a, b) })
        let m = mockFail('copyFileSync', 1, `${fds.fdDwAttime}/${idA}.json`, 'EPERM')

        //第1輪: 本次下載僅含idB, idA僅存於前次數據(由複製fdDwCurrent帶入)
        let r1 = await run(fds, { funDownloadEqs: eqsOf(b) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ msgCancel: 'error at proc-callfun-download' }))
        assert.strict.deepEqual(r1.evs, evsCancelDownload('failed to copy fdDwCurrent to fdDwAttime', 'EPERM'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r1.result, getRes(a, b))

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(b) })
        assert.strict.deepEqual(r2.res, resOf({ msgCancel: 'no difference', same: 2 }))
        assert.strict.deepEqual(r2.result, getRes(a, b))
    })

    //chkRounds, 傳入選項opt跑兩輪(idA新增、變更): 皆成功、無error與取消紀錄, 結果與fdDwCurrent為變更後內容
    let chkRounds = async(fds, opt = {}) => {
        let a = getEq(idA, '10.1')
        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { ...opt, funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r1.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(r1.evs, [])
        let r2 = await run(fds, { ...opt, funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r2.evs, [])
        assert.strict.deepEqual(r2.current, { [idA]: getRec(a2) })
        assert.strict.deepEqual(r2.result, getRes(a2))
    }

    it('test fsError: 選項fdResultTemp已移除, 未傳時與傳入不存在之路徑時皆不建立資料夾', async () => {
        let fdsDefault = _.mapValues(initFolders('rtDefault'), (v) => path.resolve(v))
        let fdsGiven = _.mapValues(initFolders('rtGiven'), (v) => path.resolve(v))
        let fdGiven = path.resolve(`${fdRoot}/rtGiven/given`)
        //未傳時原預設為工作目錄下之_resultTemp, 故以空資料夾為工作目錄觀察
        let fdCwd = path.resolve(`${fdRoot}/rtDefault/cwd`)
        fs.mkdirSync(fdCwd)
        let cwd = process.cwd()
        try {
            process.chdir(fdCwd)
            await chkRounds(fdsDefault)
            await chkRounds(fdsGiven, { fdResultTemp: `${fdGiven}/fdResultTemp` })
        }
        finally {
            process.chdir(cwd)
        }
        assert.strict.deepEqual([fs.existsSync(`${fdCwd}/_resultTemp`), fs.existsSync(fdGiven)], [false, false])
    })

    it('test fsError: 選項fdResultTemp已移除, 傳入之資料夾不清空亦不寫入', async () => {
        let fds = initFolders('rtFolder')
        let fdRt = `${fdRoot}/rtFolder/fdResultTemp`
        fs.mkdirSync(`${fdRt}/sub`, { recursive: true })
        fs.writeFileSync(`${fdRt}/keep.txt`, 'keep', 'utf8')
        fs.writeFileSync(`${fdRt}/sub/deep.txt`, 'deep', 'utf8')
        let before = snapTree(fdRt, [])

        //atEnds, 各輪結束前階段開始時之內容
        let atEnds = []
        let onChange = (msg) => {
            if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                atEnds.push(snapTree(fdRt, []))
            }
        }
        await chkRounds(fds, { fdResultTemp: fdRt, onChange })
        assert.strict.deepEqual(atEnds, [before, before])
        assert.strict.deepEqual(snapTree(fdRt, []), before)
    })

    it('test fsError: 選項fdResultTemp已移除, 傳入之路徑為檔案時不影響本輪且檔案不變', async () => {
        let fds = initFolders('rtFile')
        let fpRt = `${fdRoot}/rtFile/fdResultTemp`
        fs.writeFileSync(fpRt, 'occupied', 'utf8')

        await chkRounds(fds, { fdResultTemp: fpRt })
        assert.strict.deepEqual(snapEntry(fpRt), { type: 'file', text: 'occupied' })
    })

    _.each([
        { tag: 'rtLink', name: '目錄連結', target: (fdOut) => fdOut },
        { tag: 'rtLinkGone', name: '目標已不存在之目錄連結', target: (fdOut) => `${fdOut}/no-such-folder` },
    ], (c) => {
        it(`test fsError: 選項fdResultTemp已移除, 傳入之路徑為${c.name}時不影響本輪且連結與目標不變`, async () => {
            let fds = initFolders(c.tag)
            let fdOut = mkOutside(c.tag)
            let fpRt = `${fdRoot}/${c.tag}/fdResultTemp`
            fs.symlinkSync(path.resolve(c.target(fdOut)), fpRt, 'junction')
            let entry = snapEntry(fpRt)
            let outside = snapTree(fdOut, [])

            await chkRounds(fds, { fdResultTemp: fpRt })
            assert.strict.deepEqual(snapEntry(fpRt), entry)
            assert.strict.deepEqual(snapTree(fdOut, []), outside)
        })
    })

    //snapEntry, 路徑上項目本身(不跟隨連結)之種類與內容: 檔案取文字, 連結取目標字串, 無項目回null
    let snapEntry = (fp) => {
        let st = fs.lstatSync(fp, { throwIfNoEntry: false })
        if (!st) {
            return null
        }
        if (st.isSymbolicLink()) {
            return { type: 'link', target: fs.readlinkSync(fp) }
        }
        if (st.isDirectory()) {
            return { type: 'folder' }
        }
        return { type: 'file', text: fs.readFileSync(fp, 'utf8') }
    }

    //mkOutside, 結果資料夾以外之資料夾(連結之目標), 含第1層檔與子資料夾內之檔
    let mkOutside = (tag) => {
        let fd = `${fdRoot}/${tag}/fdOutside`
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(`${fd}/keep.json`, `keep ${tag}`, 'utf8')
        fs.writeFileSync(`${fd}/sub/deep.txt`, `deep ${tag}`, 'utf8')
        return fd
    }

    //setupAB, 第1輪新增idA與idB(結果資料夾已建立), 供次輪下載不含idA而判定刪除
    let setupAB = async(tag) => {
        let fds = initFolders(tag)
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        await run(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })
        return { fds, a, b, fp: `${fds.fdResult}/${idA}` }
    }

    //casesRefused, 預設funRemove不得刪除之項目種類; link: 該路徑為連結; priv: Windows未啟用開發人員模式且非系統管理員時建立符號連結回EPERM, 本機無法建立者略過(junction不需權限, 非Windows平台之junction即一般符號連結)
    let casesRefused = [
        { tag: 'removeFile', name: '檔案', make: (fp) => fs.writeFileSync(fp, 'occupied', 'utf8') },
        { tag: 'removeJunction', name: '目錄連結(junction)', link: true, make: (fp, fdOut) => fs.symlinkSync(path.resolve(fdOut), fp, 'junction') },
        { tag: 'removeJunctionGone', name: '目標已不存在之目錄連結', link: true, make: (fp, fdOut) => fs.symlinkSync(path.resolve(`${fdOut}/no-such-folder`), fp, 'junction') },
        { tag: 'removeJunctionFile', name: '指向檔案之目錄連結', link: true, make: (fp, fdOut) => fs.symlinkSync(path.resolve(`${fdOut}/keep.json`), fp, 'junction') },
        { tag: 'removeJunctionSelf', name: '指向自身之目錄連結', link: true, make: (fp) => fs.symlinkSync(path.resolve(fp), fp, 'junction') },
        { tag: 'removeSymDir', name: '目錄符號連結(建立需權限, 無權限時略過)', link: true, priv: true, make: (fp, fdOut) => fs.symlinkSync(path.resolve(fdOut), fp, 'dir') },
        { tag: 'removeSymFile', name: '檔案符號連結(建立需權限, 無權限時略過)', link: true, priv: true, make: (fp, fdOut) => fs.symlinkSync(path.resolve(`${fdOut}/keep.json`), fp, 'file') },
        { tag: 'removeSymFileGone', name: '目標已不存在之檔案符號連結(建立需權限, 無權限時略過)', link: true, priv: true, make: (fp, fdOut) => fs.symlinkSync(path.resolve(`${fdOut}/no-such-file`), fp, 'file') },
    ]
    _.each(casesRefused, (c) => {
        it(`test fsError: 預設funRemove於結果位置為${c.name}時, 該項列failed且該項目與連結目標不變, 排除後下輪成功`, async function() {
            let { fds, a, b, fp } = await setupAB(c.tag)
            let fdOut = mkOutside(c.tag)
            fs.rmSync(fp, { recursive: true })
            try {
                c.make(fp, fdOut)
            }
            catch (err) {
                if (c.priv && err.code === 'EPERM') {
                    this.skip() //本機無建立符號連結之權限
                }
                throw err
            }
            let entry = snapEntry(fp)
            assert.strict.deepEqual(entry.type, c.link ? 'link' : 'file')
            let outside = readFiles(fdOut)

            //第1輪: 下載數據不含idA, 判定刪除
            let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('remove', idA), same: 1 }))
            assert.strict.deepEqual(r1.evs, evsItemFail('remove', idA, 'failed to delete result folder'))
            assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: undefined, cause: undefined, keys: [] }])
            assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
            assert.strict.deepEqual(snapEntry(fp), entry)
            assert.strict.deepEqual(readFiles(fdOut), outside)

            //第2輪: 移除該項目本身(不跟隨連結)後成功
            fs.unlinkSync(fp)
            let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r2.res, resOf({ remove: [idA], same: 1 }))
            assert.strict.deepEqual(r2.current, { [idB]: getRec(b) })
            assert.strict.deepEqual(readFiles(fdOut), outside)
        })
    })

    it('test fsError: 預設funRemove於結果位置無任何項目時視為已刪除, 該項列成功', async () => {
        let { fds, b, fp } = await setupAB('removeNone')
        fs.rmSync(fp, { recursive: true })

        let r1 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.strict.deepEqual(r1.res, resOf({ remove: [idA], same: 1 }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.current, { [idB]: getRec(b) })
        assert.strict.deepEqual(r1.result, getRes(b))
    })

    it('test fsError: 預設funRemove於lstat回報ENOTDIR(上層非資料夾)時視為無任何項目, 該項列成功', async () => {
        let { fds, b, fp } = await setupAB('removeNotDir')
        fs.rmSync(fp, { recursive: true })
        let m = mockFail('lstatSync', 0, fp, 'ENOTDIR')

        let r1 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.strict.deepEqual(m.hit(), 2) //資料夾判定與有無項目之確認各1次, 兩者皆收ENOTDIR
        assert.strict.deepEqual(r1.res, resOf({ remove: [idA], same: 1 }))
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(r1.current, { [idB]: getRec(b) })
    })

    //denyModes, 無法判定之兩種情形(R-FSE-03、R-FSE-04): wsemi 1.9.105起fsIsFolder於lstat遭拒時不論stat可否取得皆回傳false且不呼叫stat, 故以lstat之呼叫次數確認替身生效
    let denyModes = [
        { key: 'Both', name: 'stat與lstat遭拒', stat: true },
        { key: 'Lstat', name: 'lstat遭拒而stat可取得', stat: false },
    ]

    //chkErrNoLeak, 錯誤物件不得帶原錯誤訊息、路徑或主鍵值(R-FSE-02)
    let chkErrNoLeak = (err) => {
        let s = util.inspect(err)
        assert.ok(!s.includes('mock failure') && !s.includes('_tmp') && !s.includes(idA), '錯誤物件不得帶原錯誤訊息、路徑或主鍵值')
    }

    _.each(denyModes, (c) => {
        it(`test fsError: 預設funRemove無法讀取結果位置(${c.name})時, 該項列failed且帶code, 結果保留, 排除後下輪成功`, async () => {
            let { fds, a, b, fp } = await setupAB(`removeUnknown${c.key}`)
            let d = deny(fp, { stat: c.stat })

            let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('remove', idA), same: 1 }))
            assert.ok(d.hit() >= 2, '資料夾判定與有無項目之確認皆須遇到替身')
            d.restore()
            assert.strict.deepEqual(r1.evs, evsItemFail('remove', idA, 'failed to delete result folder', 'EACCES'))
            assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: 'EACCES', cause: undefined, keys: ['code'] }])
            chkErrNoLeak(r1.errs[0])
            assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
            assert.strict.deepEqual(r1.result, getRes(a, b))

            let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r2.res, resOf({ remove: [idA], same: 1 }))
            assert.strict.deepEqual(r2.result, getRes(b))
        })
    })

    it('test fsError: 預設funRemove於資料夾判定後才讀不到結果位置(stat與lstat遭拒)時, 不得列成功: 該項列failed且帶code, 結果保留, 排除後下輪成功', async () => {
        let { fds, a, b, fp } = await setupAB('removeLateUnknown')
        let d = deny(fp, { stat: true, skip: 1 })

        let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.ok(d.hit() >= 1, '替身須實際被呼叫') //lstat遭拒後不再取stat(wsemi之fsDeleteFolder只取一次狀態), 故不斷言stat之替身
        d.restore()
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('remove', idA), same: 1 }))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: 'EACCES', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r1.result, getRes(a, b))

        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.strict.deepEqual(r2.res, resOf({ remove: [idA], same: 1 }))
        assert.strict.deepEqual(r2.result, getRes(b))
    })

    _.each(denyModes, (c) => {
        it(`test fsError: 預設funAdd無法讀取結果位置(${c.name})時, 該項列failed且帶code, 不建立亦不寫入, 排除後下輪成功`, async () => {
            let fds = initFolders(`addUnknown${c.key}`)
            let a = getEq(idA, '10.1')
            let b = getEq(idB, '10.2')
            let d = deny(`${fds.fdResult}/${idA}`, { stat: c.stat })

            let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })
            assert.ok(d.hit() >= 2, '資料夾判定與有無項目之確認皆須遇到替身')
            d.restore()
            assert.strict.deepEqual(r1.res, resOf({ add: [idB], failed: failedOf('add', idA) }))
            assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to create result folder', code: 'EACCES', cause: undefined, keys: ['code'] }])
            chkErrNoLeak(r1.errs[0])
            assert.strict.deepEqual(r1.current, { [idB]: getRec(b) })
            assert.strict.deepEqual(r1.result, getRes(b))
            assert.strict.deepEqual(fs.existsSync(`${fds.fdResult}/${idA}`), false)

            let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })
            assert.strict.deepEqual(r2.res, resOf({ add: [idA], same: 1 }))
            assert.strict.deepEqual(r2.result, getRes(a, b))
        })

        it(`test fsError: 預設funModify無法讀取結果位置(${c.name})時, 該項列failed且帶code, 舊結果保留, 排除後下輪成功`, async () => {
            let { fds, a, b, fp } = await setupAB(`modifyUnknown${c.key}`)
            let a2 = getEq(idA, '20.1')
            let d = deny(fp, { stat: c.stat })

            let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [a2, b], [idA, idB]) })
            assert.ok(d.hit() >= 2, '資料夾判定與有無項目之確認皆須遇到替身')
            d.restore()
            assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA), same: 1 }))
            assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to create result folder', code: 'EACCES', cause: undefined, keys: ['code'] }])
            chkErrNoLeak(r1.errs[0])
            assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
            assert.strict.deepEqual(r1.result, getRes(a, b))

            let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a2, b], [idA, idB]) })
            assert.strict.deepEqual(r2.res, resOf({ modify: [idA], same: 1 }))
            assert.strict.deepEqual(r2.result, getRes(a2, b))
        })
    })

    it('test fsError: 結果位置為指向他處之目錄連結且無法讀取(stat與lstat遭拒)時, 預設funModify不寫入亦不刪除指向處之內容', async () => {
        let { fds, a, b, fp } = await setupAB('modifyUnknownLink')
        let fdOut = mkOutside('modifyUnknownLink')
        fs.rmSync(fp, { recursive: true })
        fs.symlinkSync(path.resolve(fdOut), fp, 'junction')
        let outside = readFiles(fdOut)
        let a2 = getEq(idA, '20.1')
        let d = deny(fp, { stat: true })

        let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [a2, b], [idA, idB]) })
        d.restore()
        assert.strict.deepEqual(readFiles(fdOut), outside)
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA), same: 1 }))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to create result folder', code: 'EACCES', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(snapEntry(fp).type, 'link')
    })

    it('test fsError: 預設funModify清除舊結果時, 舊子資料夾之lstat遭拒(stat可取得)者不刪除, 該項列failed且帶code, 排除後下輪成功', async () => {
        let { fds, a, b, fp } = await setupAB('cleanUnknown')
        fs.mkdirSync(`${fp}/old`)
        fs.writeFileSync(`${fp}/old/deep.txt`, 'deep', 'utf8')
        let a2 = getEq(idA, '20.1')
        let d = deny(`${fp}/old`)

        let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [a2, b], [idA, idB]) })
        assert.ok(d.hit() >= 1, '替身須實際被呼叫')
        d.restore()
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA), same: 1 }))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to clean result folder', code: 'EACCES', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(readFiles(`${fp}/old`), { 'deep.txt': 'deep' })
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })

        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a2, b], [idA, idB]) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA], same: 1 }))
        assert.strict.deepEqual(r2.result, getRes(a2, b))
    })

    //casesSweep, 逐項函數於結果位置fdResult/idA之情境: pre為第1輪之數據, next為第2輪之數據
    let casesSweep = [
        { mode: 'remove', fun: 'funRemove', pre: ['a', 'b'], next: ['b'] },
        { mode: 'add', fun: 'funAdd', pre: ['b'], next: ['a', 'b'] },
        { mode: 'modify', fun: 'funModify', pre: ['a', 'b'], next: ['a2', 'b'] },
    ]
    _.each(casesSweep, (c) => {
        it(`test fsError: 預設${c.fun}於結果位置之任一次lstat遭拒時不得假成功: 列成功者結果已套用, 列failed者fdDwCurrent維持前次內容且下輪成功`, async () => {
            let eqs = { a: getEq(idA, '10.1'), a2: getEq(idA, '20.1'), b: getEq(idB, '10.2') }
            let download = (fds, keys) => funDownloadOf(fds, keys.map((k) => eqs[k]), [idA, idB])
            let prev = _.find(c.pre, (k) => eqs[k].id === idA)
            let want = _.find(c.next, (k) => eqs[k].id === idA)
            let wantRes = want ? getRes(eqs[want]) : {}

            //runCase, 第1輪建立前次狀態, 第2輪於arm掛替身後執行
            let runCase = async(arm) => {
                let fds = initFolders(`sweep_${c.mode}`)
                await run(fds, { funDownload: download(fds, c.pre) })
                let d = arm(`${fds.fdResult}/${idA}`)
                let r = await run(fds, { funDownload: download(fds, c.next) })
                d.restore()
                return { fds, d, r }
            }

            let n = (await runCase((fp) => deny(fp, { times: 0 }))).d.calls()
            assert.ok(n >= 1, '本輪須對結果位置做lstat')

            for (let stat of [false, true]) {
                for (let times of [1, Infinity]) {
                    for (let skip = 0; skip < n; skip++) {
                        let tag = `stat=${stat} times=${times} skip=${skip}`
                        let { fds, d, r } = await runCase((fp) => deny(fp, { stat, times, skip }))
                        assert.ok(d.hit() >= 1, `替身須實際被呼叫 ${tag}`)
                        if (_.includes(r.res.success[c.mode], idA)) {
                            assert.strict.deepEqual(_.pick(r.result, `${idA}/${idA}.json`), wantRes, `列成功而結果未套用 ${tag}`)
                        }
                        else {
                            assert.strict.deepEqual(r.res.failed, failedOf(c.mode, idA), tag)
                            assert.strict.deepEqual(r.current[idA], prev ? getRec(eqs[prev]) : undefined, tag)
                            let r2 = await run(fds, { funDownload: download(fds, c.next) })
                            assert.strict.deepEqual(r2.res.success[c.mode], [idA], tag)
                            assert.strict.deepEqual(_.pick(r2.result, `${idA}/${idA}.json`), wantRes, tag)
                        }
                    }
                }
            }
        })
    })

    //runAged, 預設funDownload與funGetCurrent: 第1輪新增idA與idB, 第2輪只下載idB之新版(idA已不在來源, 應保留); arm於第2輪前掛替身
    let runAged = async(tag, k, arm) => {
        let fds = initFolders(tag)
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        await run(fds, { funDownloadEqs: eqsOf(a, b) })
        let m = arm(fds[k])
        //err, 第2輪之工廠函數拒絕之原因(未拒絕為null)
        let err = null
        let r = await runCapture(fds, { funDownloadEqs: eqsOf(getEq(idB, '20.2')) })
            .catch((e) => {
                err = e
                return null
            })
        m.restore()
        return { fds, a, b, m, r, err }
    }

    //chkCtorReject, 工廠函數因工作資料夾k讀不到而拒絕: 固定訊息帶code, 不帶路徑與原訊息, fdDwCurrent與結果維持前次內容
    let chkCtorReject = ({ fds, a, b, err }, k, tag) => {
        assert.strict.deepEqual(pickErr(err), { msg: `invalid ${k}: can not be created or used as a folder`, code: 'EACCES', cause: undefined, keys: ['code'] }, tag)
        chkErrNoLeak(err)
        assert.strict.deepEqual(readCurrent(fds.fdDwCurrent), { [idA]: getRec(a), [idB]: getRec(b) }, tag)
        assert.strict.deepEqual(readFiles(fds.fdResult), getRes(a, b), tag)
    }

    _.each(['fdDwAttime', 'fdDwCurrent'], (k) => {
        it(`test fsError: ${k}之任一次lstat遭拒時, 建構當下者工廠函數拒絕, 其後者本次下載未含之舊項不被判為刪除, 其結果與前次紀錄保留`, async () => {
            let n = (await runAged(`aged_${k}`, k, (fd) => deny(fd, { times: 0 }))).m.calls()
            assert.ok(n >= 1, '本輪須對該資料夾做lstat')

            for (let stat of [false, true]) {
                for (let times of [1, Infinity]) {
                    let rejects = []
                    for (let skip = 0; skip < n; skip++) {
                        let tag = `stat=${stat} times=${times} skip=${skip}`
                        let o = await runAged(`aged_${k}`, k, (fd) => deny(fd, { stat, times, skip }))
                        let { a, m, r, err } = o
                        assert.ok(m.hit() >= 1, `替身須實際被呼叫 ${tag}`)
                        if (err !== null) {
                            chkCtorReject(o, k, tag)
                            rejects.push(skip)
                            continue
                        }
                        assert.strict.deepEqual(r.res.success.remove, [], tag)
                        assert.strict.deepEqual(r.res.failed, [], tag)
                        assert.strict.deepEqual(_.pick(r.result, `${idA}/${idA}.json`), getRes(a), tag)
                        assert.strict.deepEqual(r.current[idA], getRec(a), tag)
                    }
                    assert.strict.deepEqual(rejects, [0, 1], '建構當下取兩次狀態(是否為連結、是否為資料夾), 其後之讀不到不使工廠函數拒絕')
                }
            }
        })
    })

    it('test fsError: 預設funDownload列舉fdDwAttime得空清單而夾內有項目時取消本輪(讀不到不當成空), 舊項之結果保留', async () => {
        let n = (await runAged('listAttime', 'fdDwAttime', (fd) => mockListEmpty(fd, { skip: Infinity }))).m.calls()
        let msgs = []
        for (let skip = 0; skip < n; skip++) {
            let { a, r } = await runAged('listAttime', 'fdDwAttime', (fd) => mockListEmpty(fd, { skip }))
            assert.strict.deepEqual(r.res.success.remove, [], `skip=${skip}`)
            assert.strict.deepEqual(_.pick(r.result, `${idA}/${idA}.json`), getRes(a), `skip=${skip}`)
            if (r.res.msgCancel !== '') {
                msgs.push({ msgCancel: r.res.msgCancel, errs: r.errs.map(pickErr) })
            }
        }
        assert.strict.deepEqual(msgs, [{ msgCancel: 'error at proc-callfun-download', errs: [{ msg: 'failed to list fdDwAttime', code: undefined, cause: undefined, keys: [] }] }])
    })

    _.each([
        { tag: 'listCurrent', name: '', codeAfter: '', err: { msg: 'failed to list fdDwCurrent', code: undefined, cause: undefined, keys: [] } },
        { tag: 'listCurrentDenied', name: '且再次讀取遭拒', codeAfter: 'EACCES', err: { msg: 'failed to list fdDwCurrent', code: 'EACCES', cause: undefined, keys: ['code'] } },
    ], (c) => {
        it(`test fsError: 預設funGetCurrent列舉fdDwCurrent得空清單而夾內有項目${c.name}時取消本輪, 結果與fdDwCurrent不變, 排除後下輪成功`, async () => {
            let { fds, a, b } = await setupAB(c.tag)
            let m = mockListEmpty(fds.fdDwCurrent, { codeAfter: c.codeAfter })

            let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            m.restore()
            assert.strict.deepEqual(r1.res, resOf({ msgCancel: 'error at proc-callfun-getCurrent' }))
            assert.strict.deepEqual(r1.errs.map(pickErr), [c.err])
            assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
            assert.strict.deepEqual(r1.result, getRes(a, b))

            let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r2.res, resOf({ remove: [idA], same: 1 }))
        })
    })

    it('test fsError: 預設funGetCurrent列舉fdDwCurrent得空清單而夾內僅有1項時亦取消本輪, 結果與fdDwCurrent不變', async () => {
        let fds = initFolders('listCurrentOne')
        let a = getEq(idA, '10.1')
        let b = getEq(idB, '10.2')
        await run(fds, { funDownload: funDownloadOf(fds, [a], [idA]) })
        let m = mockListEmpty(fds.fdDwCurrent)

        let r = await runCapture(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        m.restore()

        assert.strict.deepEqual(r.res, resOf({ msgCancel: 'error at proc-callfun-getCurrent' }))
        assert.strict.deepEqual(r.errs.map(pickErr), [{ msg: 'failed to list fdDwCurrent', code: undefined, cause: undefined, keys: [] }])
        assert.strict.deepEqual(r.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r.result, getRes(a))
    })

    _.each([
        { k: 'fdDwStorage', msg: '' },
        { k: 'fdDwAttime', msg: 'failed to clean fdDwAttime' },
        { k: 'fdDwCurrent', msg: 'failed to copy fdDwCurrent to fdDwAttime' },
        { k: 'fdResult', msg: '' },
    ], (c) => {
        //讀不到狀態不當成可用(wsemi 1.9.128起之fsCreateFolder): 建構當下讀不到者拒絕, 使用端可再建構
        it(`test fsError: 建構當下${c.k}之lstat遭拒(stat可取得)時工廠函數以固定訊息拒絕並帶code, 前次紀錄與結果不變, 排除後可建構並處理`, async () => {
            let o = await runAged(`ctor_${c.k}`, c.k, (fd) => deny(fd))
            assert.ok(o.m.hit() >= 1, '替身須實際被呼叫')
            chkCtorReject(o, c.k)

            let r2 = await run(o.fds, { funDownloadEqs: eqsOf(getEq(idB, '20.2')) })
            assert.strict.deepEqual(r2.res, resOf({ modify: [idB], same: 1 }))
        })

        it(`test fsError: 建構之後${c.k}之lstat才遭拒(stat可取得)時舊項之結果保留, ${c.msg ? '下載階段取消本輪' : '照常處理'}`, async () => {
            let fds = initFolders(`late_${c.k}`)
            let a = getEq(idA, '10.1')
            let b = getEq(idB, '10.2')
            await run(fds, { funDownloadEqs: eqsOf(a, b) })
            let m = null
            let r = await runCapture(fds, {
                funDownloadEqs: async() => {
                    m = deny(fds[c.k])
                    return [getEq(idB, '20.2')]
                },
            })
            //fdDwStorage、fdResult本身於本輪不做lstat, 故只對另2者斷言替身被呼叫
            if (c.msg) {
                assert.ok(m.hit() >= 1, '替身須實際被呼叫')
            }
            m.restore()
            assert.strict.deepEqual(r.res, c.msg ? resOf({ msgCancel: 'error at proc-callfun-download' }) : resOf({ modify: [idB], same: 1 }))
            assert.strict.deepEqual(r.errs.map(pickErr), c.msg ? [{ msg: c.msg, code: 'EACCES', cause: undefined, keys: ['code'] }] : [])
            assert.strict.deepEqual(_.pick(r.result, `${idA}/${idA}.json`), getRes(a))
        })
    })

    it('test fsError: 預設funRemove刪除實體結果資料夾時, 其內之目錄連結只移除連結本身, 連結目標之內容不變', async () => {
        let { fds, b, fp } = await setupAB('removeInnerLink')
        let fdOut = mkOutside('removeInnerLink')
        fs.symlinkSync(path.resolve(fdOut), `${fp}/link`, 'junction')
        let outside = readFiles(fdOut)

        let r1 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.strict.deepEqual(r1.res, resOf({ remove: [idA], same: 1 }))
        assert.strict.deepEqual(snapEntry(fp), null)
        assert.strict.deepEqual(readFiles(fdOut), outside)
    })

    //initNested, 主鍵值各案用之資料夾: fdResult置於box/inner之下, 其內、旁邊與上層各放哨兵檔; 其他工作資料夾置於other之下
    let initNested = (tag) => {
        let base = `${fdRoot}/${tag}`
        fs.rmSync(base, { recursive: true, force: true })
        let fds = {
            fdResult: `${base}/box/inner/fdResult`,
        }
        _.each(['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => {
            fds[k] = `${base}/other/${k}`
        })
        _.each(fds, (fd) => {
            fs.mkdirSync(fd, { recursive: true })
        })
        _.each(['box', 'box/inner', 'box/inner/sibling', 'box/inner/fdResult/keep'], (rel) => {
            fs.mkdirSync(`${base}/${rel}`, { recursive: true })
            fs.writeFileSync(`${base}/${rel}/keep.txt`, `keep ${rel}`, 'utf8')
        })
        return { base, fds }
    }

    //skipWork, snapTree預設略過之工作資料夾(排程器與建構器自行讀寫者)
    let skipWork = ['other/fdTagRemove', 'other/fdDwStorage', 'other/fdDwAttime', 'other/fdDwCurrent', 'other/fdTaskCpActualSrc', 'other/fdTaskCpSrc']

    //snapTree, 資料夾fd下各項目(相對路徑對'<folder>'、檔案內容(以latin1逐位元組讀)或'<link>', 不跟隨連結), 略過skip所列之相對路徑
    let snapTree = (fd, skip = skipWork) => {
        let r = {}
        let walk = (relDir) => {
            _.each(readdirOri(`${fd}/${relDir}`).sort(), (name) => {
                let rel = relDir === '' ? name : `${relDir}/${name}`
                if (skip.includes(rel)) {
                    return
                }
                let st = lstatOri(`${fd}/${rel}`)
                if (st.isDirectory()) {
                    r[rel] = '<folder>'
                    walk(rel)
                }
                else {
                    r[rel] = st.isFile() ? fs.readFileSync(`${fd}/${rel}`, 'latin1') : '<link>'
                }
            })
        }
        walk('')
        return r
    }

    //funDownloadListed, 自訂funDownload: 回傳recs, 僅eqs各項寫fdDwStorage與fdDwAttime之數據檔
    let funDownloadListed = (fds, recs, eqs) => {
        return async() => {
            w.fsCleanFolder(fds.fdDwAttime)
            w.fsCleanFolder(fds.fdDwStorage)
            _.each(eqs, (eq) => {
                fs.writeFileSync(`${fds.fdDwStorage}/${eq.id}.json`, JSON.stringify(eq), 'utf8')
                fs.writeFileSync(`${fds.fdDwAttime}/${eq.id}.json`, JSON.stringify(getRec(eq)), 'utf8')
            })
            return recs
        }
    }

    //writeCurrent, 直接寫入fdDwCurrent之前次紀錄, 檔名fn
    let writeCurrent = (fds, fn, rec) => {
        fs.writeFileSync(`${fds.fdDwCurrent}/${fn}.json`, JSON.stringify(rec), 'utf8')
    }

    //funCurrentOf, 自訂funGetCurrent: 前次清單為recs; 主鍵值不能作檔名者在fdDwCurrent內沒有其數據檔, 其變更與刪除只能由此給入
    let funCurrentOf = (...recs) => {
        return async() => recs.map((v) => ({ ...v }))
    }

    //casesId, 不得作為結果資料夾名之主鍵值
    let casesId = [
        { name: '為..', id: '..' },
        { name: '為.', id: '.' },
        { name: '含斜線', id: 'sub/name' },
        { name: '含斜線且起首為..', id: '../sibling' },
        { name: '含反斜線', id: 'sub\\name' },
        { name: '含反斜線且起首為..', id: '..\\sibling' },
        { name: '含NUL字元', id: `sub${String.fromCharCode(0)}name` },
    ]
    _.each([['add', 'funAdd'], ['modify', 'funModify'], ['remove', 'funRemove']], ([mode, nameFun]) => {
        _.each(casesId, (c, k) => {
            it(`test fsError: 預設${nameFun}遇主鍵值${c.name}時, 該項列failed且不動任何檔案, 其他項照常處理`, async () => {
                let { base, fds } = initNested(`id-${mode}-${k}`)
                let good = getEq(idB, '10.2')
                let stay = getEq('114103', '10.3')
                let recBad = { id: c.id, hash: 'new' }
                let recBadOld = { id: c.id, hash: 'old' }

                //前次紀錄與結果: modify與remove時兩項皆已存在, remove時另有一項維持不變
                let funGetCurrent = {
                    add: null,
                    modify: funCurrentOf(recBadOld, { id: idB, hash: 'old' }),
                    remove: funCurrentOf(recBadOld, { id: idB, hash: 'old' }, getRec(stay)),
                }[mode]
                if (mode !== 'add') {
                    writeCurrent(fds, idB, { id: idB, hash: 'old' })
                    fs.mkdirSync(`${fds.fdResult}/${idB}`)
                    fs.writeFileSync(`${fds.fdResult}/${idB}/${idB}.json`, 'old result', 'utf8')
                }
                if (mode === 'remove') {
                    writeCurrent(fds, stay.id, getRec(stay))
                }
                let funDownload = mode === 'remove' ? funDownloadListed(fds, [getRec(stay)], [stay]) : funDownloadListed(fds, [recBad, getRec(good)], [good])

                //atEnd, 逐項處理完畢、結束前階段開始時之內容
                let before = snapTree(base)
                let atEnd = null
                let onChange = (msg) => {
                    if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                        atEnd = snapTree(base)
                    }
                }
                let r = await runCapture(fds, { funDownload, funGetCurrent, onChange })

                assert.strict.deepEqual(r.res, resOf({ [mode]: [idB], failed: failedOf(mode, c.id), same: mode === 'remove' ? 1 : 0 }))
                assert.strict.deepEqual(r.evs, evsItemFail(mode, c.id, 'invalid id for result folder'))
                assert.strict.deepEqual(r.errs.map(pickErr), [{ msg: 'invalid id for result folder', code: undefined, cause: undefined, keys: [] }])

                //僅正常項之結果改變
                let expected = { ...before }
                let fdGood = `box/inner/fdResult/${idB}`
                if (mode === 'add') {
                    expected[fdGood] = '<folder>'
                    expected[`${fdGood}/${idB}.json`] = JSON.stringify(good)
                }
                if (mode === 'modify') {
                    expected[`${fdGood}/${idB}.json`] = JSON.stringify(good)
                }
                if (mode === 'remove') {
                    delete expected[fdGood]
                    delete expected[`${fdGood}/${idB}.json`]
                }
                assert.strict.deepEqual(atEnd, expected)

                //fdDwCurrent只有正常項之紀錄
                let current = {
                    add: { [idB]: getRec(good) },
                    modify: { [idB]: getRec(good) },
                    remove: { [stay.id]: getRec(stay) },
                }[mode]
                assert.strict.deepEqual(r.current, current)
            })
        })
    })

    it('test fsError: 主鍵值為單一名稱(數字型別、名稱中段含點、以..起首)時, 預設funAdd、funModify、funRemove照常處理', async () => {
        let { fds } = initNested('idNormal')
        let getEqs = (depth) => {
            return [{ id: 114105, depth }, { id: '114.106', depth }, { id: 'ab..cd', depth }, { id: '..name', depth }]
        }
        let ids = ['114105', '114.106', 'ab..cd', '..name'] //數字之主鍵值於清單、事件與本輪結果皆為字串(R-FSE-12)
        let keep = { 'keep/keep.txt': 'keep box/inner/fdResult/keep' }
        let sortIds = (a) => _.sortBy(a)

        let eqs1 = getEqs('10.1')
        let r1 = await run(fds, { funDownload: funDownloadListed(fds, eqs1.map(getRec), eqs1) })
        assert.strict.deepEqual([sortIds(r1.res.success.add), r1.res.failed], [sortIds(ids), []])
        assert.strict.deepEqual(r1.result, { ...getRes(...eqs1), ...keep })

        let eqs2 = getEqs('20.1')
        let r2 = await run(fds, { funDownload: funDownloadListed(fds, eqs2.map(getRec), eqs2) })
        assert.strict.deepEqual([sortIds(r2.res.success.modify), r2.res.failed], [sortIds(ids), []])
        assert.strict.deepEqual(r2.result, { ...getRes(...eqs2), ...keep })

        let r3 = await run(fds, { funDownload: funDownloadListed(fds, [getRec(eqs2[0])], [eqs2[0]]) })
        assert.strict.deepEqual([sortIds(r3.res.success.remove), r3.res.failed], [sortIds(ids.slice(1)), []])
        assert.strict.deepEqual(r3.result, { ...getRes(eqs2[0]), ...keep })
    })

    //skipDw, 預設funDownload各案之快照略過者(含fdDwStorage與fdDwAttime)
    let skipDw = ['other/fdTagRemove', 'other/fdDwCurrent', 'other/fdTaskCpActualSrc', 'other/fdTaskCpSrc']
    _.each([['add', 'funAdd'], ['modify', 'funModify']], ([mode, nameFun]) => {
        _.each(casesId, (c, k) => {
            it(`test fsError: 預設funDownload遇主鍵值${c.name}之${mode === 'add' ? '新增' : '變更'}項時不為該項寫任何檔, 該項由預設${nameFun}列failed, 其他項照常處理`, async () => {
                let { base, fds } = initNested(`dw-${mode}-${k}`)
                let bad = { id: c.id, depth: '10.9' }
                let good = getEq(idB, '10.2')
                let recBadOld = { id: c.id, hash: 'old' }

                //工作資料夾外與其子資料夾內放同名檔: '../sibling'類之落點為other/sibling.json, 'sub/name'類之落點為fdDwStorage/sub/name.json
                fs.writeFileSync(`${base}/other/sibling.json`, 'outside', 'utf8')
                fs.mkdirSync(`${fds.fdDwStorage}/sub`)
                fs.writeFileSync(`${fds.fdDwStorage}/sub/name.json`, 'nested', 'utf8')

                let funGetCurrent = mode === 'modify' ? funCurrentOf(recBadOld, { id: idB, hash: 'old' }) : null
                if (mode === 'modify') {
                    writeCurrent(fds, idB, { id: idB, hash: 'old' })
                    fs.mkdirSync(`${fds.fdResult}/${idB}`)
                    fs.writeFileSync(`${fds.fdResult}/${idB}/${idB}.json`, 'old result', 'utf8')
                }

                let before = snapTree(base, skipDw)
                let atEnd = null
                let onChange = (msg) => {
                    if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                        atEnd = snapTree(base, skipDw)
                    }
                }
                let r = await runCapture(fds, { funDownloadEqs: eqsOf(bad, good), funGetCurrent, onChange })

                assert.strict.deepEqual(r.res, resOf({ [mode]: [idB], failed: failedOf(mode, c.id) }))
                assert.strict.deepEqual(r.evs, evsItemFail(mode, c.id, 'invalid id for result folder'))
                assert.strict.deepEqual(r.errs.map(pickErr), [{ msg: 'invalid id for result folder', code: undefined, cause: undefined, keys: [] }])

                //僅正常項寫出數據檔與結果
                let expected = {
                    ...before,
                    [`other/fdDwStorage/${idB}.json`]: JSON.stringify(good),
                    [`other/fdDwAttime/${idB}.json`]: JSON.stringify(getRec(good)),
                    [`box/inner/fdResult/${idB}`]: '<folder>',
                    [`box/inner/fdResult/${idB}/${idB}.json`]: JSON.stringify(good),
                }
                assert.strict.deepEqual(atEnd, expected)
                assert.strict.deepEqual(r.current, { [idB]: getRec(good) })
            })
        })
    })

    it('test fsError: 預設funDownload對不寫檔之項以完整數據字串之md5作為雜湊, 與前次紀錄相同者視為未變更', async () => {
        let { fds } = initNested('dw-same')
        let bad = { id: '../sibling', location: '花蓮縣近海', depth: '10.9' }
        let good = getEq(idB, '10.2')

        let r = await run(fds, { funDownloadEqs: eqsOf(bad, good), funGetCurrent: funCurrentOf(getRec(bad)) })
        assert.strict.deepEqual(r.res, resOf({ add: [idB], same: 1 }))
        assert.strict.deepEqual(r.evs, [])
        assert.strict.deepEqual(r.current, { [idB]: getRec(good) })
    })

    it('test fsError: 主鍵值以..起首之單一名稱(..name)時, 預設funDownload寫數據檔且預設funAdd、funModify、funRemove照常處理', async () => {
        let { fds } = initNested('dw-dotName')
        let getEqs = (depth) => {
            return [{ id: '..name', depth }, { id: 114105, depth }]
        }
        let keep = { 'keep/keep.txt': 'keep box/inner/fdResult/keep' }

        let eqs1 = getEqs('10.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(...eqs1) })
        assert.strict.deepEqual([_.sortBy(r1.res.success.add), r1.res.failed], [['..name', '114105'], []])
        assert.strict.deepEqual(fs.readFileSync(`${fds.fdDwStorage}/..name.json`, 'utf8'), JSON.stringify(eqs1[0]))
        assert.strict.deepEqual(r1.result, { ...getRes(...eqs1), ...keep })

        let eqs2 = getEqs('20.1')
        let r2 = await run(fds, { funDownloadEqs: eqsOf(...eqs2) })
        assert.strict.deepEqual([_.sortBy(r2.res.success.modify), r2.res.failed], [['..name', '114105'], []])
        assert.strict.deepEqual(r2.current, { '..name': getRec(eqs2[0]), '114105': getRec(eqs2[1]) })
        assert.strict.deepEqual(r2.result, { ...getRes(...eqs2), ...keep })

        let r3 = await run(fds, { funDownload: funDownloadListed(fds, [getRec(eqs2[1])], [eqs2[1]]) })
        assert.strict.deepEqual([r3.res.success.remove, r3.res.failed], [['..name'], []])
        assert.strict.deepEqual(r3.result, { ...getRes(eqs2[1]), ...keep })
    })

    //withPlatform, 以注入之process.platform執行fun, 結束後還原; 主鍵值判定於呼叫當下依process.platform套用平台規則
    let withPlatform = async (platform, fun) => {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        Object.defineProperty(process, 'platform', { ...desc, value: platform })
        try {
            return await fun()
        }
        finally {
            Object.defineProperty(process, 'platform', desc)
        }
    }

    //chr, 由字碼組字元, 使原始碼不含控制字元
    let chr = (n) => String.fromCharCode(n)

    //idsWinOnly, 只有Windows不能作檔名之主鍵值: 冒號、Windows檔名不允許之字元、控制字元0x01與0x1F、保留裝置名(含帶副檔名者)、以點或空白結尾; 各平台一律不收(R-FSE-05); 各項字串互異, 不含可指向他項之寫法
    let idsWinOnly = ['w1:a', 'w2<a', 'w3>a', 'w4"a', 'w5|a', 'w6?a', 'w7*a', `w8${chr(1)}a`, `w9${chr(31)}a`, 'NUL', 'CON.1', 'com1', 'x.', 'y ']

    //platforms, 以注入之process.platform確認判定不隨執行平台而異
    let platforms = ['win32', 'linux', 'darwin']

    _.each(platforms, (platform) => {

        it(`test fsError: 注入平台${platform}時, 預設funRemove對只有Windows不能作檔名之主鍵值一律拒收, 本輪不取消, 他項照常`, async () => {
            let { fds } = initNested(`pf-remove-${platform}`)
            let good = getEq(idB, '10.2')

            //下載數據只含正常項, 各特殊項判定刪除; 結果資料夾皆不存在
            let funGetCurrent = funCurrentOf(...idsWinOnly.map((id, k) => ({ id, hash: `old${k}` })))
            let r = await withPlatform(platform, () => runCapture(fds, { funDownload: funDownloadListed(fds, [getRec(good)], [good]), funGetCurrent }))
            assert.strict.deepEqual(r.res.msgCancel, '')
            assert.strict.deepEqual(r.res.success, { add: [idB], modify: [], remove: [] })
            assert.strict.deepEqual(r.res.failed.map((v) => [v.id, v.mode]), idsWinOnly.map((id) => [id, 'remove']))
            assert.strict.deepEqual(r.errs.map((e) => e.message), idsWinOnly.map(() => 'invalid id for result folder'))
        })

        _.each([['add', 'funAdd'], ['modify', 'funModify']], ([mode, nameFun]) => {
            it(`test fsError: 注入平台${platform}時, 預設${nameFun}對只有Windows不能作檔名之主鍵值一律拒收, 本輪不取消, 他項照常`, async () => {
                let { fds } = initNested(`pf-${mode}-${platform}`)
                let good = getEq(idB, '10.2')
                let funGetCurrent = null
                if (mode === 'modify') {
                    funGetCurrent = funCurrentOf(...idsWinOnly.map((id, k) => ({ id, hash: `old${k}` })), { id: idB, hash: 'old' })
                }
                let recs = [...idsWinOnly.map((id, k) => ({ id, hash: `new${k}` })), getRec(good)]

                let r = await withPlatform(platform, () => runCapture(fds, { funDownload: funDownloadListed(fds, recs, [good]), funGetCurrent }))
                assert.strict.deepEqual(r.res.msgCancel, '')
                assert.strict.deepEqual(r.res.success[mode], [idB])
                assert.strict.deepEqual(r.res.failed.map((v) => [v.id, v.mode]), idsWinOnly.map((id) => [id, mode]))
                assert.strict.deepEqual(r.errs.map((e) => e.message), idsWinOnly.map(() => 'invalid id for result folder'))
                assert.strict.deepEqual(readdirOri(fds.fdResult).sort(), [idB, 'keep'])
                assert.strict.deepEqual(fs.readFileSync(`${fds.fdResult}/${idB}/${idB}.json`, 'utf8'), JSON.stringify(good))
            })
        })

        it(`test fsError: 注入平台${platform}時, 預設funDownload對只有Windows不能作檔名之主鍵值一律不寫其檔, 該項列failed而本輪不取消, 他項照常`, async () => {
            let { fds } = initNested(`pf-dw-${platform}`)
            let good = getEq(idB, '10.2')
            let bads = idsWinOnly.map((id, k) => ({ id, depth: `1${k}.5` }))

            let r = await withPlatform(platform, () => runCapture(fds, { funDownloadEqs: eqsOf(...bads, good) }))
            assert.strict.deepEqual([r.res.msgCancel, r.res.success.add], ['', [idB]])
            assert.strict.deepEqual(r.res.failed.map((v) => v.id).sort(), idsWinOnly.slice().sort())
            assert.strict.deepEqual(r.errs.map((e) => e.message), idsWinOnly.map(() => 'invalid id for result folder'))
            assert.strict.deepEqual([fds.fdDwStorage, fds.fdDwAttime, fds.fdDwCurrent].map((fd) => readdirOri(fd)), [[`${idB}.json`], [`${idB}.json`], [`${idB}.json`]])
        })

    })

    it('test fsError: 注入平台時, 各平台皆不收之主鍵值照舊拒收, 皆收之主鍵值照常處理', async () => {
        let idsBad = ['..', '.', 'sub/name', '../sibling', 'sub\\name', `sub${chr(0)}name`]
        let idsGood = ['114.106', 'ab..cd', '..name', 114105]
        for (let platform of platforms) {
            let { fds } = initNested(`pf-base-${platform}`)
            let eqs = idsGood.map((id, k) => ({ id, depth: `2${k}.5` }))
            let recs = [...idsBad.map((id, k) => ({ id, hash: `new${k}` })), ...eqs.map(getRec)]

            let r = await withPlatform(platform, () => runCapture(fds, { funDownload: funDownloadListed(fds, recs, eqs) }))
            assert.strict.deepEqual(r.res.msgCancel, '', platform)
            assert.strict.deepEqual(r.res.success.add, idsGood.map(String), platform)
            assert.strict.deepEqual(r.res.failed.map((v) => v.id), idsBad, platform)
            assert.strict.deepEqual(r.errs.map((e) => e.message), idsBad.map(() => 'invalid id for result folder'), platform)
        }
    })

    //casesWin, 在Windows會作用到他項之寫法(冒號: 他項資料夾、他項數據檔之資料流)、Windows檔名不允許之字元與控制字元; 各平台一律不收
    let casesWin = [
        { tag: 'colon', name: '含冒號', id: 'sub:name' },
        { tag: 'colonDir', name: '為他項資料夾之資料流寫法', id: '114103::$INDEX_ALLOCATION' },
        { tag: 'colonIdx', name: '為他項資料夾之具名索引寫法', id: '114103:$I30:$INDEX_ALLOCATION' },
        { tag: 'colonStream', name: '為他項數據檔之資料流寫法', id: '114103.json:s' },
        { tag: 'colonDrive', name: '為磁碟代號寫法', id: 'C:' },
        { tag: 'winLt', name: '含小於號', id: 'sub<name' },
        { tag: 'winGt', name: '含大於號', id: 'sub>name' },
        { tag: 'winQuote', name: '含雙引號', id: 'sub"name' },
        { tag: 'winPipe', name: '含直線', id: 'sub|name' },
        { tag: 'winQuest', name: '含問號', id: 'sub?name' },
        { tag: 'winStar', name: '含星號', id: 'sub*name' },
        { tag: 'winCtrl', name: '含控制字元0x01', id: `sub${chr(1)}name` },
        { tag: 'winTab', name: '含定位字元', id: `sub${chr(9)}name` },
        { tag: 'winUs', name: '含控制字元0x1F', id: `sub${chr(31)}name` },
    ]

    //setupWin, 他項114103之紀錄與結果已存在且本輪不變; mode非add時前次清單另有不符之項與正常項, 正常項有舊結果
    let setupWin = (tag, mode, id) => {
        let { base, fds } = initNested(tag)
        let good = getEq(idB, '10.2')
        let stay = getEq('114103', '10.3')
        writeCurrent(fds, stay.id, getRec(stay))
        fs.mkdirSync(`${fds.fdResult}/${stay.id}`)
        fs.writeFileSync(`${fds.fdResult}/${stay.id}/${stay.id}.json`, JSON.stringify(stay), 'utf8')
        let funGetCurrent = null
        if (mode !== 'add') {
            funGetCurrent = funCurrentOf(getRec(stay), { id, hash: 'old' }, { id: idB, hash: 'old' })
            writeCurrent(fds, idB, { id: idB, hash: 'old' })
            fs.mkdirSync(`${fds.fdResult}/${idB}`)
            fs.writeFileSync(`${fds.fdResult}/${idB}/${idB}.json`, 'old result', 'utf8')
        }
        return { base, fds, good, stay, funGetCurrent }
    }

    //expectedWin, 僅正常項之結果改變
    let expectedWin = (before, mode, good) => {
        let expected = { ...before }
        let fdGood = `box/inner/fdResult/${idB}`
        if (mode === 'remove') {
            delete expected[fdGood]
            delete expected[`${fdGood}/${idB}.json`]
        }
        else {
            expected[fdGood] = '<folder>'
            expected[`${fdGood}/${idB}.json`] = JSON.stringify(good)
        }
        return expected
    }

    //currentWin, fdDwCurrent內正常項已更新, 他項不變
    let currentWin = (mode, good, stay) => {
        let r = { [stay.id]: getRec(stay) }
        if (mode !== 'remove') {
            r[idB] = getRec(good)
        }
        return r
    }

    _.each([['add', 'funAdd'], ['modify', 'funModify'], ['remove', 'funRemove']], ([mode, nameFun]) => {
        _.each(casesWin, (c) => {
            it(`test fsError: 預設${nameFun}遇主鍵值${c.name}時, 該項列failed且不作用到他項或資料夾外, 其他項照常處理`, async () => {
                let { base, fds, good, stay, funGetCurrent } = setupWin(`${c.tag}-${mode}`, mode, c.id)
                let recs = mode === 'remove' ? [getRec(stay)] : [{ id: c.id, hash: 'new' }, getRec(good), getRec(stay)]
                let funDownload = funDownloadListed(fds, recs, mode === 'remove' ? [stay] : [good, stay])

                let before = snapTree(base)
                let atEnd = null
                let onChange = (msg) => {
                    if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                        atEnd = snapTree(base)
                    }
                }
                let r = await runCapture(fds, { funDownload, funGetCurrent, onChange })

                assert.strict.deepEqual(r.res, resOf({ [mode]: [idB], failed: failedOf(mode, c.id), same: 1 }))
                assert.strict.deepEqual(r.evs, evsItemFail(mode, c.id, 'invalid id for result folder'))
                assert.strict.deepEqual(r.errs.map(pickErr), [{ msg: 'invalid id for result folder', code: undefined, cause: undefined, keys: [] }])
                assert.strict.deepEqual(atEnd, expectedWin(before, mode, good))
                assert.strict.deepEqual(r.current, currentWin(mode, good, stay))
            })
        })
    })

    _.each([['add', 'funAdd'], ['modify', 'funModify']], ([mode, nameFun]) => {
        _.each(casesWin, (c) => {
            it(`test fsError: 預設funDownload遇主鍵值${c.name}之${mode === 'add' ? '新增' : '變更'}項時不為該項寫任何檔或資料流, 該項由預設${nameFun}列failed, 他項不變`, async () => {
                let { base, fds, good, stay, funGetCurrent } = setupWin(`${c.tag}-dw-${mode}`, mode, c.id)
                let bad = { id: c.id, depth: '10.9' }

                let before = snapTree(base, skipDw)
                let atEnd = null
                let onChange = (msg) => {
                    if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                        atEnd = snapTree(base, skipDw)
                    }
                }
                let r = await runCapture(fds, { funDownloadEqs: eqsOf(bad, good, stay), funGetCurrent, onChange })

                assert.strict.deepEqual(r.res, resOf({ [mode]: [idB], failed: failedOf(mode, c.id), same: 1 }))
                assert.strict.deepEqual(r.evs, evsItemFail(mode, c.id, 'invalid id for result folder'))
                let expected = {
                    ...expectedWin(before, mode, good),
                    [`other/fdDwStorage/${idB}.json`]: JSON.stringify(good),
                    [`other/fdDwStorage/${stay.id}.json`]: JSON.stringify(stay),
                    [`other/fdDwAttime/${idB}.json`]: JSON.stringify(getRec(good)),
                    [`other/fdDwAttime/${stay.id}.json`]: JSON.stringify(getRec(stay)),
                }
                assert.strict.deepEqual(atEnd, expected)
                //他項數據檔不得被附加資料流(列舉看不到資料流, 故另查)
                assert.strict.deepEqual([fds.fdDwStorage, fds.fdDwAttime].map((fd) => fs.existsSync(`${fd}/${stay.id}.json:s.json`)), [false, false])
                assert.strict.deepEqual(r.current, currentWin(mode, good, stay))
            })
        })
    })

    it('test fsError: 預設funDownload同一輪之新增與變更混有多個含禁用字元之主鍵值時, 本輪不取消, 各該項列failed, 其他項照常處理', async () => {
        let { base, fds, good, stay, funGetCurrent } = setupWin('winMixed', 'modify', 'old<id')
        let fresh = getEq('114106', '10.6')
        let badAdds = _.map(casesWin, (c, k) => ({ id: c.id, depth: `30.${k}` }))
        let bad = { id: 'old<id', depth: '10.9' }

        let before = snapTree(base, skipDw)
        let atEnd = null
        let onChange = (msg) => {
            if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                atEnd = snapTree(base, skipDw)
            }
        }
        //下載數據: 新增(正常1項與casesWin各項)、變更(正常1項與含禁用字元1項)、不變1項(預設funDownload不產生刪除項)
        let r = await runCapture(fds, { funDownloadEqs: eqsOf(...badAdds, fresh, bad, good, stay), funGetCurrent, onChange })

        assert.strict.deepEqual(r.res.msgCancel, '')
        assert.strict.deepEqual(r.res.success, { add: [fresh.id], modify: [idB], remove: [] })
        let expectFailed = [..._.map(badAdds, (v) => [v.id, 'add']), [bad.id, 'modify']]
        assert.strict.deepEqual(_.sortBy(_.map(r.res.failed, (v) => [v.id, v.mode]), 0), _.sortBy(expectFailed, 0))
        assert.strict.deepEqual(r.errs.map((e) => e.message), expectFailed.map(() => 'invalid id for result folder'))
        assert.strict.deepEqual(_.filter(r.evs, (v) => v.event.startsWith('cancel-stage')), [])
        let expected = {
            ...before,
            [`box/inner/fdResult/${idB}/${idB}.json`]: JSON.stringify(good),
            [`box/inner/fdResult/${fresh.id}`]: '<folder>',
            [`box/inner/fdResult/${fresh.id}/${fresh.id}.json`]: JSON.stringify(fresh),
            [`other/fdDwStorage/${idB}.json`]: JSON.stringify(good),
            [`other/fdDwStorage/${stay.id}.json`]: JSON.stringify(stay),
            [`other/fdDwStorage/${fresh.id}.json`]: JSON.stringify(fresh),
            [`other/fdDwAttime/${idB}.json`]: JSON.stringify(getRec(good)),
            [`other/fdDwAttime/${stay.id}.json`]: JSON.stringify(getRec(stay)),
            [`other/fdDwAttime/${fresh.id}.json`]: JSON.stringify(getRec(fresh)),
        }
        assert.strict.deepEqual(atEnd, expected)
        assert.strict.deepEqual(r.current, { [idB]: getRec(good), [stay.id]: getRec(stay), [fresh.id]: getRec(fresh) })
    })

    it('test fsError: 主鍵值含Windows允許之標點、空白、DEL與非ASCII字元時, 預設funDownload寫數據檔且預設funAdd、funModify、funRemove照常處理', async () => {
        let { fds } = initNested('dw-allowed')
        let ids = [`a${chr(127)}b`, 'a&b%c#d;e=f+g', 'a[b]c(d)e~f!g', 'a@b^c{d}e,f\'g', '花蓮 縣近海']
        let getEqs = (depth) => {
            return ids.map((id, k) => ({ id, depth: `${depth}${k}` }))
        }
        let keep = { 'keep/keep.txt': 'keep box/inner/fdResult/keep' }

        let eqs1 = getEqs('1.')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(...eqs1) })
        assert.strict.deepEqual([_.sortBy(r1.res.success.add), r1.res.failed], [_.sortBy(ids), []])
        assert.strict.deepEqual(r1.result, { ...getRes(...eqs1), ...keep })

        let eqs2 = getEqs('2.')
        let r2 = await run(fds, { funDownloadEqs: eqsOf(...eqs2) })
        assert.strict.deepEqual([_.sortBy(r2.res.success.modify), r2.res.failed], [_.sortBy(ids), []])
        assert.strict.deepEqual(r2.result, { ...getRes(...eqs2), ...keep })

        let r3 = await run(fds, { funDownload: funDownloadListed(fds, [getRec(eqs2[0])], [eqs2[0]]) })
        assert.strict.deepEqual([_.sortBy(r3.res.success.remove), r3.res.failed], [_.sortBy(ids.slice(1)), []])
        assert.strict.deepEqual(r3.result, { ...getRes(eqs2[0]), ...keep })
    })

    //R-FSE-05: 主鍵值為Windows保留名(含CON.1之類帶副檔名者), 或以點、空白結尾者, 由名稱判定拒收, 同w-dwdata-builder逐項搬移時之判定: 不得有該項列成功而搬移被略過者
    it('test fsError: 主鍵值為保留名或以點、空白結尾時, 預設funAdd、funModify與funRemove皆使該項列failed而既有結果不變, 他項照常搬入fdDwCurrent且無move-data-to-current警告', async () => {
        let ids = ['CON', 'CON.1', 'x.', 'y ']
        let good = getEq(idB, '10.2')
        let fds = initFolders('oddName')
        let errs = ids.map(() => ({ msg: 'invalid id for result folder', code: undefined, cause: undefined, keys: [] }))
        let evsOf = (r) => r.evs.map((v) => v.event).filter((v) => v === 'move-data-to-current')

        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(...ids.map((id) => getEq(id, '10.1')), good) })
        assert.strict.deepEqual([r1.res.msgCancel, r1.res.success.add, r1.res.failed.map((v) => v.id).sort()], ['', [idB], ids])
        assert.strict.deepEqual(r1.errs.map(pickErr), errs)
        assert.strict.deepEqual([fds.fdResult, fds.fdDwStorage, fds.fdDwCurrent].map((fd) => readdirOri(fd)), [[idB], [`${idB}.json`], [`${idB}.json`]])
        assert.strict.deepEqual(evsOf(r1), [])

        //前次清單有各該項: 變更與刪除
        let recsOld = ids.map((id, k) => ({ id, hash: `old${k}` }))
        let good2 = getEq(idB, '20.2')
        let r2 = await runCapture(fds, { funDownloadEqs: eqsOf(...ids.map((id) => getEq(id, '20.1')), good2), funGetCurrent: funCurrentOf(...recsOld, getRec(good)) })
        assert.strict.deepEqual([r2.res.msgCancel, r2.res.success, r2.res.failed.map((v) => [v.mode, v.id]).sort()], ['', { add: [], modify: [idB], remove: [] }, ids.map((id) => ['modify', id])])
        assert.strict.deepEqual(r2.errs.map(pickErr), errs)
        assert.strict.deepEqual(evsOf(r2), [])

        let good3 = getEq(idB, '30.2')
        let r3 = await runCapture(fds, { funDownload: funDownloadListed(fds, [getRec(good3)], [good3]), funGetCurrent: funCurrentOf(...recsOld, getRec(good2)) })
        assert.strict.deepEqual([r3.res.success, r3.res.failed.map((v) => [v.mode, v.id]).sort()], [{ add: [], modify: [idB], remove: [] }, ids.map((id) => ['remove', id])])
        assert.strict.deepEqual(r3.errs.map(pickErr), errs)
        assert.strict.deepEqual(evsOf(r3), [])
        assert.strict.deepEqual(r3.current, { [idB]: getRec(good3) })
        assert.strict.deepEqual(r3.result, getRes(good3))
    })

    _.each([
        ['fdResult', 'invalid id for result folder', undefined],
        ['fdDwStorage', 'failed to copy result file', 'ENOENT'],
    ], ([key, msg, code]) => {
        it(`test fsError: Windows上${key}為磁碟代號之相對路徑而<資料夾>/<id>不嚴格位於其內時, 預設處理函數不對該路徑寫入, 該項列failed`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //磁碟代號之相對路徑只在Windows
            }
            let fds = _.mapValues(initFolders(`driveRel-${key}`), (v) => path.resolve(v))
            //以獨立之空資料夾為工作目錄: <drive>即該資料夾(不得為其他工作資料夾之上層, 否則建構即拒)
            let fdCwd = path.resolve(`${fdRoot}/driveRel-${key}/cwd`)
            fs.mkdirSync(fdCwd)
            let cwd = process.cwd()
            try {
                process.chdir(fdCwd)
                let drive = path.resolve('.').slice(0, 2) //該磁碟之目前目錄即本測試之工作目錄, 故<drive>/<id>落於磁碟根而不在其內
                assert.ok(path.resolve(drive) !== path.resolve(`${drive}/`), '工作目錄須不為磁碟根')
                let id = `no-such-item-${process.pid}-${Date.now()}`
                let fpsRoot = [`${drive}/${id}`, `${drive}/${id}.json`]
                assert.ok(fpsRoot.every((fp) => !fs.existsSync(fp)), '磁碟根不得有同名項目')
                //建夾與寫檔(暫存檔與改名就位)至磁碟根之嘗試一律以替身攔下
                let mk = mockFail('mkdirSync', 0, fpsRoot[0], 'EPERM')
                let hitRoot = 0
                let writeOri = fs.writeFileSync
                let wr = mock.method(fs, 'writeFileSync', function(...args) {
                    if (typeof args[0] === 'string' && path.dirname(path.resolve(args[0])) === path.resolve(`${drive}/`)) {
                        hitRoot++
                        let err = new Error('EPERM: mock failure, write')
                        err.code = 'EPERM'
                        throw err
                    }
                    return writeOri.apply(this, args)
                })
                mocks.push({ restore: () => wr.mock.restore() })

                let r = await run(fds, { [key]: drive, funDownloadEqs: eqsOf({ id, depth: '10.1' }) })
                assert.strict.deepEqual(r.res, resOf({ failed: failedOf('add', id) }))
                assert.strict.deepEqual(r.evs, evsItemFail('add', id, msg, code))
                assert.strict.deepEqual([mk.hit(), hitRoot], [0, 0])
                assert.strict.deepEqual(fpsRoot.map((fp) => fs.existsSync(fp)), [false, false])
            }
            finally {
                process.chdir(cwd)
            }
        })
    })

    //R-FSE-05: 主鍵值不是非空字串或有限數字者不是逐項失敗, 於比對階段即取消本輪(依賴之行為); 除空字串外, 字串化後皆為單一名稱(null、undefined、NaN)故預設funDownload仍寫其數據檔
    _.each([
        { name: '空字串', tag: 'empty', id: '', files: [] },
        { name: 'null', tag: 'null', id: null, files: ['null.json'] },
        { name: 'undefined', tag: 'undefined', id: undefined, files: ['undefined.json'] },
        { name: 'NaN', tag: 'nan', id: NaN, files: ['NaN.json'] },
    ], (c) => {
        it(`test fsError: 任一項主鍵值為${c.name}時, 比對階段取消本輪: 該項不列入failed, 他項亦不處理, 既有結果與fdDwCurrent不變, 移除該項後下輪成功`, async () => {
            let fds = initFolders(`idRefused-${c.tag}`)
            let a = getEq(idA, '10.1')
            await run(fds, { funDownloadEqs: eqsOf(a) })

            let a2 = getEq(idA, '20.1')
            let b = getEq(idB, '10.2')
            let bad = { id: c.id, depth: '10.9' }
            let r1 = await run(fds, { funDownloadEqs: eqsOf(a2, bad, b) })
            assert.strict.deepEqual(r1.res, resOf({ msgCancel: 'error at proc-compare' }))
            assert.strict.deepEqual(_.map(r1.evs, 'event'), ['proc-compare', 'cancel-stage-main', 'cancel-stage-beforeEnd'])
            assert.strict.deepEqual(_.keys(readFiles(fds.fdDwStorage)).sort(), [`${idA}.json`, `${idB}.json`, ...c.files].sort())
            assert.strict.deepEqual(r1.result, getRes(a))
            assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

            let r2 = await run(fds, { funDownloadEqs: eqsOf(a2, b) })
            assert.strict.deepEqual(r2.res, resOf({ add: [idB], modify: [idA] }))
            assert.strict.deepEqual(r2.result, getRes(a2, b))
        })
    })

    it('test fsError: 主鍵值非字串亦非有限數字(布林)時, 預設funDownload照舊以字串化後之名稱判定而寫其數據檔, 比對階段拒收該值而取消本輪', async () => {
        let fds = initFolders('typeBool')
        let bad = { id: true, depth: '10.9' }
        let good = getEq(idB, '10.2')

        let r = await run(fds, { funDownloadEqs: eqsOf(good, bad) })
        assert.strict.deepEqual(r.res.msgCancel, 'error at proc-compare')
        assert.strict.deepEqual(readFiles(fds.fdDwStorage), { [`${idB}.json`]: JSON.stringify(good), 'true.json': JSON.stringify(bad) })
        assert.strict.deepEqual(r.result, {})
    })

    //makeMountLink, Windows上建立指向資料夾to之掛載點型目錄連結fp(junction之指向以磁碟區GUID路徑表示; lstat回報為資料夾而非連結, 只有realpathSync.native解得出指向); 建不出即失敗
    let makeMountLink = (to, fp) => {
        let abs = path.resolve(to)
        let r = spawnSync('mountvol', [`${abs.slice(0, 2)}\\`, '/L'], { windowsHide: true, encoding: 'utf8' })
        let guid = /\\\\\?\\Volume\{[0-9a-fA-F-]+\}\\/.exec(String(r.stdout || ''))
        assert.ok(guid, '取不到磁碟區GUID路徑')
        fs.symlinkSync(guid[0] + abs.slice(3), fp, 'junction')
        let st = fs.lstatSync(fp)
        assert.ok(st.isDirectory() && !st.isSymbolicLink(), '須建出lstat為資料夾之掛載點型目錄連結')
    }

    //dropMountLink, 只移除掛載點型目錄連結本身(rmdirSync不進入指向處); 該項目不存在或非連結(目錄項之型別, 掛載點型者亦為連結)時不處理
    let dropMountLink = (fp) => {
        let ent = readdirOri(path.dirname(fp), { withFileTypes: true }).find((v) => v.name === path.basename(fp))
        if (ent && ent.isSymbolicLink()) {
            fs.rmdirSync(fp)
        }
    }

    _.each([['modify', 'funModify'], ['add', 'funAdd']], ([mode, nameFun]) => {
        it(`test fsError: 預設${nameFun}於結果資料夾為掛載點型目錄連結時, 該項列failed且連結與指向處之內容不變, 移除連結後下輪成功`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //掛載點型目錄連結只在Windows
            }
            let fds = initFolders(`mount-${mode}`)
            let a = getEq(idA, '10.1')
            if (mode === 'modify') {
                await run(fds, { funDownloadEqs: eqsOf(a) })
                fs.rmSync(`${fds.fdResult}/${idA}`, { recursive: true })
            }
            let fdOut = mkOutside(`mount-${mode}`)
            fs.writeFileSync(`${fdOut}/${idA}.json`, 'outside same name', 'utf8')
            let outside = snapTree(fdOut, [])
            let fp = `${fds.fdResult}/${idA}`
            makeMountLink(fdOut, fp)
            let a2 = getEq(idA, '20.1')
            try {
                let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a2) })
                assert.strict.deepEqual(r1.res, resOf({ failed: failedOf(mode, idA) }))
                assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to create result folder', code: 'ENOTDIR', cause: undefined, keys: ['code'] }])
                assert.strict.deepEqual(fs.lstatSync(fp).isDirectory(), true)
                assert.strict.deepEqual(snapTree(fdOut, []), outside)

                dropMountLink(fp)
                let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
                assert.strict.deepEqual(r2.res, resOf({ [mode]: [idA] }))
                assert.strict.deepEqual(snapTree(fp, []), { [`${idA}.json`]: JSON.stringify(a2) })
                assert.strict.deepEqual(snapTree(fdOut, []), outside)
            }
            finally {
                dropMountLink(fp)
            }
        })
    })

    it('test fsError: 預設funRemove於結果位置為掛載點型目錄連結時, 該項列failed且連結與指向處之內容不變, 移除連結後下輪成功', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結只在Windows
        }
        let { fds, a, b, fp } = await setupAB('mount-remove')
        let fdOut = mkOutside('mount-remove')
        let outside = snapTree(fdOut, [])
        fs.rmSync(fp, { recursive: true })
        makeMountLink(fdOut, fp)
        try {
            let r1 = await runCapture(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('remove', idA), same: 1 }))
            assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to delete result folder', code: undefined, cause: undefined, keys: [] }])
            assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
            assert.strict.deepEqual(fs.lstatSync(fp).isDirectory(), true)
            assert.strict.deepEqual(snapTree(fdOut, []), outside)

            dropMountLink(fp)
            let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
            assert.strict.deepEqual(r2.res, resOf({ remove: [idA], same: 1 }))
            assert.strict.deepEqual(snapTree(fdOut, []), outside)
        }
        finally {
            dropMountLink(fp)
        }
    })

    //R-OPT-10: fdDwAttime、fdDwCurrent本身為連結者於建構即拒絕(一般junction見unit-opt)
    _.each(['fdDwAttime', 'fdDwCurrent'], (key) => {
        it(`test fsError: ${key}為掛載點型目錄連結時工廠函數以固定訊息拒絕, 不下載, 指向處之內容與結果不變`, async function() {
            if (process.platform !== 'win32') {
                this.skip() //掛載點型目錄連結只在Windows
            }
            let fds = initFolders(`mount-${key}`)
            let a = getEq(idA, '10.1')
            await run(fds, { funDownloadEqs: eqsOf(a) })
            let result = readFiles(fds.fdResult)
            //資料夾實體移至他層, 原路徑改為指向它之掛載點型目錄連結
            let fp = fds[key]
            let fdReal = `${fdRoot}/mount-${key}/elsewhere/real`
            fs.mkdirSync(path.dirname(fdReal))
            fs.renameSync(fp, fdReal)
            let real = snapTree(fdReal, [])
            makeMountLink(fdReal, fp)
            try {
                let nDw = 0
                let err = await run(fds, {
                    funDownloadEqs: async() => {
                        nDw++
                        return [getEq(idA, '20.1')]
                    },
                }).then(() => null, (e) => e)
                assert.strict.deepEqual(pickErr(err), { msg: `invalid ${key}: must not be a symbolic link or junction`, code: undefined, cause: undefined, keys: [] })
                assert.strict.deepEqual(nDw, 0)
                assert.strict.deepEqual(snapTree(fdReal, []), real)
                assert.strict.deepEqual(readFiles(fds.fdResult), result)
            }
            finally {
                dropMountLink(fp)
            }
        })
    })

    _.each(['fdTaskCpActualSrc', 'fdTaskCpSrc'], (key) => {
        it(`test fsError: ${key}之路徑被檔案占用時, 建構即以固定訊息reject, 不下載且不建立事件流程, 數據與結果不變, 排除後可建構並處理`, async () => {
            let fds = initFolders(`task-${key}`)
            let a = getEq(idA, '10.1')
            await run(fds, { funDownloadEqs: eqsOf(a) })
            fs.rmSync(fds[key], { recursive: true })
            fs.writeFileSync(fds[key], 'occupied', 'utf8')
            let a2 = getEq(idA, '20.1')
            let nDw = 0
            let funDownloadEqs = async () => {
                nDw++
                return [a2]
            }
            let logs = []
            let keep = (o) => logs.push(o)
            let before = snapTree(`${fdRoot}/task-${key}`, [])

            //對外形態: 呼叫不同步拋錯, 回傳之Promise被reject; 訊息固定而不帶路徑
            let pm = WDwdataTweqod('test-token', { ...fds, useShowLog: false, srLog: { info: keep, warn: keep, error: keep }, funDownloadEqs })
            assert.ok(pm instanceof Promise)
            let err = await pm.then(() => null, (e) => e)
            assert.ok(err instanceof Error, '須reject')
            assert.strict.deepEqual(pickErr(err), { msg: `invalid ${key}: can not be created or used as a folder`, code: 'ENOTDIR', cause: undefined, keys: ['code'] })

            //沒有事件流程: 觀察窗內不呼叫funDownload、不紀錄; fdDwCurrent與其他資料夾逐項不變
            await new Promise((resolve) => setTimeout(resolve, 100))
            assert.strict.deepEqual([nDw, logs], [0, []])
            assert.strict.deepEqual(snapTree(`${fdRoot}/task-${key}`, []), before)

            fs.unlinkSync(fds[key])
            let r2 = await run(fds, { funDownloadEqs })
            assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
            assert.strict.deepEqual(r2.result, getRes(a2))
        })
    })

    it('test fsError: 預設funModify清除舊結果時, 結果資料夾內之掛載點型目錄連結只移除連結本身(不遞迴刪除), 指向處之內容不變', async function() {
        if (process.platform !== 'win32') {
            this.skip() //掛載點型目錄連結只在Windows
        }
        let { fds, fd } = await setupOld('mount-inner')
        let fdOut = mkOutside('mount-inner')
        let outside = snapTree(fdOut, [])
        let fp = `${fd}/mnt`
        makeMountLink(fdOut, fp)
        //recursives, 記錄對該連結之遞迴刪除呼叫
        let recursives = []
        let rmOri = fs.rmSync
        let m = mock.method(fs, 'rmSync', function(...args) {
            if (path.resolve(String(args[0])) === path.resolve(fp) && args[1]?.recursive) {
                recursives.push(args[0])
            }
            return rmOri.apply(this, args)
        })
        mocks.push({ restore: () => m.mock.restore() })
        try {
            let a2 = getEq(idA, '20.1')
            let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
            assert.strict.deepEqual(r1.res, resOf({ modify: [idA] }))
            assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
            assert.strict.deepEqual(recursives, [])
            assert.strict.deepEqual(snapTree(fdOut, []), outside)
        }
        finally {
            m.mock.restore()
            dropMountLink(fp)
        }
    })

    //setupOld, 第1輪新增idA後, 於其結果資料夾另放舊檔(含非utf8位元組)與子資料夾
    let setupOld = async(tag) => {
        let fds = initFolders(tag)
        let a = getEq(idA, '10.1')
        await run(fds, { funDownloadEqs: eqsOf(a) })
        let fd = `${fds.fdResult}/${idA}`
        fs.writeFileSync(`${fd}/extra.txt`, 'extra old', 'utf8')
        fs.writeFileSync(`${fd}/raw.bin`, Buffer.from([0xff, 0x00, 0x80, 0x41]))
        fs.mkdirSync(`${fd}/sub`)
        fs.writeFileSync(`${fd}/sub/deep.txt`, 'deep old', 'utf8')
        return { fds, a, fd }
    }

    //mockPartialCopy, 令寫入資料夾fd內之複製先寫出一部分內容再拋出代碼code之錯誤(模擬寫入中途失敗)
    let mockPartialCopy = (fd, code) => {
        let ori = fs.copyFileSync
        let hit = 0
        let m = mock.method(fs, 'copyFileSync', function(src, tar, ...rest) {
            if (path.resolve(tar).startsWith(path.resolve(fd) + path.sep)) {
                hit++
                fs.writeFileSync(tar, 'partial', 'utf8')
                let err = new Error(`${code}: mock failure, copyfile '${tar}'`)
                err.code = code
                throw err
            }
            return ori.call(this, src, tar, ...rest)
        })
        let o = {
            restore: () => m.mock.restore(),
            hit: () => hit,
        }
        mocks.push(o)
        return o
    }

    it('test fsError: 預設funModify寫入新結果中途失敗時, 舊結果逐位元組不變且不留暫存檔, 該項列failed, 下輪成功後只剩新結果', async () => {
        let { fds, a, fd } = await setupOld('writePartial')
        let old = snapTree(fd, [])
        let m = mockPartialCopy(fd, 'ENOSPC')

        let a2 = getEq(idA, '20.1')
        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a2) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to copy result file', 'ENOSPC'))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to copy result file', code: 'ENOSPC', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(snapTree(fd, []), old)
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
    })

    it('test fsError: 預設funAdd遇結果資料夾有殘留舊檔而寫入新結果中途失敗時, 舊檔不變, 下輪成功後只剩新結果', async () => {
        let fds = initFolders('addLeftover')
        let a = getEq(idA, '10.1')
        let fd = `${fds.fdResult}/${idA}`
        fs.mkdirSync(`${fd}/sub`, { recursive: true })
        fs.writeFileSync(`${fd}/${idA}.json`, 'left old', 'utf8')
        fs.writeFileSync(`${fd}/sub/deep.txt`, 'deep old', 'utf8')
        let old = snapTree(fd, [])
        let m = mockPartialCopy(fd, 'EIO')

        let r1 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idA, 'failed to copy result file', 'EIO'))
        assert.strict.deepEqual(snapTree(fd, []), old)
        assert.strict.deepEqual(r1.current, {})

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a) })
    })

    it('test fsError: 預設funModify以暫存檔取代舊結果失敗(rename遭拒)時, 舊結果不變且不留暫存檔, 該項列failed, 下輪成功', async () => {
        let { fds, a, fd } = await setupOld('writeRename')
        let old = snapTree(fd, [])
        let m = mockFail('renameSync', 1, `${fd}/${idA}.json`, 'EPERM')

        let a2 = getEq(idA, '20.1')
        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.strict.equal(m.hit(), 4, '首次加重試3次')
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to copy result file', 'EPERM'))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to copy result file', code: 'EPERM', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(snapTree(fd, []), old)
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
    })

    //R-FSE-03: 取代舊結果遇檔案短暫被占用(防毒掃描等)時重試而成功, 不使該項延至下輪
    it('test fsError: 預設funModify以暫存檔取代舊結果時前2次rename遭拒(短暫占用)者, 重試後該項成功而不留暫存檔', async () => {
        let { fds, fd } = await setupOld('writeRenameBrief')
        let m = mockFail('renameSync', 1, `${fd}/${idA}.json`, 'EPERM', 2)

        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r1.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual([m.hit(), m.calls()], [2, 3], '前2次遭拒, 第3次成功')
        assert.strict.deepEqual(r1.evs, [])
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a2) })
    })

    //R-FSE-03: 失敗後清除暫存檔亦遇短暫占用時重試清除, 不殘留
    it('test fsError: 預設funAdd之rename持續遭拒且首次清除暫存檔亦遭拒時, 該項列failed且帶code, 重試次數用盡後不留暫存檔, 下輪成功', async () => {
        let fds = initFolders('writeRenameClean')
        let a = getEq(idA, '10.1')
        let fd = `${fds.fdResult}/${idA}`
        let m = mockFail('renameSync', 1, `${fd}/${idA}.json`, 'EBUSY')
        let unlinkOri = fs.unlinkSync
        let nDel = 0
        let mu = mock.method(fs, 'unlinkSync', function(...args) {
            if (typeof args[0] === 'string' && path.resolve(path.dirname(args[0])) === path.resolve(fd)) {
                nDel++
                if (nDel === 1) {
                    let err = new Error(`EBUSY: mock failure, unlink '${args[0]}'`)
                    err.code = 'EBUSY'
                    throw err
                }
            }
            return unlinkOri.apply(this, args)
        })
        mocks.push({ restore: () => mu.mock.restore() })

        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', idA) }))
        assert.strict.deepEqual([m.hit(), nDel], [4, 2], '首次加重試3次; 清除重試1次')
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to copy result file', code: 'EBUSY', cause: undefined, keys: ['code'] }])
        assert.strict.deepEqual(snapTree(fd, []), {})
        assert.strict.deepEqual(r1.current, {})

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a) })
    })

    //R-FSE-03: <id>.json之位置已是資料夾或連結者不寫入而失敗, 錯誤之code由wsemi之fsCopyFileSafe給(資料夾為EISDIR, 連結為EINVAL)
    _.each([
        { name: '資料夾', tag: 'folder', code: 'EISDIR', make: (fp) => fs.mkdirSync(fp) },
        { name: '目錄連結', tag: 'junction', code: 'EINVAL', make: (fp, fdOut) => fs.symlinkSync(path.resolve(fdOut), fp, 'junction') },
    ], (c) => {
        it(`test fsError: 結果檔之位置為${c.name}時, 預設funAdd不取代它, 該項每輪列failed且錯誤之code為${c.code}, 移除後下輪成功`, async () => {
            let fds = initFolders(`writeTar-${c.tag}`)
            let fdOut = mkOutside(`writeTar-${c.tag}`)
            let outside = snapTree(fdOut, [])
            let a = getEq(idA, '10.1')
            let fd = `${fds.fdResult}/${idA}`
            let fp = `${fd}/${idA}.json`
            fs.mkdirSync(fd)
            c.make(fp, fdOut)
            let isLink = lstatOri(fp).isSymbolicLink()

            for (let k = 0; k < 2; k++) {
                let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a) })
                assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('add', idA) }))
                assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to copy result file', code: c.code, cause: undefined, keys: ['code'] }])
                assert.strict.deepEqual(readdirOri(fd), [`${idA}.json`])
                assert.strict.deepEqual([lstatOri(fp).isFile(), lstatOri(fp).isSymbolicLink()], [false, isLink])
                assert.strict.deepEqual(snapTree(fdOut, []), outside)
            }

            if (isLink) {
                fs.unlinkSync(fp)
            }
            else {
                fs.rmdirSync(fp)
            }
            let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
            assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
            assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a) })
        })
    })

    //R-FSE-03: 結果檔與fdDwStorage內之檔為同一檔(硬連結)時視為已寫入, 不另存新檔, 兩者續為同一檔; 預設funDownload以暫存檔改名寫入fdDwStorage, 經其寫入者不再是同一檔
    _.each([
        { tag: 'inPlace', name: '自訂funDownload就地寫入fdDwStorage', name2: '列該項成功而不另存新檔, 兩者續為同一檔', nlinks: [2, 2], suffix: ' ' },
        { tag: 'default', name: '預設funDownload寫入fdDwStorage', name2: '另存新檔, 兩者分開', nlinks: [1, 1], suffix: '' },
    ], (c) => {
        it(`test fsError: 結果檔與fdDwStorage內之檔為同一檔(硬連結)而${c.name}時, 預設funModify${c.name2}`, async () => {
            let { fds, fd } = await setupOld(`writeHardlink-${c.tag}`)
            let fpSrc = `${fds.fdDwStorage}/${idA}.json`
            let fpTar = `${fd}/${idA}.json`
            fs.unlinkSync(fpTar)
            fs.linkSync(fpSrc, fpTar)

            let a2 = getEq(idA, '20.1')
            let opts = {
                inPlace: {
                    funDownload: async() => {
                        fs.writeFileSync(fpSrc, JSON.stringify(a2), 'utf8')
                        fs.writeFileSync(`${fds.fdDwAttime}/${idA}.json`, JSON.stringify(getRec(a2)), 'utf8')
                        return [getRec(a2)]
                    },
                },
                default: { funDownloadEqs: eqsOf(a2) },
            }
            let r1 = await run(fds, opts[c.tag])
            assert.strict.deepEqual(r1.res, resOf({ modify: [idA] }))
            assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
            assert.strict.deepEqual([lstatOri(fpSrc).nlink, lstatOri(fpTar).nlink], c.nlinks)
            fs.appendFileSync(fpSrc, ' ')
            assert.strict.deepEqual(fs.readFileSync(fpTar, 'utf8'), `${JSON.stringify(a2)}${c.suffix}`)
        })
    })

    it('test fsError: 預設funModify成功後結果資料夾只剩新結果, 舊檔與子資料夾刪除, 目錄連結只移除連結本身', async () => {
        let { fds, fd } = await setupOld('writeSuccess')
        let fdOut = mkOutside('writeSuccess')
        fs.symlinkSync(path.resolve(fdOut), `${fd}/link`, 'junction')
        let outside = snapTree(fdOut, [])

        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r1.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
        assert.strict.deepEqual(snapTree(fdOut, []), outside)
    })

    it('test fsError: 預設funModify遇僅大小寫不同之舊結果檔名時, 成功後只剩一個內容為新結果之檔', async () => {
        let fds = initFolders('writeCase')
        let e1 = { id: 'abc', depth: '10.1' }
        await run(fds, { funDownloadEqs: eqsOf(e1) })
        let fd = `${fds.fdResult}/abc`
        fs.renameSync(`${fd}/abc.json`, `${fd}/ABC.json`)

        let e2 = { id: 'abc', depth: '20.1' }
        let r1 = await run(fds, { funDownloadEqs: eqsOf(e2) })
        assert.strict.deepEqual(r1.res, resOf({ modify: ['abc'] }))
        let files = snapTree(fd, [])
        assert.strict.deepEqual(_.keys(files).map((v) => v.toLowerCase()), ['abc.json'])
        assert.strict.deepEqual(_.values(files), [JSON.stringify(e2)])
    })

    it('test fsError: 預設funModify列舉結果資料夾而未見新結果時, 不刪除任何項目並列failed, 下輪成功', async () => {
        let { fds, a, fd } = await setupOld('writeListing')
        let hit = 0
        let m = mock.method(fs, 'readdirSync', function(...args) {
            let r = readdirOri.apply(this, args)
            if (typeof args[0] === 'string' && path.resolve(args[0]) === path.resolve(fd)) {
                hit++
                return r.filter((v) => v !== `${idA}.json`)
            }
            return r
        })
        mocks.push({ restore: () => m.mock.restore() })

        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.ok(hit >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to clean result folder'))
        assert.strict.deepEqual(_.keys(snapTree(fd, [])), [`${idA}.json`, 'extra.txt', 'raw.bin', 'sub', 'sub/deep.txt'])
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        m.mock.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(snapTree(fd, []), { [`${idA}.json`]: JSON.stringify(a2) })
    })

})
