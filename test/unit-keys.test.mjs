import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import assert from 'assert'
import _ from 'lodash-es'
import WDwdataTweqod from '../src/WDwdataTweqod.mjs'


//規格(sgud/rule/rulebook.md第5節): 預設funDownload以不受原型鍵影響之字典彙整清單; 主鍵值為constructor、toString、__proto__等者與一般主鍵同樣列入清單、寫結果, 清單次序與一般物件之字典相同(整數樣之鍵依數值遞增在前, 其餘依加入次序)
describe('keys', function() {

    let fdRoot = path.resolve('./test/_tmp/keys')
    let mocks = []

    before(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })
        mocks.push(mock.method(globalThis, 'fetch', async() => {
            throw new Error('network blocked by test')
        }))
    })

    after(function() {
        _.eachRight(mocks, (m) => m.mock.restore())
        mocks = []
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    //cleanProto, 改前碼以一般物件為字典, __proto__等主鍵值可污染Object.prototype, 案後清除以免波及後續
    afterEach(function() {
        delete Object.prototype.hash
        delete Object.prototype.id
        delete Object.hash
        delete Object.prototype.toString.hash
        delete Object.prototype.hasOwnProperty.hash
        delete Object.prototype.valueOf.hash
    })

    let newFds = (tag) => {
        let base = path.join(fdRoot, tag)
        fs.rmSync(base, { recursive: true, force: true })
        return _.fromPairs(_.map(['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => [k, path.join(base, k)]))
    }

    let runRound = async(opt) => {
        let ev = await WDwdataTweqod('test-token', { useShowLog: false, ...opt })
        return new Promise((resolve, reject) => {
            let t = setTimeout(() => reject(new Error('end not emitted in 20s')), 20000)
            ev.on('end', (res) => {
                clearTimeout(t)
                resolve(res)
            })
        })
    }

    let KEYS = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', '114101', '7']

    it('test keys: 原型鍵名之主鍵值與一般主鍵同樣新增、寫結果, 不污染Object.prototype', async function() {
        let fds = newFds('add')
        let eqs = _.map(KEYS, (id) => ({ id, ml: '5.0' }))
        let res = await runRound({ ...fds, funDownloadEqs: async() => _.cloneDeep(eqs) })
        assert.strict.equal(res.msgCancel, '')
        assert.strict.deepEqual(_.sortBy(res.success.add), _.sortBy(KEYS))
        assert.strict.deepEqual(res.failed, [])
        _.each(KEYS, (id) => {
            let j = JSON.parse(fs.readFileSync(path.join(fds.fdDwCurrent, `${id}.json`), 'utf8'))
            assert.strict.equal(j.id, id)
            assert.ok(/^[0-9a-f]{32}$/.test(j.hash), id)
            assert.strict.deepEqual(JSON.parse(fs.readFileSync(path.join(fds.fdResult, id, `${id}.json`), 'utf8')), { id, ml: '5.0' })
        })
        assert.strict.equal(Object.hasOwn(Object.prototype, 'hash'), false)

        //第2輪同清單無差異
        let res2 = await runRound({ ...fds, funDownloadEqs: async() => _.cloneDeep(eqs) })
        assert.strict.equal(res2.msgCancel, 'no difference')

        //第3輪僅原型鍵之一變更
        let eqs3 = _.map(eqs, (v) => (v.id === 'constructor' ? { ...v, ml: '6.0' } : v))
        let res3 = await runRound({ ...fds, funDownloadEqs: async() => _.cloneDeep(eqs3) })
        assert.strict.deepEqual(res3.success, { add: [], modify: ['constructor'], remove: [] })
    })

    it('test keys: 只有一筆__proto__時列入清單', async function() {
        let fds = newFds('proto-only')
        let res = await runRound({ ...fds, funDownloadEqs: async() => [{ id: '__proto__', ml: '1' }] })
        assert.strict.deepEqual(res.success.add, ['__proto__'])
        assert.ok(fs.existsSync(path.join(fds.fdResult, '__proto__', '__proto__.json')))
    })

    it('test keys: 清單次序與一般物件字典相同(整數樣之鍵遞增在前, 其餘依加入次序)', async function() {
        let fds = newFds('order')
        //下載清單由新至舊, 預設funDownload反轉後依序加入: b, 20, a, 3, z
        let ids = ['z', '3', 'a', '20', 'b']
        let res = await runRound({ ...fds, funDownloadEqs: async() => _.map(ids, (id) => ({ id })) })
        assert.strict.deepEqual(res.success.add, ['3', '20', 'b', 'a', 'z'])
    })

    //R-OPT-08: 不改動使用端funDownloadEqs回傳之陣列
    _.each([['一般陣列', (v) => v], ['凍結之陣列', (v) => Object.freeze(v)]], ([name, f], i) => {
        it(`test keys: funDownloadEqs每輪回傳同一${name}時其順序不變, 各輪之處理順序相同`, async function() {
            let fds = newFds(`reuse-${i}`)
            let ids = ['c', 'b', 'a'] //由新至舊
            let eqs = f(_.map(ids, (id) => ({ id })))
            let orders = []
            for (let k = 0; k < 3; k++) {
                fs.rmSync(fds.fdDwCurrent, { recursive: true, force: true }) //清除前次紀錄, 使各輪皆判為新增
                let res = await runRound({ ...fds, funDownloadEqs: async() => eqs })
                orders.push(res.success.add)
                assert.strict.deepEqual(_.map(eqs, 'id'), ids)
            }
            assert.strict.deepEqual(orders, [['a', 'b', 'c'], ['a', 'b', 'c'], ['a', 'b', 'c']])
        })
    })

    //R-OPT-08: 複製須保留空位(如使用端以delete去掉一筆), 逐筆處理略過空位; 補成undefined者於下載階段即取消本輪
    it('test keys: funDownloadEqs回傳有空位之陣列時不取消本輪, 略過空位而其餘各筆照常處理, 該陣列不變', async function() {
        let fds = newFds('sparse')
        let eqs = _.map(['c', 'b', 'a'], (id) => ({ id })) //由新至舊
        delete eqs[1]
        let res = await runRound({ ...fds, funDownloadEqs: async() => eqs })
        assert.strict.deepEqual(res, { success: { add: ['a', 'c'], modify: [], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 2, numModify: 0, numSame: 0 } })
        assert.strict.deepEqual(_.sortBy(fs.readdirSync(fds.fdDwCurrent)), ['a.json', 'c.json'])
        assert.strict.deepEqual([eqs.length, Object.keys(eqs), eqs[0].id, eqs[2].id], [3, ['0', '2'], 'c', 'a'])
    })

})
