# w-dwdata-tweqod 狀態(現況)

> 只記現況,不寫過程(過程見 `sgud/exp/experience.md`)。規則見 `sgud/rule/rulebook.md`。

## 1. wsemi 列舉函數之第 2 參數遷移(R-WS-01、R-WS-02)

- R-WS-01、R-WS-02 已做(依賴版本見第 5 節)。
- 站點全集(`src` 共 2 處,README 與根目錄範例無列舉呼叫),皆為 `fsTreeFolder(…, { levelLimit: 1 })`,語意為只列第 1 層,與舊寫法(第 2 參數為數字 1)一致:
  - `src/WDwdataTweqod.mjs` 之 `treeFilesAndGetHashs`(預設 `funDownload` 內列舉 `fdDwAttime`,其為 `fdDwCurrent` 之複本)
  - `src/WDwdataTweqod.mjs` 之 `funGetCurrentDef`,即預設 `funGetCurrent`(列舉 `fdDwCurrent`)
- 2 處取得空清單時另複核該夾確實沒有項目(R-FSE-09)。
- 層數語意案為 `test/unit-levelLimit.test.mjs`;2 處各改為省略第 2 參數或 `{ levelLimit: 2 }` 之 4 項變異皆使該案轉紅(`treeFilesAndGetHashs` 處之變異只使 `fdDwAttime` 之觀察值不符,`funGetCurrent` 處之變異只使 `fdDwCurrent` 與 `num` 不符);修前版(舊寫法)對 wsemi 1.9.80 之既有測試為 2 綠、8 紅(`invalid opt: must be an object`)。
- 已知缺口:2 處之消費端逐項讀取並 `JSON.parse`,未濾除資料夾項目,第 1 層含子資料夾時會因讀取資料夾(EISDIR)而失敗(與列舉層數無關,舊寫法亦然);正常流程下 `fdDwCurrent` 只含檔案。屬範圍外,未修。

## 2. 逐項處理失敗與下輪重試(R-ERR-01～03)

- R-ERR-01～03 已做;行為由依賴提供,`src` 未另改。
- 自訂 `funDownload` 而未逐項以 `<id>.json` 存放於 `fdDwAttime` 者:有失敗項之輪,成功項亦不搬入 `fdDwCurrent`(builder 發 `warn` 事件 `move-data-to-current`),下輪重新處理(依 builder 原始碼,本庫未另測)。

## 3. 預設處理函數之檔案錯誤與結果路徑(R-FSE-01～09)

- R-FSE-01～09 已做;對外行為改變見 README〈Breaking changes〉。名稱、包含關係、實體資料夾與 `{ error }` 轉拋錯之判定用 `wsemi`(本庫不另寫);本庫保留之 `getEntryResult`、`getNoEntryResult`(R-FSE-03、04)與 `getListResult`(R-FSE-09)理由見各條。
- 建構期資料夾建不起來或不是資料夾即 reject(R-OPT-05,見第 6 節;任務狀態 2 夾亦同,R-FSE-08)。建構當下 `lstat` 遭拒亦 reject 並帶系統錯誤碼(晚於 1.0.126;暫時性之拒絕亦同,由使用端再建構);建構之後才遭拒者,`fdDwStorage`、`fdResult` 該輪成功,`fdDwAttime`、`fdDwCurrent` 該輪取消(皆由 `test/unit-fsError.test.mjs` 釘住)。
- 輪末建構器以 `wsemi` 之 `fsSyncFolder` 把 `fdDwAttime` 同步至 `fdDwCurrent`:讀不到即失敗,`fdDwCurrent` 不被清空(現行依賴版實測;`unit-fsError` 之逐次 `lstat` 遭拒掃描案釘住前次紀錄仍在);該輪各項仍列成功,失敗由建構器於收尾階段回報,下輪重新比對。
- 缺口(未修):`fsTreeFolder` 讀不到而拋錯時,事件訊息為 `operation failed (code …)`,不是 `failed to list fdDwAttime`／`failed to list fdDwCurrent`(R-FSE-09);本輪取消與資料不變之結果相同。
- Windows 之保留裝置名與尾端點／空白主鍵:新增、變更每輪列 `failed`,刪除舊結果夾仍可(R-FSE-05)。
- 限制:無法判定之確認只及於判定當下;判定之後(寫入、清除途中)才變成讀不到或被換成連結者,依其後各步之錯誤處理。`funRemove` 於拒讀只打到 `wsemi` 內部判定(只發生一次,或判定為資料夾之後才在 `fsDeleteFolder` 內開始)者,列 `failed`、結果保留並帶系統錯誤碼(晚於 1.0.126)。於以「待刪除」語意刪除之舊版 Windows,`funRemove` 刪後確認可能讀到錯誤而該輪列 `failed`、下輪成功(本機 Windows 11 以持有資料夾與檔案 handle 實測,刪後立即回 `ENOENT`;舊版未測)。
- 任務紀錄檔 `fpHash.json` 內容非 JSON 物件或無法寫入時,需要它之各項於處理函數執行後列 `failed`(`failed to update task state`),每輪如此直到修復(依賴行為;README〈Breaking changes〉已載,本庫無專案測試)。
- README 範例以 `.catch` 只印出錯誤後續用回傳值,建構被 reject 時該寫法會再拋 `TypeError`(既有寫法,未改)。
- 預設 `funAdd`、`funModify` 以 `wsemi` 之 `fsCopyFileSafe` 寫入新結果(占用時重試;晚於 1.0.124,本庫自寫之 `replaceFile` 已移除),失敗時舊結果保留;刪除舊檔失敗時新結果已寫入、部分舊檔可能殘留,下輪重試。`fdResult/<id>/<id>.json` 若為資料夾或連結(本庫不會產生),寫入失敗(`code` 為 `EISDIR`、`EINVAL`)、該項每輪失敗直到移除;若與 `fdDwStorage/<id>.json` 為同一檔(硬連結),不另存新檔。
- 選項 `fdResultTemp` 已移除,傳入即忽略(R-FSE-06)。
- 主鍵值不是非空字串或有限數字(如 `''`、`null`、`undefined`、`NaN`)者,於比對階段取消該輪,不列入 `failed`(R-FSE-05;依賴之行為,JSDoc 與 README 已載)。

## 4. 地震時間欄位(R-TIME-01～04)

- R-TIME-01～04 已做;對外行為改變見 README〈Breaking changes〉。`src` 不再匯入 `dayjs`,日期檢驗用 `wsemi` 之 `istime`。
- 非 UTC+8 主機上以改前版存下之紀錄,升版後首輪每筆(仍在來源者)各判為變更一次(改前以主機時區寫 `time`,雜湊不同)。
- `g.downloadEqs.mjs` 會連真實網站,不在測試範圍。

## 5. 依賴與測試

- 依賴:`w-dwdata-builder` ^1.1.73、`wsemi` ^1.9.125;`w-package-tools` ^1.1.42(devDependencies)。
- 測試期望依 `wsemi` 1.9.128 之行為寫定(錯誤帶 `code`、讀不到即失敗);以較舊之 `wsemi` 執行時 `unit-fsError`、`unit-opt` 之相應案為紅。
- 測試:`npm test`(10 檔 583 案,其中符號連結 3 案於無建立權限之 Windows 略過;Windows 專屬案〔冒號與禁用字元、磁碟代號相對路徑、掛載點型目錄連結、junction 之資料夾關係〕於其他平台略過,平台判定另以注入 `process.platform` 之案驗之);全部非瀏覽器,任何 `src` 改動皆全跑(平行約 25 秒);本套件無 e2e。呼叫本套件之測試檔首行匯入 `test/tools/netGuard.mjs`(規則帳本 R-TEST-01)。
- 測試期望已隨 `w-data-scheduler` 新版更新:晚於 1.0.104 之版本其 `error` 事件帶原錯誤之 `code`,期望值依造成該失敗之系統錯誤碼寫明(無代碼者不得有此欄);以 1.0.104 執行時 `unit-fsError` 12 案為紅。
- 回饋與提案見 `sgud/feedback/feedback.md`。

## 6. 選項檢測、資料夾關係、下載逾時、下載清單

- R-OPT-01～07 已做(晚於 1.0.123),R-OPT-08、09 已做(晚於 1.0.124)。對外行為改變見 README〈Breaking changes〉。
- 建到第 N 個資料夾失敗時,先前已建者保留。
- 依賴行為(本庫不改):`w-data-scheduler` 1.0.104 對清單中缺少之項立即呼叫 `funRemove`,`timeToleranceRemove` 只延後任務狀態之刪除,不保留 `fdResult` 之結果(R-OPT-09;JSDoc 與 README 已載)。
