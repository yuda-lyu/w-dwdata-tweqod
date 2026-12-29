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


//規格(sgud/rule/rulebook.md〈下載〉):
//R-DW-01: 下載之fetch帶AbortSignal.timeout(60000), 涵蓋回應本文之讀取; 下載失敗(逾時、連線失敗、非2xx、內容不是JSON)一律reject固定訊息之錯誤, 另設code或httpStatus, 不帶網址、原錯誤與其訊息
//R-DW-02: 授權碼去除前後空白與檔首標記後編碼, 只由英數與'-'組成者網址不變; 授權碼不得出現於錯誤、事件、紀錄與console
//R-DW-03: 只讀records.Earthquake(2023-01-03起之格式), 不是有資料之陣列者拋固定訊息; 規模、深度、經緯度之0為有效值; 舊格式不支援
//R-DW-04: 先下載成功才清空fdDwAttime, 下載失敗時本輪取消而各資料夾不變
//R-DW-05: 下載模組不輸出至console; useShowLog為false時本套件與各層皆不輸出
//本檔以本機夾具伺服器(listen(0))代替氣象署: 全域fetch替身只接受官方網域之網址並轉送至本機(連同init, 含signal), AbortSignal.timeout替身記錄要求之毫秒數而以短時間計時, 正式碼之60000不改
describe('download', function() {

    let fdRoot = path.resolve('./test/_tmp/download')
    let TOKEN = 'CWA-01234567-89AB-CDEF-0123-456789ABCDEF' //測試用假值
    let URL_API = 'https://opendata.cwa.gov.tw/api/v1/rest/datastore/E-A0015-001?Authorization='
    let LONG = 8000 //伺服器延遲回應之時間, 遠大於注入之逾時
    let SHORT = 300 //注入之逾時

    let server = null
    let port = 0
    let portClosed = 0
    let mode = 'ok'
    let status = 200
    let bodyNow = ''
    let timers = new Set()
    let mocks = []
    let msAsked = []
    let urls = []
    let msInject = SHORT

    //getRec, 來源紀錄, 以kp覆寫指定路徑之值, 值為undefined者刪除該欄
    let getRec = (kp = {}) => {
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
        _.each(kp, (v, k) => {
            if (v === undefined) {
                _.unset(rec, k)
            }
            else {
                _.set(rec, k, v)
            }
        })
        return rec
    }

    //bodyOf, 回應本文; 手寫-0, 因JSON.stringify(-0)為'0'
    let bodyOf = (eqs) => JSON.stringify({ records: { Earthquake: eqs } })

    //fdsOf, 該案所用之七個資料夾
    let fdsOf = (name) => {
        let keys = ['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']
        return _.fromPairs(_.map(keys, (k) => [k, path.join(fdRoot, name, k)]))
    }

    //pickErr, 錯誤之訊息、名稱、cause與全部自有可列舉屬性
    let pickErr = (err) => ({ msg: err.message, isErr: err instanceof Error, cause: err.cause, props: { ...err } })

    //rejectOf, 取得reject之錯誤, 未reject者回傳其值供斷言失敗時顯示
    let rejectOf = async(pm) => {
        try {
            return { resolved: await pm }
        }
        catch (err) {
            return pickErr(err)
        }
    }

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
                res.writeHead(status, { 'content-type': 'application/json' })
                res.end(status === 204 ? undefined : bodyNow)
            }
            else if (mode === 'slow-headers') {
                delay(res, (r) => {
                    r.writeHead(200, { 'content-type': 'application/json' })
                    r.end(bodyNow)
                })
            }
            else if (mode === 'slow-body') {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.write(bodyNow.slice(0, 5))
                delay(res, (r) => r.end(bodyNow.slice(5)))
            }
            else if (mode === 'cut-body') {
                //宣告之長度大於實際送出者, 送出一部分後切斷連線
                res.writeHead(200, { 'content-type': 'application/json', 'content-length': bodyNow.length })
                res.write(bodyNow.slice(0, 5), () => setTimeout(() => res.destroy(), 50))
            }
            else if (mode === 'silent') {
                //不回應
            }
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
        port = server.address().port

        //portClosed, 曾監聽而已關閉之埠, 供連線被拒
        let srv = http.createServer(() => {})
        await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
        portClosed = srv.address().port
        await new Promise((resolve) => srv.close(resolve))

        let fetchOri = globalThis.fetch
        mocks.push(mock.method(globalThis, 'fetch', (url, init) => {
            urls.push(String(url))
            if (!String(url).startsWith('https://opendata.cwa.gov.tw/api/')) {
                return Promise.reject(new Error('network blocked by test'))
            }
            return fetchOri(`http://127.0.0.1:${mode === 'refused' ? portClosed : port}/`, init)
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
        mode = 'ok'
        status = 200
        bodyNow = bodyOf([getRec()])
        msAsked = []
        urls = []
        msInject = 5000
        _.each([...timers], (t) => clearTimeout(t))
        timers.clear()
    })

    //R-DW-01
    it('test download: fetch帶AbortSignal.timeout(60000)', async function() {
        let r = await downloadEqs(TOKEN)
        assert.strict.deepEqual(msAsked, [60000])
        assert.strict.deepEqual(_.map(r, 'id'), ['114101'])
    })

    _.each([['回應標頭逾時未到', 'slow-headers'], ['回應本文讀取逾時', 'slow-body']], ([name, m]) => {
        it(`test download: ${name}時reject固定訊息且code為E_TIMEOUT`, async function() {
            mode = m
            msInject = SHORT
            let t0 = Date.now()
            let r = await rejectOf(downloadEqs(TOKEN))
            assert.strict.deepEqual(r, { msg: 'failed to download data: timeout', isErr: true, cause: undefined, props: { code: 'E_TIMEOUT' } })
            assert.ok(Date.now() - t0 < LONG - 1000, '須由逾時中止, 不等伺服器回應')
        })
    })

    it('test download: 連線被拒時reject固定訊息, code為系統錯誤碼', async function() {
        mode = 'refused'
        let r = await rejectOf(downloadEqs(TOKEN))
        assert.strict.deepEqual(r, { msg: 'failed to download data: connection failed', isErr: true, cause: undefined, props: { code: 'ECONNREFUSED' } })
    })

    it('test download: 回應本文傳到一半斷線時reject固定訊息, 有code而不帶原錯誤', async function() {
        mode = 'cut-body'
        let r = await rejectOf(downloadEqs(TOKEN))
        assert.strict.deepEqual([r.msg, r.isErr, r.cause, Object.keys(r.props)], ['failed to download data: connection failed', true, undefined, ['code']])
        assert.strict.match(r.props.code, /^[A-Z][A-Z0-9_]+$/)
    })

    it('test download: 連線失敗之原錯誤沒有代碼時, code為E_NETWORK', async function() {
        let m = mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError(`fetch failed ${TOKEN}`)))
        let r
        try {
            r = await rejectOf(downloadEqs(TOKEN))
        }
        finally {
            m.mock.restore()
        }
        assert.strict.deepEqual(r, { msg: 'failed to download data: connection failed', isErr: true, cause: undefined, props: { code: 'E_NETWORK' } })
    })

    _.each([401, 404, 429, 500], (s) => {
        it(`test download: HTTP狀態碼為${s}時reject固定訊息, code為E_HTTP且httpStatus為${s}`, async function() {
            status = s
            let r = await rejectOf(downloadEqs(TOKEN)) //本文為正常數據, 確認以狀態碼判定
            assert.strict.deepEqual(r, { msg: 'failed to download data: unexpected http status', isErr: true, cause: undefined, props: { code: 'E_HTTP', httpStatus: s } })
        })
    })

    _.each([
        ['網頁', 200, `<html>${'CWA-01234567'}</html>`],
        ['空白本文', 200, ''],
        ['截斷之JSON', 200, bodyOf([getRec()]).slice(0, 30)],
        ['無本文之204', 204, ''],
    ], ([name, s, b]) => {
        it(`test download: 回應內容為${name}時reject固定訊息並帶httpStatus`, async function() {
            status = s
            bodyNow = b
            let r = await rejectOf(downloadEqs(TOKEN))
            assert.strict.deepEqual(r, { msg: 'failed to download data: response is not valid json', isErr: true, cause: undefined, props: { httpStatus: s } })
        })
    })

    //R-DW-02
    it('test download: 只由英數與連字號組成之授權碼之網址逐字不變', async function() {
        await downloadEqs(TOKEN)
        assert.strict.deepEqual(urls, [`${URL_API}${TOKEN}`])
    })

    _.each([
        ['前後空白與換行', ` \t${'CWA-01234567'}\r\n`, 'CWA-01234567'],
        ['檔首標記', `\ufeff${'CWA-01234567'}`, 'CWA-01234567'],
        ['檔首標記後接空白', `\ufeff ${'CWA-01234567'}\n`, 'CWA-01234567'],
        ['網址之保留字元', 'a&b=c#d?e/f%20+g', 'a%26b%3Dc%23d%3Fe%2Ff%2520%2Bg'],
        ['中文', '碼1', '%E7%A2%BC1'],
        ['不成對之代理字元', 'a\ud800b', 'a%EF%BF%BDb'],
    ], ([name, token, q]) => {
        it(`test download: 授權碼含${name}時, 去除前後空白與檔首標記後編碼, 不影響網址之其他部分`, async function() {
            let r = await downloadEqs(token)
            assert.strict.deepEqual(urls, [`${URL_API}${q}`])
            assert.strict.deepEqual(_.map(r, 'id'), ['114101'])
            //伺服器端解析所得即去空白後之授權碼
            let u = new URL(urls[0])
            assert.strict.deepEqual([[...u.searchParams.keys()], u.searchParams.get('Authorization'), u.hash], [['Authorization'], token.trim().toWellFormed(), ''])
        })
    })

    //R-DW-03
    _.each([
        ['records.Earthquake為物件', { records: { Earthquake: getRec() } }],
        ['records.Earthquake為字串', { records: { Earthquake: 'maintenance' } }],
        ['records.Earthquake為數字', { records: { Earthquake: 1 } }],
        ['records.Earthquake為null', { records: { Earthquake: null } }],
        ['records.Earthquake為空陣列', { records: { Earthquake: [] } }],
        ['沒有records.Earthquake', { records: {} }],
        ['沒有records', { message: 'x' }],
        ['records為null', { records: null }],
        ['回應為null', null],
        ['回應為陣列', [getRec()]],
        ['舊格式之records.earthquake', { records: { earthquake: [{ earthquakeNo: 114101, earthquakeInfo: { originTime: '2025-06-15 05:07:13', magnitude: { magnitudeType: 'ML', magnitudeValue: 5.1 } } }] } }],
    ], ([name, o]) => {
        it(`test download: ${name}時拋固定訊息之錯誤`, async function() {
            bodyNow = JSON.stringify(o)
            let r = await rejectOf(downloadEqs(TOKEN))
            assert.strict.deepEqual(r, { msg: '無法取得顯著有感地震之earthquake數據', isErr: true, cause: undefined, props: {} })
        })
    })

    _.each([
        ['EarthquakeInfo.OriginTime', '無法取得originTime', [undefined, null, '', 1750000000]],
        ['EarthquakeInfo.EarthquakeMagnitude.MagnitudeType', '無法取得magnitudeType', [undefined, null, '', 1]],
        ['EarthquakeInfo.EarthquakeMagnitude.MagnitudeValue', '無法取得magnitudeValue', [undefined, null, '', 'bad', [], {}]],
    ], ([key, msg, vs]) => {
        it(`test download: 紀錄之${key}缺漏或種類不符時拋固定訊息之錯誤, 不回顯其值`, async function() {
            for (let v of vs) {
                bodyNow = bodyOf([getRec(), getRec({ [key]: v })])
                let r = await rejectOf(downloadEqs(TOKEN))
                assert.strict.deepEqual(r, { msg, isErr: true, cause: undefined, props: {} }, util.inspect(v))
            }
        })
    })

    it('test download: 只有舊格式欄位之紀錄視為缺必要欄位', async function() {
        bodyNow = bodyOf([{ EarthquakeNo: 114101, earthquakeInfo: { originTime: '2025-06-15 05:07:13', magnitude: { magnitudeType: 'ML', magnitudeValue: 5.1 } } }])
        let r = await rejectOf(downloadEqs(TOKEN))
        assert.strict.deepEqual(r, { msg: '無法取得originTime', isErr: true, cause: undefined, props: {} })
    })

    _.each([
        ['EarthquakeInfo.EarthquakeMagnitude.MagnitudeValue', 'ml'],
        ['EarthquakeInfo.FocalDepth', 'depth'],
        ['EarthquakeInfo.Epicenter.EpicenterLongitude', 'longitude'],
        ['EarthquakeInfo.Epicenter.EpicenterLatitude', 'latitude'],
    ], ([key, field]) => {
        _.each([['0', '0'], ['-0', '0'], ['-0.0', '0'], ['"0"', '0'], ['-0.3', '-0.3']], ([lit, out]) => {
            it(`test download: 來源之${key}為${lit}時視為有效值, ${field}為'${out}'`, async function() {
                //以原文置入數值, 因JSON.stringify(-0)為'0'
                bodyNow = bodyOf([getRec({ [key]: '@@' })]).replace('"@@"', lit)
                let r = await downloadEqs(TOKEN, { keepAllData: false })
                assert.strict.deepEqual(_.map(r, field), [out])
            })
        })
    })

    _.each([
        ['ReportContent', 'description'],
        ['EarthquakeNo', 'id'],
        ['EarthquakeInfo.FocalDepth', 'depth'],
        ['EarthquakeInfo.Epicenter.Location', 'location'],
        ['EarthquakeInfo.Epicenter.EpicenterLongitude', 'longitude'],
        ['EarthquakeInfo.Epicenter.EpicenterLatitude', 'latitude'],
    ], ([key, field]) => {
        it(`test download: 來源缺${key}時${field}為空字串, 其餘欄位不受影響`, async function() {
            let [ok] = await downloadEqs(TOKEN, { keepAllData: false })
            bodyNow = bodyOf([getRec({ [key]: undefined })])
            let [r] = await downloadEqs(TOKEN, { keepAllData: false })
            assert.strict.deepEqual(r, { ...ok, [field]: '', ...(field === 'id' ? { number: '' } : {}) })
        })
    })

    //capture, 執行一輪, 收集事件、srLog與console之全部輸出
    let capture = async(fds, opt = {}) => {
        let logs = []
        let evs = []
        let cons = []
        let ms = _.map(['log', 'info', 'warn', 'error', 'debug', 'dir', 'trace'], (k) => mock.method(console, k, (...args) => {
            cons.push(util.inspect(args, { depth: 10 }))
        }))
        let srLog = _.fromPairs(_.map(['info', 'warn', 'error'], (k) => [k, (o) => logs.push(util.inspect(o, { depth: 10 }))]))
        let res
        try {
            let ev = await WDwdataTweqod(TOKEN, { ...fds, srLog, ...opt })
            res = await new Promise((resolve, reject) => {
                let t = setTimeout(() => reject(new Error('end not emitted: 下載未逾時')), LONG - 1000)
                ev.on('end', (r) => {
                    clearTimeout(t)
                    resolve(r)
                })
                ev.on('change', (msg) => evs.push(msg))
            })
        }
        finally {
            _.each(ms, (m) => m.mock.restore())
        }
        return { res, evs, logs, cons, text: [...logs, ...cons, util.inspect(evs, { depth: 10 }), util.inspect(res, { depth: 10 })].join('\n') }
    }

    //R-DW-01, R-DW-02, R-DW-04
    _.each([
        { name: '對端不回應', m: 'silent', code: 'E_TIMEOUT', msg: 'failed to download data: timeout' },
        { name: '連線被拒', m: 'refused', code: 'ECONNREFUSED', msg: 'failed to download data: connection failed' },
        { name: 'HTTP狀態碼為401', s: 401, code: 'E_HTTP', msg: 'failed to download data: unexpected http status' },
        { name: '回應不是JSON', b: '<html></html>', code: undefined, msg: 'failed to download data: response is not valid json' },
        { name: '回應沒有地震清單', b: '{"records":{}}', code: undefined, msg: '無法取得顯著有感地震之earthquake數據' },
    ], (c, i) => {
        it(`test download: ${c.name}時本輪取消而結束, 錯誤事件為固定訊息, 各資料夾不變, 事件、紀錄與console不含授權碼與網址`, async function() {
            let fds = fdsOf(`fail-${i}`)
            _.each(['fdDwAttime', 'fdDwCurrent', 'fdDwStorage', 'fdResult'], (k) => {
                fs.mkdirSync(fds[k], { recursive: true })
                fs.writeFileSync(path.join(fds[k], '1.json'), `{"id":"1","hash":"${k}"}`, 'utf8')
            })
            mode = c.m || 'ok'
            status = c.s || 200
            bodyNow = c.b === undefined ? bodyNow : c.b
            msInject = SHORT

            let r = await capture(fds)
            assert.strict.deepEqual(r.res, { success: { add: [], modify: [], remove: [] }, failed: [], msgCancel: 'error at proc-callfun-download', compare: null })
            let errs = _.map(_.filter(r.evs, (v) => v.type === 'error'), (v) => [v.event, v.msg, v.code])
            assert.strict.deepEqual(errs, [['proc-callfun-download', c.msg, c.code]])
            assert.strict.deepEqual(msAsked, [60000])
            _.each(['fdDwAttime', 'fdDwCurrent', 'fdDwStorage', 'fdResult'], (k) => {
                assert.strict.deepEqual(fs.readdirSync(fds[k]), ['1.json'], k)
                assert.strict.deepEqual(fs.readFileSync(path.join(fds[k], '1.json'), 'utf8'), `{"id":"1","hash":"${k}"}`, k)
            })
            assert.strict.deepEqual([r.text.includes(TOKEN), r.text.includes('opendata.cwa'), r.text.includes('Authorization'), r.text.includes(fdRoot)], [false, false, false, false])
        })
    })

    it('test download: 自訂funDownloadEqs拋錯時亦於清空fdDwAttime之前取消本輪', async function() {
        let fds = fdsOf('fail-custom')
        fs.mkdirSync(fds.fdDwAttime, { recursive: true })
        fs.writeFileSync(path.join(fds.fdDwAttime, '1.json'), '{"id":"1","hash":"h"}', 'utf8')
        let r = await capture(fds, {
            funDownloadEqs: async() => {
                throw new Error('stop')
            },
        })
        assert.strict.deepEqual(r.res.msgCancel, 'error at proc-callfun-download')
        assert.strict.deepEqual(fs.readdirSync(fds.fdDwAttime), ['1.json'])
    })

    //R-DW-05
    _.each([
        ['下載成功', 200, undefined],
        ['HTTP狀態碼為500', 500, undefined],
        ['回應不是JSON', 200, 'x'],
        ['紀錄缺規模', 200, bodyOf([getRec({ 'EarthquakeInfo.EarthquakeMagnitude': undefined })])],
        ['紀錄之時間不可解讀', 200, bodyOf([getRec({ 'EarthquakeInfo.OriginTime': 'abc' })])],
    ], ([name, s, b], i) => {
        it(`test download: useShowLog為false而${name}時不輸出任何內容至console`, async function() {
            status = s
            bodyNow = b === undefined ? bodyNow : b
            let r = await capture(fdsOf(`quiet-${i}`), { useShowLog: false })
            assert.strict.deepEqual(r.res.msgCancel, name === '下載成功' ? '' : 'error at proc-callfun-download')
            assert.strict.deepEqual(r.cons, [])
        })

        it(`test download: useShowLog為true而${name}時, console不含授權碼、網址、整份回應與整筆原始紀錄`, async function() {
            status = s
            bodyNow = b === undefined ? bodyNow : b
            let r = await capture(fdsOf(`show-${i}`), { useShowLog: true })
            let text = r.cons.join('\n')
            //對照: 失敗時各層之固定提示仍輸出, 證明console確有被收集
            assert.strict.deepEqual(r.cons.length > 0, name !== '下載成功')
            _.each([TOKEN, 'opendata.cwa', 'EarthquakeInfo', 'OriginTime', 'ReportContent', '114101'], (k) => {
                assert.strict.equal(text.includes(k), false, k)
            })
        })
    })

})
