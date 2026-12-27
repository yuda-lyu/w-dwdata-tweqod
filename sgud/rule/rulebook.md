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
| R-ERR-02 | 預設 `funDownload`(`funDownloadDef`)之 hash 數據檔**逐項存為 `fdDwAttime/<id>.json`**(主鍵值不符 R-FSE-05 者不寫),不得改檔名或併為單檔:有失敗項之輪,builder 僅依 `<主鍵值>.json` 把成功項搬入 `fdDwCurrent`,失敗項維持前次內容,下輪比對仍有差異而重試 | `test/unit-retry.test.mjs`(新增與變更各 1 案:成功項進 `fdDwCurrent`、失敗項不進、下輪只重試失敗項);把新增、變更、兩者之檔名改掉之變異,及預設 `funGetCurrent` 改讀 `fdDwAttime` 之變異皆使該檔轉紅 | 已做 |
| R-ERR-03 | 依賴 `w-dwdata-builder` ≥ 1.1.46(其依賴 `w-data-scheduler` ≥ 1.0.77) | `package.json` 之版本範圍;`unit-srLog` 之 4 案(`srLog.warn`、完整事件序列、console 輸出 2 案)與 `unit-retry` 2 案對 `w-dwdata-builder` 1.1.45＋`w-data-scheduler` 1.0.76 轉紅 | 已做 |

## 3. 預設處理函數之檔案錯誤

> 需求出處:Gitea #216 之逐項失敗重試須對預設處理函數有效(排程第 712 項);共用判定改用 `wsemi`(排程第 725、728、731 項)。`wsemi` 之檔案函數(`fsCopyFile`、`fsCopyFolder`、`fsCleanFolder`、`fsCreateFolder`、`fsDeleteFolder` 等)失敗時**回傳 `{ error }` 而不拋錯**,不檢查者失敗會被當成成功。
> 盤點指令(`src` 內此類呼叫(含建構期 `prepFolder` 之建夾)每處須包在 `wsemi` 之 `chkFsResult(…)` 內;本庫不自寫暫存檔、改名與清除,`git grep -nE "renameSync|copyFileSync|\.tmp" -- src` 須無輸出):`git grep -nE "fs(Clean|Copy|Create|Delete|Rename|Sync|Write)[A-Za-z]*\(" -- src`
> 判定類之盤點指令(`src` 內只許 `wsemi` 之 `isFileName`、`isPathInside`、`fsIsFolder` 做名稱、包含關係與實體資料夾判定;`lstatSync` 只許 R-FSE-03 之移除分支與 R-FSE-04 之 `getEntryResult`;`readdirSync` 只許 `removeOthers` 與 R-FSE-09 之 `getListResult`;建構期之工作資料夾關係另用 `wsemi` 之 `fsIsPathOverlap`,見 R-OPT-04):`git grep -nE "isFileName\(|isPathInside\(|fsIsFolder\(|lstatSync|statSync|readdirSync|path\.relative|isDirectory\(" -- src`
> `wsemi` ≥ 1.9.105 之 `fsIsFolder` 於 `lstat` 遭拒時回傳 `false`(不拋錯,不論 `stat` 成否),故 `false` 含「沒有項目」、「不是資料夾」、「無法判定」三者;凡三者須分辨之站點(R-FSE-03、R-FSE-04)另以 `getEntryResult` 判定。
> `wsemi` ≥ 1.9.128 之 `fsCreateFolder`、`fsDeleteFolder`、`fsCopyFolder`、`fsCleanFolder`、`fsTreeFolder` 讀不到狀態即失敗或拋錯並帶系統錯誤碼,不當成不存在或空;「狀態不合」之錯誤亦帶 `code`(`ENOTDIR`、`EISDIR`、`ENOENT`、`EINVAL`)。`fsIsFolder`、`fsExists` 仍回 `false`,上一點不變。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-FSE-01 | 本庫提供給建構器之處理函數(預設 `funDownload`、`funRemove`、`funAdd`、`funModify`)呼叫回傳 `{ error }` 之 `wsemi` 函數時,**一律以 `wsemi` 之 `chkFsResult` 檢查,有 `error` 即拋出**(本庫不另寫此函數)。新增此類呼叫亦同 | `test/unit-fsError.test.mjs`:逐項函數失敗者該項列 `failed`、不進 `fdDwCurrent`、下輪排除原因後成功;`funDownload` 失敗者取消本輪、`fdDwCurrent` 不變(複製 `fdDwCurrent` 失敗時,本次下載未含之舊項不得被判為刪除)。各檢查點拿掉其一皆使該檔轉紅 | 已做 |
| R-FSE-02 | `chkFsResult` 拋出之 `Error` **訊息為固定詞彙**(`failed to create result folder`、`failed to clean result folder`、`failed to copy result file`、`failed to delete result folder`、`failed to clean fdDwAttime`、`failed to copy fdDwCurrent to fdDwAttime`、`failed to list fdDwAttime`、`failed to list fdDwCurrent`),不帶路徑、主鍵值與原錯誤訊息,不附 `cause`;原錯誤帶系統錯誤碼者由 `chkFsResult` 設於 `code`(`getDiagBriefErr` 之 `errCode`;`wsemi` ≥ 1.9.128 以「狀態不合」回報者亦有 `code`,只有引數無效之說明字串沒有)(跨套件規格〈診斷輸出與遮罩〉D1～D3) | 同檔:事件訊息逐字比對;錯誤物件之 `message`、`code`、`cause`、自有屬性名;檢視結果不含原訊息、路徑與主鍵值 | 已做 |
| R-FSE-03 | 預設 `funAdd`、`funModify` **先寫成功、後替換**:新結果自 `fdDwStorage/<id>.json` 以 `wsemi` 之 `fsCopyFileSafe` 逐位元組複製至結果資料夾內之暫存檔,再以 `rename` 取代 `<id>.json`(改名遇占用類錯誤 `EPERM`、`EBUSY`、`EACCES` 重試至多 3 次,同步等待合計約 0.3 秒);任一步失敗拋 `failed to copy result file`,舊結果逐位元組不變、暫存檔清除(清除亦重試;仍清不掉而殘留者於下次成功寫入時由 `removeOthers` 刪除)。`<id>.json` 之位置已是資料夾或連結者不寫入而失敗(`code` 為 `EISDIR`、`EINVAL`);它與 `fdDwStorage/<id>.json` 為同一檔(硬連結)者視為已寫入,不另存新檔,兩者續為同一檔。成功後才刪除資料夾內其他項目(`removeOthers`:僅 `wsemi` 之 `fsIsFolder` 成立者遞迴刪除;其餘只移除本身——`lstat` 為資料夾而 `fsIsFolder` 不認者〔Windows 之掛載點型目錄連結〕以 `rmdirSync`,檔案與連結以 `unlinkSync`;列舉未見新結果時不刪任何項目),刪除失敗拋 `failed to clean result folder`(新結果已寫入,下輪重試)。**預設函數不備份舊結果**。`fsIsFolder` 不成立時,**先以 `getEntryResult` 確認能判定 `fdResult/<id>` 有無項目,才建立與寫入**:無法判定(`lstat` 回 `ENOENT`、`ENOTDIR` 以外之錯誤)者拋 `failed to create result folder`(帶系統錯誤碼),不建立、不寫入、不清除——該路徑可能是指向他處之連結,寫入與清除會作用於指向處 | 同檔:`funAdd`(結果夾有殘留舊檔)與 `funModify` 寫入中途失敗、`rename` 持續失敗(首次加重試 3 次)、`rename` 前 2 次遭拒而第 3 次成功、清除暫存檔首次遭拒而重試清除、刪除舊檔失敗、成功後只剩新結果(含子資料夾、目錄連結目標不變)、僅大小寫不同之舊檔名、結果檔之位置為資料夾或目錄連結(各連跑 2 輪皆失敗且無 `code`,移除後成功)、結果檔為硬連結、列舉未見新結果、舊結果夾不存在照常成功、夾內掛載點型目錄連結只移除本身(不遞迴刪除)。改回先清後寫、直接覆寫、不清暫存檔、不刪舊檔、刪除跟隨連結、拿掉列舉守衛、改回 `lstat` 判資料夾、拿掉 `rmdirSync` 分支等變異使該檔轉紅。無法判定之案:`funAdd`、`funModify` × 兩種拒讀(`lstat` 與 `stat` 皆遭拒;`lstat` 遭拒而 `stat` 可取得)、目錄連結之指向處不被寫入亦不被刪除、任一次 `lstat` 遭拒皆不假成功 | 已做 |
| R-FSE-04 | 預設 `funRemove` 對 `fdResult/<id>`:**實體資料夾**(`wsemi` `fsIsFolder` 成立,判別同 `funAdd`／`funModify`)刪除之,依 R-FSE-01 檢查;其後**不論刪除分支是否執行,皆確認該路徑沒有任何項目**(`lstat` 回報 `ENOENT`、`ENOTDIR`)才列成功(原本即沒有項目者同);**有項目但不是實體資料夾**(檔案、符號連結、目錄連結,含目標已不存在者與 Windows 之掛載點型目錄連結)、刪除後仍有項目、或無法判定者拋 `failed to delete result folder`(系統錯誤碼依 R-FSE-02);有項目但不是實體資料夾者**不刪除該項目、不跟隨連結**;刪後確認才讀不到者,結果可能已刪除而仍列 `failed`(下輪成功)。判定有無項目用本庫 `getEntryResult`(`fs.lstatSync`;`getNoEntryResult` 為其「須無項目」之形式),**不以 `wsemi` 之 `fsIsFolder`、`fsExists`、`fsDeleteFolder` 之回傳代替**:`fsIsFolder` 於 `lstat` 遭拒時回 `false`,`fsExists` 於 `lstat` 與 `stat` 皆遭拒時回 `false`,分不出「沒有項目」與「無法判定」(`fsDeleteFolder` 於 `wsemi` 1.9.128 以前同此而回成功,其後讀不到即回 `error`) | `test/unit-fsError.test.mjs`:不得刪除之項目 8 類各 1 案(檔案;目錄連結之目標存在、不存在、為檔案、為自身;目錄與檔案符號連結,無建立權限之機器略過 3 案)與掛載點型目錄連結 1 案;沒有項目、`ENOTDIR`、實體資料夾內含目錄連結各 1 案;讀取遭拒 × 兩種拒讀(以 `fs.lstatSync` 替身之呼叫次數確認生效);資料夾判定後才拒讀(`fsDeleteFolder` 回成功而項目仍在;`lstat`、`stat` 兩替身皆須實際被呼叫)不得列成功;任一次 `lstat` 遭拒皆不假成功。恢復舊守衛、拿掉判斷直接 `fsDeleteFolder`、改用 `statSync`、跟隨連結刪除、任何讀取錯誤皆當沒有項目等變異皆使該檔轉紅 | 已做 |
| R-FSE-05 | 預設處理函數之**主鍵值字串化後須為單一名稱**:判定用 `wsemi` 之 `isFileName`(平台依 `process.platform`:非空、非 `.` 與 `..`、不含 `/`、反斜線與 NUL;**Windows 另不得含冒號、`<`、`>`、`"`、`\|`、`?`、`*` 與控制字元**,其他平台容許),且 `wsemi` 之 `isPathInside(<資料夾>, <資料夾>/<id>)` 成立(嚴格位於該資料夾內;以 `..` 起首之單一名稱照收)。尾端點／空白、保留裝置名不另拒(不開 `win32Strict`):`wsemi` ≥ 1.9.128 之建立類函數不建立此類名稱,故預設 `funAdd`、`funModify` 列 `failed`(`failed to create result folder`;既有同名結果夾者 `failed to copy result file`,舊結果不變;無 `code`),預設 `funRemove` 仍可刪除舊版所留之結果夾——改開 `win32Strict` 會使後者永遠刪不掉。本庫不另寫名稱判定。**於任何檔案操作之前**。預設 `funDownload`(`fdDwStorage` 與 `fdDwAttime` 兩者皆須成立)對不符之項不寫任何檔而仍列入清單(雜湊為完整數據字串之 md5),不中止本輪;預設 `funRemove`、`funAdd`、`funModify`(經 `getFdResultItem`)對不符之項拋固定訊息 `invalid id for result folder`(不帶主鍵值)而列 `failed`。**例外**:主鍵值不是非空字串或有限數字(如 `''`、`null`、`undefined`、`NaN`)者,於比對階段(`w-data-scheduler`)取消該輪(`error at proc-compare`),不列入 `failed`,各項皆不處理、`fdDwCurrent` 不變;預設 `funDownload` 仍把該項列入清單(空字串不寫檔;其餘字串化後為單一名稱者照寫)。說明文件不得把此類值寫成逐項失敗,亦不得寫成只有空字串 | `test/unit-fsError.test.mjs`:3 個逐項函數各 7 種跨平台不符之主鍵值(結果資料夾內、旁邊與上層之內容不變,其他項照常);預設 `funDownload` 之新增與變更各 7 種;雜湊相同視為未變更;`..` 起首、數字型別、Windows 允許之標點、空白、DEL、非 ASCII 之主鍵值照常;Windows 上冒號 5 寫法與禁用字元、控制字元 9 種經 3 個逐項函數與預設 `funDownload` 各案及混合一輪之案(本輪不取消、他項照常;非 Windows 略過);注入 `process.platform` 之表列案(`win32` 拒收、`linux`／`darwin` 收下,各經 4 個預設函數;跨平台不符者各平台拒收);磁碟代號相對路徑之 `fdResult`／`fdDwStorage`(僅 `isPathInside` 擋得到);布林主鍵值之字串化案;空字串、`null`、`undefined`、`NaN` 主鍵值與他項同批時取消本輪、不列入 `failed`、移除該項後下輪成功各 1 案。拿掉任一檢查、平台反轉或固定、不字串化等變異使該檔轉紅;拿掉 `fdDwAttime` 之 `isPathInside`(該資料夾若為磁碟代號相對路徑,清空階段即作用於工作目錄,不設測試)與逐項判定不先字串化(比對階段只放行字串與有限數字)兩項為等價,以固定種子隨機對拍確認 | 已做 |
| R-FSE-06 | **選項 `fdResultTemp` 已移除**:不讀取、不建立、不清空、不寫入,傳入者比照其他未知選項忽略(所指之檔案或連結不影響本輪);本庫不傳 `funAfterStart`、`funBeforeEnd` 給建構器(其事件由建構器與排程器發出,序列不變)。跨套件規格〈輸入參數之檢測機制〉V6(草案,已移除之鍵給了即無效)本版不採,本庫導入輸入檢測機制時一併依 V6 | `test/unit-fsError.test.mjs`:未傳與傳入不存在之路徑皆不建立;傳入之資料夾不清空亦不寫入;傳入檔案、目錄連結、懸空目錄連結不影響兩輪且不變。事件序列:`test/unit-once.test.mjs`、`test/unit-srLog.test.mjs`。恢復讀取建夾、開始或結束前清空之變異使 `unit-fsError` 轉紅 | 已做 |
| R-FSE-07 | 依賴 `wsemi` ≥ 1.9.86(`isFileName`、`isPathInside`、`chkFsResult`;`fsIsFolder` 不認掛載點型目錄連結);`fsCopyFileSafe` 之行為以 1.9.125 核對;錯誤之 `code`、讀不到即失敗、保留裝置名不建立須 `wsemi` ≥ 1.9.128 | `package.json` 之版本範圍;本庫舊碼配 `wsemi` 1.9.85 跑現行 `unit-fsError`,Windows 禁用字元與掛載點型目錄連結各案轉紅 | 已做 |
| R-FSE-08 | `fdDwAttime`、`fdDwCurrent` 為掛載點型目錄連結時預設 `funDownload` 取消本輪(訊息依 R-FSE-02,行為由 `wsemi` 之清空與複製提供);任務狀態夾(`fdTaskCpActualSrc`、`fdTaskCpSrc`)無法建立或作為資料夾使用時,**本庫工廠函數回傳之 Promise 以固定訊息 `invalid fdTaskCp…: can not be created or used as a folder` reject**(不帶路徑,系統錯誤碼才有 `code`),不回傳事件物件、不呼叫 `funDownload`(本庫建構期檢查見 R-OPT-05,訊息與 `w-data-scheduler` 建構期相同) | `test/unit-fsError.test.mjs`:2 個資料夾各 1 案(指向處與結果不變)、任務狀態夾被檔案占用 2 案(呼叫不同步拋錯、Promise reject 之訊息與自有屬性、不下載亦無紀錄、整棵夾具不變、排除後可建構並處理) | 已做 |
| R-FSE-09 | **清單為空時須確認確實為空**(讀不到不當成空):`src` 之 2 處 `fsTreeFolder`(R-WS-01)取得空清單時以 `getListResult`(`fs.readdirSync`)複核,夾內有項目或讀取拋錯即拋 `failed to list fdDwAttime`／`failed to list fdDwCurrent` 而取消本輪。理由:據不實之空清單比對會把本次下載未含之舊項判為刪除(刪其結果)或把全部項目判為新增。`fsTreeFolder` 讀不到該夾時拋錯而取消本輪(事件訊息於 `wsemi` ≥ 1.9.128 為 `operation failed (code …)`,不屬 R-FSE-02 之詞彙);較舊之 `wsemi` 曾回傳空陣列而不拋錯,本複核留作防護 | `test/unit-fsError.test.mjs`:2 處各以「清單為空而夾內有項目」之案(`fdDwCurrent` 另有「再次讀取遭拒」之案),以及 `fdDwAttime`、`fdDwCurrent` 任一次 `lstat` 遭拒時舊項不被判為刪除且結果保留之掃描案 | 已做 |

## 4. 地震時間欄位(`time`、`timeTag`、`timeRec`)

> 需求出處:排程第 846 項(日期之處理優先用 `wsemi` 之日期函數;`dayjs` 由 `wsemi` 提供,本庫不宣告、`src` 現不匯入)。
> 來源 `originTime` 為中央氣象署之臺灣時間牆鐘時刻 `'YYYY-MM-DD HH:mm:ss'`(不帶時區)。
> 盤點指令(皆須無輸出):`git grep -nE "from 'dayjs|new Date\(|\.format\(" -- src/downloadEqs.mjs`、`git grep -n "dayjs" -- package.json src`

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-TIME-01 | `time` 為 `originTime` 之 `'YYYY-MM-DDTHH:mm:ss+08:00'`,`timeTag` 為同一牆鐘時刻 `'YYYYMMDDHHmmss'`,`timeRec` 為來源原字串;**全程以文字轉寫,不經 `Date` 或 dayjs 之主機時區解析**,結果不依主機時區。時區固定 +08:00 之前提:來源為近期之顯著有感地震報告,臺灣自 1980 年起偏移恆為 +08:00(1945～1979 年間部分時段實際為 +09:00〔戰時標準時間與歷次夏令時間〕,本套件不套用) | `test/unit-originTime.test.mjs`(子行程 `test/tools/originTimeRunner.mjs`,`env` 帶 `TZ`,全域 `fetch` 換為替身):6 個時區(另以鑑別前提案核對偏移確已生效)× 9 筆有效值(夏令空窗、整日跳過、閏日、跨年、年份 0050、臺灣歷史夏令年、`T` 分隔)與新舊兩格式之整筆紀錄;未給 `keepAllData` 時 `data` 為來源紀錄 1 案;經預設 `funDownload` 至結果檔 1 案(`TZ=UTC`) | 已做 |
| R-TIME-02 | `originTime` 之 `' '` 改為 `'T'` 後須通過 `wsemi` 之 `istime`(原即以 `T` 分隔者亦收),否則拋固定訊息 `無法解析originTime, 須為臺灣時間'YYYY-MM-DD HH:mm:ss'`(不回顯值、不另輸出該筆紀錄)而本輪取消,同缺欄位之既有處置;不得產出 `Invalid Date` 或把不存在之日進位為他日。本庫不另寫曆法檢查。**此檢查置於規模欄位檢查之後**:原本即因缺或錯規模欄位而拋錯之紀錄仍拋原訊息 | 同檔:16 種不可解讀之值(不存在之日、超界之月時分秒、缺秒、只有日期、斜線、多餘空白、已帶時區、帶毫秒)× 6 時區;時間與規模欄位皆不可用 2 筆;同批含不可解讀值時本輪取消、可解讀之項亦無結果 1 案 | 已做 |
| R-TIME-03 | `originTime` 缺、空字串或非字串之分支與訊息 `無法取得originTime[<值>]` 不變 | 同檔:4 種 × 6 時區 | 已做 |
| R-TIME-04 | 依賴 `wsemi` ≥ 1.9.97 | `package.json` 之版本範圍 | 已做 |

## 5. 選項讀取、資料夾關係、下載逾時(R-OPT-01～09)

> 需求出處:排程第 1098 項(刪除防抖時長與資料夾選項給錯值靜默改用預設、自訂函數給錯即改跑會刪檔之預設函數、資料夾互相包含無檢查、下載無逾時);寫法與訊息同 `w-data-scheduler`。
> 盤點指令:`git grep -nE "rd[.(]" -- src/WDwdataTweqod.mjs` 須為 17 處(每一公開選項鍵各 1 處)、`git grep -nE "get\(opt" -- src/WDwdataTweqod.mjs` 須無輸出;`git grep -n "fetch(" -- src` 僅 `src/downloadEqs.mjs` 1 處且帶 `AbortSignal.timeout(60000)`;`git grep -nE "prepFolder\(" -- src/WDwdataTweqod.mjs` 須為 7 處(每一資料夾各 1)。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-OPT-01 | 選項一律經 `wsemi` `getOptReader`(名稱 `'w-dwdata-tweqod WDwdataTweqod'`):只讀 `opt` 之自有屬性、每鍵讀一次;`opt` 未給或 `null` 視為全部未給,給了而非一般物件即 reject `invalid opt: must be a readable object` | `test/unit-opt.test.mjs`〈opt object〉:陣列、函數、數字、字串、布林、`Map`、類別實例、繼承屬性之物件、已撤銷之 Proxy;`Object.prototype` 上之 `fdResult`／`fdDwStorage`／`timeToleranceRemove`／`funRemove` 不被採用 | 已做 |
| R-OPT-02 | 嚴格讀取(給了而無效即 reject,`undefined`／`null` 取預設):`timeToleranceRemove`(非負整數,數字字串照收)、七個資料夾(`rd.strictPath`,`nonBlank`)、六個函數(`a function`);`keepAllData`、`useShowLog` 無效取預設;`srLog` 原樣(未給為 `null`);`token` 於 `funDownload`、`funDownloadEqs` 皆未給時為必須參數,非非空白字串即 reject `invalid token: must be a non-blank string`(有給任一者不使用故不檢核) | `test/unit-opt.test.mjs`:〈timeToleranceRemove〉〈folders〉〈functions〉〈keepAllData and useShowLog〉(含 `opt.debug` 為 true 時之警告字樣) | 已做 |
| R-OPT-03 | 次序:全部選項檢測 → 資料夾關係檢測 → 建立資料夾 → 建構器;任何一項檢測不過不得留下任何新建之資料夾、不下載 | 同檔各 reject 案比對夾具樹(`expectRejectClean`)與 `fetch` 呼叫次數;〈選項檢測先於資料夾關係檢測〉 | 已做 |
| R-OPT-04 | 七個資料夾任兩個相同或互相包含(依實際位置,`wsemi` `fsIsPathOverlap`,跟進 junction)即 reject `invalid working folders: they must not be the same or contain one another`;函數拋錯 reject `invalid working folders: they must be paths whose real location can be read`(不得當成沒有重疊) | 同檔〈folder relation〉:21 組 × 3 關係、前綴相同而不包含者放行、`..`、相對／絕對、大小寫(Windows)、junction(連到另一夾之內與對調、兩 junction 指同一夾、懸空、不重疊者放行)、7 鍵之 `realpathSync.native` 遭拒 | 已做 |
| R-OPT-05 | 本庫建立資料夾(`fdTagRemove` 僅 `timeToleranceRemove` > 0)以 `fsCreateFolder(…, { followLink: true })` 並檢查回傳;建不起來或不是資料夾即 reject `invalid <鍵名>: can not be created or used as a folder`,系統錯誤碼設於 `code`、不帶路徑(同 `w-data-scheduler` 之 `mkFolderErr`);先前已建立之資料夾保留 | 同檔〈folder creation〉:7 鍵 ×(該路徑為檔案、建立遭拒 `EPERM`)、上層為檔案、`timeToleranceRemove` 為 1 時 `fdTagRemove` 為檔案即 reject、為 0 時不受影響 | 已做 |
| R-OPT-06 | 下載之 `fetch` 帶 `AbortSignal.timeout(60000)`(含回應本文);逾時同其他下載失敗(resolve `undefined`),紀錄不含 token | `test/unit-download.test.mjs`(本機夾具伺服器、`AbortSignal.timeout` 與 `fetch` 替身,不連外) | 已做 |
| R-OPT-07 | 預設 `funDownload` 之字典為 `Object.create(null)`:原型鍵名之主鍵值如一般主鍵;清單次序同一般物件(整數樣之鍵遞增在前) | `test/unit-keys.test.mjs` | 已做 |
| R-OPT-08 | 預設 `funDownload` 不改動 `funDownloadEqs` 回傳之陣列:反轉前先複製(lodash `reverse` 為就地反轉),使用端重用同一陣列或回傳凍結之陣列時,其順序不變、各輪之處理順序相同。複製用 `slice()`,**不用展開運算子**:有空位之陣列(如使用端以 `delete` 去掉一筆)須保留空位,其後逐筆處理略過空位而照常完成;展開會把空位補成 `undefined`,使該輪於下載階段取消。盤點:`git grep -n "reverse(" -- src` 只應有 1 處且其引數為複本 | `test/unit-keys.test.mjs`:一般陣列與凍結之陣列各連跑 3 輪;有空位之陣列不取消該輪、略過空位(改用展開運算子或不複製皆轉紅) | 已做 |
| R-OPT-09 | `timeToleranceRemove` 只延後移除觸發任務紀錄(`w-data-scheduler` 之行為),偵測到缺漏之當輪仍呼叫 `funRemove`;JSDoc 與 README〈何時用 / 不適用〉須寫明,不得寫成延後刪除 | `test/unit-opt.test.mjs`〈timeToleranceRemove〉:有無啟用防抖,缺漏項當輪皆列 `success.remove` 且結果資料夾已刪除 | 已做 |

## 6. 測試不連外(R-TEST-01)

> 來由:本套件之缺陷或變異使 `funDownloadEqs` 未被採用時(例:`opt` 整個未讀),會退回預設下載而連到氣象署。
> 盤點指令:`git grep --untracked -L "netGuard" -- "test/*.test.mjs"` 只列出 `test/unit-originTime.test.mjs`(它以子行程跑 `test/tools/originTimeRunner.mjs`,該檔自帶 `fetch` 替身)。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-TEST-01 | 呼叫本套件之測試檔首行匯入 `test/tools/netGuard.mjs`(全域 `fetch` 只放行 `http://127.0.0.1:`,其餘拒絕);新增測試檔比照 | 盤點指令;以變異「`getOptReader` 不傳 `opt`」跑全套時,對外 `fetch` 為 0 次(2026-12-23 以斷網預載之複本量得:加守門前 234 次、加後 0 次) | 已做 |
