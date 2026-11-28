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
