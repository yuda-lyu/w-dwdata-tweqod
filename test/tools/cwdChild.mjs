//cwdChild, 於甲夾呼叫後立即切換工作目錄到乙夾, 待該輪結束後於stdout印出{ result, errors }之JSON
//供unit-cwd以子行程執行: 工作目錄為整個行程共用, 不於測試行程內切換
//用法: node cwdChild.mjs <甲夾> <乙夾> <opt之JSON> <下載清單之JSON> <是否自訂funDownload(只回傳清單, 使不在清單內之前次項判為刪除), 1為是>
import './netGuard.mjs'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import WDwdataTweqod from '../../src/WDwdataTweqod.mjs'


let [, , fdA, fdB, optJson, eqsJson, useDownload] = process.argv

let eqs = JSON.parse(eqsJson)
let md5 = (c) => crypto.createHash('md5').update(c).digest('hex')

//funDownload, 使用端以絕對路徑寫入, 使本案只驗套件自己之路徑
let funDownload = async () => eqs.map((eq) => {
    let j = JSON.stringify(eq)
    let rec = { id: eq.id, hash: md5(j) }
    fs.writeFileSync(path.join(fdA, '_dwStorage', `${eq.id}.json`), j, 'utf8')
    fs.writeFileSync(path.join(fdA, '_dwAttime', `${eq.id}.json`), JSON.stringify(rec), 'utf8')
    return rec
})

process.chdir(fdA)
let pm = WDwdataTweqod('test-token', {
    ...JSON.parse(optJson),
    useShowLog: false,
    funDownloadEqs: async () => eqs,
    ...(useDownload === '1' ? { funDownload } : {}),
})
process.chdir(fdB) //呼叫後立即切換, 先於套件之任何等待

let errors = []
let ev = await pm
ev.on('error', (msg) => {
    errors.push(msg)
})
let result = await new Promise((resolve) => {
    ev.on('end', resolve)
})
console.log(JSON.stringify({ result, errors }))
