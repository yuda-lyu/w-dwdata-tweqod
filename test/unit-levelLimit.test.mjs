import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert'
import WDwdataTweqod from '../src/WDwdataTweqod.mjs'


//規格(sgud/rule/rulebook.md之R-WS-01、R-FSE-10; wsemi列舉函數之第2參數為opt, 未給opt.levelLimit即窮舉全部層級):
//數據檔之列舉集中於src/WDwdataTweqod.mjs之readDataItems, 僅限第1層(opt.levelLimit為1), 只讀取名稱為<id>.json之一般檔案, 子資料夾與其內之檔案皆不讀取; 呼叫端2處:
//1. 預設funGetCurrent(funGetCurrentDef)讀取fdDwCurrent
//2. 預設funDownload(funDownloadDef)讀取fdDwAttime(其為fdDwCurrent之複本)
//
//子資料夾內之檔案ghost.json其內容為有效之前次數據(主鍵值與檔名相符), 若列舉到第2層即成為一項; 另以fs.readFileSync之替身(只記錄, 一律委託原函數)觀察實際讀取之檔案
describe('levelLimit', function() {

    it('WDwdataTweqod: 預設funGetCurrent與funDownload皆只讀第1層之數據檔, 子資料夾與其內之檔案不被讀取亦不成為一項', async () => {

        let tag = '_levelLimit'

        //token, 因有提供funDownloadEqs故不會實際下載, 給予任意字串即可
        let token = 'test-token'

        //fdTagRemove
        let fdTagRemove = `./${tag}_tagRemove`
        w.fsCleanFolder(fdTagRemove)

        //fdDwStorage
        let fdDwStorage = `./${tag}_dwStorage`
        w.fsCleanFolder(fdDwStorage)

        //fdDwAttime
        let fdDwAttime = `./${tag}_dwAttime`
        w.fsCleanFolder(fdDwAttime)

        //fdDwCurrent, 預置前次hash數據: 第1層之檔案114115.json, 與子資料夾stray及其內之第2層檔案ghost.json
        let fdDwCurrent = `./${tag}_dwCurrent`
        w.fsCleanFolder(fdDwCurrent)
        fs.writeFileSync(`${fdDwCurrent}/114115.json`, JSON.stringify({ id: '114115', hash: 'hash-114115' }), 'utf8')
        w.fsCreateFolder(`${fdDwCurrent}/stray`)
        fs.writeFileSync(`${fdDwCurrent}/stray/ghost.json`, JSON.stringify({ id: 'ghost', hash: 'hash-ghost' }), 'utf8')

        //fdResult
        let fdResult = `./${tag}_result`
        w.fsCleanFolder(fdResult)

        //fdTaskCpActualSrc
        let fdTaskCpActualSrc = `./${tag}_taskCpActualSrc`
        w.fsCleanFolder(fdTaskCpActualSrc)

        //fdTaskCpSrc
        let fdTaskCpSrc = `./${tag}_taskCpSrc`
        w.fsCleanFolder(fdTaskCpSrc)

        //funDownloadEqs, 下載數據為114115
        let funDownloadEqs = async() => {
            return [
                {
                    'id': '114115',
                    'tag': '',
                    'number': '115',
                    'time': '2025-08-21T16:37:47+08:00',
                    'timeRec': '2025-08-21 16:37:47',
                    'timeTag': '20250821163747',
                    'ml': '5.1',
                    'depth': '10.4',
                    'description': '08/21-16:37嘉義縣大埔鄉發生規模5.1有感地震，最大震度嘉義縣大埔、臺南市曾文、高雄市甲仙、嘉義縣太保市4級。',
                    'location': '嘉義縣政府東南方  36.3  公里 (位於嘉義縣大埔鄉)',
                    'intensity': '',
                    'longitude': '120.58',
                    'latitude': '23.26'
                },
            ]
        }

        //funRemove, funAdd, funModify, 覆寫為不處理
        let funRemove = async() => {}
        let funAdd = async() => {}
        let funModify = async() => {}

        //readFileSync之替身, 記錄fdDwCurrent與fdDwAttime之下被讀取之相對路徑
        let kpFd = {
            current: path.resolve(fdDwCurrent),
            attime: path.resolve(fdDwAttime),
        }
        let readOri = fs.readFileSync
        let reads = { current: [], attime: [] }
        let m = mock.method(fs, 'readFileSync', function(p, ...args) {
            if (typeof p === 'string') {
                let pAbs = path.resolve(p)
                for (let key of ['current', 'attime']) {
                    let rel = path.relative(kpFd[key], pAbs)
                    if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) {
                        reads[key].push(rel.replace(/\\/g, '/'))
                    }
                }
            }
            return readOri.call(this, p, ...args)
        })

        let msChange = []
        let res = null
        try {
            let pm = w.genPm()
            let ev = await WDwdataTweqod(token, {
                fdTagRemove,
                fdDwStorage,
                fdDwAttime,
                fdDwCurrent,
                fdResult,
                fdTaskCpActualSrc,
                fdTaskCpSrc,
                useShowLog: false,
                funDownloadEqs,
                funRemove,
                funAdd,
                funModify,
            })
            ev.on('change', (msg) => {
                msChange.push({ ...msg })
            })
            ev.on('end', (r) => {
                res = r
                pm.resolve()
            })
            await pm
        }
        finally {
            m.mock.restore()
            w.fsDeleteFolder(fdTagRemove)
            w.fsDeleteFolder(fdDwStorage)
            w.fsDeleteFolder(fdDwAttime)
            w.fsDeleteFolder(fdDwCurrent)
            w.fsDeleteFolder(fdResult)
            w.fsDeleteFolder(fdTaskCpActualSrc)
            w.fsDeleteFolder(fdTaskCpSrc)
        }

        //numOf, 下載與前次兩清單之項目數
        let numOf = (event) => _.get(_.find(msChange, (v) => v.event === event && v.msg === 'done'), 'num')

        //spec: 只讀第1層之數據檔114115.json, 第2層之stray/ghost.json不得成為一項
        assert.strict.deepEqual({
            current: _.uniq(reads.current).sort(),
            attime: _.uniq(reads.attime).sort(),
            numDownload: numOf('proc-callfun-download'),
            numGetCurrent: numOf('proc-callfun-getCurrent'),
            res,
        }, {
            current: ['114115.json'],
            attime: ['114115.json'],
            numDownload: 1,
            numGetCurrent: 1,
            res: { success: { add: [], modify: ['114115'], remove: [] }, failed: [], msgCancel: '', compare: { numRemove: 0, numAdd: 0, numModify: 1, numSame: 0 } },
        })
    })

})
