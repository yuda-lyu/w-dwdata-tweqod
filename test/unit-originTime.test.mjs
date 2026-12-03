import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'


//規則帳本R-TIME-01~03:
//R-TIME-01: originTime為臺灣時間(UTC+8)之牆鐘時刻, time為'YYYY-MM-DDTHH:mm:ss+08:00', timeTag為'YYYYMMDDHHmmss', timeRec為來源原字串; 結果不依主機時區
//R-TIME-02: originTime非可解讀之臺灣牆鐘時刻者拋固定訊息之錯誤, 不產出'Invalid Date'或進位後之他日
//R-TIME-03: 缺originTime之訊息不變


let fpRunner = fileURLToPath(new URL('./tools/originTimeRunner.mjs', import.meta.url))
let fdTmp = path.resolve('./test/_tmp/originTime')

//zones, [時區, 2025-06-15之getTimezoneOffset(分), 供核對TZ確有生效]
let zones = [
    ['Asia/Taipei', -480],
    ['UTC', 0],
    ['America/New_York', 240],
    ['Pacific/Apia', -780],
    ['Pacific/Kiritimati', -840],
    ['Asia/Kolkata', -330],
]

//recNew, 氣象署2023-01-03起之新格式
let recNew = (no, originTime) => {
    return {
        EarthquakeNo: no,
        ReportContent: '06/15-05:07嘉義縣大埔鄉發生規模5.1有感地震。',
        EarthquakeInfo: {
            OriginTime: originTime,
            FocalDepth: 10.4,
            Epicenter: {
                Location: '嘉義縣政府東南方  36.3  公里 (位於嘉義縣大埔鄉)',
                EpicenterLatitude: 23.26,
                EpicenterLongitude: 120.58,
            },
            EarthquakeMagnitude: {
                MagnitudeType: '芮氏規模',
                MagnitudeValue: 5.1,
            },
        },
    }
}

//recOld, 舊格式(earthquakeInfo.originTime)
let recOld = (no, originTime) => {
    return {
        EarthquakeNo: no,
        earthquakeInfo: {
            originTime,
            magnitude: {
                magnitudeType: '芮氏規模',
                magnitudeValue: 4.2,
            },
        },
    }
}

//valids, [originTime, 期望之time, 期望之timeTag]; 各欄值逐筆相異
let valids = [
    ['2025-06-15 05:07:13', '2025-06-15T05:07:13+08:00', '20250615050713'],
    ['2025-03-09 02:30:00', '2025-03-09T02:30:00+08:00', '20250309023000'], //America/New_York之夏令空窗
    ['2011-12-30 12:34:56', '2011-12-30T12:34:56+08:00', '20111230123456'], //Pacific/Apia整日跳過之日
    ['2024-02-29 23:59:59', '2024-02-29T23:59:59+08:00', '20240229235959'], //閏日
    ['2025-12-31 23:59:59', '2025-12-31T23:59:59+08:00', '20251231235959'], //跨年前
    ['2026-01-01 00:00:00', '2026-01-01T00:00:00+08:00', '20260101000000'], //跨年後
    ['1975-07-01 12:00:01', '1975-07-01T12:00:01+08:00', '19750701120001'], //臺灣歷史夏令期間, 本套件固定+08:00
    ['0050-03-04 05:06:07', '0050-03-04T05:06:07+08:00', '00500304050607'], //年份0~99不對映為19xx
    ['2025-06-15T05:07:14', '2025-06-15T05:07:14+08:00', '20250615050714'], //以'T'分隔之同一牆鐘時刻
]

//invalids, originTime非可解讀之臺灣牆鐘時刻
let invalids = [
    '2025-02-30 00:00:00', //不存在之日, 不得進位為他日
    '2025-02-29 00:00:00', //平年
    '2025-13-01 00:00:00',
    '2025-06-15 24:00:00',
    '2025-06-15 05:60:00',
    '2025-06-15 05:07:60',
    '2025-06-15 05:07',
    '2025-06-15',
    '2025/06/15 05:07:13',
    '2025-06-15  05:07:13',
    ' 2025-06-15 05:07:13',
    '2025-06-15 05:07:13 ',
    '2025-06-15 05:07:13+08:00', //已帶時區者非來源之寫法, 不得再附一次時區
    '2025-06-15T05:07:13Z',
    '2025-06-15 05:07:13.500',
    'abc',
]

//missings, 缺originTime或非字串: 訊息維持原樣
let missings = [
    '',
    undefined,
    1750000000,
    null,
]

let msgFormat = `無法解析originTime, 須為臺灣時間'YYYY-MM-DD HH:mm:ss'`

//doubles, originTime不可解讀且規模欄位亦缺或非數值之紀錄: 錯誤訊息仍為規模欄位者(改寫前即如此)
let doubles = () => {
    let a = recNew(114501, 'abc')
    delete a.EarthquakeInfo.EarthquakeMagnitude.MagnitudeType
    let b = recNew(114502, '2025-02-30 00:00:00')
    b.EarthquakeInfo.EarthquakeMagnitude.MagnitudeValue = 'bad'
    return [a, b]
}

//fdsOf, 經預設funDownload之案所用資料夾
let fdsOf = (name) => {
    let fds = {}
    let keys = ['fdTagRemove', 'fdDwStorage', 'fdDwAttime', 'fdDwCurrent', 'fdResult', 'fdTaskCpActualSrc', 'fdTaskCpSrc']
    keys.forEach((k) => {
        fds[k] = path.join(fdTmp, name, k).replace(/\\/g, '/')
    })
    return fds
}

let run = (tz, input) => {
    let r = spawnSync(process.execPath, [fpRunner], {
        env: { ...process.env, TZ: tz },
        input: JSON.stringify(input),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 120000,
        cwd: fdTmp,
    })
    assert.strict.equal(r.status, 0, `runner failed under ${tz}: ${r.stderr}`)
    let lines = r.stdout.trim().split('\n')
    return JSON.parse(lines[lines.length - 1])
}


describe('originTime', function() {

    let outs = {}

    before(function() {
        fs.mkdirSync(fdTmp, { recursive: true })
        let records = [
            ...valids.map((v, i) => recNew(114101 + i, v[0])),
            recOld(114090, '2025-04-01 08:09:10'),
            ...invalids.map((s, i) => recNew(114201 + i, s)),
            ...missings.map((s, i) => recNew(114301 + i, s)),
            ...doubles(),
        ]
        zones.forEach(([tz]) => {
            outs[tz] = run(tz, { mode: 'download', records, keepAll: [recNew(114101, '2025-06-15 05:07:13')] })
        })
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
    })

    //鑑別前提: 子行程之時區確為指定者, 否則各時區之斷言沒有鑑別力
    zones.forEach(([tz, offsetMin]) => {
        it(`test originTime: 子行程以TZ=${tz}執行(鑑別前提)`, function() {
            assert.strict.equal(outs[tz].offsetMin, offsetMin)
            //每筆紀錄各下載1次(含keepAll之1筆), 皆走替身
            assert.strict.equal(outs[tz].calls.length, valids.length + 1 + invalids.length + missings.length + doubles().length + 1)
        })
    })

    zones.forEach(([tz]) => {

        //R-TIME-01
        it(`test originTime: TZ=${tz}時time與timeTag依臺灣牆鐘時刻, 與主機時區無關`, function() {
            let got = outs[tz].results.slice(0, valids.length).map((r) => {
                return r.ok ? [r.ok[0].timeRec, r.ok[0].time, r.ok[0].timeTag] : r.err
            })
            assert.strict.deepEqual(got, valids)
        })

        //R-TIME-01: 其餘欄位不因日期寫法之改變而改變
        it(`test originTime: TZ=${tz}時新格式與舊格式之完整紀錄`, function() {
            assert.strict.deepEqual(outs[tz].results[0].ok, [{
                id: '114101',
                tag: '',
                number: '101',
                time: '2025-06-15T05:07:13+08:00',
                timeRec: '2025-06-15 05:07:13',
                timeTag: '20250615050713',
                ml: '5.1',
                depth: '10.4',
                description: '06/15-05:07嘉義縣大埔鄉發生規模5.1有感地震。',
                location: '嘉義縣政府東南方  36.3  公里 (位於嘉義縣大埔鄉)',
                intensity: '',
                longitude: '120.58',
                latitude: '23.26',
            }])
            assert.strict.deepEqual(outs[tz].results[valids.length].ok, [{
                id: '114090',
                tag: '',
                number: '090',
                time: '2025-04-01T08:09:10+08:00',
                timeRec: '2025-04-01 08:09:10',
                timeTag: '20250401080910',
                ml: '4.2',
                depth: '',
                description: '',
                location: '',
                intensity: '',
                longitude: '',
                latitude: '',
            }])
        })

        //R-TIME-02
        it(`test originTime: TZ=${tz}時不可解讀之originTime拋固定訊息之錯誤(不回顯值)`, function() {
            let i0 = valids.length + 1
            invalids.forEach((s, i) => {
                let r = outs[tz].results[i0 + i]
                assert.strict.equal(r.err, msgFormat, `originTime[${s}]應拋錯, 實得${JSON.stringify(r.ok)}`)
                assert.strict.deepEqual(r.logs, [], `originTime[${s}]不得另輸出資料`)
            })
        })

        //R-TIME-03
        it(`test originTime: TZ=${tz}時缺originTime或非字串之錯誤訊息維持原樣`, function() {
            let i0 = valids.length + 1 + invalids.length
            let got = missings.map((s, i) => outs[tz].results[i0 + i].err)
            assert.strict.deepEqual(got, [
                '無法取得originTime[]',
                '無法取得originTime[]',
                '無法取得originTime[1750000000]',
                '無法取得originTime[null]',
            ])
        })

    })

    //R-TIME-02: 同一筆另缺或錯規模欄位時, 拋出之訊息與改寫前相同
    it('test originTime: originTime與規模欄位皆不可用時拋規模欄位之訊息', function() {
        let n = valids.length + 1 + invalids.length + missings.length
        let got = outs.UTC.results.slice(n).map((r) => r.err)
        assert.strict.deepEqual(got, [
            '無法取得magnitudeType[]',
            '無法取得magnitudeValue[bad]',
        ])
    })

    //R-TIME-01: 日期寫法之改變不影響keepAllData(未給時保留來源紀錄)
    it('test originTime: 未給keepAllData時data為來源紀錄', function() {
        let r = outs.UTC.keepAll[0].ok[0]
        assert.strict.deepEqual(r.data, recNew(114101, '2025-06-15 05:07:13'))
        assert.strict.equal(r.time, '2025-06-15T05:07:13+08:00')
    })

    //R-TIME-01: 經預設funDownload至結果檔(不提供funDownloadEqs, fetch為替身)
    it('test originTime: 非UTC+8之主機經預設下載至結果檔之time仍為+08:00', function() {
        let out = run('UTC', { mode: 'pipeline', records: [recNew(114401, '2025-06-15 05:07:13')], fds: fdsOf('pipeline') })
        assert.strict.equal(out.offsetMin, 0)
        assert.strict.equal(out.calls.length, 1)
        assert.strict.equal(out.results[0].time, '2025-06-15T05:07:13+08:00')
        assert.strict.equal(out.results[0].timeRec, '2025-06-15 05:07:13')
        assert.strict.equal(out.results[0].timeTag, '20250615050713')
    })

    //R-TIME-02: 同一批含不可解讀之originTime時本輪取消, 可解讀之項亦不處理
    it('test originTime: 同批含不可解讀之originTime時本輪取消且無任何結果', function() {
        let records = [recNew(114601, '2025-06-15 05:07:13'), recNew(114602, '2025-02-30 00:00:00')]
        let out = run('UTC', { mode: 'pipeline', records, fds: fdsOf('cancel') })
        assert.strict.deepEqual(out.results, [null, null])
        let cancels = out.msgs.filter((m) => m.event === 'cancel-stage-main')
        assert.strict.deepEqual(cancels, [{ event: 'cancel-stage-main', msg: 'error at proc-callfun-download' }])
    })

})
