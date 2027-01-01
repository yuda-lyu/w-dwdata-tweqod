# w-dwdata-tweqod 經驗

## 1. wsemi 列舉函數第 2 參數改為 opt(2026-11-26,Gitea #220)

- 舊寫法(第 2 參數為數字層數)於新版拋 `invalid opt: must be an object`;省略第 2 參數(舊預設 1 層)則靜默變窮舉。本庫 2 處站點(`treeFilesAndGetHashs` 列舉 `fdDwAttime`、預設 `funGetCurrent` 列舉 `fdDwCurrent`)皆改為 `{ levelLimit: 1 }`,語意不變(只列第 1 層)。
- **層數之觀察須用 `fs.readFileSync` 替身**:2 處之消費端皆逐項 `JSON.parse(fs.readFileSync(path))` 而不濾除資料夾項目,第 1 層有子資料夾時,第 1 層列舉與窮舉列舉都於讀取該資料夾項目時失敗(EISDIR),只看結果分不出層數;替身只攔截 `fdDwCurrent` 與 `fdDwAttime` 之下之路徑、對資料夾回傳固定 JSON 使讀取不中斷,其餘委託原函數,測試後以 `mock.restore()` 還原。`src` 以 `fs.readFileSync(...)` 呼叫(非具名匯入),替身才攔得到。
- 修前版對 wsemi 1.9.80 之測試為紅(`invalid opt: must be an object`);取法:`git show HEAD:<檔>` 寫入 `./tmp/` 之鏡像根,以鏡像根為工作目錄跑 mocha。變異/修前鏡像根跑 mocha 建議加 `--exit`(失敗案可能使假伺服器未關而不退出)。

## 2. 依賴改為單項失敗不中止本輪後之測試(2026-11-28,Gitea #216)

- 單項 `funAdd` 拋錯之事件序列:`error` 之後多 1 筆 `warn` `fail-items-stage-main`,不再有 `cancel-stage-main`、`cancel-stage-beforeEnd`,console 只剩該項之錯誤。取消事件與取消訊息只在階段層級錯誤出現,以 `funDownloadEqs` 拋錯可重現;改寫斷言時另留一組階段層級錯誤之案,取消路徑才仍有測試。
- 重試行為以下列觀察:預設 `funDownload`／`funGetCurrent` 下讀 `fdDwCurrent` 內各 `<id>.json`,預期 hash 為完整數據 JSON 之 md5。預設 `funDownload` 反轉前先複製 `funDownloadEqs` 回傳之陣列(R-OPT-08,1.0.124 以前為就地反轉),測試可重用同一陣列。
- 只改依賴版本時之「舊行為紅」:`npm pack <套件>@<舊版>` 解到 `./tmp/` 鏡像根之 `node_modules/<套件>/`(只放要換回之套件,其餘相依向上解析至本庫),以鏡像根為工作目錄跑 mocha。

## 3. wsemi 檔案函數回傳 `{ error }`,預設處理函數須檢查(2026-11-29,Gitea #216 下游配合)

- `fsCopyFile`、`fsCopyFolder`、`fsCleanFolder`、`fsCreateFolder`、`fsDeleteFolder` 失敗時回 `{ error }` 不拋錯;`fsTreeFolder` 拋錯、`fsGetFileBasicHash` reject。排程器只把拋錯或 reject 之項列為失敗,不檢查回傳即「靜默成功」,重試機制無效。
- 後果最重者在階段函數:複製 `fdDwCurrent` 至 `fdDwAttime` 失敗時,本次下載未含之舊項會被比對判為「刪除」,預設 `funRemove` 刪掉其結果(修前測試實測);清空 `fdDwAttime` 失敗時殘留之舊 hash 檔被當成新增項。故階段函數失敗須拋錯取消本輪。
- `funModify` 之備份須先判斷舊結果資料夾存在:不存在時 `fsCopyFolder` 回 `{ error }`,照檢查即該項每輪失敗而永遠無法更新(同日起預設函數改為先寫後清、不備份,見第 5 節)。
- **互為備援之檢查要各有只有它抓得到之案**:建立資料夾失敗時,其後之清空與複製多半也失敗,單拿掉建立檢查測不出;以替身讓 `mkdirSync` 對該路徑只拋一次(其後清空會自行補建而成功)即可分辨。
- **製造檔案失敗之法**:真實檔案系統可用「以檔案占住資料夾位置」「不寫來源檔」;「刪除或寫入被拒」在 Windows 難以決定性製造(Node 開啟中之檔仍可刪、唯讀檔亦可刪),改以 `mock.method(fs, …)` 對指定路徑拋錯(wsemi 注入 Node 之 `fs` 物件,替身攔得到)。備份目的位置須在 `funAfterStart` 清空 `fdResultTemp` **之後**才占住,可寫在 `funDownloadEqs` 內(備份與 `fdResultTemp` 同日移除,R-FSE-06)。
- 目錄連結:wsemi 之 `fsIsFolder` 對 junction 回 `false`,`fsCleanFolder`／`fsCreateFolder` 對 junction 回 `{ error }`;改為檢查後,`fdResultTemp` 或 `fdResult/<id>` 為連結之使用方式由「看似成功」變為失敗(已寫入 README)。

## 4. 預設 funRemove 對「不是實體資料夾」之項目(2026-11-29,R-FSE-04)

- **拿掉守衛直接檢查 `fsDeleteFolder` 不夠**:`fsExists`、`fsDeleteFolder` 以 `statSync` 跟隨連結,目標已不存在之連結(含指向檔案、指向自身之 junction)被當成不存在,`fsDeleteFolder` 回 `success` 而連結仍在;同一路徑 `fsCreateFolder`、`fsCleanFolder` 則回 `{ error }`(wsemi 1.9.84 實測)。判斷「路徑上有無項目」用 `fs.lstatSync`。
- Windows 無開發人員模式且非系統管理員時,`fs.symlinkSync` 之 `file`、`dir` 型回 `EPERM`,`junction` 不需權限(非 Windows 平台忽略型別而建一般符號連結);符號連結案以 `this.skip()` 略過,本庫尚未於可建立符號連結之機器執行過。
- **測試輔助之讀取不可經過被替換之 `fs` 函數**:`end` 事件回呼內讀結果資料夾,若 `lstatSync` 替身仍在作用,回呼內拋錯使 Promise 永不結束,修前紅以逾時呈現而非斷言失敗;輔助讀取改用替換前取得之原函數。結果資料夾內可能有懸空連結時,輔助讀取用 `lstatSync`(`statSync` 拋 `ENOENT`)。

## 5. 結果檔先寫後清(2026-11-29,R-FSE-03)

- 逐位元組之原子取代:`wsemi` 之 `fsWriteTextAtomic` 寫入 utf-8 文字(非 utf-8 位元組會改變)、`fsRenameFile` 拒絕覆蓋既有檔,故曾自寫「`fsCopyFile` 複製到同資料夾之暫存檔再 `fs.renameSync` 取代」;暫存檔須同資料夾(跨磁碟 `rename` 失敗)。晚於 1.0.124 之版本改用 `wsemi` 之 `fsCopyFileSafe`(同作法,另有占用重試)。其改名重試使「只拒絕一次」之替身不再造成失敗,模擬改名失敗須持續拒絕,並以呼叫次數 4(首次加重試 3 次)確認重試用盡。
- NTFS 上 `rename` 覆蓋僅大小寫不同之既有檔後,列舉得到的是新指定之名稱(Node 24 實測),故清舊檔可用名稱比對;仍先確認列舉含新結果才刪,以免任一檔案系統落地名稱不同時刪掉新結果。
- **模擬寫入中途失敗**:替身 `fs.copyFileSync` 先對目的路徑寫出部分內容再拋錯,可同時驗出「直接覆寫目標檔」與「暫存檔未清」;只拋錯不寫內容時兩者皆測不出。
- 本機(Windows、Node 24)之 `fs` 對尾端為點或空白之名稱照字面處理(建立、列舉、遞迴刪除、`rename` 皆只動該名稱本身)。

## 6. 移除選項 fdResultTemp(2026-11-29,R-FSE-06)

- 建構器一律以自身之包裝函數向排程器傳 `funAfterStart`、`funBeforeEnd`,故本庫不提供這兩個函數時 `proc-callfun-afterStart`、`proc-callfun-beforeEnd` 事件照常發出(`w-dwdata-builder` 1.1.47)。
- 驗「不建立預設資料夾」:原預設為相對工作目錄之路徑,測試以 `process.chdir` 至空夾具(其他路徑改絕對路徑)觀察,避免動到本庫根之既有資料夾;修前紅亦以鏡像根為工作目錄跑,改前程式之相對預設落在鏡像根內。

## 7. 名稱、包含關係與資料夾判定改用 wsemi(2026-11-29,排程第 725、728、731 項下游,R-FSE-05、R-FSE-07、R-FSE-08)

- **升級依賴前先把舊版相依整份留作對拍基準**:`wsemi`、`w-dwdata-builder`、`w-data-scheduler` 之 `src`(`wsemi` 另含其 `node_modules`)複製到鏡像根之 `node_modules/`,舊 `src` 與舊測試亦放入;裸名匯入自鏡像根向上解析,其餘相依落到本庫。測試以 `import w from 'wsemi'` 取用者走套件之 `main`(`dist/wsemi.umd.js`),只複製 `src` 時須另以 `npm pack wsemi@<舊版>` 取 `dist`。
- **`isFileName` 只收字串、有限數字與 bigint**,本庫先以樣板字串字串化再傳入,布林、`null` 等主鍵值之行為才與改前相同(比對階段本即拒收該類值)。
- **升級連帶之行為改變不只明定者**:以整棵夾具樹＋事件＋錯誤＋console 之新舊對拍(情境含工作資料夾為連結、掛載點型連結、被檔案占用、硬連結)找出:任務狀態夾不可用時整輪中止、`fdDwAttime`／`fdDwCurrent` 為掛載點型連結時取消本輪、懸空等連結之結果位置不再帶錯誤碼、`fdDwCurrent` 內硬連結檔不再寫穿。
- **掛載點型目錄連結**(`mountvol <磁碟>\ /L` 取磁碟區 GUID,`fs.symlinkSync(guid + 其後路徑, fp, 'junction')`,不需系統管理員):`lstat` 回報資料夾、`Dirent.isSymbolicLink()` 為 `true`、`unlinkSync` 回 `EPERM`、`rmdirSync` 只移除連結。Node 24 之 `rmSync` 遞迴刪除亦只移除連結,故「改回以 `lstat` 判資料夾」之變異在結果上看不出,測試須觀察對該連結沒有遞迴刪除呼叫。`wsemi` 之第二道只認「實際位置之上層不等於所在資料夾之實際位置」者,指向目標與連結同在一資料夾者不判出——夾具之指向處須放在他層。
- **「只失敗一次」之 `fs` 替身會因依賴改變呼叫順序而失效**(新版 `fsIsFolder` 先 `lstat` 後 `stat`):描述「無法讀取」之案改用持續拋錯之替身。同一函數建多個 `mock.method` 替身時,須反序還原。
- 注入平台:`Object.defineProperty(process, 'platform', { ...原描述子, value })`(該屬性 `configurable`),`isFileName` 於呼叫當下讀取;非本機規則下之寫入以替身攔下,斷言不依賴實際檔案系統對各字元之處置。
- `isPathInside` 在單一名稱已成立時只剩磁碟代號相對路徑(如 `C:` 而工作目錄非磁碟根)與含 NUL 之資料夾寫法有差;前者之測試以替身攔下一切建夾與寫檔,且不設 `fdDwAttime` 版(清空階段會作用於工作目錄)。

## 8. 建構器與排程器升版:任務狀態夾改於建構期拒絕(2026-11-29,`w-dwdata-builder` 1.1.49、`w-data-scheduler` 1.0.80,R-FSE-08)

- 建構期拒絕之對外形態:本庫工廠函數是 `async`,呼叫不同步拋錯,回傳之 Promise reject;無事件物件、無任何 `srLog` 呼叫。測試先取回傳值確認是 Promise,再取其拒絕原因斷言,之後以短觀察窗確認沒有下載與紀錄(否定斷言)。
- **README 之破壞性變更要以「已發布版之配置」對「本次最終配置」整批對拍核對**:只比對「本輪改動前後」會漏掉前一輪升版帶來、情境清單沒涵蓋的改變(任務紀錄檔損壞或無法寫入由忽略變為該項失敗,即是補情境後才發現)。作法:`git archive HEAD src` 解到鏡像根,舊版相依(`npm pack` 取舊版、升級前複製之副本)放其 `node_modules/`,同一批情境各跑兩側。
- 建構器 README 對任務狀態夾之描述仍是排程器 1.0.79 之行為,依賴之行為以實跑為準。

## 9. 時間欄位改為不依主機時區(2026-12-03,排程第 846 項,R-TIME-01～04)

- 改前以 `dayjs(originTime)` 依主機時區解析再 `format`:牆鐘時刻照舊而偏移取主機者,在 UTC 主機上 `time` 指向晚 8 小時之瞬間;主機時區之夏令空窗與整日跳過(Pacific/Apia 2011-12-30)連 `timeTag` 也改變;不存在之日靜默進位、壞字串得 `Invalid Date`;年份 0000～0099 被對映為 19xx。
- 來源與輸出同一時區時不需任何時區換算:以文字改寫並用 `wsemi` `istime`(不經本機時間)驗日曆即可,不必引入 dayjs 之 `utc`、`timezone` 外掛(`extend` 會改全域 dayjs)。
- **以子行程帶 `TZ` 測時區**:Git Bash 以 `TZ=Asia/Taipei node …` 啟動時,含斜線之值不會傳到原生程式(行程內 `process.env.TZ` 為 `undefined`,實際仍是主機時區,看似通過);須由 node 之 `spawnSync` 以 `env` 傳入,並由子行程回報 `getTimezoneOffset()` 作鑑別前提。
- 不連網測下載解析:子行程內把全域 `fetch` 換為替身(`downloadEqs` 於呼叫時取全域 `fetch`),另斷言替身被呼叫次數等於下載次數。
- 改寫法使紀錄內容改變時,預設 `funDownload` 以整筆 JSON 之雜湊比對:非 UTC+8 主機升版後首輪各判為變更一次(以改前、改後 `src` 接續跑同一批資料夾實測;台北時區主機 `[add,modify,same]=[0,0,1]`、UTC 主機 `[0,1,0]`)。
- **新增拋錯點放在既有欄位檢查之後**:放在前面時,原本即因他欄位拋錯之紀錄改報新訊息(非日期之公開行為改變)。
- 時分秒各欄超界要各有一筆無效值;只測時、分超界時,「驗證前把秒改成 00」之錯誤實作全綠。

## 10. wsemi 1.9.105 改變 `lstat` 遭拒之語意(2026-12-07,排程第 980 項,R-FSE-03、04、09)

- `fsIsFile`／`fsIsFolder` 於 `lstat` 遭拒時由「`stat` 成功即拋 `lstat` 之錯」改為回 `false` 且不再呼叫 `stat`;`fsExists` 未改(仍退回 `stat`,兩者皆拒才回 `false`)。紅掉之案,紅因是掛在 `fs.statSync` 之替身從未被呼叫——「替身須實際被呼叫」之前提斷言才使它紅而非假綠。
- 只修紅案不夠:以替身對指定路徑「第 k 次 `lstat` 起拒絕」(單次與持續、含或不含 `stat`)逐一掃描,另找到三條靜默路徑——`funRemove` 列成功而結果仍在、`funAdd`／`funModify` 在讀不到之位置照寫、`fsTreeFolder` 回空清單使舊項結果被刪。
- 清單複核只在清單為空時做:有項目之清單本身即證明讀得到,正常流程之額外成本只在空夾。
- `fs.lstatSync` 替身亦影響依賴內部之呼叫,掃描序號跨越本庫與依賴;斷言寫不變式(不刪、不假成功、排除後下輪成功),不寫死「第幾次」,依賴改呼叫順序時才不致失效。

## 11. 選項檢測、資料夾關係、下載逾時(2026-12-23,to1098,R-OPT-01～07)

- **新清單為空即取消本輪**(`no data`):要測「缺少之項被移除」,自訂 `funDownload` 須回傳另一筆非空清單,否則移除路徑根本不會走到,斷言全綠而無意義。
- 安裝中之 `w-data-scheduler` 1.0.103 對缺少之項立即呼叫 `funRemove`,`timeToleranceRemove` 只延後任務狀態之刪除;「結果資料夾仍在」之斷言於改前改後皆紅,只能斷言 `fdTagRemove/<id>` 之有無。以依賴之原始碼確認行為後才寫斷言。
- 加上資料夾關係檢測後,既有以磁碟代號相對路徑(`C:` 即工作目錄)之案改為合法地被拒:工作目錄含其他工作夾。該類案須自建專用 cwd。
- 指向檔案之 junction 經 `fsIsPathOverlap`(解析實際位置)即拋錯,訊息為「real location」那一條,不是建夾失敗那一條。
- `strictPath` 一併拒收含 NUL 字元之資料夾,原先逐項才失敗之缺口隨之消失。
- 啟用刪除防抖(`timeToleranceRemove` > 0)時排程器每輪多約 1 秒:把預設值改成大於 0 會讓大型測試檔累積超過時限,看似卡死(變異測試逾時)實為變慢。
- `mutcheck --rerun` 之處置欄以最後一次為準:診斷用之重跑會覆寫先前結果,定案之重跑放最後。
- `fetch` 逾時以替換 `AbortSignal.timeout`(記下毫秒數、回傳短時限)驗證,正式碼之 60 秒不為測試改短;本機夾具伺服器以 `fetch` 替身把固定網域改指向本機,不連外。
- **變異測試前每個呼叫本套件之測試檔都要有斷網守門,不只新寫的檔**:新測試檔有 `fetch` 替身,既有檔只靠 `funDownloadEqs`;變異「不讀 `opt`」使它失效而退回預設下載,對官方網址帶假 token `test-token` 發請求,並清掉工作目錄下預設之 `_dwAttime` 再由 `_dwCurrent` 複製。守門為 `test/tools/netGuard.mjs`(R-TEST-01)。驗法:在 `./tmp/` 之複本植入該變異,以 `--import` 預載記錄非本機 `fetch`。

## 12. 數據檔讀寫、下載失敗、主鍵值規則(2026-12-29,to1796,R-FSE-10～13、R-OPT-10、R-DW-01～05、R-DOC-01)

- **名稱判定須與輪末搬移者同寬**:逐項函數之規則寬於建構器搬移時之規則,會得到「該項列為成功、結果已寫入,而 `fdDwCurrent` 之更新被略過」,其後每輪重做。以「各式主鍵值凡列為成功者皆進入 `fdDwCurrent` 且下輪無差異」一案釘住,不逐字元對照兩邊規則。
- 沒有差異之輪建構器不同步 `fdDwCurrent`,有失敗項之輪只逐項搬移:`fdDwCurrent` 內之其他項目與無效數據檔只在「有差異且全部成功」之輪清除。說明文件與測試不得寫成每輪清除。
- 排程器比對整筆內容(主鍵與雜湊以外之欄位亦算),自訂 `funDownload` 多帶欄位時,`funGetCurrent` 之對應項須帶同樣欄位才判為相同。
- 預設 `funDownload` 保留本次下載未含之舊項,刪除只在自訂 `funDownload` 時發生:對拍情境只用預設函數時刪除筆數恆為 0。**對拍先印各類筆數(新增、變更、刪除、相同、失敗、取消),為 0 者即是沒走到之路徑**,0 處不同不算數。
- 對拍工具以一般物件作字典而主鍵值含 `constructor`、`toString` 時,夾具取到原型函數,兩版皆取消而訊息不同,看似行為差異;夾具字典亦須無原型。
- 任務紀錄檔之值為 base64 之 JSON(含主鍵值):主鍵值型別改變時,文字正規化比不出相等,須先解碼。
- 主鍵值型別改變(數字改字串)另以「舊版跑一輪、新版接續」驗首輪無差異,只比兩版各自從空白開始不夠。
- `URLSearchParams` 對不成對之代理字元改以替代字元編碼,`encodeURIComponent` 則拋原生 `URIError`:以外部值組網址而訊息須固定者用前者。
- **本機平台看不出差異之防護,改斷言「交給底層函數之引數」**:`fsGetEntryKind` 於 Windows 另核對實際位置,`lstat` 是否跟進尾端斜線在結果上沒有差別,拿掉路徑正規化仍全綠;改以替身計次「帶尾端斜線之路徑不得交給 `lstat`」才轉紅。
- `each` 之回呼回傳 `false` 會提前結束走訪:「略過此項」之測試須含名稱排在數據檔**之前**之項目,全排在後者時測不出其後之數據檔被漏讀。
- 機械變異檢查用逐行程模式,不用單一行程模式:`unit-opt` 之警告案依賴 `wsemi` 模組內「只警告一次」之狀態,同一行程內重跑必紅,各批作廢後反較慢。測試檔以快而涵蓋廣者排前(`unit-id`、`unit-download`、`unit-current`),`unit-fsError`、`unit-originTime` 排最後,並於第一個紅案即停。
- 訊息表之測試:表列字樣逐列實跑比對,另斷言「表與案一一對應」,否則表多列或少列時仍全綠。

## 13. 回應內容不合之代碼、換用建構器之共通處置(2026-12-31,tq1984,R-DW-01～05、R-FSE-05、R-FSE-10、R-FSE-13)

- **`isearr` 不等於「不是空陣列」**:只有一筆 `{}` 或 `null` 之陣列亦回 `false`,錯誤會報成「沒有清單」而不是「紀錄缺必要欄位」。要判空陣列時用 `isarr` 與長度。
- **lodash `get` 之預設值只用於 `undefined`**:選填欄位為 `null` 時取到 `null`,再經字串轉換即不是空字串;取選填欄位一律 `?? ''`。
- **數值欄之判定要排除能轉成數字而不是該類數值者**:`isnum` 收 `Infinity` 與 `'0x10'`,規模改用只收有限十進位數字之 `isenum`。
- **同一類失敗之各分支要逐一帶 `code`**:只在 HTTP 與連線失敗帶代碼,使用端仍得以訊息字樣判斷內容不合者;由訊息表之測試逐列斷言 `code` 才不會漏。
- **原由本庫兜住而下層已改為取消之情形,行為會由「部分完成」變成「整輪取消」**:自給 `funDownload` 而 `fdDwCurrent` 第 1 層有連結者,舊版每輪重複呼叫逐項函數、結束前才失敗,新版於讀取即取消。這類改變寫入 README 並以專案測試釘住,不納入新舊對拍之相等範圍。
- 說明文件所寫之訊息與錯誤碼要在本機造出該情形實跑一次再寫:結果夾位置為指向不存在處、指向檔案、指向自身之 junction,三者之代碼相同,與字面推測不同。

## 14. 取消不讀取之本文、路徑定案(2027-01-01,dw2080,R-DW-01、R-OPT-10、R-OPT-11)

- **收尾動作不得排在回報之前等待**:取消回應本文之 Promise 要等對端或傳輸層配合,`await` 它即讓錯誤回報受制於對端。收尾一律發出而不等待,並接住其拋錯與 reject;測試令替身之取消永不完成、被 reject、同步拋錯,三者皆須照常得到原錯誤。
- **驗連線確實由本端關閉,看伺服器端之關閉事件**,不看用戶端之回傳:只看回傳時,拿掉取消仍全綠。
- **錯誤是否帶 `httpStatus` 依「失敗發生在收到狀態碼之前或之後」分**,不依錯誤種類分:逾時與斷線兩類在兩個時點都會發生,四格各一案。
- **路徑先定案後,原以磁碟代號資料夾造出之「組出之路徑不在資料夾內」即走不到**:該判定保留為防護時,規則須寫明其只見於取不到工作目錄之情形,測試改驗定案後之落點。
- 相對路徑之測試以子行程於呼叫後切換工作目錄,乙夾須放同名資料夾與同名項目,並斷言乙夾不變;乙夾為空時看不出改前會清空與刪除他處之資料。
