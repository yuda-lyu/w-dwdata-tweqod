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
import isFileName from 'wsemi/src/isFileName.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import WDwdataBuilder from 'w-dwdata-builder/src/WDwdataBuilder.mjs'
import downloadEqs from './downloadEqs.mjs'


//getEntryResult, 以lstat(不跟隨連結)確認路徑上有無項目, 回傳形式同wsemi之檔案函數而交由chkFsResult檢查: 有項目回傳{ found: true }, 沒有項目(lstat回報ENOENT、ENOTDIR)回傳{ found: false }, 無法判定(lstat之其他錯誤)回傳{ error }
//不以wsemi之fsIsFolder、fsExists代替: fsIsFolder於lstat遭拒時回傳false; fsExists(fsDeleteFolder與fsCreateFolder之前置檢查)於lstat與stat皆遭拒時回傳false(fsDeleteFolder回成功), 皆分不出「沒有項目」與「無法判定」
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


//getListResult, fsTreeFolder之清單vfps為空時確認資料夾fd確實沒有項目: fsTreeFolder列舉前複核fd之狀態不成立(如lstat遭拒)時回傳空陣列而不拋錯, 據空清單比對會把舊項判為刪除; 回傳形式同getEntryResult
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


//removeOthers, 刪除資料夾fd內名稱nameKeep以外之項目(實體資料夾遞迴刪除, 檔案與連結只移除本身而不跟隨); 列舉結果未見nameKeep時不刪任何項目而回傳error; 回傳形式同replaceFile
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
 * 預設處理函數要求主鍵值id字串化後為單一名稱(非空、非`.`與`..`、不含`/`、反斜線與NUL；Windows另不得含冒號、`<`、`>`、`"`、`|`、`?`、`*`與控制字元)：預設funDownload對不符之項不寫任何檔而仍列入清單(雜湊由數據字串計算)；預設funRemove、funAdd、funModify對不符之項列為失敗(訊息`invalid id for result folder`)且不動任何檔案，本輪不取消、其他項照常處理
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
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾，該路徑沒有任何項目時視為已刪除，有項目但不是實體資料夾(檔案、符號連結、目錄連結，含Windows之掛載點型目錄連結)時不刪除且判為失敗，預設null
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

        //該路徑沒有任何項目才算刪除完成(原本即沒有項目者同); 檔案、符號連結、目錄連結(含目標已不存在者)判為失敗, 不刪除亦不跟隨連結(判別同funAdd、funModify: 僅fsIsFolder成立者視為結果資料夾); 無法判定者判為失敗, 含fsDeleteFolder因讀不到而回報成功之情形
        chkFsResult(getNoEntryResult(fd), 'failed to delete result folder')

    }
    if (!isfun(funRemove)) {
        funRemove = funRemoveDef
    }

    //saveResultItem, 預設funAdd與funModify之寫入: 結果資料夾fd不存在時建立, 先將fdDwStorage之<id>.json寫入成功(暫存檔加rename), 之後才刪除資料夾內其他項目; 寫入失敗時舊結果不變
    let saveResultItem = (fd, id) => {

        if (!fsIsFolder(fd)) {
            //無法判定該路徑有無項目者不建立亦不寫入: 該路徑可能是指向他處之連結, 寫入與其後之清除會作用於指向處
            chkFsResult(getEntryResult(fd), 'failed to create result folder')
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
