import fs from 'fs'
import path from 'path'
import util from 'util'
import crypto from 'crypto'
import { mock } from 'node:test'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert'
import WDwdataTweqod from '../src/WDwdataTweqod.mjs'


//規格(sgud/rule/rulebook.md第3節): wsemi之檔案函數(fsCopyFile、fsCleanFolder等)失敗時回傳{ error }而不拋錯, 預設處理函數須檢查回傳, 有error即拋出固定訊息之錯誤(不帶路徑與原錯誤訊息, 原錯誤帶系統錯誤碼者帶出):
//1. 逐項函數(預設funRemove、funAdd、funModify)拋錯: 該項列failed、不進fdDwCurrent, 下輪重試, 排除原因後成功
//2. 階段函數(預設funDownload、funAfterStart)拋錯: 取消本輪, 不逐項處理, fdDwCurrent維持前次內容
//3. funBeforeEnd拋錯: 僅記錄error事件, 成功項照常進fdDwCurrent
//各失敗原因以真實檔案系統狀況製造(來源檔不存在、目的位置被檔案占用); 難以決定性製造者(刪除或寫入被拒)以fs之替身對指定路徑拋出系統錯誤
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
        _.each(['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResultTemp', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => {
            fds[k] = `${base}/${k}`
            fs.mkdirSync(fds[k], { recursive: true })
        })
        return fds
    }

    //readFiles, 讀取資料夾內全部檔案, 回傳相對路徑對檔案文字
    let readFiles = (fd) => {
        let r = {}
        let rels = fs.readdirSync(fd, { recursive: true }).map((v) => v.replace(/\\/g, '/')).sort()
        _.each(rels, (rel) => {
            if (fs.statSync(`${fd}/${rel}`).isFile()) {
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

    //run, 執行一輪偵測, 回傳本輪結果、非info之紀錄與取消紀錄、結束後之fdDwCurrent與fdResult內容
    let run = async(fds, opt = {}) => {
        let pm = w.genPm()
        let evs = []
        let ev = await WDwdataTweqod('test-token', {
            ...fds,
            useShowLog: false,
            ...opt,
        })
        ev.on('change', (msg) => {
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

    //eqsOf, 預設funDownload之funDownloadEqs, 回傳複本(預設funDownload會就地反轉陣列)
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

    //mockFail, 令fs[name]於第iArg個引數為路徑fp時拋出代碼code之錯誤(訊息帶路徑, 同Node原生錯誤), 其餘委託原函數; times為拋錯次數上限
    let mockFail = (name, iArg, fp, code, times = Infinity) => {
        let ori = fs[name]
        let hit = 0
        let m = mock.method(fs, name, function(...args) {
            if (hit < times && typeof args[iArg] === 'string' && path.resolve(args[iArg]) === path.resolve(fp)) {
                hit++
                let err = new Error(`${code}: mock failure, ${name} '${args[iArg]}'`)
                err.code = code
                throw err
            }
            return ori.apply(this, args)
        })
        let o = {
            restore: () => m.mock.restore(),
            hit: () => hit,
        }
        mocks.push(o)
        return o
    }

    //pickErr, 取錯誤物件之訊息、代碼、cause(不得附原錯誤)與可列舉之自有屬性名
    let pickErr = (err) => {
        return { msg: err.message, code: err.code, cause: err.cause, keys: Object.keys(err) }
    }

    //evsItemFail, 單項失敗時預期之紀錄: 該項之error紀錄(訊息為固定詞彙)與1筆warn彙總紀錄
    let evsItemFail = (mode, id, msg) => {
        let event = { add: 'proc-add-callfun-add', modify: 'proc-diff-callfun-modify', remove: 'proc-remove-callfun-remove' }[mode]
        let item = { id, mode, event, msg: { add: 'funAdd failed', modify: 'funModify failed', remove: 'funRemove failed' }[mode] }
        return [
            { type: 'error', event, id, msg },
            { type: 'warn', event: 'fail-items-stage-main', numFail: 1, items: [item], msg: 'some items failed' },
        ]
    }

    //failedOf, 本輪結果之failed預期內容
    let failedOf = (mode, id) => {
        return evsItemFail(mode, id, '')[1].items
    }

    //resOf, 本輪結果預期內容
    let resOf = ({ add = [], modify = [], remove = [], failed = [], msgCancel = '' } = {}) => {
        return { success: { add, modify, remove }, failed, msgCancel }
    }

    //evsCancelDownload, 下載階段拋錯時預期之紀錄: 取消本輪
    let evsCancelDownload = (msg) => {
        return [
            { type: 'error', event: 'proc-callfun-download', msg },
            { type: 'info', event: 'cancel-stage-main', msg: 'error at proc-callfun-download' },
            { type: 'info', event: 'cancel-stage-beforeEnd', msg: 'error at proc-callfun-download' },
        ]
    }

    afterEach(function() {
        _.each(mocks.splice(0), (m) => {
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
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idB, 'failed to copy result file'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r1.result, getRes(a))
        //錯誤物件為固定訊息, 原錯誤無代碼故不帶code, 不帶其他屬性
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to copy result file', code: undefined, cause: undefined, keys: [] }])

        //第2輪: 來源齊備
        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a, b], [idA, idB]) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idB] }))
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
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to copy result file'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b2) })
        assert.strict.deepEqual(_.pick(r1.result, `${idB}/${idB}.json`), getRes(b2))

        //第2輪: 來源齊備
        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [a2, b2], [idA, idB]) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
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
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idB, 'failed to create result folder'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        fs.rmSync(`${fds.fdResult}/${idB}`)
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a, b) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idB] }))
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
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idA, 'failed to create result folder'))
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
        assert.strict.deepEqual(r1.evs, evsItemFail('add', idA, 'failed to clean result folder'))
        assert.strict.deepEqual(r1.current, {})

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(r2.result, getRes(a))
    })

    it('test fsError: 預設funModify僅備份舊結果失敗時, 該項列failed且舊結果保留, 下輪成功', async () => {
        let fds = initFolders('modifyBackup')
        let a = getEq(idA, '10.1')
        await run(fds, { funDownloadEqs: eqsOf(a) })

        //funDownloadEqs於funAfterStart清空fdResultTemp之後呼叫, 此時以檔案占用備份目的位置
        let a2 = getEq(idA, '20.1')
        let r1 = await run(fds, {
            funDownloadEqs: async() => {
                fs.writeFileSync(`${fds.fdResultTemp}/${idA}`, 'occupied', 'utf8')
                return [a2]
            },
        })
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to backup result folder'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r1.result, getRes(a))

        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r2.current, { [idA]: getRec(a2) })
        assert.strict.deepEqual(r2.result, getRes(a2))
    })

    it('test fsError: 預設funModify於舊結果資料夾不存在時無可備份, 照常處理成功', async () => {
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
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to create result folder'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })

        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r2.result, getRes(a2))
    })

    it('test fsError: 預設funModify僅清空結果資料夾失敗(舊結果檔無法刪除)時, 該項列failed且舊結果保留, 排除後下輪成功', async () => {
        let fds = initFolders('modifyClean')
        let a = getEq(idA, '10.1')
        await run(fds, { funDownloadEqs: eqsOf(a) })
        let m = mockFail('unlinkSync', 0, `${fds.fdResult}/${idA}/${idA}.json`, 'EBUSY')

        let a2 = getEq(idA, '20.1')
        let r1 = await runCapture(fds, { funDownloadEqs: eqsOf(a2) })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('modify', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('modify', idA, 'failed to clean result folder'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r1.result, getRes(a))
        assert.strict.deepEqual(r1.errs.map(pickErr), [{ msg: 'failed to clean result folder', code: 'EBUSY', cause: undefined, keys: ['code'] }])

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a2) })
        assert.strict.deepEqual(r2.res, resOf({ modify: [idA] }))
        assert.strict.deepEqual(r2.result, getRes(a2))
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
        assert.strict.deepEqual(r1.res, resOf({ failed: failedOf('remove', idA) }))
        assert.strict.deepEqual(r1.evs, evsItemFail('remove', idA, 'failed to delete result folder'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r1.result, getRes(a, b))

        m.restore()
        let r2 = await run(fds, { funDownload: funDownloadOf(fds, [b], [idB]) })
        assert.strict.deepEqual(r2.res, resOf({ remove: [idA] }))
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
        assert.strict.deepEqual(r1.evs, evsCancelDownload('failed to clean fdDwAttime'))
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
        assert.strict.deepEqual(r1.evs, evsCancelDownload('failed to copy fdDwCurrent to fdDwAttime'))
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a), [idB]: getRec(b) })
        assert.strict.deepEqual(r1.result, getRes(a, b))

        m.restore()
        let r2 = await run(fds, { funDownloadEqs: eqsOf(b) })
        assert.strict.deepEqual(r2.res, resOf({ msgCancel: 'no difference' }))
        assert.strict.deepEqual(r2.result, getRes(a, b))
    })

    it('test fsError: 開始前清空fdResultTemp失敗時, 取消本輪且不逐項處理, 排除後下輪成功', async () => {
        let fds = initFolders('afterStart')
        let a = getEq(idA, '10.1')
        fs.rmdirSync(fds.fdResultTemp)
        fs.writeFileSync(fds.fdResultTemp, 'occupied', 'utf8')

        let r1 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r1.res, resOf({ msgCancel: 'error at proc-callfun-afterStart' }))
        assert.strict.deepEqual(r1.evs, [
            { type: 'error', event: 'proc-callfun-afterStart', msg: 'failed to clean fdResultTemp' },
            { type: 'info', event: 'cancel-stage-afterStart', msg: 'error at proc-callfun-afterStart' },
            { type: 'error', event: 'proc-callfun-beforeEnd', msg: 'failed to clean fdResultTemp' },
            { type: 'info', event: 'cancel-stage-beforeEnd', msg: 'error at proc-callfun-beforeEnd' },
        ])
        assert.strict.deepEqual(r1.current, {})
        assert.strict.deepEqual(r1.result, {})

        fs.rmSync(fds.fdResultTemp)
        let r2 = await run(fds, { funDownloadEqs: eqsOf(a) })
        assert.strict.deepEqual(r2.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(r2.evs, [])
        assert.strict.deepEqual(r2.result, getRes(a))
    })

    it('test fsError: 結束前清空fdResultTemp失敗時, 記錄error事件, 成功項照常進fdDwCurrent', async () => {
        let fds = initFolders('beforeEnd')
        let a = getEq(idA, '10.1')
        let m = mockFail('unlinkSync', 0, `${fds.fdResultTemp}/locked.txt`, 'EBUSY')

        let r1 = await run(fds, {
            funDownloadEqs: async() => {
                fs.writeFileSync(`${fds.fdResultTemp}/locked.txt`, 'locked', 'utf8')
                return [a]
            },
        })
        assert.ok(m.hit() >= 1, '替身須實際被呼叫')
        assert.strict.deepEqual(r1.res, resOf({ add: [idA] }))
        assert.strict.deepEqual(r1.evs, [
            { type: 'error', event: 'proc-callfun-beforeEnd', msg: 'failed to clean fdResultTemp' },
            { type: 'info', event: 'cancel-stage-beforeEnd', msg: 'error at proc-callfun-beforeEnd' },
        ])
        assert.strict.deepEqual(r1.current, { [idA]: getRec(a) })
        assert.strict.deepEqual(r1.result, getRes(a))
    })

})
