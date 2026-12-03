//originTimeRunner, 供unit-originTime以指定時區(子行程env之TZ)跑下載與解析
//全域fetch一律換為回傳給定紀錄之替身, 不連任何網站
//stdin: { mode: 'download', records: [...], keepAll: [...] } (records逐筆下載且keepAllData為false; keepAll逐筆下載且不給選項)
//    或 { mode: 'pipeline', records: [...], fds } (records於同一批回傳)
//stdout: 1行JSON, { offsetMin, timeZone, ... }

let calls = []
let bodyNow = null
globalThis.fetch = async(url) => {
    calls.push(String(url))
    let body = bodyNow
    return {
        ok: true,
        status: 200,
        json: async() => body,
    }
}

let logs = []
console.log = (...args) => {
    logs.push(args.map((v) => {
        return typeof v === 'string' ? v : JSON.stringify(v)
    }).join(' '))
}

let readStdin = async() => {
    let s = ''
    process.stdin.setEncoding('utf8')
    for await (let c of process.stdin) {
        s += c
    }
    return JSON.parse(s)
}

//bodyOf, 依紀錄格式放入新版(records.Earthquake)或舊版(records.earthquake)之位置
let bodyOf = (recs) => {
    return {
        records: {
            earthquake: recs.filter((rec) => rec.earthquakeInfo),
            Earthquake: recs.filter((rec) => !rec.earthquakeInfo),
        },
    }
}

let runDownload = async(input) => {
    let { default: downloadEqs } = await import('../../src/downloadEqs.mjs')
    let one = async(rec, opt) => {
        bodyNow = bodyOf([rec])
        logs = []
        try {
            let eqs = await downloadEqs('test-token', opt)
            return { ok: eqs, logs }
        }
        catch (err) {
            return { err: err.message, logs }
        }
    }
    let results = []
    for (let rec of input.records) {
        results.push(await one(rec, { keepAllData: false }))
    }
    let keepAll = []
    for (let rec of input.keepAll || []) {
        keepAll.push(await one(rec))
    }
    return { results, keepAll }
}

let runPipeline = async(input) => {
    let fs = await import('fs')
    let { default: WDwdataTweqod } = await import('../../src/WDwdataTweqod.mjs')
    bodyNow = bodyOf(input.records)
    let msgs = []
    let ev = await WDwdataTweqod('test-token', { ...input.fds, keepAllData: false })
    await new Promise((resolve) => {
        ev.on('change', (msg) => {
            msgs.push({ event: msg.event, msg: msg.msg })
        })
        ev.on('end', resolve)
    })
    //results, 各紀錄之結果檔內容, 無結果檔者為null
    let results = input.records.map((rec) => {
        let id = `${rec.EarthquakeNo}`
        let fp = `${input.fds.fdResult}/${id}/${id}.json`
        return fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, 'utf8')) : null
    })
    return { results, msgs }
}

let input = await readStdin()
let out = input.mode === 'pipeline' ? await runPipeline(input) : await runDownload(input)

//鑑別前提: 回報本行程實際生效之時區, 由測試端核對TZ確有生效
out.offsetMin = new Date(Date.UTC(2025, 5, 15)).getTimezoneOffset()
out.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
out.calls = calls

process.stdout.write(`${JSON.stringify(out)}\n`)
