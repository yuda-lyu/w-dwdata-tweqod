import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import assert from 'assert'
import _ from 'lodash-es'
import { fdsOf, initFolders, getEq, md5, getRec, writeRec, readTree, pickErr, compareOf, successOf, runRound, rejectOf } from './tools/roundTools.mjs'


//規格(sgud/rule/rulebook.md):
//R-FSE-10: 數據檔之讀取(預設funGetCurrent讀fdDwCurrent, 預設funDownload讀其複本fdDwAttime)只取第1層名稱以.json結尾之一般檔案, 其餘項目略過; 讀得到而內容不是JSON、不是一般物件或主鍵值與檔名不符者視為沒有該項, 以srLog.warn記1筆固定訊息; 讀取本身失敗者取消本輪; 略過與無效之項目於完全同步時自fdDwCurrent清除
//R-FSE-11: 預設funDownload之寫檔為暫存檔加改名, 寫到一半失敗時既有之檔不變且不留暫存檔, 訊息固定並帶系統錯誤碼; 雜湊由寫出之內容計算
//R-OPT-10: fdDwAttime、fdDwCurrent本身為連結者於建立任何資料夾之前即拒絕
//R-FSE-02: 錯誤事件、紀錄與console不含路徑與原錯誤訊息
describe('current', function() {

    let fdRoot = './test/_tmp/current'
    let idA = '114101'
    let idB = '114102'
    let a = getEq(idA, '10.1')
    let b = getEq(idB, '10.2')
    let b2 = getEq(idB, '20.2')
    let mocks = []

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    afterEach(function() {
        _.each(mocks.splice(0).reverse(), (m) => m.mock.restore())
    })

    //setupAB, 前次已處理idA與idB
    let setupAB = async(tag) => {
        let fds = initFolders(`${fdRoot}/${tag}`)
        let r = await runRound(fds, { funDownloadEqs: async() => [b, a] })
        assert.strict.deepEqual(r.res, { success: successOf({ add: [idA, idB] }), failed: [], msgCancel: '', compare: compareOf({ numAdd: 2 }) })
        return fds
    }

    //recsOf, 資料夾內預期之數據檔
    let recsOf = (...eqs) => _.fromPairs(_.map(eqs, (eq) => [`${eq.id}.json`, JSON.stringify(getRec(eq))]))

    //resultOf, fdResult內預期之內容
    let resultOf = (...eqs) => _.fromPairs(_.flatMap(eqs, (eq) => [[eq.id, '<dir>'], [`${eq.id}/${eq.id}.json`, JSON.stringify(eq)]]))

    //warnInvalid, 無效數據檔之紀錄
    let warnInvalid = (num) => ({ event: 'read-data-from-current', num, msg: 'some data files in fdDwCurrent are not valid, their items are treated as missing' })

    let recC = JSON.stringify({ id: '114199', hash: 'h' })
    let write = (name, c) => (fd) => fs.writeFileSync(`${fd}/${name}`, c, 'utf8')
    let mkdir = (name, kp) => (fd) => {
        fs.mkdirSync(`${fd}/${name}`)
        _.each(kp, (c, k) => fs.writeFileSync(`${fd}/${name}/${k}`, c, 'utf8'))
    }

    //cases, [名稱, 放入fdDwCurrent之作法, 計為無效之檔數]
    let cases = [
        ['系統檔Thumbs.db', write('Thumbs.db', recC), 0],
        ['暫存檔114199.json.1.tmp', write('114199.json.1.tmp', recC), 0],
        ['無副檔名之檔案', write('114199', recC), 0],
        ['子資料夾', mkdir('old', { '114199.json': recC }), 0],
        ['名稱為114199.json之子資料夾', mkdir('114199.json', { '114199.json': recC }), 0],
        ['名稱排在數據檔之前之檔案000.txt', write('000.txt', recC), 0],
        ['名稱排在數據檔之前之子資料夾000', mkdir('000', { '114199.json': recC }), 0],
        ['名稱排在數據檔之前之空檔000.json', write('000.json', ''), 1],
        ['空檔114199.json', write('114199.json', ''), 1],
        ['內容截斷之114199.json', write('114199.json', recC.slice(0, 12)), 1],
        ['內容為陣列之114199.json', write('114199.json', `[${recC}]`), 1],
        ['內容為null之114199.json', write('114199.json', 'null'), 1],
        ['內容為字串之114199.json', write('114199.json', '"114199"'), 1],
        ['內容為數字之114199.json', write('114199.json', '114199'), 1],
        ['內容為空物件之114199.json', write('114199.json', '{}'), 1],
        ['主鍵值與檔名不符之114199.json', write('114199.json', JSON.stringify({ id: '114198', hash: 'h' })), 1],
        ['缺主鍵值之undefined.json', write('undefined.json', '{}'), 1],
        ['主鍵值為null之null.json', write('null.json', JSON.stringify({ id: null, hash: 'h' })), 1],
        ['主鍵值為空字串之.json', write('.json', JSON.stringify({ id: '', hash: 'h' })), 1],
        ['主鍵值為布林之true.json', write('true.json', JSON.stringify({ id: true, hash: 'h' })), 1],
        ['開頭兩個檔首標記之114199.json', write('114199.json', `\ufeff\ufeff${recC}`), 1],
        ['兩個無效檔與一個系統檔', (fd) => {
            write('114198.json', '')(fd)
            write('114199.json', '{')(fd)
            write('desktop.ini', 'x')(fd)
        }, 2],
    ]

    _.each(cases, ([name, make, num], i) => {
        it(`test current: fdDwCurrent內有${name}時本輪照常處理, ${num > 0 ? `以srLog.warn記1筆(num為${num})` : '不另記錄'}, 完全同步後該項目自fdDwCurrent清除`, async function() {
            let fds = await setupAB(`stray-${i}`)
            make(fds.fdDwCurrent)
            let r = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
            assert.strict.deepEqual(r.res, { success: successOf({ modify: [idB] }), failed: [], msgCancel: '', compare: compareOf({ numModify: 1, numSame: 1 }) })
            assert.strict.deepEqual(r.warns, num > 0 ? [warnInvalid(num)] : [])
            assert.strict.deepEqual([r.errEvs, r.cons], [[], []])
            assert.strict.deepEqual([r.fd.fdDwAttime, r.fd.fdDwCurrent, r.fd.fdResult], [recsOf(a, b2), recsOf(a, b2), resultOf(a, b2)])
        })
    })

    _.each([
        ['內容截斷', '{"id":"1141'],
        ['空檔', ''],
        ['主鍵值與檔名不符', JSON.stringify(getRec(b))],
    ], ([name, c], i) => {
        it(`test current: 本次下載之項其前次數據檔無效(${name})時, 該項以新增重新處理, 其他項不受影響`, async function() {
            let fds = await setupAB(`redo-${i}`)
            fs.writeFileSync(`${fds.fdDwCurrent}/${idA}.json`, c, 'utf8')
            let r = await runRound(fds, { funDownloadEqs: async() => [b, a] })
            assert.strict.deepEqual(r.res, { success: successOf({ add: [idA] }), failed: [], msgCancel: '', compare: compareOf({ numAdd: 1, numSame: 1 }) })
            assert.strict.deepEqual(r.warns, [warnInvalid(1)])
            assert.strict.deepEqual([r.fd.fdDwCurrent, r.fd.fdResult], [recsOf(a, b), resultOf(a, b)])
        })
    })

    it('test current: 沒有差異之輪不同步, 無效數據檔與其他項目留在fdDwCurrent, 於其後有差異而全部成功之輪清除', async function() {
        let fds = await setupAB('nodiff')
        fs.writeFileSync(`${fds.fdDwCurrent}/114199.json`, '', 'utf8')
        fs.writeFileSync(`${fds.fdDwCurrent}/Thumbs.db`, 'x', 'utf8')
        let r1 = await runRound(fds, { funDownloadEqs: async() => [b, a] })
        assert.strict.deepEqual(r1.res, { success: successOf(), failed: [], msgCancel: 'no difference', compare: compareOf({ numSame: 2 }) })
        assert.strict.deepEqual([r1.warns, r1.fd.fdDwCurrent], [[warnInvalid(1)], { ...recsOf(a, b), '114199.json': '', 'Thumbs.db': 'x' }])
        let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
        assert.strict.deepEqual([r2.res.success.modify, r2.fd.fdDwCurrent], [[idB], recsOf(a, b2)])
    })

    it('test current: 有失敗項之輪只更新成功之項, 其餘項目留在fdDwCurrent, 於其後全部成功之輪清除', async function() {
        let fds = await setupAB('partial')
        fs.writeFileSync(`${fds.fdDwCurrent}/Thumbs.db`, 'x', 'utf8')
        let a2 = getEq(idA, '20.1')
        let funModify = async(v) => {
            if (v.id === idA) {
                throw new Error('stop')
            }
        }
        let r1 = await runRound(fds, { funDownloadEqs: async() => [b2, a2], funModify })
        assert.strict.deepEqual([r1.res.success.modify, _.map(r1.res.failed, 'id'), r1.fd.fdDwCurrent], [[idB], [idA], { ...recsOf(a, b2), 'Thumbs.db': 'x' }])
        let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a2] })
        assert.strict.deepEqual([r2.res.success.modify, r2.res.failed, r2.fd.fdDwCurrent], [[idA], [], recsOf(a2, b2)])
    })

    it('test current: 數據檔開頭有一個檔首標記或主鍵值為數字者為有效, 視為未變更', async function() {
        let fds = await setupAB('bom')
        fs.writeFileSync(`${fds.fdDwCurrent}/${idA}.json`, `\ufeff${JSON.stringify(getRec(a))}`, 'utf8')
        fs.writeFileSync(`${fds.fdDwCurrent}/${idB}.json`, JSON.stringify({ ...getRec(b), id: Number(idB) }), 'utf8')
        let r = await runRound(fds, { funDownloadEqs: async() => [b, a] })
        assert.strict.deepEqual([r.res.msgCancel, r.res.compare, r.warns], ['no difference', compareOf({ numSame: 2 }), []])
    })

    it('test current: 使用自訂funDownload時, 預設funGetCurrent亦略過其他項目與無效數據檔', async function() {
        let fds = await setupAB('customDw')
        fs.writeFileSync(`${fds.fdDwCurrent}/114199.json`, '[]', 'utf8')
        fs.mkdirSync(`${fds.fdDwCurrent}/old`)
        let funDownload = async() => {
            writeRec(fds.fdDwAttime, idA, getRec(a))
            writeRec(fds.fdDwAttime, idB, getRec(b2))
            fs.writeFileSync(`${fds.fdDwStorage}/${idB}.json`, JSON.stringify(b2), 'utf8')
            return [getRec(a), getRec(b2)]
        }
        let r = await runRound(fds, { funDownload })
        assert.strict.deepEqual(r.res, { success: successOf({ modify: [idB] }), failed: [], msgCancel: '', compare: compareOf({ numModify: 1, numSame: 1 }) })
        assert.strict.deepEqual([r.warns, r.fd.fdDwCurrent], [[warnInvalid(1)], recsOf(a, b2)])
    })

    //mockFs, 令fs[name]於when(引數)成立時執行f(原函數, 引數)
    let mockFs = (name, when, f) => {
        let ori = fs[name]
        let hit = 0
        mocks.push(mock.method(fs, name, function(...args) {
            if (when(...args)) {
                hit++
                return f(ori, args)
            }
            return ori.apply(this, args)
        }))
        return { hit: () => hit }
    }
    let samePath = (p, fp) => typeof p === 'string' && path.resolve(p) === path.resolve(fp)
    let throwCode = (code) => () => {
        let err = new Error(`${code}: mock failure, '${path.resolve(fdRoot)}'`)
        err.code = code
        throw err
    }

    _.each(['fdDwAttime', 'fdDwCurrent'], (key) => {
        _.each(['EBUSY', 'EACCES'], (code) => {
            it(`test current: 讀取${key}之數據檔遭拒(${code})時取消本輪, 不把該項當成沒有, 訊息固定並帶錯誤碼`, async function() {
                let fds = await setupAB(`readFail-${key}-${code}`)
                let m = mockFs('readFileSync', (p) => samePath(p, `${fds[key]}/${idA}.json`), throwCode(code))
                let r = await runRound(fds, { funDownloadEqs: async() => [b2] })
                assert.ok(m.hit() >= 1, '替身須實際被呼叫')
                _.each(mocks.splice(0).reverse(), (v) => v.mock.restore())

                let event = key === 'fdDwAttime' ? 'proc-callfun-download' : 'proc-callfun-getCurrent'
                assert.strict.deepEqual(r.res, { success: successOf(), failed: [], msgCancel: `error at ${event}`, compare: null })
                assert.strict.deepEqual(r.errEvs, [{ event, msg: `failed to read ${key}`, code }])
                assert.strict.deepEqual(_.map(r.errs, pickErr), [{ msg: `failed to read ${key}`, cause: undefined, props: { code } }])
                assert.strict.deepEqual([r.text.includes('mock failure'), r.text.includes('_tmp')], [false, false])
                assert.strict.deepEqual([readTree(fds.fdDwCurrent), readTree(fds.fdResult)], [recsOf(a, b), resultOf(a, b)])

                let r2 = await runRound(fds, { funDownloadEqs: async() => [b2] })
                assert.strict.deepEqual(r2.res, { success: successOf({ modify: [idB] }), failed: [], msgCancel: '', compare: compareOf({ numModify: 1, numSame: 1 }) })
            })
        })

        it(`test current: 讀取${key}期間任一次取得數據檔之狀態遭拒時, 該項皆不被當成沒有(不列為新增或刪除)`, async function() {
            let fds = await setupAB(`statFail-${key}`)
            let msgs = []
            let k = 0
            for (; k < 20; k++) {
                let n = 0
                let m = mockFs('lstatSync', (p) => samePath(p, `${fds[key]}/${idA}.json`) && n++ === k, throwCode('EACCES'))
                let r = await runRound(fds, { funDownloadEqs: async() => [b, a] })
                let hit = m.hit()
                _.each(mocks.splice(0).reverse(), (v) => v.mock.restore())
                assert.strict.deepEqual(r.res.success, successOf(), `第${k + 1}次`)
                assert.strict.deepEqual(readTree(fds.fdResult), resultOf(a, b))
                if (hit === 0) {
                    assert.strict.deepEqual(r.res.msgCancel, 'no difference')
                    break
                }
                msgs.push(..._.map(r.errEvs, 'msg'))
            }
            assert.ok(k >= 1 && k < 20, `取得狀態之次數${k}`)
            assert.ok(msgs.includes(`failed to read ${key}`), msgs.join())
        })
    })

    _.each(['fdDwAttime', 'fdDwCurrent'], (key) => {
        it(`test current: 列舉${key}遭拒時取消本輪, 訊息固定並帶錯誤碼, 舊項與結果不變`, async function() {
            let fds = await setupAB(`listFail-${key}`)
            let errEvs = []
            let k = 0
            for (; k < 20; k++) {
                let n = 0
                let m = mockFs('readdirSync', (p) => samePath(p, fds[key]) && n++ === k, throwCode('EACCES'))
                let r = await runRound(fds, { funDownloadEqs: async() => [b] })
                let hit = m.hit()
                _.each(mocks.splice(0).reverse(), (v) => v.mock.restore())
                assert.strict.deepEqual([r.res.success, readTree(fds.fdDwCurrent), readTree(fds.fdResult)], [successOf(), recsOf(a, b), resultOf(a, b)], `第${k + 1}次`)
                if (hit === 0) {
                    assert.strict.deepEqual(r.res.msgCancel, 'no difference')
                    break
                }
                assert.strict.deepEqual(r.res.compare, null, `第${k + 1}次`)
                errEvs.push(...r.errEvs)
            }
            assert.ok(k >= 1 && k < 20, `列舉之次數${k}`)
            let event = key === 'fdDwAttime' ? 'proc-callfun-download' : 'proc-callfun-getCurrent'
            assert.strict.deepEqual(_.filter(errEvs, { msg: `failed to list ${key}` }), [{ event, msg: `failed to list ${key}`, code: 'EACCES' }])
            assert.strict.deepEqual(_.uniq(_.map(errEvs, 'code')), ['EACCES'])
            assert.strict.deepEqual(_.filter(errEvs, (v) => !/^failed to (list|clean|copy) fdDw/.test(v.msg)), [])
        })
    })

    it('test current: fdDwCurrent內有目錄連結時預設funDownload取消本輪, 不跟進連結, 指向處不變, 移除後恢復', async function() {
        let fds = await setupAB('innerLink')
        let fdOut = `${fdRoot}/innerLink/out`
        fs.mkdirSync(fdOut)
        writeRec(fdOut, '114199', { id: '114199', hash: 'h' })
        let fpLink = `${fds.fdDwCurrent}/link`
        fs.symlinkSync(path.resolve(fdOut), fpLink, 'junction')
        let r = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
        assert.strict.deepEqual([r.res.msgCancel, _.map(r.errEvs, 'msg')], ['error at proc-callfun-download', ['failed to copy fdDwCurrent to fdDwAttime']])
        assert.strict.deepEqual([r.fd.fdDwCurrent, r.fd.fdResult, readTree(fdOut)], [{ ...recsOf(a, b), link: '<link>' }, resultOf(a, b), { '114199.json': JSON.stringify({ id: '114199', hash: 'h' }) }])
        fs.unlinkSync(fpLink)
        let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
        assert.strict.deepEqual(r2.res.success.modify, [idB])
    })

    it('test current: 使用自訂funDownload而fdDwCurrent第1層有目錄連結時, 於讀取前次數據時取消本輪, 不呼叫任何處理函數, 指向處不變, 移除後恢復', async function() {
        let fds = await setupAB('innerLinkCustom')
        let fdOut = `${fdRoot}/innerLinkCustom/out`
        fs.mkdirSync(fdOut)
        writeRec(fdOut, '114199', { id: '114199', hash: 'h' })
        let fpLink = `${fds.fdDwCurrent}/link`
        fs.symlinkSync(path.resolve(fdOut), fpLink, 'junction')
        let calls = []
        let f = async(v) => {
            calls.push(v.id)
        }
        let opt = {
            funDownload: async() => {
                writeRec(fds.fdDwAttime, idB, getRec(b2))
                return [getRec(a), getRec(b2)]
            },
            funAdd: f,
            funModify: f,
            funRemove: f,
        }
        let event = 'proc-callfun-getCurrent'
        for (let i = 0; i < 2; i++) {
            let r = await runRound(fds, opt)
            assert.strict.deepEqual(r.res, { success: successOf(), failed: [], msgCancel: `error at ${event}`, compare: null })
            assert.strict.deepEqual([r.errEvs, calls], [[{ event, msg: 'invalid fdDwCurrent: must not contain a symbolic link or junction' }], []])
            assert.strict.deepEqual([r.fd.fdDwCurrent, readTree(fdOut)], [{ ...recsOf(a, b), link: '<link>' }, { '114199.json': JSON.stringify({ id: '114199', hash: 'h' }) }])
        }
        fs.unlinkSync(fpLink)
        let r2 = await runRound(fds, opt)
        assert.strict.deepEqual([r2.res.success.modify, calls, r2.fd.fdDwCurrent], [[idB], [idB], recsOf(a, b2)])
    })

    //srLog.warn之隔離: 兩種紀錄皆經同一呼叫函數
    let warnCases = [
        ['同步拋錯', () => ({
            warn: () => {
                throw new Error('secret text')
            },
        }), true],
        ['回傳被reject之Promise', () => ({ warn: () => Promise.reject(new Error('secret text')) }), true],
        ['回傳會reject之thenable', () => ({ warn: () => ({ then: (ok, no) => no(new Error('secret text')) }) }), true],
        ['讀取即拋錯', () => Object.defineProperty({}, 'warn', {
            get: () => {
                throw new Error('secret text')
            },
        }), true],
        ['未提供', () => ({ info: () => {} }), false],
        ['不是函數', () => ({ warn: 'x' }), false],
    ]
    _.each(warnCases, ([name, genSrLog, isFail], i) => {
        _.each([true, false], (useShowLog) => {
            it(`test current: srLog.warn${name}且useShowLog為${useShowLog}時本輪照常, 不成為未處理之rejection, ${isFail && useShowLog ? 'console只有固定提示' : 'console無輸出'}`, async function() {
                let unhandled = []
                let f = (err) => unhandled.push(err)
                process.on('unhandledRejection', f)
                try {
                    let fds = await setupAB(`warn-${i}-${useShowLog}`)
                    fs.writeFileSync(`${fds.fdDwCurrent}/114199.json`, '', 'utf8')
                    //兩種紀錄各1筆: 無效數據檔, 與主鍵值相同之下載項
                    let r = await runRound(fds, { funDownloadEqs: async() => [b2, b, a], srLog: genSrLog(), useShowLog })
                    await new Promise((resolve) => setImmediate(resolve))
                    assert.strict.deepEqual([r.res.success.modify, r.res.msgCancel], [[idB], ''])
                    assert.strict.deepEqual(r.cons, isFail && useShowLog ? [`[ 'srLog.warn failed' ]`, `[ 'srLog.warn failed' ]`] : [])
                    assert.strict.deepEqual(unhandled, [])
                }
                finally {
                    process.off('unhandledRejection', f)
                }
            })
        })
    })

    it('test current: srLog為null時無效數據檔不影響本輪', async function() {
        let fds = await setupAB('warn-null')
        fs.writeFileSync(`${fds.fdDwCurrent}/114199.json`, '', 'utf8')
        let r = await runRound(fds, { funDownloadEqs: async() => [b2, a], srLog: null })
        assert.strict.deepEqual([r.res.success.modify, r.cons], [[idB], []])
    })

    it('test current: srLog.warn拋錯而console.log亦拋錯時本輪照常', async function() {
        let fds = await setupAB('warn-console')
        fs.writeFileSync(`${fds.fdDwCurrent}/114199.json`, '', 'utf8')
        let n = 0
        let r = await runRound(fds, {
            funDownloadEqs: async() => [b2, a],
            srLog: {
                warn: () => {
                    n++
                    mocks.push(mock.method(console, 'log', () => {
                        throw new Error('console closed')
                    }))
                    throw new Error('stop')
                },
            },
        })
        assert.strict.deepEqual([n, r.res.success.modify, r.res.msgCancel], [1, [idB], ''])
    })

    //R-FSE-11
    //sameName, 寫入之路徑為資料夾fd內之<id>.json本身或其暫存檔(暫存檔名以目標名起首)
    let sameName = (p, fd, id) => typeof p === 'string' && samePath(path.dirname(p), fd) && path.basename(p).startsWith(`${id}.json`)

    _.each(['fdDwStorage', 'fdDwAttime'], (key) => {
        it(`test current: 預設funDownload寫入${key}至一半失敗時取消本輪, 既有之檔不變且不留暫存檔, 訊息固定並帶錯誤碼, 排除後成功`, async function() {
            let fds = await setupAB(`writeHalf-${key}`)
            let m = mockFs('writeFileSync', (p) => sameName(p, fds[key], idB), (ori, [p, c, ...rest]) => {
                ori.call(fs, p, String(c).slice(0, 5), ...rest)
                throwCode('ENOSPC')()
            })
            let r = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
            assert.ok(m.hit() >= 1, '替身須實際被呼叫')
            _.each(mocks.splice(0).reverse(), (v) => v.mock.restore())
            assert.strict.deepEqual(r.res, { success: successOf(), failed: [], msgCancel: 'error at proc-callfun-download', compare: null })
            assert.strict.deepEqual(r.errEvs, [{ event: 'proc-callfun-download', msg: `failed to write data file to ${key}`, code: 'ENOSPC' }])
            assert.strict.deepEqual(_.map(r.errs, pickErr), [{ msg: `failed to write data file to ${key}`, cause: undefined, props: { code: 'ENOSPC' } }])
            assert.strict.deepEqual([r.text.includes('mock failure'), r.text.includes('_tmp')], [false, false])
            let storage = { [`${idA}.json`]: JSON.stringify(a), [`${idB}.json`]: JSON.stringify(key === 'fdDwStorage' ? b : b2) }
            assert.strict.deepEqual([readTree(fds.fdDwStorage), readTree(fds.fdDwAttime), readTree(fds.fdDwCurrent), readTree(fds.fdResult)], [storage, recsOf(a, b), recsOf(a, b), resultOf(a, b)])

            let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
            assert.strict.deepEqual([r2.res.success.modify, r2.fd.fdDwCurrent, r2.fd.fdResult], [[idB], recsOf(a, b2), resultOf(a, b2)])
        })

        it(`test current: 預設funDownload新增之項寫入${key}至一半失敗時, 不留下該項之檔案或暫存檔`, async function() {
            let fds = initFolders(`${fdRoot}/writeHalfNew-${key}`)
            mockFs('writeFileSync', (p) => sameName(p, fds[key], idB), (ori, [p, c, ...rest]) => {
                ori.call(fs, p, String(c).slice(0, 5), ...rest)
                throwCode('ENOSPC')()
            })
            let r = await runRound(fds, { funDownloadEqs: async() => [b, a] })
            assert.strict.deepEqual(_.map(r.errEvs, 'msg'), [`failed to write data file to ${key}`])
            assert.strict.deepEqual(_.keys(r.fd[key]), [`${idA}.json`])
        })

        it(`test current: 預設funDownload寫入${key}時檔案被占用(前2次改名遭拒)則重試後成功, 持續遭拒則取消本輪而既有之檔不變`, async function() {
            let fds = await setupAB(`writeBusy-${key}`)
            let limit = 2
            let m = mockFs('renameSync', (p, to) => samePath(to, `${fds[key]}/${idB}.json`) && m.hit() < limit, throwCode('EPERM'))
            let r1 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
            assert.strict.deepEqual([m.hit(), r1.res.success.modify, r1.fd[key][`${idB}.json`]], [2, [idB], JSON.stringify(key === 'fdDwStorage' ? b2 : getRec(b2))])

            limit = Infinity
            let b3 = getEq(idB, '30.2')
            let r2 = await runRound(fds, { funDownloadEqs: async() => [b3, a] })
            assert.strict.deepEqual(r2.errEvs, [{ event: 'proc-callfun-download', msg: `failed to write data file to ${key}`, code: 'EPERM' }])
            assert.strict.deepEqual([r2.fd.fdDwCurrent, _.keys(r2.fd[key])], [recsOf(a, b2), [`${idA}.json`, `${idB}.json`]])
        })
    })

    _.each([
        ['資料夾', 'EISDIR', (fp) => fs.mkdirSync(fp)],
        ['目錄連結', 'EINVAL', (fp, fdOut) => fs.symlinkSync(path.resolve(fdOut), fp, 'junction')],
    ], ([name, code, make], i) => {
        it(`test current: fdDwStorage之<id>.json位置為${name}時取消本輪而該項目不變, 訊息固定並帶錯誤碼, 移除後成功`, async function() {
            let fds = await setupAB(`storageKind-${i}`)
            let fdOut = `${fdRoot}/storageKind-${i}/out`
            fs.mkdirSync(fdOut)
            let fp = `${fds.fdDwStorage}/${idB}.json`
            fs.unlinkSync(fp)
            make(fp, fdOut)
            let before = readTree(fds.fdDwStorage)
            let r = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
            assert.strict.deepEqual(r.errEvs, [{ event: 'proc-callfun-download', msg: 'failed to write data file to fdDwStorage', code }])
            assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdDwCurrent, readTree(fdOut)], [before, recsOf(a, b), {}])
            fs.rmSync(fp, { recursive: true })
            let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
            assert.strict.deepEqual(r2.res.success.modify, [idB])
        })
    })

    it('test current: fdDwStorage於下載期間被移除時取消本輪而不自行重建該資料夾, 訊息固定並帶錯誤碼, 下次建構後成功', async function() {
        let fds = await setupAB('storageGone')
        let r = await runRound(fds, {
            funDownloadEqs: async() => {
                fs.rmSync(fds.fdDwStorage, { recursive: true })
                return [b2, a]
            },
        })
        assert.strict.deepEqual(r.res, { success: successOf(), failed: [], msgCancel: 'error at proc-callfun-download', compare: null })
        assert.strict.deepEqual(r.errEvs, [{ event: 'proc-callfun-download', msg: 'failed to write data file to fdDwStorage', code: 'ENOENT' }])
        assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdDwCurrent, r.fd.fdResult], [null, recsOf(a, b), resultOf(a, b)])
        let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
        assert.strict.deepEqual([r2.res.success.modify, r2.fd.fdDwCurrent, r2.fd.fdResult], [[idB], recsOf(a, b2), resultOf(a, b2)])
    })

    it('test current: 雜湊為寫入fdDwStorage之檔案內容之md5, 含非ASCII與不成對代理字元之數據亦同, 內容未變時各輪皆無差異', async function() {
        let fds = initFolders(`${fdRoot}/hash`)
        let eqs = [{ ...a, location: '嘉義縣政府東南方  36.3  公里' }, { ...b, location: '😀\u2028"\\' }, { ...getEq('114103', '1'), location: 'x\ud800y' }]
        let r = await runRound(fds, { funDownloadEqs: async() => eqs })
        _.each(eqs, (eq) => {
            let c = r.fd.fdDwStorage[`${eq.id}.json`]
            assert.strict.deepEqual([c, JSON.parse(r.fd.fdDwCurrent[`${eq.id}.json`])], [JSON.stringify(eq), { id: eq.id, hash: md5(c) }])
        })
        let r2 = await runRound(fds, { funDownloadEqs: async() => eqs })
        assert.strict.deepEqual(r2.res.compare, compareOf({ numSame: 3 }))
    })

    //R-OPT-10
    _.each(['fdDwAttime', 'fdDwCurrent'], (key) => {
        _.each([['', ''], ['/', '且路徑以斜線結尾'], ['\\', '且路徑以反斜線結尾'], ['/.', '且路徑以斜線與點結尾']], ([tail, name], i) => {
            it(`test current: ${key}為目錄連結${name}時工廠函數以固定訊息拒絕, 不建立任何資料夾、不下載, 指向處不變`, async function() {
                if (tail === '\\' && process.platform !== 'win32') {
                    this.skip() //反斜線僅於Windows為分隔字元
                }
                let base = `${fdRoot}/link-${key}-${i}`
                fs.rmSync(base, { recursive: true, force: true })
                fs.mkdirSync(`${base}/out`, { recursive: true })
                writeRec(`${base}/out`, idA, getRec(a))
                let fds = fdsOf(base)
                fs.symlinkSync(path.resolve(`${base}/out`), fds[key], 'junction')
                let before = readTree(base)
                let n = 0
                let err = await rejectOf({
                    ...fds,
                    [key]: `${fds[key]}${tail}`,
                    timeToleranceRemove: 1000,
                    funDownloadEqs: async() => {
                        n++
                        return [a]
                    },
                })
                assert.strict.deepEqual(pickErr(err), { msg: `invalid ${key}: must not be a symbolic link or junction`, cause: undefined, props: {} })
                assert.strict.deepEqual([n, readTree(base)], [0, before])
            })
        })

        it(`test current: ${key}為目錄連結且路徑以斜線結尾時, 不以帶尾端斜線之路徑取狀態(非Windows平台之lstat跟進此寫法)`, async function() {
            let base = `${fdRoot}/linkFollow-${key}`
            fs.rmSync(base, { recursive: true, force: true })
            fs.mkdirSync(`${base}/out`, { recursive: true })
            let fds = fdsOf(base)
            fs.symlinkSync(path.resolve(`${base}/out`), fds[key], 'junction')
            let before = readTree(base)
            //替身: 路徑以分隔字元結尾者之lstat取指向處之狀態(非Windows平台之行為); 於Windows, 種類判定另核對實際位置而仍判為連結, 結果看不出差別, 故另斷言呼叫次數
            let isTail = (p) => /[/\\]$/.test(p) && samePath(p, fds[key])
            let m = mockFs('lstatSync', isTail, (ori, args) => fs.statSync(...args))
            assert.strict.deepEqual([fs.lstatSync(`${fds[key]}/`).isSymbolicLink(), fs.lstatSync(fds[key]).isSymbolicLink(), m.hit()], [false, true, 1], '替身須生效')
            let err = await rejectOf({ ...fds, [key]: `${fds[key]}/`, funDownloadEqs: async() => [a] })
            assert.strict.deepEqual(m.hit(), 1, '不得再有帶尾端斜線之取狀態')
            _.each(mocks.splice(0).reverse(), (v) => v.mock.restore())
            assert.strict.deepEqual(pickErr(err), { msg: `invalid ${key}: must not be a symbolic link or junction`, cause: undefined, props: {} })
            assert.strict.deepEqual(readTree(base), before)
        })

        //「連結/../x」所到之處因系統而異: Windows以字面消去.., 其他平台由連結之目標往上; 判定須與系統實際所到者一致
        it(`test current: ${key}為「連結/../x」時依系統實際所到之處判定, 不以字面所見之另一項目誤拒或漏拒`, async function() {
            let isWin = process.platform === 'win32'
            let build = async(name) => {
                let base = `${fdRoot}/linkUp-${key}-${name}`
                fs.rmSync(base, { recursive: true, force: true })
                fs.mkdirSync(`${base}/real/deep`, { recursive: true })
                fs.symlinkSync(path.resolve(`${base}/real/deep`), `${base}/alias`, 'junction') //alias/..於其他平台為real, 於Windows為base
                fs.symlinkSync(path.resolve(`${base}/real/deep`), `${base}/x1`, 'junction') //只有字面所見者為連結
                fs.symlinkSync(path.resolve(`${base}/real/deep`), `${base}/real/x2`, 'junction') //只有實際所到者為連結
                let fds = { ...fdsOf(base), [key]: `${base}/alias/../${name}` }
                let err = null
                try {
                    await runRound(fds, { funDownloadEqs: async() => [] })
                }
                catch (e) {
                    err = e.message
                }
                return [err, readTree(base)['real/x1'] === '<dir>']
            }
            let msgLink = `invalid ${key}: must not be a symbolic link or junction`
            //非Windows: 所裝w-dwdata-builder以字面消去..判定連結者, x1仍由其拒絕; 本庫之判定由是否已建立real/x1分辨
            let [e1, made1] = await build('x1')
            let [e2, made2] = await build('x2')
            if (isWin) {
                assert.strict.deepEqual([e1, made1, e2, made2], [msgLink, false, null, false])
            }
            else {
                assert.strict.deepEqual([made1, e2, made2], [true, msgLink, false])
            }
        })

        it(`test current: ${key}是否為連結無法判定時以固定訊息拒絕並帶錯誤碼, 不建立任何資料夾`, async function() {
            let base = `${fdRoot}/linkUnknown-${key}`
            fs.rmSync(base, { recursive: true, force: true })
            let fds = fdsOf(base)
            fs.mkdirSync(fds[key], { recursive: true })
            let m = mockFs('lstatSync', (p) => samePath(p, fds[key]), throwCode('EACCES'))
            let err = await rejectOf({ ...fds, funDownloadEqs: async() => [a] })
            assert.ok(m.hit() >= 1, '替身須實際被呼叫')
            _.each(mocks.splice(0).reverse(), (v) => v.mock.restore())
            assert.strict.deepEqual(pickErr(err), { msg: `invalid ${key}: can not be created or used as a folder`, cause: undefined, props: { code: 'EACCES' } })
            assert.strict.deepEqual(readTree(base), { [key]: '<dir>' })
        })
    })

    it('test current: fdDwStorage、fdResult與任務狀態夾為目錄連結, 或七個資料夾之上層為目錄連結時照常處理', async function() {
        let base = `${fdRoot}/linkOk`
        fs.rmSync(base, { recursive: true, force: true })
        fs.mkdirSync(`${base}/real`, { recursive: true })
        fs.symlinkSync(path.resolve(`${base}/real`), `${base}/up`, 'junction')
        let fds = fdsOf(`${base}/up`)
        _.each(['fdDwStorage', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => {
            fs.mkdirSync(`${base}/out/${k}`, { recursive: true })
            fs.symlinkSync(path.resolve(`${base}/out/${k}`), fds[k], 'junction')
        })
        let r1 = await runRound(fds, { funDownloadEqs: async() => [b, a] })
        assert.strict.deepEqual(r1.res, { success: successOf({ add: [idA, idB] }), failed: [], msgCancel: '', compare: compareOf({ numAdd: 2 }) })
        let r2 = await runRound(fds, { funDownloadEqs: async() => [b2, a] })
        assert.strict.deepEqual(r2.res, { success: successOf({ modify: [idB] }), failed: [], msgCancel: '', compare: compareOf({ numModify: 1, numSame: 1 }) })
        assert.strict.deepEqual([readTree(`${base}/out/fdResult`), r2.fd.fdDwCurrent], [resultOf(a, b2), recsOf(a, b2)])
    })

})
