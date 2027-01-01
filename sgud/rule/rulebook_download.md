# w-dwdata-tweqod 規則帳本:下載氣象署數據與說明文件之訊息表

> 本檔為 `sgud/rule/rulebook.md` 之分冊;格式與用法同主檔,現況見 `sgud/state/state.md`。
> 與同類下載建構套件同形之處(數據檔之讀取、資料夾為連結之拒絕、訊息寫法)以主檔 R-FSE-02、05、10、11、13 與 R-OPT-10 之訊息為準。

## 1. 下載氣象署數據(`src/downloadEqs.mjs`)

> 盤點指令:`git grep -n "fetch(" -- src` 僅 `src/downloadEqs.mjs` 1 處;`git grep -nE "console\." -- src` 除註解外僅 `src/WDwdataTweqod.mjs` 之 `warnSrLogFail` 1 處(受 `useShowLog` 控制);`git grep -nE "\|\|" -- src/downloadEqs.mjs` 只有清單是否為空陣列之判斷 1 處(0 為有效值,不以真假值判缺漏);`git grep -nE "new Error\(|genErr\(" -- src/downloadEqs.mjs` 之 9 處皆為固定字面且為 `genErr`(皆有 `code`)。

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-DW-01 | 下載失敗**一律 reject 固定訊息之 `Error`**,不帶網址、授權碼、原錯誤訊息與 `cause`,不 resolve `undefined`:逾時(`AbortSignal.timeout(60000)`,含回應本文之讀取)`failed to download data: timeout`,`code` 為 `E_TIMEOUT`;連線或本文讀取失敗 `failed to download data: connection failed`,`code` 為系統錯誤碼,沒有者 `E_NETWORK`;收到狀態碼之後才逾時或斷線(讀取本文失敗)者,兩者皆另帶 `httpStatus`,收到之前失敗者不帶;非 2xx `failed to download data: unexpected http status`,`code` 為 `E_HTTP`、`httpStatus` 為狀態碼,不讀取之本文以 `pm2resolve(() => res.body?.cancel())()` 取消而**不等待**(取消未完成、失敗或沒有本文皆不影響錯誤之回報);不是 JSON `failed to download data: response is not valid json`,`code` 為 `E_RESPONSE`、`httpStatus` 為狀態碼。回應內容不合(R-DW-03)者 `code` 亦為 `E_RESPONSE`,不帶 `httpStatus`。`error` 事件由排程器帶出 `code` 與 `httpStatus`。經預設 `funDownload` 時取消本輪(`msgCancel` 之語意不變) | `test/unit-download.test.mjs`(本機夾具伺服器、`fetch` 與 `AbortSignal.timeout` 替身,不連外):各類失敗之訊息、代碼與自有屬性;非 2xx 時連線由本端關閉、取消永不完成、被 reject、同步拋錯、沒有本文;經本套件執行時事件、紀錄與 console 不含授權碼與網址 | 已做 |
| R-DW-02 | 授權碼(`token`)去除前後空白與檔首標記後,以 `URLSearchParams` 編碼放入網址;只由英數與連字號組成者之網址逐字不變。不用 `encodeURIComponent`(不成對之代理字元會拋出原生錯誤)。授權碼不得出現於任何錯誤、事件、紀錄與 console | 同檔:一般授權碼之網址逐字比對;含空白、換行、檔首標記、`&`、`#`、`%`、非 ASCII、不成對代理字元各案 | 已做 |
| R-DW-03 | 只讀 `records.Earthquake`(氣象署自 2023-01-03 起之格式),不支援較舊之欄位;不是陣列或為空陣列者(不用 `isearr`:只有一筆 `{}` 或 `null` 時亦回 `false`)拋 `無法取得顯著有感地震之earthquake數據`,紀錄缺必要欄位者拋 `無法取得originTime`、`無法取得magnitudeType`、`無法取得magnitudeValue`,皆不回顯值,`code` 皆為 `E_RESPONSE`。規模須為十進位之有限數字(`wsemi` `isenum`,數字字串亦可;`Infinity`、`0x10` 之類視為缺漏)。規模、深度、經緯度為 `0`、`-0`、`'0'` 者為**有效值**(輸出 `'0'`);缺漏(`undefined`、`null`)之選填欄位(編號、內容、深度、位置、經緯度)為空字串 | 同檔:清單欄位各種不符;必要欄位各種缺漏;只有舊格式欄位之紀錄;各數值欄位之 `0`、`-0`;選填欄位缺漏 | 已做 |
| R-DW-04 | 預設 `funDownload` **先下載成功才清空 `fdDwAttime`**:下載失敗(含自訂 `funDownloadEqs` 拋錯)時七個資料夾之內容皆不變 | 同檔:各類失敗後之整棵夾具樹不變;自訂 `funDownloadEqs` 拋錯 | 已做 |
| R-DW-05 | `downloadEqs` 不輸出至 console;預設下載流程之輸出只來自建構器與 `warnSrLogFail`,一律依 `useShowLog`。任何情形不輸出整份回應或整筆原始紀錄 | 同檔:`useShowLog` 為 `false` 時 console 無輸出;為 `true` 時不含授權碼、網址、回應本文與原始紀錄 | 已做 |

## 2. 說明文件之訊息表(`README.md`)

| 條號 | 規則 | 判準 / 對應測試 | 狀態 |
|---|---|---|---|
| R-DOC-01 | README〈建立時之拒絕訊息〉與〈執行中之錯誤訊息〉列出實際字樣(後者含 `w-dwdata-builder` 讀取前次數據與判定主鍵值時所拋者);增刪或改寫 `src` 之訊息時同時改表。資料夾路徑含純空白之一段者為 `invalid opt.<鍵名>: must not contain a blank path segment` | `test/unit-readme.test.mjs`:前表逐列實跑比對字樣,表與案須一一對應;後表與 `src` 及所裝之 `w-dwdata-builder` 內之固定訊息互相一致;〈用法〉範例之結果物件與結果檔與實跑相同 | 已做 |
