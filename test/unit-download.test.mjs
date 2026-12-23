import './tools/netGuard.mjs'
import fs from 'fs'
import http from 'http'
import path from 'path'
import util from 'util'
import { mock } from 'node:test'
import assert from 'assert'
import _ from 'lodash-es'
import downloadEqs from '../src/downloadEqs.mjs'
import WDwdataTweqod from '../src/WDwdataTweqod.mjs'


//規格(sgud/rule/rulebook.md第5節): 下載之fetch帶AbortSignal.timeout(60000), 涵蓋回應本文之讀取; 逾時視同下載失敗(resolve undefined, 不報錯), 紀錄不含token
//本檔以本機夾具伺服器(listen(0))代替氣象署: 全域fetch替身只接受官方網域之網址並轉送至本機(連同init, 含signal), AbortSignal.timeout替身記錄要求之毫秒數而以短時間計時, 正式碼之60000不改
describe('download', function() {

    let fdRoot = path.resolve('./test/_tmp/download')
    let TOKEN = 'SECRET-TOKEN-abc123'
    let LONG = 8000 //伺服器延遲回應之時間, 遠大於注入之逾時
    let SHORT = 300 //注入之逾時

    let server = null
    let port = 0
    let mode = 'ok'
    let timers = new Set()
    let mocks = []
    let msAsked = []
    let msInject = SHORT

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
    let body = JSON.stringify({ records: { Earthquake: [rec] } })

    let delay = (res, f) => {
        let t = setTimeout(() => {
            timers.delete(t)
            f(res)
        }, LONG)
        timers.add(t)
    }

    before(async function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
        fs.mkdirSync(fdRoot, { recursive: true })

        server = http.createServer((req, res) => {
            res.on('error', () => {})
            if (mode === 'ok') {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.end(body)
            }
            else if (mode === 'slow-headers') {
                delay(res, (r) => {
                    r.writeHead(200, { 'content-type': 'application/json' })
                    r.end(body)
                })
            }
            else if (mode === 'slow-body') {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.write(body.slice(0, 5))
                delay(res, (r) => r.end(body.slice(5)))
            }
            else if (mode === 'silent') {
                //不回應
            }
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
        port = server.address().port

        let fetchOri = globalThis.fetch
        mocks.push(mock.method(globalThis, 'fetch', (url, init) => {
            if (!String(url).startsWith('https://opendata.cwa.gov.tw/api/')) {
                return Promise.reject(new Error('network blocked by test'))
            }
            return fetchOri(`http://127.0.0.1:${port}/`, init)
        }))

        let timeoutOri = AbortSignal.timeout.bind(AbortSignal)
        mocks.push(mock.method(AbortSignal, 'timeout', (ms) => {
            msAsked.push(ms)
            return timeoutOri(msInject)
        }))
    })

    after(async function() {
        _.eachRight(mocks, (m) => m.mock.restore())
        mocks = []
        _.each([...timers], (t) => clearTimeout(t))
        timers.clear()
        server.closeAllConnections()
        await new Promise((resolve) => server.close(resolve))
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    beforeEach(function() {
        msAsked = []
        msInject = SHORT
        _.each([...timers], (t) => clearTimeout(t))
        timers.clear()
    })

    it('test download: fetch帶AbortSignal.timeout(60000)', async function() {
        mode = 'ok'
        msInject = 5000
        let r = await downloadEqs(TOKEN)
        assert.strict.deepEqual(msAsked, [60000])
        assert.strict.deepEqual(_.map(r, 'id'), ['114101'])
    })

    it('test download: 回應標頭逾時未到時視同下載失敗(resolve undefined)', async function() {
        mode = 'slow-headers'
        let t0 = Date.now()
        let r = await downloadEqs(TOKEN)
        assert.strict.equal(r, undefined)
        assert.ok(Date.now() - t0 < LONG - 1000, '須由逾時中止, 不等伺服器回應')
    })

    it('test download: 回應本文讀取逾時視同下載失敗(resolve undefined)', async function() {
        mode = 'slow-body'
        let t0 = Date.now()
        let r = await downloadEqs(TOKEN)
        assert.strict.equal(r, undefined)
        assert.ok(Date.now() - t0 < LONG - 1000, '須由逾時中止, 不等伺服器回應')
    })

    it('test download: 對端不回應時本輪取消而結束, fdDwCurrent不變, 紀錄與console不含token', async function() {
        mode = 'silent'
        let base = path.join(fdRoot, 'round')
        let fds = _.fromPairs(_.map(['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc'], (k) => [k, path.join(base, k)]))
        fs.mkdirSync(fds.fdDwCurrent, { recursive: true })
        fs.writeFileSync(path.join(fds.fdDwCurrent, '1.json'), '{"id":"1","hash":"h"}', 'utf8')
        let logs = []
        let logOri = console.log
        console.log = (...args) => {
            logs.push(util.inspect(args, { depth: 8 }))
        }
        let srLog = {
            info: (o) => logs.push(JSON.stringify(o)),
            warn: (o) => logs.push(JSON.stringify(o)),
            error: (o) => logs.push(JSON.stringify(o)),
        }
        let res
        try {
            let ev = await WDwdataTweqod(TOKEN, { ...fds, srLog })
            res = await new Promise((resolve, reject) => {
                let t = setTimeout(() => reject(new Error('end not emitted: 下載未逾時')), LONG - 1000)
                ev.on('end', (r) => {
                    clearTimeout(t)
                    resolve(r)
                })
                ev.on('change', (msg) => logs.push(JSON.stringify(msg)))
            })
        }
        finally {
            console.log = logOri
        }
        assert.strict.equal(res.msgCancel, 'error at proc-callfun-download')
        assert.strict.deepEqual(msAsked, [60000])
        assert.strict.deepEqual(fs.readdirSync(fds.fdDwCurrent), ['1.json'])
        assert.strict.equal(logs.join('\n').includes(TOKEN), false)
    })

})
