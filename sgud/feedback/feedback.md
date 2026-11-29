# w-dwdata-tweqod 回饋

> 任務中發現之自有套件、全域技能、全域設定之調整與抽提提案;只增不改,處置結果另記一列。

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-11-28 | 自有套件 | `w-dwdata-tweqod` 之預設 `funAdd`／`funModify`／`funRemove` | 不檢查 wsemi 檔案函數(`fsCopyFile` 等)回傳之 `{ error }`:檔案操作失敗時該項仍列為成功、進 `fdDwCurrent`,依賴新增之「失敗項下輪重試」對預設函數無效。建議檢查回傳值,有 `error` 即拋出;以同類寫法實作預設處理函數之下載建構套件建議一併盤點(本輪未查他套件) | `src/WDwdataTweqod.mjs` 之 `funRemoveDef`、`funAddDef`、`funModifyDef`;實測:預設 `funAdd` 之複製來源檔不存在時,本輪結果 `success.add` 含該項、`failed` 為空、無 `warn`／`error` 事件、`fdResult` 內無檔 |
| 2026-11-28 | 自有套件 | `w-dwdata-tweqod` 之 `funDownloadDef` | 以 lodash `reverse` 就地反轉使用端 `funDownloadEqs` 回傳之陣列,使用端重用同一陣列(如快取)時其順序逐輪被翻轉。建議先複製再反轉 | `src/WDwdataTweqod.mjs` 之 `funDownloadDef`(`eqs = reverse(eqs)`);讀碼,未另以測試觀察 |
| 2026-11-29 | 自有套件 | `w-dwdata-tweqod` 之預設處理函數(2026-11-28 第 1 列之處置) | 已處理:預設處理函數檢查回傳之 `{ error }` 並拋出固定訊息之錯誤(規則帳本 R-FSE-01～03),未發布 | `test/unit-fsError.test.mjs` |
| 2026-11-29 | 自有套件 | `w-dwdata-tweq`、`w-dwdata-tweqmp`、`w-dwdata-ftp` 之預設處理函數 | 同形:`fsDeleteFolder`、`fsCleanFolder`、`fsCopyFolder` 之回傳未檢查,失敗列為成功。建議比照檢查並拋出(`funModify` 之備份須先判斷舊資料夾存在) | 讀碼(未實跑):tweq `src/WDwdataTweq.mjs:276,304,320`;tweqmp `src/WDwdataTweqmp.mjs:326,347,372,383,398,404`;ftp `src/WDwdataFtp.mjs:438,498,520` |
| 2026-11-29 | 自有套件 | `wsemi` `fsTaskCp`,及建立任務狀態資料夾之 `w-data-scheduler`、`w-dwdata-builder`、本庫 | `fsTaskCp` 之 `set`／`remove` 吞掉寫檔錯誤(讀檔失敗亦當成空物件,下次寫入覆寫整檔),任務狀態資料夾建立亦不檢查回傳:任務狀態未寫出而各項照列成功,排程器之「更新任務狀態失敗」分支接不到。建議 `fsTaskCp` 回報寫入失敗(拋錯或回 `{ error }`) | `wsemi` 1.9.84 `src/fsTaskCp.mjs:229-246`;本庫實測:`fdTaskCpSrc`／`fdTaskCpActualSrc` 位置被檔案占用時,兩輪皆列成功、無 `error` 事件 |
| 2026-11-29 | 自有套件 | `wsemi`(抽提候選) | 「`{ error }` 之結果物件轉為固定訊息、帶系統錯誤碼之拋錯」於多個下載建構套件需各寫一份;建議提供共用函數 | 本庫 `src/WDwdataTweqod.mjs` 之 `chkFsResult` |
| 2026-11-29 | 全域技能 | `role-coder-for-validate` 之自有套件使用界線掃描 | 建議增列掃描規則:`wsemi` 回傳 `{ error }` 之檔案函數,其回傳值未被使用之呼叫(敘述式呼叫)列為待判讀;本掃描目前判本庫「必修 0、待判讀 0」,抓不到此形狀 | 同一形狀見於本庫與上列 3 套件 |
| 2026-11-29 | 自有套件 | `wsemi` `fsExists`／`fsExistsCore`、`fsDeleteFolder`(及 `fsDeleteFolderSafe`) | 目標已不存在之連結被當成不存在(以 `statSync` 判斷;`fsExists` 之說明寫「判斷是否為檔案或資料夾或符號連結」):`fsDeleteFolder` 回 `success: 'folder does not exist: …'` 而連結仍在,同一路徑 `fsCreateFolder`、`fsCleanFolder` 回 `{ error }`,行為不一致。建議有無項目改以 `lstatSync` 判斷,懸空連結比照其他非資料夾回錯誤。版本基準 1.9.84(本庫所裝;最新版未查,提報前須先確認) | Windows、Node 24 實測懸空 junction(`fsExists` false、`fsDeleteFolder` success、連結仍在);`src/fsExistsCore.mjs`、`src/fsDeleteFolderCore.mjs`;`fsDeleteFolderSafe` 為讀碼同形、未實跑 |
| 2026-11-29 | 全域技能 | `role-coder-for-test`(替身與事件回呼) | 建議增列:以 `fs` 替身模擬失敗時,同一行程內之測試輔助讀取(尤其事件回呼內者)也會經過替身,回呼拋錯使等待之 Promise 永不結束,修前紅或變異以逾時呈現而非斷言失敗;輔助讀取應用替換前取得之原函數 | 本庫 `test/unit-fsError.test.mjs` 之 `lstatOri`;首版修前紅 1 案以 60 秒逾時呈現 |
| 2026-11-29 | 全域技能 | `role-coder-for-test` 之 `references/pre-red-baseline.md`(修前版之危險輸入) | 現列懸置、耗盡記憶體、真實外部呼叫三類;建議增列「會刪除或覆寫檔案者」:修前紅與變異執行前先推演舊行為之最壞落點,夾具多層巢狀使其仍在該案之測試資料夾內;事件回呼內之輔助讀取須容忍資料夾已不存在,否則以逾時呈現而非斷言失敗 | 本庫測試輔助 `readFiles`;本輪首次修前紅有案以 60 秒逾時呈現,補容忍後皆為斷言失敗 |
| 2026-11-29 | 自有套件 | `wsemi`(抽提或擴充候選) | 缺「逐位元組之原子取代」檔案函數:`fsWriteTextAtomic` 只寫 utf-8 文字、`fsRenameFile` 拒絕覆蓋既有檔;下載建構套件要「先寫成功再替換」須各自組合。建議提供複製至暫存檔再 `rename` 覆蓋之函數(失敗清暫存、占用類錯誤可重試) | `wsemi` 1.9.84 `src/fsWriteTextAtomicCore.mjs`、`src/fsRenameFileCore.mjs:57-62`;本庫 `src/WDwdataTweqod.mjs` 之 `replaceFile` |
| 2026-11-29 | 全域技能 | `role-command-windows`(路徑與檔案 I/O) | 建議增列:以外部資料作為單一檔名或資料夾名時,Windows 上除分隔字元、`.`、`..` 外亦須拒冒號(冒號在 NTFS 名稱中另有語意),僅以 `path.relative` 判斷位於基準夾內不足;判定函數以平台參數注入以便跨平台測試 | 本庫 `src/isItemName.mjs`、規則帳本 R-FSE-05 |
| 2026-11-29 | 自有套件 | `w-data-scheduler`、`w-dwdata-builder` 以主鍵值組檔案路徑之處 | 對主鍵值之檢查寬於本庫(R-FSE-05),建議比照本庫之單一項目名稱判定(含 Windows 之冒號條件)。本庫預設處理函數對不符之項先拋錯,讀碼推斷不進入該等路徑;使用端自訂處理函數之情形未實測 | `w-data-scheduler` 1.0.78、`w-dwdata-builder` 1.1.47(本庫所裝;最新版未查,提報前須先確認),讀碼 |
| 2026-11-29 | 自有套件 | `wsemi`(抽提候選) | 「外部值可否作為基準資料夾內之單一項目名稱」之判定(單一名稱、嚴格位於基準夾內、Windows 另拒冒號、平台以參數注入)於下載建構類套件各寫一份;符合多套件共用,建議由 `wsemi` 提供 | 本庫 `src/isItemName.mjs`;`w-dwdata-ftp` 之同名判定(`src/chkServerName.mjs`) |
