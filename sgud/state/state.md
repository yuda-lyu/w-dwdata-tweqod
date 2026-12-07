# w-dwdata-tweqod 狀態(現況)

> 只記現況,不寫過程(過程見 `sgud/exp/experience.md`)。規則見 `sgud/rule/rulebook.md`。

## 1. wsemi 列舉函數之第 2 參數遷移(R-WS-01、R-WS-02)

- R-WS-01、R-WS-02 已做(依賴版本見第 3 節)。
- 站點全集(`src` 共 2 處,README 與根目錄範例無列舉呼叫),皆為 `fsTreeFolder(…, { levelLimit: 1 })`,語意為只列第 1 層,與舊寫法(第 2 參數為數字 1)一致:
  - `src/WDwdataTweqod.mjs:384` `treeFilesAndGetHashs`(預設 `funDownload` 內列舉 `fdDwAttime`,其為 `fdDwCurrent` 之複本)
  - `src/WDwdataTweqod.mjs:526` 預設 `funGetCurrent`(列舉 `fdDwCurrent`)
- 2 處取得空清單時另複核該夾確實沒有項目(R-FSE-09)。
- 層數語意案為 `test/unit-levelLimit.test.mjs`;2 處各改為省略第 2 參數或 `{ levelLimit: 2 }` 之 4 項變異皆使該案轉紅(`treeFilesAndGetHashs` 處之變異只使 `fdDwAttime` 之觀察值不符,`funGetCurrent` 處之變異只使 `fdDwCurrent` 與 `num` 不符);修前版(舊寫法)對 wsemi 1.9.80 之既有測試為 2 綠、8 紅(`invalid opt: must be an object`)。
- 已知缺口:2 處之消費端逐項讀取並 `JSON.parse`,未濾除資料夾項目,第 1 層含子資料夾時會因讀取資料夾(EISDIR)而失敗(與列舉層數無關,舊寫法亦然);正常流程下 `fdDwCurrent` 只含檔案。屬範圍外,未修。

## 2. 逐項處理失敗與下輪重試(R-ERR-01～03)

- R-ERR-01～03 已做;行為由依賴提供,`src` 未另改。
- 自訂 `funDownload` 而未逐項以 `<id>.json` 存放於 `fdDwAttime` 者:有失敗項之輪,成功項亦不搬入 `fdDwCurrent`(builder 發 `warn` 事件 `move-data-to-current`),下輪重新處理(依 builder 原始碼,本庫未另測)。

## 3. 預設處理函數之檔案錯誤與結果路徑(R-FSE-01～09)

- R-FSE-01～09 已做;對外行為改變見 README〈Breaking changes〉。名稱、包含關係、實體資料夾與 `{ error }` 轉拋錯之判定用 `wsemi`(本庫不另寫);本庫保留之 `getEntryResult`、`getNoEntryResult`(R-FSE-03、04)與 `getListResult`(R-FSE-09)理由見各條。R-FSE-09、R-FSE-03 之「無法判定即失敗」與 R-FSE-04 之刪後確認尚未發布。
- 建構期 `fsCreateFolder` 6 處(`fdDwStorage`、`fdDwAttime`、`fdDwCurrent`、`fdResult`、`fdTaskCpActualSrc`、`fdTaskCpSrc`)不檢查回傳(不在 R-FSE-01 範圍)。各路徑被檔案占用時:前 4 者於下載或逐項處理階段以錯誤或取消呈現;任務狀態 2 夾使工廠函數回傳之 Promise reject(R-FSE-08)。前 4 者僅 `lstat` 遭拒時工廠函數照常回傳:`fdDwStorage`、`fdResult` 該輪成功,`fdDwAttime`、`fdDwCurrent` 該輪取消(`test/unit-fsError.test.mjs` 釘住)。
- 缺口(依賴行為,本庫 `src` 擋不到,未修):輪末建構器以 `wsemi` 之 `fsSyncFolder` 把 `fdDwAttime` 同步至 `fdDwCurrent`,其列舉內部複核 `fdDwAttime` 時 `lstat` 遭拒即得空清單,`fdDwCurrent` 被清空而該輪仍回成功(以替身注入重現);結果檔不受影響,但下輪全部判為新增,且本次下載未含之舊項不再被追蹤(回饋已記)。
- 限制:無法判定之確認只及於判定當下;判定之後(寫入、清除途中)才變成讀不到或被換成連結者,依其後各步之錯誤處理。`funRemove` 於拒讀只打到 `wsemi` 內部判定(只發生一次,或判定為資料夾之後才在 `fsDeleteFolder` 內開始)而其回說明字串時,列 `failed`、結果保留,但無 `code`;自一開始即持續拒讀者帶系統錯誤碼。於以「待刪除」語意刪除之舊版 Windows,`funRemove` 刪後確認可能讀到錯誤而該輪列 `failed`、下輪成功(本機 Windows 11 以持有資料夾與檔案 handle 實測,刪後立即回 `ENOENT`;舊版未測)。
- 任務紀錄檔 `fpHash.json` 內容非 JSON 物件或無法寫入時,需要它之各項於處理函數執行後列 `failed`(`failed to update task state`),每輪如此直到修復(依賴行為;README〈Breaking changes〉已載,本庫無專案測試)。
- README 範例以 `.catch` 只印出錯誤後續用回傳值,建構被 reject 時該寫法會再拋 `TypeError`(既有寫法,未改)。
- 缺口:含 NUL 字元之資料夾選項於逐項判定即拒收——`fdDwStorage` 者各項列 `failed`(改前取消本輪)、`fdResult` 者訊息為 `invalid id for result folder`(改前 `failed to create result folder`),待裁示。
- 缺口(既有,未修):預設 `funDownload` 以一般物件建字典,主鍵值 `constructor`、`toString` 使本輪取消,`__proto__` 不入清單(回饋已記)。
- 預設 `funAdd`、`funModify` 寫入新結果失敗時舊結果保留;刪除舊檔失敗時新結果已寫入、部分舊檔可能殘留,下輪重試。`fdResult/<id>/<id>.json` 若為資料夾(本庫不會產生),寫入失敗、該項每輪失敗直到移除。
- 選項 `fdResultTemp` 已移除,傳入即忽略(R-FSE-06)。

## 4. 地震時間欄位(R-TIME-01～04)

- R-TIME-01～04 已做,未發布;對外行為改變見 README〈Breaking changes〉首節。`src` 不再匯入 `dayjs`,日期檢驗用 `wsemi` 之 `istime`。
- 非 UTC+8 主機上以改前版存下之紀錄,升版後首輪每筆(仍在來源者)各判為變更一次(改前以主機時區寫 `time`,雜湊不同)。
- `g.downloadEqs.mjs` 會連真實網站,不在測試範圍。

## 5. 依賴與測試

- 依賴:`w-dwdata-builder` ^1.1.60、`wsemi` ^1.9.106;`w-package-tools` ^1.1.36(devDependencies)。
- 測試:`npm test`(7 檔 239 案,其中符號連結 3 案於無建立權限之 Windows 略過;Windows 專屬案〔冒號與禁用字元、磁碟代號相對路徑、掛載點型目錄連結〕於其他平台略過,平台判定另以注入 `process.platform` 之案驗之);全部非瀏覽器,任何 `src` 改動皆全跑(約 55 秒);本套件無 e2e。最近一次驗證 2026-12-07(版本 1.0.110,本輪改動未發布;`./dist` 未重建)。
- 回饋與提案見 `sgud/feedback/feedback.md`。
