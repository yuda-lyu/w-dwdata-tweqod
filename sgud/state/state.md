# w-dwdata-tweqod 狀態(現況)

> 只記現況,不寫過程(過程見 `sgud/exp/experience.md`)。規則見 `sgud/rule/rulebook.md` 與其分冊 `rulebook_download.md`。

## 1. wsemi 列舉函數之第 2 參數遷移(R-WS-01、R-WS-02)

- R-WS-01、R-WS-02 已做(依賴版本見第 5 節)。
- 站點全集:`src`、README 與根目錄範例皆無列舉呼叫。`fdDwAttime`(預設 `funDownload`)與 `fdDwCurrent`(預設 `funGetCurrent`)之數據檔由 `w-dwdata-builder` 之 `readDataItems` 列舉與讀取(晚於 1.0.129)。
- 層數語意案為 `test/unit-levelLimit.test.mjs`,釘住所依賴之行為。
- 第 1 層之子資料夾與非 `.json` 檔案略過,無效之數據檔視為沒有該項(R-FSE-10,晚於 1.0.128)。

## 2. 逐項處理失敗與下輪重試(R-ERR-01～03)

- R-ERR-01～03 已做;行為由依賴提供,`src` 未另改。
- 自訂 `funDownload` 而未逐項以 `<id>.json` 存放於 `fdDwAttime` 者:有失敗項之輪,成功項亦不搬入 `fdDwCurrent`(builder 發 `warn` 事件 `move-data-to-current`),下輪重新處理(依 builder 原始碼,本庫未另測)。

## 3. 預設處理函數之檔案錯誤、數據檔與主鍵值(R-FSE-01～14)

- R-FSE-01～14 已做(R-FSE-14 晚於 1.0.131);對外行為改變見 README〈Breaking changes〉。名稱、包含關係、實體資料夾與 `{ error }` 轉拋錯之判定用 `wsemi`(本庫不另寫);主鍵值能否作檔名、僅大小寫不同與數據檔之讀取用 `w-dwdata-builder` 之 `isIdName`、`genIsCaseDup`、`readDataItems`(晚於 1.0.129)。結果資料夾有無項目之判定用 `wsemi` 之 `fsGetEntryKind`(R-FSE-03、04,晚於 1.0.131)。
- 建構期資料夾建不起來或不是資料夾即 reject(R-OPT-05,見第 6 節;任務狀態 2 夾亦同,R-FSE-08)。建構當下 `lstat` 遭拒亦 reject 並帶系統錯誤碼(晚於 1.0.126;暫時性之拒絕亦同,由使用端再建構);建構之後才遭拒者,`fdDwStorage`、`fdResult` 該輪成功,`fdDwAttime`、`fdDwCurrent` 該輪取消(皆由 `test/unit-fsError.test.mjs` 釘住)。
- 輪末建構器以 `wsemi` 之 `fsSyncFolder` 把 `fdDwAttime` 同步至 `fdDwCurrent`:讀不到即失敗,`fdDwCurrent` 不被清空(現行依賴版實測;`unit-fsError` 之逐次 `lstat` 遭拒掃描案釘住前次紀錄仍在);該輪各項仍列成功,失敗由建構器於收尾階段回報,下輪重新比對。
- 數據檔讀不到(占用、沒有權限)、列舉不到皆取消本輪,訊息固定並帶錯誤碼;內容無效者視為沒有該項並以 `srLog.warn` 記一筆(R-FSE-10)。沒有差異之輪不同步,無效數據檔與其他項目留在 `fdDwCurrent`,每輪仍記一筆,至有差異而全部成功之輪清除。
- `fdDwCurrent` 第 1 層有連結者每輪取消(自給 `funDownload` 者亦同,晚於 1.0.129),須由使用端移除(複製不跟進連結;README 已載)。`fdDwCurrent`、`fdDwAttime` 本身為連結者建構期即拒絕(R-OPT-10)。
- 不能作 Windows 檔名之主鍵值(含保留裝置名、尾端點與空白、檔名逾 255 字元)之新增、變更,與僅大小寫不同之較後者之新增、變更,由 `w-dwdata-builder` 判失敗而不呼叫 `funAdd`、`funModify`(自給者亦同,晚於 1.0.129);刪除照常呼叫 `funRemove`,預設者以本庫之固定訊息失敗。皆每輪列 `failed`,各平台一致(R-FSE-05、R-FSE-13);清單含不能作檔名者之輪不完全同步,`fdDwCurrent` 內之其他檔案不清除。較舊版本以此類名稱建立之結果夾須由使用端自行刪除。
- 限制:無法判定之確認只及於判定當下;判定之後(寫入、清除途中)才變成讀不到或被換成連結者,依其後各步之錯誤處理。`funRemove` 於拒讀只打到 `wsemi` 內部判定(只發生一次,或判定為資料夾之後才在 `fsDeleteFolder` 內開始)者,列 `failed`、結果保留並帶系統錯誤碼(晚於 1.0.126)。於以「待刪除」語意刪除之舊版 Windows,`funRemove` 刪後確認可能讀到錯誤而該輪列 `failed`、下輪成功(本機 Windows 11 以持有資料夾與檔案 handle 實測,刪後立即回 `ENOENT`;舊版未測)。
- 任務紀錄檔 `fpHash.json` 內容非 JSON 物件或無法寫入時,需要它之各項於處理函數執行後列 `failed`(`failed to update task state`),每輪如此直到修復(依賴行為;README〈Breaking changes〉已載,本庫無專案測試)。
- README 範例以 `.catch` 只印出錯誤後續用回傳值,建構被 reject 時該寫法會再拋 `TypeError`(既有寫法,未改)。
- 預設 `funAdd`、`funModify` 以 `wsemi` 之 `fsCopyFileSafe` 寫入新結果(占用時重試;晚於 1.0.124,本庫自寫之 `replaceFile` 已移除),失敗時舊結果保留;刪除舊檔失敗時新結果已寫入、部分舊檔可能殘留,下輪重試。`fdResult/<id>/<id>.json` 若為資料夾或連結(本庫不會產生),寫入失敗(`code` 為 `EISDIR`、`EINVAL`)、該項每輪失敗直到移除;若與 `fdDwStorage/<id>.json` 為同一檔(硬連結),不另存新檔。
- 選項 `fdResultTemp` 已移除,傳入即忽略(R-FSE-06)。
- 主鍵值不是非空字串或有限數字(如 `''`、`null`、`undefined`、`NaN`)者,於比對階段取消該輪,不列入 `failed`(R-FSE-05;依賴之行為,JSDoc 與 README 已載)。
- 主鍵值為有限數字者轉為字串後比對,事件與結果之 `id` 為字串;較舊版本以數字主鍵值存下之資料夾,升版後首輪不判為差異(R-FSE-12)。
- 界限(未處理):多數非 Windows 檔案系統之檔名上限為 255 位元組,主鍵值含非 ASCII 字元而逾該長度者寫檔失敗,取消本輪(Windows 以字元計,不受影響)。
- 任務紀錄由依賴逐項整檔重寫,耗時隨項數增加(README〈本輪結果〉已載數量級);本庫不改。

## 4. 地震時間欄位(R-TIME-01～04)

- R-TIME-01～04 已做;對外行為改變見 README〈Breaking changes〉。`src` 不再匯入 `dayjs`,日期檢驗用 `wsemi` 之 `istime`。
- 非 UTC+8 主機上以改前版存下之紀錄,升版後首輪每筆(仍在來源者)各判為變更一次(改前以主機時區寫 `time`,雜湊不同)。
- `g.downloadEqs.mjs` 會連真實網站,不在測試範圍。

## 5. 依賴與測試

- 依賴:`w-dwdata-builder` ^1.1.80、`wsemi` ^1.9.138;`w-package-tools` ^1.1.51(devDependencies)。
- 測試期望依 `wsemi` 1.9.128 以上(錯誤帶 `code`、讀不到即失敗)、`w-dwdata-builder` 1.1.79(主鍵值之判定)、`w-data-scheduler` 1.0.109 以上(`error` 事件帶 `httpStatus`)之行為寫定;以較舊者執行時相應案為紅。
- 測試:`npm test`(16 檔 870 案,其中符號連結 3 案於無建立權限之 Windows 略過;Windows 專屬案〔不能建立之資料夾名稱、磁碟代號相對路徑、掛載點型目錄連結、junction 之資料夾關係〕於其他平台略過,名稱規則之平台一致另以注入 `process.platform` 之案驗之);全部非瀏覽器,任何 `src` 改動皆全跑(平行約 1 分鐘);本套件無 e2e。呼叫本套件之測試檔首行匯入 `test/tools/netGuard.mjs`(規則帳本 R-TEST-01),一輪之夾具與執行輔助共用 `test/tools/roundTools.mjs`。
- 測試期望已隨 `w-data-scheduler` 新版更新:晚於 1.0.104 之版本其 `error` 事件帶原錯誤之 `code`,期望值依造成該失敗之系統錯誤碼寫明(無代碼者不得有此欄);以 1.0.104 執行時 `unit-fsError` 12 案為紅。
- 回饋與提案見 `sgud/feedback/feedback.md`。
- 最近一輪(2027-01-02,df2122,晚於 1.0.131):
  - 清除結果資料夾內其他項目改以原寫法組路徑(R-FSE-14;README〈Breaking changes〉);自寫之 `getEntryResult`、`getNoEntryResult`、`getSelfPath` 與 `src/toAbsPath.mjs` 移除,改用 `wsemi` 之函數。
  - 換用前後逐值對拍:只有「為資料夾而取不到實際位置」者由沒有 `code` 改為帶 `code`,其餘相同;對外只見於預設 `funRemove` 之 `failed to delete result folder`(建立結果資料夾者原即帶 `code`)。
  - Windows 與 Linux 容器(Node 24)皆實跑;`unit-opt` 之「資料夾為指向檔案之 junction」只於 Windows 執行(他平台之連結目標為檔案時由另一道檢查先拒)。
  - 機械變異 43 項,首輪存活 3 項:2 項只於非 Windows 有差別(Linux 容器改回即轉紅),1 項等價(`saveResultItem` 建夾前之種類檢查與 `fsCreateFolder` 內部之檢查重複);無未處置者。
  - `unit-opt` 之連結案收尾改以 `fs.unlinkSync` 拆連結(兩平台皆只移除連結本身);原以 `fs.rmdirSync` 拆者於非 Windows 得 `ENOTDIR` 而使 8 案為紅,與 `src` 無關。
- 前一輪(2027-01-01,dw2080,晚於 1.0.130):
  - 連結檢查依作業系統實際所到之處(R-OPT-10)、相對路徑於呼叫當下定案(R-OPT-11)、不能建立之資料夾名稱於入口拒絕(R-OPT-01)。
  - 非 2xx 之回應取消其本文而不等待;讀取本文失敗者帶 `httpStatus`(R-DW-01)。
  - 有效輸入之新舊對拍 100 情境 300 輪 0 處不同;機械變異無未處置者。
- 更前一輪(2026-12-31,tq1984,晚於 1.0.129):數據檔之讀取與主鍵值判定換用 `w-dwdata-builder` 1.1.79 所提供者,刪除本庫自寫之同義函數;回應內容不合之各種失敗一律帶 `E_RESPONSE`;六件外部審查之發現處理完畢(改程式三件、改文件三件)。本身為連結之檢查與資料夾之建立仍由本庫為之(先於建構器執行)。主鍵值合格之輸入以新舊多輪對拍確認結果不變(刻意改變者除外)。

## 6. 選項檢測、資料夾關係、下載逾時、下載清單

- R-OPT-11、連結檢查依作業系統實際所到之處、不能建立之資料夾名稱於入口拒絕,晚於 1.0.130。實作:`rdFd`(轉絕對路徑用 `wsemi` 之 `fsGetAbsPath`)、`src/chkFolderLink.mjs`(種類之判定用 `wsemi` 之 `fsGetEntryKind`)。
- Windows 以外,`fdDwAttime`、`fdDwCurrent` 為「連結/../x」者:`w-dwdata-builder` 1.1.80 起與本庫相同,依系統實際所到之處判定。
- R-OPT-01～10、R-DW-01～05 已做(R-OPT-10、R-DW-01～05 晚於 1.0.128;R-OPT-06 併入 R-DW)。對外行為改變見 README〈Breaking changes〉。
- 建到第 N 個資料夾失敗時,先前已建者保留。
- 下載失敗一律取消本輪並發固定訊息之錯誤事件,七個資料夾之內容不變;`error` 事件與 `srLog.error` 帶 `code`,已收到狀態碼者另帶 `httpStatus`(由依賴轉交;讀取本文失敗者亦帶,晚於 1.0.130)。回應不是 JSON、沒有地震清單、紀錄缺必要欄位或時間不可解讀者,`code` 皆為 `E_RESPONSE`(晚於 1.0.129)。
- 依賴行為(本庫不改):`w-data-scheduler` 1.0.104 對清單中缺少之項立即呼叫 `funRemove`,`timeToleranceRemove` 只延後任務狀態之刪除,不保留 `fdResult` 之結果(R-OPT-09;JSDoc 與 README 已載)。
