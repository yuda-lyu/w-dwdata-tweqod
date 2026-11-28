# w-dwdata-tweqod 經驗

## 1. wsemi 列舉函數第 2 參數改為 opt(2026-11-26,Gitea #220)

- 舊寫法(第 2 參數為數字層數)於新版拋 `invalid opt: must be an object`;省略第 2 參數(舊預設 1 層)則靜默變窮舉。本庫 2 處站點(`treeFilesAndGetHashs` 列舉 `fdDwAttime`、預設 `funGetCurrent` 列舉 `fdDwCurrent`)皆改為 `{ levelLimit: 1 }`,語意不變(只列第 1 層)。
- **層數之觀察須用 `fs.readFileSync` 替身**:2 處之消費端皆逐項 `JSON.parse(fs.readFileSync(path))` 而不濾除資料夾項目,第 1 層有子資料夾時,第 1 層列舉與窮舉列舉都於讀取該資料夾項目時失敗(EISDIR),只看結果分不出層數;替身只攔截 `fdDwCurrent` 與 `fdDwAttime` 之下之路徑、對資料夾回傳固定 JSON 使讀取不中斷,其餘委託原函數,測試後以 `mock.restore()` 還原。`src` 以 `fs.readFileSync(...)` 呼叫(非具名匯入),替身才攔得到。
- 修前版對 wsemi 1.9.80 之測試為紅(`invalid opt: must be an object`);取法:`git show HEAD:<檔>` 寫入 `./tmp/` 之鏡像根,以鏡像根為工作目錄跑 mocha。變異/修前鏡像根跑 mocha 建議加 `--exit`(失敗案可能使假伺服器未關而不退出)。

## 2. 依賴改為單項失敗不中止本輪後之測試(2026-11-28,Gitea #216)

- 單項 `funAdd` 拋錯之事件序列:`error` 之後多 1 筆 `warn` `fail-items-stage-main`,不再有 `cancel-stage-main`、`cancel-stage-beforeEnd`,console 只剩該項之錯誤。取消事件與取消訊息只在階段層級錯誤出現,以 `funDownloadEqs` 拋錯可重現;改寫斷言時另留一組階段層級錯誤之案,取消路徑才仍有測試。
- 重試行為以下列觀察:預設 `funDownload`／`funGetCurrent` 下讀 `fdDwCurrent` 內各 `<id>.json`,預期 hash 為完整數據 JSON 之 md5。預設 `funDownload` 以 lodash `reverse` **就地反轉** `funDownloadEqs` 回傳之陣列,跨輪重用同一陣列之測試須回傳複本。
- 只改依賴版本時之「舊行為紅」:`npm pack <套件>@<舊版>` 解到 `./tmp/` 鏡像根之 `node_modules/<套件>/`(只放要換回之套件,其餘相依向上解析至本庫),以鏡像根為工作目錄跑 mocha。

## 3. wsemi 檔案函數回傳 `{ error }`,預設處理函數須檢查(2026-11-29,Gitea #216 下游配合)

- `fsCopyFile`、`fsCopyFolder`、`fsCleanFolder`、`fsCreateFolder`、`fsDeleteFolder` 失敗時回 `{ error }` 不拋錯;`fsTreeFolder` 拋錯、`fsGetFileBasicHash` reject。排程器只把拋錯或 reject 之項列為失敗,不檢查回傳即「靜默成功」,重試機制無效。
- 後果最重者在階段函數:複製 `fdDwCurrent` 至 `fdDwAttime` 失敗時,本次下載未含之舊項會被比對判為「刪除」,預設 `funRemove` 刪掉其結果(修前測試實測);清空 `fdDwAttime` 失敗時殘留之舊 hash 檔被當成新增項。故階段函數失敗須拋錯取消本輪。
- `funModify` 之備份須先判斷舊結果資料夾存在:不存在時 `fsCopyFolder` 回 `{ error }`,照檢查即該項每輪失敗而永遠無法更新。
- **互為備援之檢查要各有只有它抓得到之案**:建立資料夾失敗時,其後之清空與複製多半也失敗,單拿掉建立檢查測不出;以替身讓 `mkdirSync` 對該路徑只拋一次(其後清空會自行補建而成功)即可分辨。
- **製造檔案失敗之法**:真實檔案系統可用「以檔案占住資料夾位置」「不寫來源檔」;「刪除或寫入被拒」在 Windows 難以決定性製造(Node 開啟中之檔仍可刪、唯讀檔亦可刪),改以 `mock.method(fs, …)` 對指定路徑拋錯(wsemi 注入 Node 之 `fs` 物件,替身攔得到)。備份目的位置須在 `funAfterStart` 清空 `fdResultTemp` **之後**才占住,可寫在 `funDownloadEqs` 內。
- 目錄連結:wsemi 之 `fsIsFolder` 對 junction 回 `false`,`fsCleanFolder`／`fsCreateFolder` 對 junction 回 `{ error }`;改為檢查後,`fdResultTemp` 或 `fdResult/<id>` 為連結之使用方式由「看似成功」變為失敗(已寫入 README)。
