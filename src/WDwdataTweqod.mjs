import fs from 'fs'
import path from 'path'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import reverse from 'lodash-es/reverse.js'
import values from 'lodash-es/values.js'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isp0int from 'wsemi/src/isp0int.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import ispm from 'wsemi/src/ispm.mjs'
import cdbl from 'wsemi/src/cdbl.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import str2md5 from 'wsemi/src/str2md5.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCopyFile from 'wsemi/src/fsCopyFile.mjs'
import fsCleanFolder from 'wsemi/src/fsCleanFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsCopyFolder from 'wsemi/src/fsCopyFolder.mjs'
import fsDeleteFolder from 'wsemi/src/fsDeleteFolder.mjs'
import fsTreeFolder from 'wsemi/src/fsTreeFolder.mjs'
import fsGetFileBasicHash from 'wsemi/src/fsGetFileBasicHash.mjs'
import getDiagBriefErr from 'wsemi/src/getDiagBriefErr.mjs'
import WDwdataBuilder from 'w-dwdata-builder/src/WDwdataBuilder.mjs'
import downloadEqs from './downloadEqs.mjs'


//chkFsResult, wsemi之檔案函數(fsCopyFile、fsCleanFolder等)失敗時回傳{ error }而不拋錯, 預設處理函數須檢查回傳, 有error即拋出, 使該項(逐項函數)或本輪(階段函數)判為失敗
//拋出之錯誤訊息為固定詞彙msg, 不帶路徑、主鍵值與原錯誤訊息; 原錯誤帶系統錯誤碼(如EPERM、EBUSY、ENOSPC)者另設於code
let chkFsResult = (r, msg) => {

    //check
    if (!r.error) {
        return
    }

    //err
    let err = new Error(msg)
    let code = getDiagBriefErr(r.error).errCode
    if (code !== undefined) {
        err.code = code
    }

    throw err
}


//getNoEntryResult, 確認路徑上沒有任何項目, 回傳形式同wsemi之檔案函數而交由chkFsResult檢查: 沒有項目(lstat回報ENOENT、ENOTDIR)回傳{}, 有項目或無法確認回傳{ error }
//以lstatSync判斷(不跟隨連結): wsemi之fsDeleteFolder以statSync跟隨連結, 目標已不存在之連結會被當成不存在而回報成功
let getNoEntryResult = (fp) => {

    try {
        fs.lstatSync(fp)
    }
    catch (err) {
        if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
            return {}
        }
        return { error: err }
    }

    return { error: 'path is not a folder' }
}


//isItemName, 主鍵值id字串化後可否作為資料夾fd內之單一項目名稱, 預設處理函數以主鍵值組路徑前須先判定
//須為單一名稱(非空、非'.'與'..'、不含'/'、反斜線與NUL), 且<fd>/<id>須嚴格位於fd內(以path.relative分段判斷: 非空、非'..'、不以'..'加分隔字元起首、非絕對路徑)
let isItemName = (fd, id) => {

    //name
    let name = `${id}`

    //check, 單一名稱
    if (name === '' || name === '.' || name === '..' || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf('\0') >= 0) {
        return false
    }

    //check, 嚴格位於fd內
    let rel = path.relative(fd, `${fd}/${name}`)

    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}


//getFdResultItem, 取得主鍵值id之結果資料夾路徑<fdResult>/<id>, id不可作為名稱者(見isItemName)拋出固定訊息之錯誤(不帶主鍵值), 預設funRemove、funAdd、funModify須於任何檔案操作前呼叫
let getFdResultItem = (fdResult, id) => {

    //check
    if (!isItemName(fdResult, id)) {
        throw new Error('invalid id for result folder')
    }

    return `${fdResult}/${id}`
}


//replaceFile, 以fpSrc之內容取代fpTar: 先複製至同資料夾之暫存檔再rename取代, 任一步失敗時fpTar維持原內容且暫存檔盡力清除; 回傳形式同wsemi之檔案函數而交由chkFsResult檢查
//不用wsemi之fsWriteTextAtomic: 其寫入utf-8文字, 此處須逐位元組複製; wsemi之fsRenameFile不覆蓋既有檔
let replaceFile = (fpSrc, fpTar) => {

    //fpTmp
    let fpTmp = `${fpTar}.${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.tmp`

    //複製至暫存檔再取代
    let r = fsCopyFile(fpSrc, fpTmp)
    if (!r.error) {
        try {
            fs.renameSync(fpTmp, fpTar)
        }
        catch (err) {
            r = { error: err }
        }
    }

    //失敗時清除暫存檔, 清除失敗而殘留者於下次成功寫入時由removeOthers刪除
    if (r.error) {
        try {
            fs.unlinkSync(fpTmp)
        }
        catch (err) {
            //暫存檔未建立或無法刪除
        }
    }

    return r
}


//removeOthers, 刪除資料夾fd內名稱nameKeep以外之項目(資料夾遞迴刪除, 檔案與連結只移除本身而不跟隨); 列舉結果未見nameKeep時不刪任何項目而回傳error; 回傳形式同replaceFile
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
                if (fs.lstatSync(fp).isDirectory()) {
                    fs.rmSync(fp, { recursive: true, force: true })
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
 * 預設處理函數要求主鍵值id為單一名稱(非空、非`.`與`..`、不含`/`、反斜線與NUL)：預設funDownload對不符之項不寫任何檔而仍列入清單(雜湊由數據字串計算)；預設funRemove、funAdd、funModify對不符之項列為失敗(訊息`invalid id for result folder`)且不動任何檔案
 *
 * 預設funAdd與funModify先將新結果寫入成功(暫存檔加rename)，之後才刪除`fdResult/<id>`內其他項目；寫入失敗時舊結果不變
 *
 * @param {String} token 輸入氣象署OpenData之API用token字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.keepAllData=true] 輸入是否儲存全部資料，氣象署地震資料內Intensity可能常變更而觸發事件，可設定keepAllData=false只基於重要數據進行偵測。預設true
 * @param {String} [opt.fdTagRemove='./_tagRemove'] 輸入暫存標記為刪除數據資料夾字串，預設'./_tagRemove'
 * @param {String} [opt.fdDwStorage='./_dwStorage'] 輸入完整下載數據資料夾字串，預設'./_dwStorage'
 * @param {String} [opt.fdDwAttime='./_dwAttime'] 輸入當前下載供比對hash用之數據資料夾字串，預設'./_dwAttime'
 * @param {String} [opt.fdDwCurrent='./_dwCurrent'] 輸入已下載供比對hash用之數據資料夾字串，預設'./_dwCurrent'
 * @param {String} [opt.fdResult=`./_result`] 輸入已下載數據所連動生成數據資料夾字串，預設`./_result`
 * @param {String} [opt.fdTaskCpActualSrc='./_taskCpActualSrc'] 輸入任務狀態之來源端完整資料夾字串，預設'./_taskCpActualSrc'
 * @param {String} [opt.fdTaskCpSrc='./_taskCpSrc'] 輸入任務狀態之來源端資料夾字串，預設'./_taskCpSrc'
 * @param {Object} [opt.srLog=null] 輸入事件紀錄物件，需提供函數info、warn與error，各接收一紀錄物件，供偵測數據變更時紀錄各階段事件，未提供時不進行紀錄，warn用於逐項處理有失敗之彙總(fail-items-stage-main)與更新fdDwCurrent時未套用之項(move-data-to-current)，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否於偵測過程將錯誤與取消訊息輸出至console布林值，預設true
 * @param {Function} [opt.funDownloadEqs=null] 輸入自定義下載地震數據函數，回傳資料陣列，預設null
 * @param {Function} [opt.funDownload=null] 輸入當前下載數據hash之函數，回傳資料陣列，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入已下載數據hash之函數，回傳資料陣列，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，未給予時自fdDwStorage將`<id>.json`寫入`fdResult/<id>`(暫存檔加rename)，成功後刪除該資料夾內其他項目，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，未給予時同funAdd之預設處理，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾，該路徑沒有任何項目時視為已刪除，有項目但不是實體資料夾(檔案、符號連結、目錄連結)時不刪除且判為失敗，預設null
 * @param {Number} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，預設0，代表不使用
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

    //keepAllData
    let keepAllData = get(opt, 'keepAllData')
    if (!isbol(keepAllData)) {
        keepAllData = true
    }

    //fdTagRemove, 暫存標記為刪除數據資料夾
    let fdTagRemove = get(opt, 'fdTagRemove')
    if (!isestr(fdTagRemove)) {
        fdTagRemove = `./_tagRemove`
    }

    //fdDwStorage
    let fdDwStorage = get(opt, 'fdDwStorage')
    if (!isestr(fdDwStorage)) {
        fdDwStorage = `./_dwStorage`
    }
    if (!fsIsFolder(fdDwStorage)) {
        fsCreateFolder(fdDwStorage)
    }

    //fdDwAttime
    let fdDwAttime = get(opt, 'fdDwAttime')
    if (!isestr(fdDwAttime)) {
        fdDwAttime = `./_dwAttime`
    }
    if (!fsIsFolder(fdDwAttime)) {
        fsCreateFolder(fdDwAttime)
    }

    //fdDwCurrent
    let fdDwCurrent = get(opt, 'fdDwCurrent')
    if (!isestr(fdDwCurrent)) {
        fdDwCurrent = `./_dwCurrent`
    }
    if (!fsIsFolder(fdDwCurrent)) {
        fsCreateFolder(fdDwCurrent)
    }

    //fdResult
    let fdResult = get(opt, 'fdResult')
    if (!isestr(fdResult)) {
        fdResult = `./_result`
    }
    if (!fsIsFolder(fdResult)) {
        fsCreateFolder(fdResult)
    }

    //fdTaskCpActualSrc, 儲存完整任務狀態資料夾
    let fdTaskCpActualSrc = get(opt, 'fdTaskCpActualSrc')
    if (!isestr(fdTaskCpActualSrc)) {
        fdTaskCpActualSrc = `./_taskCpActualSrc`
    }
    if (!fsIsFolder(fdTaskCpActualSrc)) {
        fsCreateFolder(fdTaskCpActualSrc)
    }

    //fdTaskCpSrc
    let fdTaskCpSrc = get(opt, 'fdTaskCpSrc')
    if (!isestr(fdTaskCpSrc)) {
        fdTaskCpSrc = './_taskCpSrc'
    }
    if (!fsIsFolder(fdTaskCpSrc)) {
        fsCreateFolder(fdTaskCpSrc)
    }

    //srLog
    let srLog = get(opt, 'srLog', null)

    //useShowLog
    let useShowLog = get(opt, 'useShowLog')
    if (!isbol(useShowLog)) {
        useShowLog = true
    }

    //funDownloadEqs
    let funDownloadEqs = get(opt, 'funDownloadEqs')

    //funDownload
    let funDownload = get(opt, 'funDownload')

    //funGetCurrent
    let funGetCurrent = get(opt, 'funGetCurrent')

    //funAdd
    let funAdd = get(opt, 'funAdd')

    //funModify
    let funModify = get(opt, 'funModify')

    //funRemove
    let funRemove = get(opt, 'funRemove')

    //timeToleranceRemove
    let timeToleranceRemove = get(opt, 'timeToleranceRemove')
    if (!isp0int(timeToleranceRemove)) {
        timeToleranceRemove = 0
    }
    timeToleranceRemove = cdbl(timeToleranceRemove)

    //treeFilesAndGetHashs
    let treeFilesAndGetHashs = (fd) => {

        //vfps
        let vfps = fsTreeFolder(fd, { levelLimit: 1 })
        // console.log('vfps', vfps)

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

        //reverse
        eqs = reverse(eqs)

        //清空fdDwAttime
        chkFsResult(fsCleanFolder(fdDwAttime), 'failed to clean fdDwAttime')

        //複製已下載供比對hash用數據fdDwCurrent至fdDwAttime, 複製不完整時本次下載未含之舊項會被判為刪除, 故失敗即取消本輪
        chkFsResult(fsCopyFolder(fdDwCurrent, fdDwAttime), 'failed to copy fdDwCurrent to fdDwAttime')

        //ltdtHashOld, 數據來源為fdDwCurrent, 故為舊hash數據清單
        let ltdtHashOld = treeFilesAndGetHashs(fdDwAttime)

        //kpHash, 基於舊hash數據建構字典物件
        let kpHash = {}
        each(ltdtHashOld, (v) => {
            kpHash[v.id] = v
        })

        //逐筆偵測與更新
        await pmSeries(eqs, async(v) => {

            //bSave, 主鍵值不可作為數據檔名(見isItemName)之項不寫任何檔, 仍列入清單(雜湊改由字串計算), 由逐項處理函數判為失敗, 不中止本輪
            let bSave = isItemName(fdDwStorage, v.id) && isItemName(fdDwAttime, v.id)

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
        else {
            //沒有任何項目視為已刪除; 檔案、符號連結、目錄連結(含目標已不存在者)判為失敗, 不刪除亦不跟隨連結(判別同funAdd、funModify: 僅fsIsFolder成立者視為結果資料夾)
            chkFsResult(getNoEntryResult(fd), 'failed to delete result folder')
        }

    }
    if (!isfun(funRemove)) {
        funRemove = funRemoveDef
    }

    //saveResultItem, 預設funAdd與funModify之寫入: 結果資料夾fd不存在時建立, 先將fdDwStorage之<id>.json寫入成功(暫存檔加rename), 之後才刪除資料夾內其他項目; 寫入失敗時舊結果不變
    let saveResultItem = (fd, id) => {

        if (!fsIsFolder(fd)) {
            chkFsResult(fsCreateFolder(fd), 'failed to create result folder')
        }

        //寫入新結果
        let fn = `${id}.json`
        chkFsResult(replaceFile(`${fdDwStorage}/${fn}`, `${fd}/${fn}`), 'failed to copy result file')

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
