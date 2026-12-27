import fs from 'fs'
import path from 'path'
import each from 'lodash-es/each.js'
import reverse from 'lodash-es/reverse.js'
import values from 'lodash-es/values.js'
import isarr from 'wsemi/src/isarr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import ispm from 'wsemi/src/ispm.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import str2md5 from 'wsemi/src/str2md5.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import genErr from 'wsemi/src/genErr.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCopyFileSafe from 'wsemi/src/fsCopyFileSafe.mjs'
import fsCleanFolder from 'wsemi/src/fsCleanFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsCopyFolder from 'wsemi/src/fsCopyFolder.mjs'
import fsIsPathOverlap from 'wsemi/src/fsIsPathOverlap.mjs'
import fsDeleteFolder from 'wsemi/src/fsDeleteFolder.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'
import fsGetFileBasicHash from 'wsemi/src/fsGetFileBasicHash.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import WDwdataBuilder from 'w-dwdata-builder/src/WDwdataBuilder.mjs'
import downloadEqs from './downloadEqs.mjs'


//getEntryResult, 以lstat(不跟隨連結)確認路徑上有無項目, 回傳形式同wsemi之檔案函數而交由chkFsResult檢查: 有項目回傳{ found: true }, 沒有項目(lstat回報ENOENT、ENOTDIR)回傳{ found: false }, 無法判定(lstat之其他錯誤)回傳{ error }
//不以wsemi之fsIsFolder、fsExists代替: fsIsFolder於lstat遭拒時回傳false, fsExists於lstat與stat皆遭拒時回傳false, 皆分不出「沒有項目」與「無法判定」
//fsCreateFolder、fsDeleteFolder自1.9.128起讀不到狀態即回error並帶系統錯誤碼, 但建立前之判定與刪除後之確認仍須由本函數為之
let getEntryResult = (fp) => {

    try {
        fs.lstatSync(fp)
    }
    catch (err) {
        if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
            return { found: false }
        }
        return { error: err }
    }

    return { found: true }
}


//getNoEntryResult, 確認路徑上沒有任何項目, 回傳形式同getEntryResult: 有項目或無法判定回傳{ error }
let getNoEntryResult = (fp) => {

    let r = getEntryResult(fp)

    return r.found ? { error: 'entry exists' } : r
}


//getListResult, fsTreeFolder之清單vfps為空時確認資料夾fd確實沒有項目, 據不實之空清單比對會把舊項判為刪除: fsTreeFolder讀不到fd時會拋錯(wsemi自1.9.128起帶系統錯誤碼), 較舊之版本曾回傳空陣列而不拋錯, 故留作防護; 回傳形式同getEntryResult
let getListResult = (fd, vfps) => {

    try {
        if (vfps.length === 0 && fs.readdirSync(fd).length > 0) {
            return { error: 'items are not listed' }
        }
    }
    catch (err) {
        return { error: err }
    }

    return {}
}


//getFdResultItem, 取得主鍵值id之結果資料夾路徑<fdResult>/<id>, 預設funRemove、funAdd、funModify須於任何檔案操作前呼叫
//id字串化後非單一名稱(wsemi之isFileName, 依執行平台之規則)或<fdResult>/<id>不嚴格位於fdResult內(wsemi之isPathInside)者, 拋出固定訊息之錯誤(不帶主鍵值)
let getFdResultItem = (fdResult, id) => {

    //name
    let name = `${id}`

    //fd
    let fd = `${fdResult}/${name}`

    //check
    if (!isFileName(name) || !isPathInside(fdResult, fd)) {
        throw new Error('invalid id for result folder')
    }

    return fd
}


//removeOthers, 刪除資料夾fd內名稱nameKeep以外之項目(實體資料夾遞迴刪除, 檔案與連結只移除本身而不跟隨); 列舉結果未見nameKeep時不刪任何項目而回傳error; 回傳形式同getEntryResult
let removeOthers = (fd, nameKeep) => {

    try {

        //names
        let names = fs.readdirSync(fd)
        if (!names.includes(nameKeep)) {
            return { error: 'new result is not found' }
        }

        each(names, (name) => {
            if (name !== nameKeep) {
                let fp = path.join(fd, name)
                if (fsIsFolder(fp)) {
                    fs.rmSync(fp, { recursive: true, force: true })
                }
                else if (fs.lstatSync(fp).isDirectory()) {
                    //lstat為資料夾但fsIsFolder不認者(Windows之掛載點型目錄連結, 或fsIsFolder當時無法判定): rmdirSync只移除該項目本身(非遞迴, 不進入指向處); unlinkSync對此類連結回EPERM
                    fs.rmdirSync(fp)
                }
                else {
                    fs.unlinkSync(fp)
                }
            }
        })

    }
    catch (err) {
        return { error: err }
    }

    return {}
}


/**
 * 基於檔案之下載台灣氣象署OpenData地震數據與任務建構器
 *
 * 執行階段最新hash數據放置於fdDwAttime，結束前只把本輪處理成功之項更新至fdDwCurrent(全部成功時為完全同步；處理失敗或未處理之項維持前次內容、下輪重試；本輪取消時不更新)，見w-dwdata-builder
 *
 * 執行階段最新數據放置於fdResult。舊版之選項fdResultTemp(暫存資料夾)已移除，傳入即忽略：不建立、不清空，所指之檔案或連結不影響執行
 *
 * 預設之funDownload、funRemove、funAdd、funModify，其檔案操作失敗時拋出固定訊息之錯誤(不帶路徑與原錯誤訊息，原錯誤帶系統錯誤碼者另設於code)：funRemove、funAdd、funModify失敗者該項列為失敗、下輪重試；funDownload失敗者取消本輪
 *
 * 預設處理函數要求主鍵值id字串化後為單一名稱(非空、非`.`與`..`、不含`/`、反斜線與NUL；Windows另不得含冒號、`<`、`>`、`"`、`|`、`?`、`*`與控制字元)：預設funDownload對不符之項不寫任何檔而仍列入清單(雜湊由數據字串計算)；預設funRemove、funAdd、funModify對不符之項列為失敗(訊息`invalid id for result folder`)且不動任何檔案，本輪不取消、其他項照常處理；例外：主鍵值不是非空字串或有限數字(如`''`、`null`、`undefined`、`NaN`)者，於比對階段取消該輪(w-data-scheduler之行為)，不列入failed，各項皆不處理且不更新fdDwCurrent；Windows之保留裝置名(如`CON`、`NUL`)與以點或空白結尾者不在此判定內，但wsemi自1.9.128起不建立此類名稱之資料夾，故預設funAdd、funModify對其列為失敗(訊息`failed to create result folder`，既有同名結果資料夾者為`failed to copy result file`，舊結果不變)，預設funRemove仍可刪除既有之結果資料夾
 *
 * 預設funAdd與funModify先將新結果寫入成功(暫存檔加rename；檔案被其他程式占用時重試至多3次，同步等待合計約0.3秒)，之後才刪除`fdResult/<id>`內其他項目；寫入失敗時舊結果不變。`fdResult/<id>/<id>.json`已是資料夾或連結者不寫入，該項列為失敗
 *
 * 選項只讀opt之自有屬性(每鍵讀一次)；opt未給或為null視為全部未給，給了而非一般物件(陣列、函數、類別實例等)即reject(訊息`invalid opt: must be a readable object`)。fdTagRemove等七個資料夾、六個funXxx函數與timeToleranceRemove給了而無效即reject(訊息`invalid opt.<鍵名>: must be <種類描述>`)，未給(undefined與null)取預設；keepAllData與useShowLog無效時取預設
 *
 * 七個資料夾(fdTagRemove、fdDwStorage、fdDwAttime、fdDwCurrent、fdResult、fdTaskCpActualSrc、fdTaskCpSrc)任兩個不得相同或互相包含(依實際位置判定，跟進符號連結與junction，尚不存在者依最長之既存上層推算)，否則reject(訊息`invalid working folders: they must not be the same or contain one another`)；任一路徑之實際位置無從判定(如權限不足、懸空連結、指向檔案之junction)亦reject(訊息`invalid working folders: they must be paths whose real location can be read`)
 *
 * 上述檢測全部通過後才建立資料夾(fdTagRemove僅timeToleranceRemove大於0時建立)，故檢測不過時不會留下任何新建之資料夾；資料夾建不起來或路徑不是資料夾(指向資料夾之連結視為資料夾)即reject(訊息`invalid <鍵名>: can not be created or used as a folder`，系統錯誤碼設於code，不帶路徑)，此時已建立之前面各資料夾仍保留
 *
 * @param {String} token 輸入氣象署OpenData之API用token字串，funDownload與funDownloadEqs皆未給時用於連線下載，須為非空白字串，否則reject；有給任一者不使用亦不檢核；下載之fetch逾時60秒(含回應本文之讀取)視同下載失敗而取消本輪
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.keepAllData=true] 輸入是否儲存全部資料，氣象署地震資料內Intensity可能常變更而觸發事件，可設定keepAllData=false只基於重要數據進行偵測。預設true
 * @param {String} [opt.fdTagRemove='./_tagRemove'] 輸入暫存標記為刪除數據資料夾字串，須為非空白字串，預設'./_tagRemove'
 * @param {String} [opt.fdDwStorage='./_dwStorage'] 輸入完整下載數據資料夾字串，須為非空白字串，預設'./_dwStorage'
 * @param {String} [opt.fdDwAttime='./_dwAttime'] 輸入當前下載供比對hash用之數據資料夾字串，須為非空白字串，預設'./_dwAttime'
 * @param {String} [opt.fdDwCurrent='./_dwCurrent'] 輸入已下載供比對hash用之數據資料夾字串，須為非空白字串，預設'./_dwCurrent'
 * @param {String} [opt.fdResult=`./_result`] 輸入已下載數據所連動生成數據資料夾字串，須為非空白字串，預設`./_result`
 * @param {String} [opt.fdTaskCpActualSrc='./_taskCpActualSrc'] 輸入任務狀態之來源端完整資料夾字串，須為非空白字串，預設'./_taskCpActualSrc'
 * @param {String} [opt.fdTaskCpSrc='./_taskCpSrc'] 輸入任務狀態之來源端資料夾字串，須為非空白字串，預設'./_taskCpSrc'
 * @param {Object} [opt.srLog=null] 輸入事件紀錄物件，需提供函數info、warn與error，各接收一紀錄物件，供偵測數據變更時紀錄各階段事件，未提供時不進行紀錄，warn用於逐項處理有失敗之彙總(fail-items-stage-main)與更新fdDwCurrent時未套用之項(move-data-to-current)，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否於偵測過程將錯誤與取消訊息輸出至console布林值，預設true
 * @param {Function} [opt.funDownloadEqs=null] 輸入自定義下載地震數據函數，回傳資料陣列(不改動該陣列)，預設null
 * @param {Function} [opt.funDownload=null] 輸入當前下載數據hash之函數，回傳資料陣列，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入已下載數據hash之函數，回傳資料陣列，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，未給予時自fdDwStorage將`<id>.json`寫入`fdResult/<id>`(暫存檔加rename)，成功後刪除該資料夾內其他項目，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，未給予時同funAdd之預設處理，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾，該路徑沒有任何項目時視為已刪除，有項目但不是實體資料夾(檔案、符號連結、目錄連結，含Windows之掛載點型目錄連結)時不刪除且判為失敗，預設null
 * @param {Number} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，須為非負整數(數字字串亦可)，預設0，代表不使用。只延後移除觸發任務紀錄：偵測到缺漏之當輪仍立即呼叫funRemove(預設funRemove即刪除該項之結果資料夾)，見w-data-scheduler之README〈何時用 / 不適用〉
 * @returns {Object} 回傳事件物件，可呼叫函數on監聽change事件與end事件，end事件之監聽函數接收本輪結果物件{ success, failed, msgCancel }(格式見w-dwdata-builder)
 * @example
 *
 * import fs from 'fs'
 * import _ from 'lodash-es'
 * import w from 'wsemi'
 * import WDwdataTweqod from './src/WDwdataTweqod.mjs'
 *
 * let j = fs.readFileSync('../_data/settings.json', 'utf8')
 * let st = JSON.parse(j)
 * let token = _.get(st, 'token')
 *
 * //fdTagRemove
 * let fdTagRemove = `./_tagRemove`
 * w.fsCleanFolder(fdTagRemove)
 *
 * //fdDwStorage
 * let fdDwStorage = `./_dwStorage`
 * w.fsCleanFolder(fdDwStorage)
 *
 * //fdDwAttime
 * let fdDwAttime = `./_dwAttime`
 * w.fsCleanFolder(fdDwAttime)
 *
 * //fdDwCurrent
 * let fdDwCurrent = `./_dwCurrent`
 * w.fsCleanFolder(fdDwCurrent)
 *
 * //fdResult
 * let fdResult = `./_result`
 * w.fsCleanFolder(fdResult)
 *
 * //fdTaskCpActualSrc
 * let fdTaskCpActualSrc = `./_taskCpActualSrc`
 * w.fsCleanFolder(fdTaskCpActualSrc)
 *
 * //fdTaskCpSrc
 * let fdTaskCpSrc = `./_taskCpSrc`
 * w.fsCleanFolder(fdTaskCpSrc)
 *
 * let opt = {
 *     keepAllData: false,
 *     fdTagRemove,
 *     fdDwStorage,
 *     fdDwAttime,
 *     fdDwCurrent,
 *     fdResult,
 *     fdTaskCpActualSrc,
 *     fdTaskCpSrc,
 *     // srLog,
 *     // useShowLog,
 *     // funDownloadEqs,
 *     // funDownload,
 *     // funGetCurrent,
 *     // funRemove,
 *     // funAdd,
 *     // funModify,
 * }
 * let ev = await WDwdataTweqod(token, opt)
 *     .catch((err) => {
 *         console.log(err)
 *     })
 * ev.on('change', (msg) => {
 *     delete msg.type
 *     delete msg.timeRunStart
 *     delete msg.timeRunEnd
 *     delete msg.timeRunSpent
 *     console.log('change', msg)
 * })
 * // change { event: 'start', msg: 'running...' }
 * // change { event: 'proc-callfun-afterStart', msg: 'start...' }
 * // change { event: 'proc-callfun-afterStart', msg: 'done' }
 * // change { event: 'proc-callfun-download', msg: 'start...' }
 * // change { event: 'proc-callfun-download', num: 2, msg: 'done' }
 * // change { event: 'proc-callfun-getCurrent', msg: 'start...' }
 * // change { event: 'proc-callfun-getCurrent', num: 0, msg: 'done' }
 * // change { event: 'proc-compare', msg: 'start...' }
 * // change { event: 'proc-compare', numRemove: 0, numAdd: 2, numModify: 0, numSame: 0, msg: 'done' }
 * // change { event: 'proc-add-callfun-add', id: '114101', msg: 'start...' }
 * // change { event: 'proc-add-callfun-add', id: '114101', msg: 'done' }
 * // change { event: 'proc-add-callfun-add', id: '114102', msg: 'start...' }
 * // change { event: 'proc-add-callfun-add', id: '114102', msg: 'done' }
 * // ...
 *
 */
let WDwdataTweqod = async(token, opt = {}) => {

    //rd, 讀取選項(wsemi getOptReader: 只讀opt之自有屬性, 每鍵只讀一次); K3例外之鍵(影響刪除時機、寫入與清空之目標或呼叫之函數)以嚴格讀取, 給了而無效即拋錯(本函數回傳之Promise reject), 未給(undefined與null)取預設; 其餘鍵無效取預設; 全部檢測通過後才建立任何資料夾
    let rd = getOptReader('w-dwdata-tweqod WDwdataTweqod', opt)

    //timeToleranceRemove, 刪除任務之防抖時長(ms), 0代表不使用; 數字字串照收, 非負整數以外(含'1h'、小數、負數、'0x10')拒絕
    let timeToleranceRemove = rd.strictInt('timeToleranceRemove', 0, { min: 0 }, 'a non-negative integer')

    //keepAllData
    let keepAllData = rd('keepAllData', true, isbol, 'a boolean', 'true')

    //fdTagRemove, 暫存標記為刪除數據資料夾
    let fdTagRemove = rd.strictPath('fdTagRemove', './_tagRemove', { nonBlank: true })

    //fdDwStorage
    let fdDwStorage = rd.strictPath('fdDwStorage', './_dwStorage', { nonBlank: true })

    //fdDwAttime
    let fdDwAttime = rd.strictPath('fdDwAttime', './_dwAttime', { nonBlank: true })

    //fdDwCurrent
    let fdDwCurrent = rd.strictPath('fdDwCurrent', './_dwCurrent', { nonBlank: true })

    //fdResult
    let fdResult = rd.strictPath('fdResult', './_result', { nonBlank: true })

    //fdTaskCpActualSrc, 儲存完整任務狀態資料夾
    let fdTaskCpActualSrc = rd.strictPath('fdTaskCpActualSrc', './_taskCpActualSrc', { nonBlank: true })

    //fdTaskCpSrc
    let fdTaskCpSrc = rd.strictPath('fdTaskCpSrc', './_taskCpSrc', { nonBlank: true })

    //srLog
    let srLog = rd.read('srLog')
    if (srLog === undefined) {
        srLog = null
    }

    //useShowLog
    let useShowLog = rd('useShowLog', true, isbol, 'a boolean', 'true')

    //funDownloadEqs, 給了而非函數即拒絕(不得改用預設函數: 預設函數會清空fdDwAttime、刪除結果資料夾、以token連網)
    let funDownloadEqs = rd.strict('funDownloadEqs', null, isfun, 'a function')

    //funDownload
    let funDownload = rd.strict('funDownload', null, isfun, 'a function')

    //funGetCurrent
    let funGetCurrent = rd.strict('funGetCurrent', null, isfun, 'a function')

    //funAdd
    let funAdd = rd.strict('funAdd', null, isfun, 'a function')

    //funModify
    let funModify = rd.strict('funModify', null, isfun, 'a function')

    //funRemove
    let funRemove = rd.strict('funRemove', null, isfun, 'a function')

    //token, 只由預設之funDownloadEqs使用: 兩個下載函數皆未給時為必須參數; 有給任一者不使用token故不檢核
    if (funDownload === null && funDownloadEqs === null && !(isestr(token) && token.trim() !== '')) {
        throw new Error('invalid token: must be a non-blank string')
    }

    //check, 七個資料夾任兩個不得相同或互相包含(依實際位置, 跟進連結; 尚不存在者依最長之既存上層推算): 預設funDownload會清空fdDwAttime, 同步至fdDwCurrent會刪除其內之項目
    let isOverlap
    try {
        isOverlap = fsIsPathOverlap([fdTagRemove, fdDwStorage, fdDwAttime, fdDwCurrent, fdResult, fdTaskCpActualSrc, fdTaskCpSrc])
    }
    catch (err) {
        throw new Error('invalid working folders: they must be paths whose real location can be read')
    }
    if (isOverlap) {
        throw new Error('invalid working folders: they must not be the same or contain one another')
    }

    //prepFolder, 建立資料夾(已為資料夾或指向資料夾之連結者不動); 建不起來或不是資料夾時拋固定訊息(不帶路徑與原錯誤訊息, 系統錯誤碼設於code), 格式同w-data-scheduler
    let prepFolder = (fd, name) => {
        try {
            chkFsResult(fsCreateFolder(fd, { followLink: true }), 'failed to create folder')
        }
        catch (err) {
            let msg = `invalid ${name}: can not be created or used as a folder`
            throw err.code ? genErr(err.code, msg) : new Error(msg)
        }
    }

    //建立資料夾(選項與資料夾關係已全部檢測通過); fdTagRemove只於啟用防抖時使用
    if (timeToleranceRemove > 0) {
        prepFolder(fdTagRemove, 'fdTagRemove')
    }
    prepFolder(fdDwStorage, 'fdDwStorage')
    prepFolder(fdDwAttime, 'fdDwAttime')
    prepFolder(fdDwCurrent, 'fdDwCurrent')
    prepFolder(fdResult, 'fdResult')
    prepFolder(fdTaskCpActualSrc, 'fdTaskCpActualSrc')
    prepFolder(fdTaskCpSrc, 'fdTaskCpSrc')

    //treeFilesAndGetHashs
    let treeFilesAndGetHashs = (fd) => {

        //vfps
        let vfps = fsTreeFolder(fd, { levelLimit: 1 })
        // console.log('vfps', vfps)
        chkFsResult(getListResult(fd, vfps), 'failed to list fdDwAttime')

        //ltdtHash
        let ltdtHash = []
        each(vfps, (v) => {

            let j = fs.readFileSync(v.path, 'utf8')
            let o = JSON.parse(j)

            ltdtHash.push(o)

        })

        return ltdtHash
    }

    //funDownloadDef
    let funDownloadDef = async() => {

        //eqs
        let eqs = []
        if (isfun(funDownloadEqs)) {
            eqs = funDownloadEqs()
            if (ispm(eqs)) {
                eqs = await eqs
            }
        }
        else {
            eqs = await downloadEqs(token, { keepAllData })
            // console.log('eqs', eqs, size(eqs))
            // eqs = [eqs[0], eqs[1]]
            // fs.writeFileSync('./temp.json', JSON.stringify(eqs, null, 2), 'utf8')
        }

        //reverse, 先複製: lodash之reverse就地反轉, 使用端重用同一陣列時其順序會隔輪翻轉; 用slice而不用展開運算子: slice保留空位(其後逐筆處理略過空位), 展開會補成undefined而使本輪取消
        eqs = reverse(isarr(eqs) ? eqs.slice() : eqs)

        //清空fdDwAttime
        chkFsResult(fsCleanFolder(fdDwAttime), 'failed to clean fdDwAttime')

        //複製已下載供比對hash用數據fdDwCurrent至fdDwAttime, 複製不完整時本次下載未含之舊項會被判為刪除, 故失敗即取消本輪
        chkFsResult(fsCopyFolder(fdDwCurrent, fdDwAttime), 'failed to copy fdDwCurrent to fdDwAttime')

        //ltdtHashOld, 數據來源為fdDwCurrent, 故為舊hash數據清單
        let ltdtHashOld = treeFilesAndGetHashs(fdDwAttime)

        //kpHash, 基於舊hash數據建構字典物件; 原型為null使主鍵值'__proto__'、'constructor'等亦為一般鍵, 且鍵之次序同一般物件
        let kpHash = Object.create(null)
        each(ltdtHashOld, (v) => {
            kpHash[v.id] = v
        })

        //逐筆偵測與更新
        await pmSeries(eqs, async(v) => {

            //name, 主鍵值字串化後之名稱
            let name = `${v.id}`

            //bSave, 名稱非單一名稱(isFileName)或不嚴格位於fdDwStorage、fdDwAttime內(isPathInside)之項不寫任何檔, 仍列入清單(雜湊改由字串計算), 由逐項處理函數判為失敗, 不中止本輪
            let bSave = isFileName(name) && isPathInside(fdDwStorage, `${fdDwStorage}/${name}`) && isPathInside(fdDwAttime, `${fdDwAttime}/${name}`)

            //j
            let j = JSON.stringify(v)

            //hashNew, 完整數據之hash值, 為新hash
            let hashNew = ''
            if (bSave) {

                //先儲存解析後數據至存放完整數據資料夾fdDwStorage
                let fp = `${fdDwStorage}/${v.id}.json`
                fs.writeFileSync(fp, j, 'utf8')

                //計算檔案hash值
                hashNew = await fsGetFileBasicHash(fp, { type: 'md5' })

            }
            else {

                //同檔案內容之md5
                hashNew = str2md5(j)

            }

            //check
            if (haskey(kpHash, v.id)) {
                //為已下載過之地震數據

                //舊hash
                let hashOld = kpHash[v.id].hash

                //check
                if (hashNew !== hashOld) {

                    //update
                    kpHash[v.id].hash = hashNew

                    //儲存更新後之新地震hash數據檔案
                    if (bSave) {
                        let fp = `${fdDwAttime}/${v.id}.json`
                        fs.writeFileSync(fp, JSON.stringify(kpHash[v.id]), 'utf8')
                    }

                }
                else {
                    //不用更新hash檔案
                }

            }
            else {
                //為新增之地震數據

                //add
                kpHash[v.id] = {
                    id: v.id,
                    hash: hashNew,
                }

                //儲存新地震hash數據檔案
                if (bSave) {
                    let fp = `${fdDwAttime}/${v.id}.json`
                    fs.writeFileSync(fp, JSON.stringify(kpHash[v.id]), 'utf8')
                }

            }

        })

        //ltdtHashNew
        let ltdtHashNew = values(kpHash)

        return ltdtHashNew
    }
    if (!isfun(funDownload)) {
        funDownload = funDownloadDef
    }

    //funGetCurrentDef
    let funGetCurrentDef = async() => {

        //vfps
        let vfps = fsTreeFolder(fdDwCurrent, { levelLimit: 1 })
        // console.log('vfps', vfps)
        chkFsResult(getListResult(fdDwCurrent, vfps), 'failed to list fdDwCurrent')

        //ltdtHashOld
        let ltdtHashOld = []
        each(vfps, (v) => {

            let j = fs.readFileSync(v.path, 'utf8')
            let eq = JSON.parse(j)

            ltdtHashOld.push(eq)

        })

        return ltdtHashOld
    }
    if (!isfun(funGetCurrent)) {
        funGetCurrent = funGetCurrentDef
    }

    //funRemoveDef
    let funRemoveDef = async(v) => {

        let fd = getFdResultItem(fdResult, v.id)
        if (fsIsFolder(fd)) {
            chkFsResult(fsDeleteFolder(fd), 'failed to delete result folder')
        }

        //該路徑沒有任何項目才算刪除完成(原本即沒有項目者同); 檔案、符號連結、目錄連結(含目標已不存在者)判為失敗, 不刪除亦不跟隨連結(判別同funAdd、funModify: 僅fsIsFolder成立者視為結果資料夾); 無法判定者判為失敗(fsDeleteFolder成功之後才讀不到者同)
        chkFsResult(getNoEntryResult(fd), 'failed to delete result folder')

    }
    if (!isfun(funRemove)) {
        funRemove = funRemoveDef
    }

    //saveResultItem, 預設funAdd與funModify之寫入: 結果資料夾fd不存在時建立, 先將fdDwStorage之<id>.json寫入成功, 之後才刪除資料夾內其他項目; 寫入失敗時舊結果不變
    let saveResultItem = (fd, id) => {

        if (!fsIsFolder(fd)) {
            //無法判定該路徑有無項目者不建立亦不寫入: 該路徑可能是指向他處之連結, 寫入與其後之清除會作用於指向處
            chkFsResult(getEntryResult(fd), 'failed to create result folder')
            chkFsResult(fsCreateFolder(fd), 'failed to create result folder')
        }

        //寫入新結果: 逐位元組複製至同資料夾之暫存檔再以改名取代, 檔案被占用時重試, 失敗時清除暫存檔(清除不了而殘留者於下次成功寫入時由removeOthers刪除)
        let fn = `${id}.json`
        chkFsResult(fsCopyFileSafe(`${fdDwStorage}/${fn}`, `${fd}/${fn}`), 'failed to copy result file')

        //刪除舊結果
        chkFsResult(removeOthers(fd, fn), 'failed to clean result folder')

    }

    //funAddDef
    let funAddDef = async(v) => {

        let fd = getFdResultItem(fdResult, v.id)
        saveResultItem(fd, v.id)

    }
    if (!isfun(funAdd)) {
        funAdd = funAddDef
    }

    //funModifyDef
    let funModifyDef = async(v) => {

        let fd = getFdResultItem(fdResult, v.id)
        saveResultItem(fd, v.id)

    }
    if (!isfun(funModify)) {
        funModify = funModifyDef
    }

    let optBdr = {
        fdTagRemove,
        fdDwAttime,
        fdDwCurrent,
        fdTaskCpActualSrc,
        fdTaskCpSrc,
        srLog,
        useShowLog,
        funDownload,
        funGetCurrent,
        funRemove,
        funAdd,
        funModify,
        timeToleranceRemove,
    }
    let ev = await WDwdataBuilder(optBdr)

    return ev
}


export default WDwdataTweqod
