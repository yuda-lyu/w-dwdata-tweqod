//netGuard, 測試一律不連外: 匯入本模組即改寫全域fetch, 只放行本機夾具伺服器, 其餘拒絕
//why: 套件之缺陷或變異使opt之funDownloadEqs未被採用時, 會退回預設下載而連到氣象署; 各測試檔須匯入本模組
let fetchOri = globalThis.fetch
globalThis.fetch = (url, init) => {
    if (String(url).startsWith('http://127.0.0.1:')) {
        return fetchOri(url, init)
    }
    return Promise.reject(new Error('network blocked by test'))
}
