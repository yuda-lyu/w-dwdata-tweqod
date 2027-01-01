import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import isarr from 'wsemi/src/isarr.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import istime from 'wsemi/src/istime.mjs'
import cstr from 'wsemi/src/cstr.mjs'
import genErr from 'wsemi/src/genErr.mjs'
import strdelleft from 'wsemi/src/strdelleft.mjs'
import getDiagBriefErr from 'wsemi/src/getDiagBriefErr.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'


//getJson, 使用nodejs內建fetch取得json數據; 失敗一律reject固定訊息之錯誤並設代碼code, 有HTTP回應而未讀得JSON者(含本文讀到一半斷線或逾時)另設狀態碼httpStatus; 網址(內有授權碼)、原錯誤與其訊息皆不帶出
let getJson = async(url) => {

    //toErrNet, 連線與回應本文讀取之失敗: 逾時為E_TIMEOUT, 其餘取原錯誤或其cause之系統錯誤碼(如ENOTFOUND、ECONNREFUSED), 沒有者為E_NETWORK; extra為另附於錯誤之欄位
    let toErrNet = (err, extra = {}) => {
        if (get(err, 'name') === 'TimeoutError') {
            return genErr('E_TIMEOUT', 'failed to download data: timeout', extra)
        }
        let code = getDiagBriefErr(err, { nested: ['cause'] }).errCode
        return genErr(isestr(code) ? code : 'E_NETWORK', 'failed to download data: connection failed', extra)
    }

    //fetch, 逾時60秒(涵蓋回應本文之讀取)即拋錯, 避免對端不回應使該輪永不結束
    let res
    try {
        res = await fetch(url, { signal: AbortSignal.timeout(60000) })
    }
    catch (err) {
        throw toErrNet(err)
    }

    //check, fetch於非2xx時不拋錯, 須自行偵測; 不讀取之本文須取消, 否則連線停在未讀完之狀態至回收為止; 不等待取消完成, 取消失敗不影響錯誤之回報
    if (!res.ok) {
        pm2resolve(() => res.body?.cancel())()
        throw genErr('E_HTTP', 'failed to download data: unexpected http status', { httpStatus: res.status })
    }

    //json, 內容不是JSON者為SyntaxError, 其餘為讀取回應本文之失敗
    try {
        return await res.json()
    }
    catch (err) {
        if (get(err, 'name') === 'SyntaxError') {
            throw genErr('E_RESPONSE', 'failed to download data: response is not valid json', { httpStatus: res.status })
        }
        throw toErrNet(err, { httpStatus: res.status })
    }
}


//downloadEqs, 下載氣象署顯著有感地震報告並轉為地震數據陣列; 下載失敗, 或回應內容不合(不是JSON、沒有地震清單、紀錄缺必要欄位、時間不可解讀; code皆為E_RESPONSE)時reject固定訊息之錯誤; 本函數不輸出至console
let downloadEqs = async(token, opt = {}) => {

    // 氣象開放資料平台(使用氣象署帳密)
    // https://opendata.cwa.gov.tw/index

    // 中央氣象署開放資料平臺之資料擷取API
    // https://opendata.cwa.gov.tw/dist/opendata-swagger.html#/%E5%9C%B0%E9%9C%87%E6%B5%B7%E5%98%AF/get_v1_rest_pga_datastore_E_A0015_001

    // 顯著有感地震報告資料-顯著有感地震報告API(GET):
    // https://opendata.cwa.gov.tw/api/v1/rest/datastore/E-A0015-001?Authorization={token}

    // 小區域有感地震報告資料-小區域有感地震報告API(GET):
    // https://opendata.cwa.gov.tw/api/v1/rest/datastore/E-A0016-001?Authorization={token}

    //keepAllData
    let keepAllData = get(opt, 'keepAllData')
    if (!isbol(keepAllData)) {
        keepAllData = true
    }

    //query, 授權碼去除前後空白與檔首標記(trim含U+FEFF)後編碼, 只由英數與'-'組成者不變; 不用encodeURIComponent: 遇不成對之代理字元會拋出原生錯誤
    let query = new URLSearchParams({ Authorization: token.trim() })

    //get, 顯著有感地震
    let rEqs = await getJson(`https://opendata.cwa.gov.tw/api/v1/rest/datastore/E-A0015-001?${query}`)

    //ds, 氣象署自2023-01-03起之格式, 不是陣列或為空陣列者拋錯; 不用isearr: 只有一筆{}或null時亦回傳false, 該情形為紀錄缺必要欄位
    let ds = get(rEqs, 'records.Earthquake')
    if (!isarr(ds) || ds.length === 0) {
        throw genErr('E_RESPONSE', '無法取得顯著有感地震之earthquake數據')
    }

    //getOpt, 取選填欄位, 未給與null皆為空字串(lodash get之預設值只用於undefined)
    let getOpt = (v, key) => {
        return get(v, key) ?? ''
    }

    let eqs = []
    each(ds, (v) => {

        //originTime, '2025-06-15 05:07:13'
        let originTime = get(v, 'EarthquakeInfo.OriginTime')
        if (!isestr(originTime)) {
            throw genErr('E_RESPONSE', '無法取得originTime')
        }

        //magnitudeType
        let magnitudeType = get(v, 'EarthquakeInfo.EarthquakeMagnitude.MagnitudeType')
        if (!isestr(magnitudeType)) {
            throw genErr('E_RESPONSE', '無法取得magnitudeType')
        }

        //magnitudeValue, 須為有限之十進位數字(字串亦可): 0為有效值; 未給、null、空字串, 與Infinity、'0x10'之類不能作規模者視為缺漏
        let magnitudeValue = get(v, 'EarthquakeInfo.EarthquakeMagnitude.MagnitudeValue')
        if (!isenum(magnitudeValue)) {
            throw genErr('E_RESPONSE', '無法取得magnitudeValue')
        }

        //wall, originTime為臺灣時間(UTC+8)之牆鐘時刻'YYYY-MM-DD HH:mm:ss', 改寫為'YYYY-MM-DDTHH:mm:ss'後逐欄檢驗, 全程不經主機時區解析
        let wall = originTime.replace(' ', 'T')
        if (!istime(wall)) {
            throw genErr('E_RESPONSE', `無法解析originTime, 須為臺灣時間'YYYY-MM-DD HH:mm:ss'`)
        }

        //description
        let description = getOpt(v, 'ReportContent')

        //ml
        let ml = magnitudeValue
        ml = cstr(ml)

        //地震id
        let id = cstr(getOpt(v, 'EarthquakeNo'))

        let number = strdelleft(id, 3) //剔除左側3位民國年

        let timeRec = originTime

        let time = `${wall}+08:00` //臺灣時間之ISO 8601寫法, 時區固定為+08:00(臺灣自1980年起無夏令時間)

        let timeTag = wall.replace(/\D/g, '') //'YYYYMMDDHHmmss'

        let depth = cstr(getOpt(v, 'EarthquakeInfo.FocalDepth'))

        let location = getOpt(v, 'EarthquakeInfo.Epicenter.Location')

        let longitude = cstr(getOpt(v, 'EarthquakeInfo.Epicenter.EpicenterLongitude'))

        let latitude = cstr(getOpt(v, 'EarthquakeInfo.Epicenter.EpicenterLatitude'))

        //eq
        let eq = {
            id, //地震id
            tag: '', //地震戳記
            number, //當年地震編號
            time, //地震時間(臺灣時間, 含時區+08:00)
            timeRec, //地震顯示時間
            timeTag, //地震戳記時間
            ml, //芮式規模
            depth, //深度(km)
            description, //地震描述
            location, //地震位置
            intensity: '', //最大震度
            longitude, //經度WGS84
            latitude, //緯度WGS84
        }
        if (keepAllData) {
            eq.data = v
        }

        //push
        eqs.push(eq)

    })
    // console.log('eqs', eqs)

    return eqs
}


export default downloadEqs
