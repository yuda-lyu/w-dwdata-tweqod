# w-dwdata-tweqod 狀態(現況)

> 只記現況,不寫過程(過程見 `sgud/exp/experience.md`)。規則見 `sgud/rule/rulebook.md`。

## 1. wsemi 列舉函數之第 2 參數遷移(R-WS-01、R-WS-02)

- R-WS-01、R-WS-02 已做(依賴版本見第 3 節)。
- 站點全集(`src` 共 2 處,README 與根目錄範例無列舉呼叫),皆為 `fsTreeFolder(…, { levelLimit: 1 })`,語意為只列第 1 層,與舊寫法(第 2 參數為數字 1)一致:
  - `src/WDwdataTweqod.mjs:367` `treeFilesAndGetHashs`(預設 `funDownload` 內列舉 `fdDwAttime`,其為 `fdDwCurrent` 之複本)
  - `src/WDwdataTweqod.mjs:505` 預設 `funGetCurrent`(列舉 `fdDwCurrent`)
- 層數語意案為 `test/unit-levelLimit.test.mjs`;2 處各改為省略第 2 參數或 `{ levelLimit: 2 }` 之 4 項變異皆使該案轉紅(`treeFilesAndGetHashs` 處之變異只使 `fdDwAttime` 之觀察值不符,`funGetCurrent` 處之變異只使 `fdDwCurrent` 與 `num` 不符);修前版(舊寫法)對 wsemi 1.9.80 之既有測試為 2 綠、8 紅(`invalid opt: must be an object`)。
- 已知缺口:2 處之消費端逐項讀取並 `JSON.parse`,未濾除資料夾項目,第 1 層含子資料夾時會因讀取資料夾(EISDIR)而失敗(與列舉層數無關,舊寫法亦然);正常流程下 `fdDwCurrent` 只含檔案。屬範圍外,未修。

## 2. 逐項處理失敗與下輪重試(R-ERR-01～03)

- R-ERR-01～03 已做;行為由依賴提供,`src` 未另改。
- 自訂 `funDownload` 而未逐項以 `<id>.json` 存放於 `fdDwAttime` 者:有失敗項之輪,成功項亦不搬入 `fdDwCurrent`(builder 發 `warn` 事件 `move-data-to-current`),下輪重新處理(依 builder 原始碼,本庫未另測)。

## 3. 預設處理函數之檔案錯誤與結果路徑(R-FSE-01～06)

- R-FSE-01～06 已做;對外行為改變見 README〈Breaking changes〉。
- 建構期 `fsCreateFolder` 6 處(`fdDwStorage`、`fdDwAttime`、`fdDwCurrent`、`fdResult`、`fdTaskCpActualSrc`、`fdTaskCpSrc`)不檢查回傳(不在 R-FSE-01 範圍)。實測各路徑被檔案占用時:前 4 者於下載或逐項處理階段以錯誤或取消呈現;**任務狀態 2 夾(`fdTaskCp*`)無任何錯誤,各項照列成功而任務狀態未寫出**(依賴之任務狀態寫入亦不回報失敗),待裁示。
- 預設 `funAdd`、`funModify` 寫入新結果失敗時舊結果保留;刪除舊檔失敗時新結果已寫入、部分舊檔可能殘留,下輪重試。`fdResult/<id>/<id>.json` 若為資料夾(本庫不會產生),寫入失敗、該項每輪失敗直到移除。
- 選項 `fdResultTemp` 已移除,傳入即忽略(R-FSE-06)。

## 4. 依賴與測試

- 依賴:`w-dwdata-builder` ^1.1.47、`wsemi` ^1.9.84;`w-package-tools` ^1.1.32(devDependencies)。
- 測試:`npm test`(6 檔 114 案,其中符號連結 3 案於無建立權限之 Windows 略過;冒號 25 案僅於 Windows 執行);`src/WDwdataTweqod.mjs` 之預設處理函數改動,跑 `unit-fsError`、`unit-retry`、`unit-levelLimit`、`unit-srLog`、`unit-once`、`unit-multi`(皆非瀏覽器,全跑)。最近一次驗證 2026-11-29(版本 1.0.95,未發布本輪改動)。
- 回饋與提案見 `sgud/feedback/feedback.md`。
