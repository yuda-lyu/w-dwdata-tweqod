import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import isbol from 'wsemi/src/isbol.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import istime from 'wsemi/src/istime.mjs'
import cstr from 'wsemi/src/cstr.mjs'
import strdelleft from 'wsemi/src/strdelleft.mjs'


let downloadEqs = async(token, opt = {}) => {
    let errTemp = null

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

    //getJson, 使用nodejs內建fetch取得json數據
    let getJson = async(url) => {

        //fetch, 逾時60秒(涵蓋回應本文之讀取)即拋錯, 避免對端不回應使該輪永不結束
        let res = await fetch(url, { signal: AbortSignal.timeout(60000) })

        //check, fetch於非2xx時不拋錯, 須自行偵測
        if (!res.ok) {
            throw new Error(`fetch error, status[${res.status}]`)
        }

        return await res.json()
    }

    //get, 顯著有感地震
    let rEqsL = await getJson(`https://opendata.cwa.gov.tw/api/v1/rest/datastore/E-A0015-001?Authorization=${token}`)
        .catch((err) => {
            errTemp = err
        })
    // console.log('rEqsL', rEqsL)

    //check
    if (errTemp !== null) {
        return //若連線取得資料有錯則直接跳出, 不報錯
    }

    // //get, 小區域有感地震
    // let rEqsS = await getJson(`https://opendata.cwa.gov.tw/api/v1/rest/datastore/E-A0016-001?Authorization=${token}`)
    //     .catch((err) => {
    //         errTemp = err
    //     })
    // // console.log('rEqsS', rEqsS)

    // //check
    // if (errTemp !== null) {
    //     return //若連線取得資料有錯則直接跳出, 不報錯
    // }

    //eqsL
    let eqsL1 = get(rEqsL, 'records.earthquake', [])
    let eqsL2 = get(rEqsL, 'records.Earthquake', [])
    let eqsL = [...eqsL1, ...eqsL2]
    if (!isearr(eqsL)) {
        console.log('rEqsL', rEqsL)
        throw new Error(`無法取得顯著有感地震之earthquake數據`)
    }
    // console.log('eqsL', eqsL)

    // //eqsS
    // let eqsS1 = get(rEqsS, 'records.earthquake', [])
    // let eqsS2 = get(rEqsS, 'records.Earthquake', [])
    // let eqsS = [...eqsS1, ...eqsS2]
    // if (!isearr(eqsS)) {
    //     console.log('rEqsS', rEqsS)
    //     throw new Error(`無法取得小區域有感地震之earthquake數據`)
    // }
    // // console.log('eqsS', eqsS)

    //ds
    // let ds = [...eqsL, ...eqsS]
    let ds = eqsL
    // console.log(ds)

    let eqs = []
    each(ds, (v) => {

        //originTime, '2025-06-15 05:07:13'
        let originTime1 = get(v, 'earthquakeInfo.originTime', '')
        let originTime2 = get(v, 'EarthquakeInfo.OriginTime', '') //氣象署2023-01-03新格式
        let originTime = originTime1 || originTime2
        if (!isestr(originTime)) {
            console.log('v', v)
            throw new Error(`無法取得originTime[${originTime}]`)
        }

        //magnitudeType
        let magnitudeType1 = get(v, 'earthquakeInfo.magnitude.magnitudeType', '')
        let magnitudeType2 = get(v, 'EarthquakeInfo.EarthquakeMagnitude.MagnitudeType', '') //氣象署2023-01-03新格式
        let magnitudeType = magnitudeType1 || magnitudeType2
        if (!isestr(magnitudeType)) {
            console.log('v', v)
            throw new Error(`無法取得magnitudeType[${magnitudeType}]`)
        }

        //magnitudeValue
        let magnitudeValue1 = get(v, 'earthquakeInfo.magnitude.magnitudeValue', '')
        let magnitudeValue2 = get(v, 'EarthquakeInfo.EarthquakeMagnitude.MagnitudeValue', '') //氣象署2023-01-03新格式
        let magnitudeValue = magnitudeValue1 || magnitudeValue2
        if (!isnum(magnitudeValue)) { //數據為值須用isnum偵測
            console.log('v', v)
            throw new Error(`無法取得magnitudeValue[${magnitudeValue}]`)
        }
        // console.log(originTime, magnitudeType, magnitudeValue)

        //wall, originTime為臺灣時間(UTC+8)之牆鐘時刻'YYYY-MM-DD HH:mm:ss', 改寫為'YYYY-MM-DDTHH:mm:ss'後逐欄檢驗, 全程不經主機時區解析
        let wall = originTime.replace(' ', 'T')
        if (!istime(wall)) {
            throw new Error(`無法解析originTime, 須為臺灣時間'YYYY-MM-DD HH:mm:ss'`)
        }

        //description
        let description = get(v, 'ReportContent', '')

        //ml
        let ml = magnitudeValue
        ml = cstr(ml)

        //地震id
        let id = get(v, 'EarthquakeNo', '')
        id = cstr(id)

        let number = strdelleft(id, 3) //剔除左側3位民國年

        let timeRec = originTime

        let time = `${wall}+08:00` //臺灣時間之ISO 8601寫法, 時區固定為+08:00(臺灣自1980年起無夏令時間)

        let timeTag = wall.replace(/\D/g, '') //'YYYYMMDDHHmmss'

        let depth = get(v, 'EarthquakeInfo.FocalDepth', '')
        depth = cstr(depth)

        let location = get(v, 'EarthquakeInfo.Epicenter.Location', '')

        let longitude = get(v, 'EarthquakeInfo.Epicenter.EpicenterLongitude', '')
        longitude = cstr(longitude)

        let latitude = get(v, 'EarthquakeInfo.Epicenter.EpicenterLatitude', '')
        latitude = cstr(latitude)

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
