# w-dwdata-tweqod 規則帳本(藍圖)

> 本檔為程式碼須長成什麼樣之規則,附判準與對應測試;**現況**(各條做到哪裡)見 `sgud/state/state.md`。
> 套件定位:`WDwdataTweqod`——基於檔案之下載台灣氣象署 OpenData 地震數據與任務建構器(下載、以 hash 比對、依新增/變更/刪除處理、搬移結果)。

## 1. wsemi 列舉函數之用法(`fsTreeFolder` 等)

> 需求出處:wsemi 1.9.80 起列舉函數(`fsTreeFolder`、`fsTreeFolderWithHash`、`fsGetFilesInFolder`、`fsGetFilesWithHashInFolder`、`fsGetFoldersInFolder` 及各 `*Core`)之第 2 參數由 `levelLimit`(舊預設 1 層)改為 `opt = {}`,`opt.levelLimit` 為有效正整數才限層,**未給即窮舉全部層級**;給了而非物件(含舊寫法之數字)拋 `invalid opt: must be an object`;Gitea #220。
> 盤點指令(每處須為 `{ levelLimit: n }` 或表意窮舉之省略,不得為數字):`git grep -nE "\b(fsTreeFolder|fsTreeFolderWithHash|fsGetFilesInFolder|fsGetFilesWithHashInFolder|fsGetFoldersInFolder)(Core)?\s*\(" -- . ':!dist' ':!docs'`

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-WS-01 | `src/WDwdataTweqod.mjs` 之 2 處列舉皆僅限第 1 層,寫為 `fsTreeFolder(…, { levelLimit: 1 })`,**不得省略第 2 參數**(省略即窮舉)、**不得傳數字**:`treeFilesAndGetHashs`(列舉 `fdDwAttime`,預設 `funDownload` 內取舊 hash 清單,`fdDwAttime` 為 `fdDwCurrent` 之複本)、預設 `funGetCurrent`(`funGetCurrentDef`,列舉 `fdDwCurrent`) | 盤點指令見本節表上方;`test/unit-levelLimit.test.mjs`:`fdDwCurrent` 內有第 1 層檔案與「子資料夾及其內第 2 層檔案」時,以 `fs.readFileSync` 替身(僅攔截 `fdDwCurrent` 與 `fdDwAttime` 之下之路徑)觀察 2 處列舉各自交出之項目,須各為第 1 層之 2 項,`proc-callfun-getCurrent` 之 `num` 為 2;各處改為省略或 `{ levelLimit: 2 }` 之變異皆使該案轉紅。**為何須用替身**:2 處之消費端皆逐項 `JSON.parse(fs.readFileSync(path))` 而不濾除資料夾項目,資料夾項目於真實檔案系統不可讀(EISDIR),故不論層數,第 1 層有子資料夾即失敗,黑箱無法分辨層數 | 已做 |
| R-WS-02 | 依賴 `wsemi` ≥ 1.9.80 | `package.json` 之版本範圍 | 已做 |

## 2. 逐項處理失敗與下輪重試

> 需求出處:Gitea #216。行為由依賴提供:`w-data-scheduler`(逐項處理)與 `w-dwdata-builder`(`fdDwCurrent` 之更新);本庫 `src` 不另寫。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-ERR-01 | 單項 `funAdd`／`funModify`／`funRemove` 拋錯或 reject **不中止本輪**:該項發 `error`,其餘項照常處理,逐項處理後發 1 筆 `warn` 事件 `fail-items-stage-main`(`numFail`、`items`、`msg`;`srLog.warn` 同收),不發取消事件、不輸出取消訊息。**階段層級錯誤**(如下載拋錯)仍取消本輪,發 `cancel-stage-main` 與 `cancel-stage-beforeEnd` | `test/unit-srLog.test.mjs`:單項失敗之完整事件序列、`srLog.warn`、console 輸出次數;下載階段拋錯之事件序列與 console 輸出次數(`funRemove`、`funModify` 之事件序列未另測,屬依賴之行為) | 已做 |
| R-ERR-02 | 預設 `funDownload`(`funDownloadDef`)之 hash 數據檔**逐項存為 `fdDwAttime/<id>.json`**,不得改檔名或併為單檔:有失敗項之輪,builder 僅依 `<主鍵值>.json` 把成功項搬入 `fdDwCurrent`,失敗項維持前次內容,下輪比對仍有差異而重試 | `test/unit-retry.test.mjs`(新增與變更各 1 案:成功項進 `fdDwCurrent`、失敗項不進、下輪只重試失敗項);把新增、變更、兩者之檔名改掉之變異,及預設 `funGetCurrent` 改讀 `fdDwAttime` 之變異皆使該檔轉紅 | 已做 |
| R-ERR-03 | 依賴 `w-dwdata-builder` ≥ 1.1.46(其依賴 `w-data-scheduler` ≥ 1.0.77) | `package.json` 之版本範圍;`unit-srLog` 之 4 案(`srLog.warn`、完整事件序列、console 輸出 2 案)與 `unit-retry` 2 案對 `w-dwdata-builder` 1.1.45＋`w-data-scheduler` 1.0.76 轉紅 | 已做 |

## 3. 預設處理函數之檔案錯誤

> 需求出處:Gitea #216 之逐項失敗重試須對預設處理函數有效(排程第 712 項)。`wsemi` 之檔案函數(`fsCopyFile`、`fsCopyFolder`、`fsCleanFolder`、`fsCreateFolder`、`fsDeleteFolder` 等)失敗時**回傳 `{ error }` 而不拋錯**,不檢查者失敗會被當成成功。
> 盤點指令(`src` 內此類呼叫除建構期建夾外,每處須包在 `chkFsResult(…)` 內):`git grep -nE "fs(Clean|Copy|Create|Delete|Rename|Sync|Write)[A-Za-z]*\(" -- src`

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-FSE-01 | 本庫提供給建構器之處理函數(預設 `funDownload`、`funRemove`、`funAdd`、`funModify`,與 `funAfterStart`、`funBeforeEnd`)呼叫回傳 `{ error }` 之 `wsemi` 函數時,**一律以 `chkFsResult` 檢查,有 `error` 即拋出**。新增此類呼叫亦同 | `test/unit-fsError.test.mjs`:逐項函數失敗者該項列 `failed`、不進 `fdDwCurrent`、下輪排除原因後成功;`funDownload`、開始時清空 `fdResultTemp` 失敗者取消本輪、`fdDwCurrent` 不變(複製 `fdDwCurrent` 失敗時,本次下載未含之舊項不得被判為刪除);結束時清空失敗者僅 `error` 事件、成功項照常搬入。12 個檢查點各拿掉其一皆使該檔轉紅 | 已做 |
| R-FSE-02 | `chkFsResult` 拋出之 `Error` **訊息為固定詞彙**(`failed to create result folder`、`failed to clean result folder`、`failed to copy result file`、`failed to backup result folder`、`failed to delete result folder`、`failed to clean fdDwAttime`、`failed to copy fdDwCurrent to fdDwAttime`、`failed to clean fdResultTemp`),不帶路徑、主鍵值與原錯誤訊息,不附 `cause`;原錯誤帶系統錯誤碼者以 `wsemi` `getDiagBriefErr` 取得後設於 `code`(跨套件規格〈診斷輸出與遮罩〉D1～D3) | 同檔:事件訊息逐字比對;錯誤物件之 `message`、`code`、`cause`、自有屬性名;檢視結果不含原訊息、路徑與主鍵值 | 已做 |
| R-FSE-03 | 預設 `funModify` 之備份**只於舊結果資料夾 `fdResult/<id>` 存在時**進行;不存在不視為失敗(否則該項每輪皆失敗而永遠無法更新) | 同檔「舊結果資料夾不存在時無可備份」案;改為一律備份之變異轉紅 | 已做 |
