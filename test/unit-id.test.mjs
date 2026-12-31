import './tools/netGuard.mjs'
import fs from 'fs'
import assert from 'assert'
import _ from 'lodash-es'
import { initFolders, getEq, getRec, md5, writeRec, compareOf, successOf, runRound } from './tools/roundTools.mjs'


//規格(sgud/rule/rulebook.md):
//R-FSE-05: 主鍵值字串化後之<id>與<id>.json兩者須能作Windows之檔名(各平台一致), 檔名至多255個字元; 不符者該項失敗而不寫任何檔, 本輪不取消; 不得有「列為成功而未進fdDwCurrent」之項; 新增與變更項由w-dwdata-builder於呼叫處理函數之前判定, 故自訂之funAdd、funModify亦不收到不符之項, funRemove仍收到
//R-FSE-12: 有限數字之主鍵值轉為字串後才比對與交給處理函數, 數據檔與結果檔內容維持原值; 同輪下載清單內主鍵值字串化後相同者以後處理者為準, 並以srLog.warn記1筆
//R-FSE-13: 同輪清單內逐字元轉小寫後與較前之另一項相同者視同不能作檔名, 較前者照常
//下載清單由新至舊, 預設funDownload反轉後逐筆處理, 故陣列中較後者先處理
describe('id', function() {

    let fdRoot = './test/_tmp/id'
    let MSG = 'invalid primary key value: must be a single file or folder name'

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    let init = (tag) => initFolders(`${fdRoot}/${tag}`)
    let recsOf = (...eqs) => _.fromPairs(_.map(eqs, (eq) => [`${eq.id}.json`, JSON.stringify(getRec(eq))]))
    let storageOf = (...eqs) => _.fromPairs(_.map(eqs, (eq) => [`${eq.id}.json`, JSON.stringify(eq)]))
    let resultOf = (...eqs) => _.fromPairs(_.flatMap(eqs, (eq) => [[`${eq.id}`, '<dir>'], [`${eq.id}/${eq.id}.json`, JSON.stringify(eq)]]))
    let failsOf = (r) => _.map(r.res.failed, (v) => [v.mode, v.id])
    let msgsOf = (r) => _.map(r.errs, 'message')

    //R-FSE-13
    _.each([
        ['ASCII', 'Abc', 'abc'],
        ['非ASCII', 'É1', 'é1'],
        ['字尾之希臘字母Σ', '\u0391\u03a3', '\u03b1\u03c3'],
        ['ß與ẞ', '\u00df', '\u1e9e'],
    ], ([name, id1, id2], i) => {
        it(`test id: 同一批有僅大小寫不同之主鍵值(${name})時, 先處理者照常, 其後者列failed且不寫任何檔, 本輪不取消, 各輪結果一致`, async function() {
            let fds = init(`case-${i}`)
            let e1 = getEq(id1, '1')
            let e2 = getEq(id2, '2')
            let e3 = getEq('other', '3')
            let r1 = await runRound(fds, { funDownloadEqs: async() => [e3, e2, e1] })
            assert.strict.deepEqual(r1.res.success, successOf({ add: [id1, 'other'] }))
            assert.strict.deepEqual([failsOf(r1), msgsOf(r1), r1.res.msgCancel, r1.res.compare], [[['add', id2]], [MSG], '', compareOf({ numAdd: 3 })])
            assert.strict.deepEqual([r1.fd.fdDwStorage, r1.fd.fdDwAttime, r1.fd.fdDwCurrent, r1.fd.fdResult], [storageOf(e1, e3), recsOf(e1, e3), recsOf(e1, e3), resultOf(e1, e3)])

            //第2輪: 較前者無差異, 其後者仍為新增且失敗
            let r2 = await runRound(fds, { funDownloadEqs: async() => [e3, e2, e1] })
            assert.strict.deepEqual([r2.res.success, failsOf(r2), msgsOf(r2), r2.res.compare], [successOf(), [['add', id2]], [MSG], compareOf({ numAdd: 1, numSame: 2 })])
            assert.strict.deepEqual([r2.fd.fdDwStorage, r2.fd.fdDwCurrent, r2.fd.fdResult], [storageOf(e1, e3), recsOf(e1, e3), resultOf(e1, e3)])
        })
    })

    it('test id: 三個僅大小寫不同之主鍵值只處理最先者; 完全相同之主鍵值不屬此類而合併', async function() {
        let fds = init('case3')
        let es = [getEq('ABC', '3'), getEq('aBc', '2'), getEq('abc', '1b'), getEq('abc', '1a')]
        let r = await runRound(fds, { funDownloadEqs: async() => es })
        assert.strict.deepEqual([r.res.success.add, failsOf(r)], [['abc'], [['add', 'aBc'], ['add', 'ABC']]])
        assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdResult], [storageOf(es[2]), resultOf(es[2])])
    })

    it('test id: 本次下載之主鍵值與前次紀錄僅大小寫不同時, 前次之項與其結果不變, 本次之項列failed', async function() {
        let fds = init('caseCross')
        let e1 = getEq('Abc', '1')
        let e2 = getEq('abc', '2')
        await runRound(fds, { funDownloadEqs: async() => [e1] })
        let r = await runRound(fds, { funDownloadEqs: async() => [e2] })
        assert.strict.deepEqual([r.res.success, failsOf(r), msgsOf(r), r.res.compare], [successOf(), [['add', 'abc']], [MSG], compareOf({ numAdd: 1, numSame: 1 })])
        assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdDwCurrent, r.fd.fdResult], [storageOf(e1), recsOf(e1), resultOf(e1)])
    })

    _.each(['add', 'modify'], (mode) => {
        it(`test id: 自訂funDownload之清單有僅大小寫不同之主鍵值時, 預設${mode === 'add' ? 'funAdd' : 'funModify'}亦使較後者列failed而不動任何檔案`, async function() {
            let fds = init(`caseCustom-${mode}`)
            let e1 = getEq('Abc', '1')
            let e2 = getEq('abc', '2')
            let funDownload = async() => {
                fs.writeFileSync(`${fds.fdDwStorage}/Abc.json`, JSON.stringify(e1), 'utf8')
                writeRec(fds.fdDwAttime, 'Abc', getRec(e1))
                return [getRec(e1), getRec(e2)]
            }
            let funGetCurrent = mode === 'add' ? null : async() => [{ id: 'Abc', hash: 'x' }, { id: 'abc', hash: 'y' }]
            let r = await runRound(fds, { funDownload, funGetCurrent })
            assert.strict.deepEqual([r.res.success[mode], failsOf(r), msgsOf(r)], [['Abc'], [[mode, 'abc']], [MSG]])
            assert.strict.deepEqual([r.fd.fdResult, r.fd.fdDwCurrent], [resultOf(e1), recsOf(e1)])
        })
    })

    it('test id: 自訂之funAdd、funModify不收到主鍵值不能作檔名或與較前之項僅大小寫不同之項(該項列failed), 自訂之funRemove仍收到', async function() {
        let fds = init('customFuns')
        let got = []
        let f = (mode) => async(v) => {
            got.push([mode, v.id])
        }
        let r = await runRound(fds, {
            funDownload: async() => _.map(['Abc', 'abc', 'x.', 'edit', 'a:b'], (id) => ({ id, hash: 'new' })),
            funGetCurrent: async() => _.map(['edit', 'a:b', 'CON', 'old'], (id) => ({ id, hash: 'old' })),
            funAdd: f('add'),
            funModify: f('modify'),
            funRemove: f('remove'),
        })
        assert.strict.deepEqual(_.sortBy(got, _.toString), [['add', 'Abc'], ['modify', 'edit'], ['remove', 'CON'], ['remove', 'old']])
        assert.strict.deepEqual(_.mapValues(r.res.success, (v) => _.sortBy(v)), successOf({ add: ['Abc'], modify: ['edit'], remove: ['CON', 'old'] }))
        assert.strict.deepEqual([_.sortBy(failsOf(r), _.toString), msgsOf(r)], [[['add', 'abc'], ['add', 'x.'], ['modify', 'a:b']], [MSG, MSG, MSG]])
    })

    it('test id: 自訂funDownload之清單改為僅大小寫不同之另一主鍵值時, 刪除舊項並新增新項, 其後之輪無差異', async function() {
        let fds = init('caseSwap')
        let e1 = getEq('Abc', '1')
        let e2 = getEq('abc', '2')
        let funOf = (eq) => async() => {
            fs.rmSync(fds.fdDwAttime, { recursive: true })
            fs.rmSync(fds.fdDwStorage, { recursive: true })
            fs.mkdirSync(fds.fdDwAttime)
            fs.mkdirSync(fds.fdDwStorage)
            fs.writeFileSync(`${fds.fdDwStorage}/${eq.id}.json`, JSON.stringify(eq), 'utf8')
            writeRec(fds.fdDwAttime, eq.id, getRec(eq))
            return [getRec(eq)]
        }
        await runRound(fds, { funDownload: funOf(e1) })
        let r = await runRound(fds, { funDownload: funOf(e2) })
        assert.strict.deepEqual([r.res.success, r.res.failed], [successOf({ add: ['abc'], remove: ['Abc'] }), []])
        assert.strict.deepEqual([r.fd.fdResult, r.fd.fdDwCurrent], [resultOf(e2), recsOf(e2)])
        let r2 = await runRound(fds, { funDownload: funOf(e2) })
        assert.strict.deepEqual([r2.res.msgCancel, r2.res.compare, r2.warns], ['no difference', compareOf({ numSame: 1 }), []])
    })

    //R-FSE-12
    let warnSame = (num) => ({ event: 'merge-same-id', num, msg: 'some downloaded items have the same id, only the last processed one is kept' })

    it('test id: 同一批有主鍵值字串化後相同之項時以後處理者為準, 以srLog.warn記1筆, 檔案內容維持原值, 下輪無差異', async function() {
        let fds = init('same')
        //反轉後之處理次序: 1(數字)、2、'1'、'1'
        let es = [getEq('1', 'd'), getEq('1', 'c'), getEq(2, 'b'), getEq(1, 'a')]
        let r = await runRound(fds, { funDownloadEqs: async() => es })
        assert.strict.deepEqual(r.res, { success: successOf({ add: ['1', '2'] }), failed: [], msgCancel: '', compare: compareOf({ numAdd: 2 }) })
        assert.strict.deepEqual(r.warns, [warnSame(2)])
        assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdResult], [storageOf(es[0], es[2]), resultOf(es[0], es[2])])
        assert.strict.deepEqual(_.mapValues(r.fd.fdDwCurrent, (c) => JSON.parse(c).hash), { '1.json': md5(JSON.stringify(es[0])), '2.json': md5(JSON.stringify(es[2])) })

        let r2 = await runRound(fds, { funDownloadEqs: async() => es })
        assert.strict.deepEqual([r2.res.msgCancel, r2.res.compare, r2.fd.fdDwCurrent], ['no difference', compareOf({ numSame: 2 }), r.fd.fdDwCurrent])
    })

    it('test id: 沒有相同主鍵值時不記錄', async function() {
        let r = await runRound(init('noSame'), { funDownloadEqs: async() => [getEq('b', '2'), getEq('a', '1')] })
        assert.strict.deepEqual(r.warns, [])
    })

    _.each([['數字改為字串', 114101, '114101'], ['字串改為數字', '114101', 114101]], ([name, id1, id2], i) => {
        it(`test id: 來源之主鍵值由${name}而其餘相同時判為變更而非新增或刪除, 事件與結果之主鍵值皆為字串`, async function() {
            let fds = init(`type-${i}`)
            let e1 = getEq(id1, '1')
            let e2 = getEq(id2, '1')
            let r1 = await runRound(fds, { funDownloadEqs: async() => [e1] })
            assert.strict.deepEqual([r1.res.success, r1.fd.fdDwCurrent, r1.fd.fdResult], [successOf({ add: ['114101'] }), recsOf(e1), resultOf(e1)])
            let r2 = await runRound(fds, { funDownloadEqs: async() => [e2] })
            assert.strict.deepEqual([r2.res.success, r2.res.compare], [successOf({ modify: ['114101'] }), compareOf({ numModify: 1 })])
            assert.strict.deepEqual(_.uniq(_.map(_.filter(r2.evs, (v) => 'id' in v), 'id')), ['114101'])
            assert.strict.deepEqual(r2.fd.fdResult, resultOf(e2))
            let r3 = await runRound(fds, { funDownloadEqs: async() => [e2] })
            assert.strict.deepEqual(r3.res.msgCancel, 'no difference')
        })
    })

    it('test id: 自訂funDownload與funGetCurrent各以數字與字串為主鍵值時視為同一項, 傳入之物件不變, 自訂處理函數收到字串主鍵值與其餘欄位', async function() {
        let fds = init('customType')
        let freeze = (vs) => Object.freeze(_.map(vs, (v) => Object.freeze(v)))
        let got = []
        let f = (mode) => async(v) => {
            got.push([mode, v.id, v.tag])
        }
        let dw = freeze([{ id: 1, hash: 'a', tag: 't1' }, { id: '2', hash: 'b2', tag: 't2' }, { id: 3.5, hash: 'c', tag: 't3' }])
        let cur = freeze([{ id: '1', hash: 'a', tag: 't1' }, { id: 2, hash: 'b' }, { id: -4, hash: 'd' }])
        let r = await runRound(fds, { funDownload: async() => dw, funGetCurrent: async() => cur, funAdd: f('add'), funModify: f('modify'), funRemove: f('remove') })
        assert.strict.deepEqual(r.res, { success: successOf({ add: ['3.5'], modify: ['2'], remove: ['-4'] }), failed: [], msgCancel: '', compare: compareOf({ numRemove: 1, numAdd: 1, numModify: 1, numSame: 1 }) })
        assert.strict.deepEqual(_.sortBy(got, 0), [['add', '3.5', 't3'], ['modify', '2', 't2'], ['remove', '-4', undefined]])
        assert.strict.deepEqual([_.map(dw, 'id'), _.map(cur, 'id')], [[1, '2', 3.5], ['1', 2, -4]])
    })

    //R-FSE-12: 主鍵值轉為字串之處理不得使非陣列之清單成為有效清單
    _.each([
        ['funDownload', 'proc-callfun-download', 'funGetNew must return an array'],
        ['funGetCurrent', 'proc-callfun-getCurrent', 'funGetCurrent must return an array'],
    ], ([key, event, msg]) => {
        it(`test id: 自訂${key}回傳非陣列時取消本輪並以error事件告知, 不呼叫任何處理函數`, async function() {
            let fds = init(`notArray-${key}`)
            let got = []
            let f = async(v) => {
                got.push(v)
            }
            let rs = []
            for (let v of [undefined, null, { 0: { id: '1', hash: 'a' }, length: 1 }, { id: '1', hash: 'a' }, 'x', 1]) {
                let r = await runRound(fds, { funDownload: async() => [{ id: '1', hash: 'a' }], funGetCurrent: async() => [{ id: '2', hash: 'b' }], funAdd: f, funModify: f, funRemove: f, [key]: async() => v })
                rs.push([r.res, r.errEvs])
            }
            let res = { success: successOf(), failed: [], msgCancel: `error at ${event}`, compare: null }
            assert.strict.deepEqual(rs, _.times(6, () => [res, [{ event, msg }]]))
            assert.strict.deepEqual(got, [])
        })
    })

    //R-FSE-05
    it('test id: 檔名恰為255個字元之主鍵值照常處理, 256個字元者列failed而不寫任何檔, 本輪不取消, 他項照常', async function() {
        let fds = init('long')
        let ok = getEq('a'.repeat(250), '1')
        let bad = getEq('b'.repeat(251), '2')
        let r = await runRound(fds, { funDownloadEqs: async() => [getEq('c', '3'), bad, ok] })
        assert.strict.deepEqual([r.res.success.add, failsOf(r), msgsOf(r), r.res.msgCancel], [[ok.id, 'c'], [['add', bad.id]], [MSG], ''])
        assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdDwCurrent, r.fd.fdResult], [storageOf(ok, getEq('c', '3')), recsOf(ok, getEq('c', '3')), resultOf(ok, getEq('c', '3'))])
        let r2 = await runRound(fds, { funDownloadEqs: async() => [getEq('c', '4'), { ...ok, ml: 'x' }] })
        assert.strict.deepEqual([r2.res.success, r2.res.failed], [successOf({ modify: [ok.id, 'c'] }), []])
    })

    it('test id: 各式主鍵值凡列為成功者皆進入fdDwCurrent, 且下輪無差異; 不能作檔名者皆列failed而不寫任何檔', async function() {
        let fds = init('all')
        let goods = ['114101', '0', '-1', 'a b', ' a', '..a', '...a', 'a.b', 'a,b;c=d', '%41', '~1', 'com', 'com10', 'conx', 'a.con', 'x.json', 'a\u007f', '，全形', '地震', 'e\u0301', '😀', 'constructor']
        let bads = ['..', '.', 'a/b', 'a\\b', '../a', 'a\0b', 'a:b', 'a<b', 'a|b', 'a?', 'a*', 'a"b', 'a\u0001', 'a.', 'a ', 'con', 'NUL', 'nul.txt', 'aux', 'PRN', 'COM1', 'com9.x', 'LPT1', 'COM¹', 'CONIN$', 'conout$', 'z'.repeat(251)]
        let eqs = _.map([...goods, ...bads], (id, i) => getEq(id, `${i}`))
        let r = await runRound(fds, { funDownloadEqs: async() => _.reverse(eqs.slice()) })
        assert.strict.deepEqual([r.res.msgCancel, _.sortBy(r.res.success.add)], ['', _.sortBy(goods)])
        assert.strict.deepEqual([_.sortBy(_.map(r.res.failed, 'id')), _.uniq(msgsOf(r))], [_.sortBy(bads), [MSG]])
        let eqsGood = eqs.slice(0, goods.length)
        assert.strict.deepEqual([r.fd.fdDwStorage, r.fd.fdDwCurrent, r.fd.fdResult], [storageOf(...eqsGood), recsOf(...eqsGood), resultOf(...eqsGood)])
        assert.strict.deepEqual(_.map(r.warns, 'event'), ['fail-items-stage-main'])
        let r2 = await runRound(fds, { funDownloadEqs: async() => _.reverse(eqsGood.slice()) })
        assert.strict.deepEqual([r2.res.msgCancel, r2.res.compare, r2.warns], ['no difference', compareOf({ numSame: goods.length }), []])
    })

})
