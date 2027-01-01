import fs from 'fs'
import path from 'path'
import each from 'lodash-es/each.js'
import get from 'lodash-es/get.js'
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
import getOptReader from 'wsemi/src/getOptReader.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCopyFileSafe from 'wsemi/src/fsCopyFileSafe.mjs'
import fsCleanFolder from 'wsemi/src/fsCleanFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsCopyFolder from 'wsemi/src/fsCopyFolder.mjs'
import fsIsPathOverlap from 'wsemi/src/fsIsPathOverlap.mjs'
import fsDeleteFile from 'wsemi/src/fsDeleteFile.mjs'
import fsDeleteFolder from 'wsemi/src/fsDeleteFolder.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import WDwdataBuilder from 'w-dwdata-builder/src/WDwdataBuilder.mjs'
import readDataItems from 'w-dwdata-builder/src/readDataItems.mjs'
import isIdName from 'w-dwdata-builder/src/isIdName.mjs'
import genIsCaseDup from 'w-dwdata-builder/src/genIsCaseDup.mjs'
import downloadEqs from './downloadEqs.mjs'
import toAbsPath from './toAbsPath.mjs'
import chkFolderLink from './chkFolderLink.mjs'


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


//strIds, 清單各項之主鍵值為有限數字者轉為字串(複製該項, 不改動傳入之項), 使比對不因數字與字串之別而拋錯或判為不同項; 其餘主鍵值與不是陣列之清單原樣回傳, 由排程器判錯
let strIds = (items) => {
    if (!isarr(items)) {
        return items
    }
    return items.map((v) => {
        return Number.isFinite(get(v, 'id')) ? { ...v, id: `${v.id}` } : v
    })
}


//getFdResultItem, 取得主鍵值id之結果資料夾路徑<fdResult>/<id>, 預設funRemove、funAdd、funModify須於任何檔案操作前呼叫(新增與變更項之主鍵值已由w-dwdata-builder先判定, 此處另核對組出之位置)
//id字串化後不能作檔名(w-dwdata-builder之isIdName)或<fdResult>/<id>不嚴格位於fdResult內(wsemi之isPathInside)者, 拋出固定訊息之錯誤(不帶主鍵值)
let getFdResultItem = (fdResult, id) => {

    //name
    let name = `${id}`

    //fd
    let fd = `${fdResult}/${name}`

    //check
    if (!isIdName(name) || !isPathInside(fdResult, fd)) {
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
 * 執行階段最新hash數據放置於fdDwAttime，結束前只把本輪處理成功之項更新至fdDwCurrent(全部成功時為完全同步；處理失敗或未處理之項維持前次內容、下輪重試；沒有差異或本輪取消時不更新)，見w-dwdata-builder
 *
 * 預設之funGetCurrent與funDownload只取fdDwCurrent第1層之`<id>.json`檔案，其他檔案與子資料夾略過；內容不是JSON、不是一般物件或主鍵值與檔名不符者視為沒有該項(本輪下載有該項時以新增重新處理)，以srLog.warn記一筆；兩者皆於完全同步時自fdDwCurrent清除(本次清單內有不能作檔名之主鍵值之輪不完全同步)。讀取本身失敗(檔案被占用、沒有權限)或fdDwCurrent內有連結者(自訂funDownload時只看第1層)，取消本輪
 *
 * 執行階段最新數據放置於fdResult。舊版之選項fdResultTemp(暫存資料夾)已移除，傳入即忽略：不建立、不清空，所指之檔案或連結不影響執行
 *
 * 預設之funDownload、funGetCurrent、funRemove、funAdd、funModify，其下載與檔案操作失敗時拋出固定訊息之錯誤(不帶網址、路徑與原錯誤訊息，有代碼者另設於code，取得HTTP狀態碼者另設於httpStatus)：funRemove、funAdd、funModify失敗者該項列為失敗、下輪重試；funDownload、funGetCurrent失敗者取消本輪
 *
 * 預設funDownload先下載成功才清空fdDwAttime，下載失敗時各資料夾不變；寫入fdDwStorage與fdDwAttime皆以暫存檔加rename，寫到一半失敗時既有之檔不變(檔案被其他程式占用時重試至多3次)。rename係以新檔取代既有之檔，不保留既有檔之權限、擁有者與建立時間；rename失敗而暫存檔亦無法刪除者，留下名稱以.tmp結尾之暫存檔，不影響結果(只讀取`<id>.json`)
 *
 * 主鍵值id為有限數字者一律轉為字串後才比對與交給各處理函數，事件與結果之id亦為字串，fdDwStorage與fdResult內之數據維持原值；預設funDownload遇同一輪下載之主鍵值字串化後相同者，以清單中較前者(較新)為準，並以srLog.warn記一筆；自給funDownload者不合併，其清單之主鍵值字串化後不得重複，重複者取消本輪(`error at proc-compare`)
 *
 * 新增項與變更項之`<id>`與`<id>.json`皆須能作為Windows之檔名，各作業系統一致：非空、非`.`與`..`、不含`/`、反斜線、冒號、`<`、`>`、`"`、`|`、`?`、`*`與控制字元，不為保留裝置名(如`CON`、`NUL`，含`CON.1`之類帶副檔名者)，不以點或空白結尾，且`<id>.json`至多255個字元；同一輪下載清單內與另一較先處理之項僅大小寫不同者(逐字元轉小寫後相同)亦視為不符，較先者照常。預設funDownload對不符之項不寫任何檔而仍列入清單(雜湊由數據字串計算)，由w-dwdata-builder列為失敗(訊息`invalid primary key value: must be a single file or folder name`)而不呼叫funAdd、funModify(預設與自訂皆然)，本輪不取消、其他項照常處理。刪除項不作此判定：自訂之funRemove仍會收到，預設funRemove對不能作檔名者列為失敗(訊息`invalid id for result folder`)且不動任何檔案。例外：主鍵值不是非空字串或有限數字(如`''`、`null`、`undefined`、`NaN`)者，於比對階段取消該輪(w-data-scheduler之行為)，不列入failed，各項皆不處理且不更新fdDwCurrent
 *
 * 預設funAdd與funModify先將新結果寫入成功(暫存檔加rename，同上；檔案被其他程式占用時重試至多3次，同步等待合計約0.3秒)，之後才刪除`fdResult/<id>`內其他項目；寫入失敗時舊結果不變。`fdResult/<id>/<id>.json`已是資料夾或連結者不寫入，該項列為失敗
 *
 * 選項只讀opt之自有屬性(每鍵讀一次)；opt未給或為null視為全部未給，給了而非一般物件(陣列、函數、類別實例等)即reject(訊息`invalid opt: must be a readable object`)。fdTagRemove等七個資料夾、六個funXxx函數與timeToleranceRemove給了而無效即reject(訊息`invalid opt.<鍵名>: must be <種類描述>`；資料夾路徑含NUL或含純空白之一段者，與於Windows有一段不能建立者〔含`<`、`>`、`:`、`"`、`|`、`?`、`*`或控制字元、以點或空白結尾、為保留裝置名如`con`〕，為`invalid opt.<鍵名>: must not contain …`)，未給(undefined與null)取預設；keepAllData與useShowLog無效時取預設
 *
 * 七個資料夾之相對路徑(含預設值)於呼叫當下依工作目錄定案為絕對路徑，其後改變工作目錄不影響各階段
 *
 * 七個資料夾(fdTagRemove、fdDwStorage、fdDwAttime、fdDwCurrent、fdResult、fdTaskCpActualSrc、fdTaskCpSrc)任兩個不得相同或互相包含(依實際位置判定，跟進符號連結與junction，尚不存在者依最長之既存上層推算)，否則reject(訊息`invalid working folders: they must not be the same or contain one another`)；任一路徑之實際位置無從判定(如權限不足、懸空連結、指向檔案之junction)亦reject(訊息`invalid working folders: they must be paths whose real location can be read`)
 *
 * fdDwAttime與fdDwCurrent本身不得為符號連結或junction，否則reject(訊息`invalid <鍵名>: must not be a symbolic link or junction`)；判定對象為作業系統依該路徑實際到達之項目，路徑以分隔字元結尾者亦同；其他五個資料夾與各資料夾之上層可為連結
 *
 * 上述檢測全部通過後才建立資料夾(fdTagRemove僅timeToleranceRemove大於0時建立)，故檢測不過時不會留下任何新建之資料夾；資料夾建不起來或路徑不是資料夾(指向資料夾之連結視為資料夾)即reject(訊息`invalid <鍵名>: can not be created or used as a folder`，系統錯誤碼設於code，不帶路徑)，此時已建立之前面各資料夾仍保留
 *
 * @param {String} token 輸入氣象署OpenData之API用token字串，funDownload與funDownloadEqs皆未給時用於連線下載，須為非空白字串，否則reject；有給任一者不使用亦不檢核；前後空白與檔首標記會去除，並經編碼後放入網址；下載失敗(逾時60秒〔含回應本文之讀取〕、連線失敗、HTTP狀態碼非2xx、回應不是JSON、沒有地震清單或紀錄缺必要欄位)時取消本輪，錯誤為固定訊息並帶code，不含token與網址
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Boolean} [opt.keepAllData=true] 輸入是否儲存全部資料，氣象署地震資料內Intensity可能常變更而觸發事件，可設定keepAllData=false只基於重要數據進行偵測。預設true
 * @param {String} [opt.fdTagRemove='./_tagRemove'] 輸入暫存標記為刪除數據資料夾字串，須為非空白字串，預設'./_tagRemove'
 * @param {String} [opt.fdDwStorage='./_dwStorage'] 輸入完整下載數據資料夾字串，須為非空白字串，預設'./_dwStorage'
 * @param {String} [opt.fdDwAttime='./_dwAttime'] 輸入當前下載供比對hash用之數據資料夾字串，須為非空白字串，預設'./_dwAttime'
 * @param {String} [opt.fdDwCurrent='./_dwCurrent'] 輸入已下載供比對hash用之數據資料夾字串，須為非空白字串，預設'./_dwCurrent'
 * @param {String} [opt.fdResult=`./_result`] 輸入已下載數據所連動生成數據資料夾字串，須為非空白字串，預設`./_result`
 * @param {String} [opt.fdTaskCpActualSrc='./_taskCpActualSrc'] 輸入任務狀態之來源端完整資料夾字串，須為非空白字串，預設'./_taskCpActualSrc'
 * @param {String} [opt.fdTaskCpSrc='./_taskCpSrc'] 輸入任務狀態之來源端資料夾字串，須為非空白字串，預設'./_taskCpSrc'
 * @param {Object} [opt.srLog=null] 輸入事件紀錄物件，需提供函數info、warn與error，各接收一紀錄物件，供偵測數據變更時紀錄各階段事件，未提供時不進行紀錄，warn用於逐項處理有失敗之彙總(fail-items-stage-main)、更新fdDwCurrent時未套用之項(move-data-to-current)、fdDwCurrent內之無效數據檔(read-data-from-current)與同一輪下載之主鍵值相同(merge-same-id)，預設null
 * @param {Boolean} [opt.useShowLog=true] 輸入是否於偵測過程將錯誤與取消訊息輸出至console布林值，false時不輸出任何內容至console，預設true
 * @param {Function} [opt.funDownloadEqs=null] 輸入自定義下載地震數據函數，回傳資料陣列(不改動該陣列)，預設null
 * @param {Function} [opt.funDownload=null] 輸入當前下載數據hash之函數，回傳資料陣列，各項須為可存成JSON之純資料物件，主鍵值字串化後不得重複(重複者取消本輪)；有限數字主鍵值會轉為字串(不改動傳入之物件)，該項交給處理函數者為其自有屬性之複本(不含原型上之方法與屬性)，預設null
 * @param {Function} [opt.funGetCurrent=null] 輸入已下載數據hash之函數，回傳資料陣列，各項之有限數字主鍵值會轉為字串(同funDownload)，預設null
 * @param {Function} [opt.funAdd=null] 輸入當有新資料時，需要連動處理之函數，須可重複執行，未給予時自fdDwStorage將`<id>.json`寫入`fdResult/<id>`(暫存檔加rename)，成功後刪除該資料夾內其他項目，預設null
 * @param {Function} [opt.funModify=null] 輸入當有資料需更新時，需要連動處理之函數，須可重複執行，未給予時同funAdd之預設處理，預設null
 * @param {Function} [opt.funRemove=null] 輸入當有資料需刪除時，需要連動處理之函數，須可重複執行，未給予時刪除`fdResult/<id>`資料夾，該路徑沒有任何項目時視為已刪除，有項目但不是實體資料夾(檔案、符號連結、目錄連結，含Windows之掛載點型目錄連結)時不刪除且判為失敗，預設null
 * @param {Number} [opt.timeToleranceRemove=0] 輸入刪除任務之防抖時長，單位ms，須為非負整數(數字字串亦可)，預設0，代表不使用。只延後移除觸發任務紀錄：偵測到缺漏之當輪仍立即呼叫funRemove(預設funRemove即刪除該項之結果資料夾)，見w-data-scheduler之README〈何時用 / 不適用〉
 * @param {Boolean} [opt.debug=false] 輸入是否於opt出現非預期輸入時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，同一鍵同一行程只警告一次，預設false
 * @param {Function} [opt.funLog=null] 輸入警告之出口函數，格式為(msg, { fn, reason, key })=>{}，其中fn為警告來源之標籤'w-dwdata-tweqod WDwdataTweqod'，僅opt.debug為true時使用，未給則以console.warn輸出，預設null
 * @returns {Object} 回傳事件物件，可呼叫函數on監聽change事件與end事件，end事件之監聽函數接收本輪結果物件{ success, failed, msgCancel, compare }：success為{ add, modify, remove }各為成功之主鍵值陣列，failed為失敗之項，msgCancel為取消原因(未取消為空字串)，compare為比對所得之筆數{ numRemove, numAdd, numModify, numSame }(未完成比對者為null)，格式見w-dwdata-builder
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

    //rdFd, 讀取工作資料夾: 名稱不能建立者(winName, 判定同wsemi之建立資料夾函數)一併拒絕; 檢測後轉為呼叫當下之絕對路徑, 其後各預設函數(由建構器於等待之後呼叫)只用該值, 不受工作目錄之改變影響
    let rdFd = (key, def) => {
        return toAbsPath(rd.strictPath(key, def, { nonBlank: true, winName: true }))
    }

    //fdTagRemove, 暫存標記為刪除數據資料夾
    let fdTagRemove = rdFd('fdTagRemove', './_tagRemove')

    //fdDwStorage
    let fdDwStorage = rdFd('fdDwStorage', './_dwStorage')

    //fdDwAttime
    let fdDwAttime = rdFd('fdDwAttime', './_dwAttime')

    //fdDwCurrent
    let fdDwCurrent = rdFd('fdDwCurrent', './_dwCurrent')

    //fdResult
    let fdResult = rdFd('fdResult', './_result')

    //fdTaskCpActualSrc, 儲存完整任務狀態資料夾
    let fdTaskCpActualSrc = rdFd('fdTaskCpActualSrc', './_taskCpActualSrc')

    //fdTaskCpSrc
    let fdTaskCpSrc = rdFd('fdTaskCpSrc', './_taskCpSrc')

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

    //check, fdDwAttime與fdDwCurrent本身為連結(符號連結、junction)者拒絕: 清空、複製與完全同步皆不跟進連結(目標為連結時不刪除多出之項), 每輪皆不能正常更新; 先於建立任何資料夾
    each({ fdDwAttime, fdDwCurrent }, (fd, name) => {
        chkFolderLink(fd, name)
    })

    //prepFolder, 建立資料夾(已為資料夾或指向資料夾之連結者不動); 建不起來或不是資料夾時拋固定訊息(不帶路徑與原錯誤訊息, 系統錯誤碼設於code), 格式同w-data-scheduler
    let prepFolder = (fd, name) => {
        try {
            chkFsResult(fsCreateFolder(fd, { followLink: true }), 'failed to create folder')
        }
        catch (err) {
            //由已轉換之錯誤再轉, 免帶出wsemi之說明字串(reason)
            chkFsResult({ error: err }, `invalid ${name}: can not be created or used as a folder`)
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

    //warnSrLogFail, 使用端紀錄函數失效時之提示, 固定訊息不帶原錯誤; console本身拋錯亦不得外拋
    let warnSrLogFail = () => {
        if (useShowLog) {
            try {
                console.log('srLog.warn failed')
            }
            catch (err) {}
        }
    }

    //callSrLogWarn, 有提供函數srLog.warn時呼叫之, 同步拋錯與回傳之Promise(含thenable)被reject皆接住, 不影響本輪亦不成為未處理之rejection; 不等待其完成(作法同w-dwdata-builder)
    let callSrLogWarn = (o) => {
        try {
            if (!isfun(get(srLog, 'warn'))) {
                return
            }
            let r = srLog.warn(o)
            pm2resolve(() => Promise.resolve(r))().then(({ state }) => { //先轉為Promise, 只有then之物件亦接得到其失敗
                if (state !== 'success') {
                    warnSrLogFail()
                }
            })
        }
        catch (err) {
            warnSrLogFail()
        }
    }

    //saveDataFile, 以暫存檔加改名寫入文字檔, 寫到一半失敗時既有之檔不變; 失敗拋固定訊息之錯誤(系統錯誤碼設於code)
    let saveDataFile = (fd, name, id, j) => {
        chkFsResult(fsWriteTextAtomic(`${fd}/${id}.json`, j, { createParent: false }), `failed to write data file to ${name}`)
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
        }

        //reverse, 先複製: lodash之reverse就地反轉, 使用端重用同一陣列時其順序會隔輪翻轉; 用slice而不用展開運算子: slice保留空位(其後逐筆處理略過空位), 展開會補成undefined而使本輪取消
        eqs = reverse(isarr(eqs) ? eqs.slice() : eqs)

        //清空fdDwAttime
        chkFsResult(fsCleanFolder(fdDwAttime), 'failed to clean fdDwAttime')

        //複製已下載供比對hash用數據fdDwCurrent至fdDwAttime, 複製不完整時本次下載未含之舊項會被判為刪除, 故失敗即取消本輪
        chkFsResult(fsCopyFolder(fdDwCurrent, fdDwAttime), 'failed to copy fdDwCurrent to fdDwAttime')

        //ltdtHashOld, 數據來源為fdDwCurrent, 故為舊hash數據清單
        let { items: ltdtHashOld, others } = readDataItems(fdDwAttime, 'fdDwAttime', 'id')

        //自fdDwAttime清除不列入清單之項目, 使本輪完全同步時fdDwCurrent內之同名項目一併清除
        each(others, (v) => {
            chkFsResult(v.isFolder ? fsDeleteFolder(v.path) : fsDeleteFile(v.path), 'failed to clean fdDwAttime')
        })

        //isCaseDup, 依序給入本輪清單各項之名稱(舊項先於本次下載之項, 同回傳清單之次序)
        let isCaseDup = genIsCaseDup()

        //kpHash, 基於舊hash數據建構字典物件; 原型為null使主鍵值'__proto__'、'constructor'等亦為一般鍵, 且鍵之次序同一般物件
        let kpHash = Object.create(null)
        each(ltdtHashOld, (v) => {
            isCaseDup(v.id)
            kpHash[v.id] = v
        })

        //names, numSame, 本次下載已處理之名稱, 與其後又出現相同名稱之筆數
        let names = new Set()
        let numSame = 0

        //逐筆偵測與更新
        await pmSeries(eqs, async(v) => {

            //name, 主鍵值字串化後之名稱
            let name = `${v.id}`

            //numSame, 主鍵值相同者以後處理者為準
            if (names.has(name)) {
                numSame++
            }
            names.add(name)

            //bSave, 名稱不能作檔名(isIdName)、不嚴格位於fdDwStorage、fdDwAttime內(isPathInside)或與較前之項僅大小寫不同之項不寫任何檔, 仍列入清單, 由w-dwdata-builder以同一判準判為失敗, 不中止本輪
            let bSave = !isCaseDup(name) && isIdName(name) && isPathInside(fdDwStorage, `${fdDwStorage}/${name}`) && isPathInside(fdDwAttime, `${fdDwAttime}/${name}`)

            //j
            let j = JSON.stringify(v)

            //hashNew, 完整數據之hash值, 為新hash, 由寫出之內容計算
            let hashNew = str2md5(j)

            //先儲存解析後數據至存放完整數據資料夾fdDwStorage
            if (bSave) {
                saveDataFile(fdDwStorage, 'fdDwStorage', v.id, j)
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
                        saveDataFile(fdDwAttime, 'fdDwAttime', v.id, JSON.stringify(kpHash[v.id]))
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
                    saveDataFile(fdDwAttime, 'fdDwAttime', v.id, JSON.stringify(kpHash[v.id]))
                }

            }

        })

        //check
        if (numSame > 0) {
            callSrLogWarn({ event: 'merge-same-id', num: numSame, msg: 'some downloaded items have the same id, only the last processed one is kept' })
        }

        //ltdtHashNew
        let ltdtHashNew = values(kpHash)

        return ltdtHashNew
    }
    if (!isfun(funDownload)) {
        funDownload = funDownloadDef
    }

    //funDownloadNec, 取得本輪下載清單(預設或自訂之funDownload), 主鍵值之數字轉為字串
    let funDownloadNec = async() => {
        return strIds(await funDownload())
    }

    //funGetCurrentDef
    let funGetCurrentDef = async() => {

        //items, numInvalid
        let { items, numInvalid } = readDataItems(fdDwCurrent, 'fdDwCurrent', 'id')

        //check
        if (numInvalid > 0) {
            callSrLogWarn({ event: 'read-data-from-current', num: numInvalid, msg: 'some data files in fdDwCurrent are not valid, their items are treated as missing' })
        }

        return items
    }
    if (!isfun(funGetCurrent)) {
        funGetCurrent = funGetCurrentDef
    }

    //funGetCurrentNec, 取得前次清單(預設或自訂之funGetCurrent), 主鍵值之數字轉為字串
    let funGetCurrentNec = async() => {
        return strIds(await funGetCurrent())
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

    //saveResultItem, 預設funAdd與funModify之寫入: 結果資料夾不存在時建立, 先將fdDwStorage之<id>.json寫入成功, 之後才刪除資料夾內其他項目; 寫入失敗時舊結果不變
    let saveResultItem = (id) => {

        //fd
        let fd = getFdResultItem(fdResult, id)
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
        saveResultItem(v.id)
    }
    if (!isfun(funAdd)) {
        funAdd = funAddDef
    }

    //funModifyDef
    let funModifyDef = async(v) => {
        saveResultItem(v.id)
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
        funDownload: funDownloadNec,
        funGetCurrent: funGetCurrentNec,
        funRemove,
        funAdd,
        funModify,
        timeToleranceRemove,
    }
    let ev = await WDwdataBuilder(optBdr)

    return ev
}


export default WDwdataTweqod
