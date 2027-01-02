# w-dwdata-tweqod
A downloader for earthquake data from Taiwan CWA OpenData.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-tweqod.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqod) 
[![license](https://img.shields.io/npm/l/w-dwdata-tweqod.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqod) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-tweqod.svg)](https://npmjs.org/package/w-dwdata-tweqod) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-tweqod.svg)](https://npmjs.org/package/w-dwdata-tweqod) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-tweqod.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-tweqod)

## 定位
下載臺灣中央氣象署開放資料之顯著有感地震報告並驅動任務

## 何時用 / 不適用
- 適用:以氣象署開放資料平臺之 API token 取得顯著有感地震報告(E-A0015-001),只處理新增與變更之地震
- 適用:原始紀錄常有變動而頻繁觸發時,以 `keepAllData: false` 只比對時間、規模、深度、位置等欄位
- 適用:累積保存歷次取得之地震(預設下載函數下,來源清單不再列出之舊地震不會判為刪除)
- 不適用:小區域有感地震報告(只取顯著有感地震)
- 不適用:指定日期區間回查歷史地震,請用 w-dwdata-tweq
- 不適用:各測站之 PGA 數值資料,請用 w-dwdata-tweqmp
- 不適用:刪除須延後確認者(偵測到缺漏之當輪即呼叫 `funRemove`,預設者即刪除該項之結果資料夾;`opt.timeToleranceRemove` 只延後移除觸發任務紀錄,見 w-data-scheduler 之 README〈何時用 / 不適用〉)

## API 一覽
<!-- wpt:api:start files=WDwdataTweqod.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WDwdataTweqod | token, [opt], [opt.keepAllData], [opt.fdTagRemove], [opt.fdDwStorage], [opt.fdDwAttime], [opt.fdDwCurrent], [opt.fdResult], [opt.fdTaskCpActualSrc], [opt.fdTaskCpSrc], [opt.srLog], [opt.useShowLog], [opt.funDownloadEqs], [opt.funDownload], [opt.funGetCurrent], [opt.funAdd], [opt.funModify], [opt.funRemove], [opt.timeToleranceRemove], [opt.debug], [opt.funLog] | 基於檔案之下載台灣氣象署OpenData地震數據與任務建構器 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-dwdata-tweqod
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-dwdata-tweqod/blob/master/g.mjs)]
```alias
import fs from 'fs'
import _ from 'lodash-es'
import w from 'wsemi'
import WDwdataTweqod from './src/WDwdataTweqod.mjs'

let j = fs.readFileSync('../_data/settings.json', 'utf8')
let st = JSON.parse(j)
let token = _.get(st, 'token')

//fdTagRemove
let fdTagRemove = `./_tagRemove`
w.fsCleanFolder(fdTagRemove)

//fdDwStorage
let fdDwStorage = `./_dwStorage`
w.fsCleanFolder(fdDwStorage)

//fdDwAttime
let fdDwAttime = `./_dwAttime`
w.fsCleanFolder(fdDwAttime)

//fdDwCurrent
let fdDwCurrent = `./_dwCurrent`
w.fsCleanFolder(fdDwCurrent)

//fdResult
let fdResult = `./_result`
w.fsCleanFolder(fdResult)

//fdTaskCpActualSrc
let fdTaskCpActualSrc = `./_taskCpActualSrc`
w.fsCleanFolder(fdTaskCpActualSrc)

//fdTaskCpSrc
let fdTaskCpSrc = `./_taskCpSrc`
w.fsCleanFolder(fdTaskCpSrc)

let opt = {
    keepAllData: false,
    fdTagRemove,
    fdDwStorage,
    fdDwAttime,
    fdDwCurrent,
    fdResult,
    fdTaskCpActualSrc,
    fdTaskCpSrc,
    // srLog,
    // useShowLog,
    // funDownloadEqs,
    // funDownload,
    // funGetCurrent,
    // funRemove,
    // funAdd,
    // funModify,
}
let ev = await WDwdataTweqod(token, opt)
    .catch((err) => {
        console.log(err)
    })
ev.on('change', (msg) => {
    delete msg.type
    delete msg.timeRunStart
    delete msg.timeRunEnd
    delete msg.timeRunSpent
    console.log('change', msg)
})
// change { event: 'start', msg: 'running...' }
// change { event: 'proc-callfun-afterStart', msg: 'start...' }
// change { event: 'proc-callfun-afterStart', msg: 'done' }
// change { event: 'proc-callfun-download', msg: 'start...' }
// change { event: 'proc-callfun-download', num: 2, msg: 'done' }
// change { event: 'proc-callfun-getCurrent', msg: 'start...' }
// change { event: 'proc-callfun-getCurrent', num: 0, msg: 'done' }
// change { event: 'proc-compare', msg: 'start...' }
// change { event: 'proc-compare', numRemove: 0, numAdd: 2, numModify: 0, numSame: 0, msg: 'done' }
// change { event: 'proc-add-callfun-add', id: '114101', msg: 'start...' }
// change { event: 'proc-add-callfun-add', id: '114101', msg: 'done' }
// change { event: 'proc-add-callfun-add', id: '114102', msg: 'start...' }
// change { event: 'proc-add-callfun-add', id: '114102', msg: 'done' }
// ...
```

## 用法
以 `funDownloadEqs` 回傳 2 筆樣本取代開放資料平臺之下載(不連線,token 任意),由預設之 `funAdd` 寫出 `_result/<id>/<id>.json`.請於空資料夾執行:

```alias
import fs from 'fs'
import WDwdataTweqod from 'w-dwdata-tweqod/src/WDwdataTweqod.mjs'

let opt = {
    //funDownloadEqs, 取代下載所得之地震清單
    funDownloadEqs: async() => [
        { id: '114116', time: '2025-08-22T14:06:15+08:00', ml: '5.4' },
        { id: '114115', time: '2025-08-21T16:37:47+08:00', ml: '5.1' },
    ],
}

let ev = await WDwdataTweqod('{token}', opt)
let res = await new Promise((resolve) => ev.on('end', resolve))

console.log(JSON.stringify(res))
// => {"success":{"add":["114115","114116"],"modify":[],"remove":[]},"failed":[],"msgCancel":"","compare":{"numRemove":0,"numAdd":2,"numModify":0,"numSame":0}}

console.log(fs.readFileSync('./_result/114116/114116.json', 'utf8'))
// => {"id":"114116","time":"2025-08-22T14:06:15+08:00","ml":"5.4"}
```

### 本輪結果
`end` 事件之監聽函數收到 `{ success, failed, msgCancel, compare }`:

- `success`:`{ add, modify, remove }`,各為處理成功之主鍵值陣列.
- `failed`:處理失敗之項,各為 `{ id, mode, event, msg }`,下輪重試.
- `msgCancel`:本輪取消之原因,未取消為空字串.
- `compare`:比對所得之筆數 `{ numRemove, numAdd, numModify, numSame }`,未完成比對者為 `null`.

任務紀錄於每項處理後即寫入檔案,每項約需 7～14 毫秒;首次執行或一次變更數千項時,須計入此時間.

### 主鍵值
- `<id>` 與 `<id>.json` 皆須能作為 Windows 之檔名,各作業系統一致:不得含 `/`、`\`、`:`、`<`、`>`、`"`、`|`、`?`、`*` 與控制字元,不得為保留裝置名(如 `CON`、`NUL.txt`),不得以點或空白結尾,`<id>.json` 至多 255 個字元.
- 同一輪之清單內,與較先處理之項僅大小寫不同者視同不能作檔名,較先者照常.預設之下載函數先列出 `fdDwCurrent` 已有之項,再由清單之末筆往前處理.以逐字元轉小寫後相同者判定,少數檔案系統分得開之名稱(如 `ß` 與 `ẞ`)亦視為相同.
- 不符上列二點之新增項與變更項每輪列為失敗(`invalid primary key value: must be a single file or folder name`),不寫任何檔,亦不呼叫自給之 `funAdd`、`funModify`,其他項照常.內容與 `fdDwCurrent` 所存相同者為沒有差異,不列為失敗.
- 刪除項照常呼叫 `funRemove`;預設者對不能作檔名之主鍵值不刪除,列為失敗(`invalid id for result folder`).
- 數字之主鍵值轉為字串後才比對,事件、結果與各處理函數收到者皆為字串;`fdDwStorage` 與 `fdResult` 內之數據維持原值.
- 預設之下載函數遇同一輪下載有主鍵值相同之項時,以清單中較前者為準,並由 `srLog.warn` 記一筆(`merge-same-id`).自給 `funDownload` 者不合併:清單內之主鍵值不得重複(數字與其字串視為相同),重複者取消本輪(`msgCancel` 為 `error at proc-compare`).
- 自給 `funDownload` 之清單,各項須為純資料物件(可存成 JSON).主鍵值為數字之項,處理函數收到者為其自有屬性之複本,類別實例之方法與原型上之屬性不在其內.

### 寫入之檔案
預設之函數寫入 `fdDwStorage`、`fdDwAttime` 與 `fdResult` 時,先寫同資料夾內之暫存檔再改名就位:

- 就位者為新檔,不保留原檔之權限、擁有者與建立時間;須固定權限者設定於資料夾.
- 改名失敗而暫存檔亦刪不掉時(如被其他程式開著),留下名稱為 `<檔名>.<英數字>.tmp` 之檔.讀取只認 `<id>.json`,留下者不影響結果,可於沒有執行中之輪時自行刪除.

### `fdDwCurrent` 內之其他檔案
只讀取第 1 層之 `<id>.json`;其他檔案與子資料夾略過.內容損毀或主鍵值與檔名不符之 `.json` 檔視為沒有該項(本輪下載有該項時以新增重新處理),並由 `srLog.warn` 記一筆(`read-data-from-current`).兩者於下一次有差異、全部成功而清單內沒有不能作檔名之主鍵值之輪自動清除.檔案讀不到(被占用、沒有權限)或夾內有連結時取消本輪;自給 `funDownload` 者,連結只看第 1 層.自給 `funGetCurrent` 者不讀取此資料夾.

### 建立時之拒絕訊息
下列情形 `WDwdataTweqod` 回傳之 Promise 會 reject,不下載;除最後一列外亦不建立任何資料夾.表中以某一鍵名為例,實際訊息為出錯之鍵名.

| 訊息 | 情形 |
| --- | --- |
| `invalid opt: must be a readable object` | `opt` 不是一般物件 |
| `invalid opt.timeToleranceRemove: must be a non-negative integer` | 不是非負整數 |
| `invalid opt.fdResult: must be a non-empty string` | 資料夾選項不是字串或為空字串 |
| `invalid opt.fdResult: must be a non-blank string` | 資料夾選項為純空白 |
| `invalid opt.fdResult: must not contain a NUL character` | 資料夾選項含 NUL |
| `invalid opt.fdResult: must not contain a blank path segment` | 資料夾選項有一段為純空白,如 `./a/ /b` |
| `invalid opt.fdResult: must not contain a name that is reserved on Windows or ends with a dot or space` | 於 Windows,資料夾選項有一段為保留裝置名(如 `con`)或以點、空白結尾 |
| `invalid opt.fdResult: must not contain a name with control characters or <>:"\|?*` | 於 Windows,資料夾選項之最末段含控制字元或 `< > : " \| ? *` |
| `invalid opt.fdResult: must not contain a parent folder name with control characters or <>:"\|?*` | 同上,但在上層之段 |
| `invalid opt.funAdd: must be a function` | 函數選項不是函數 |
| `invalid token: must be a non-blank string` | 未給 `funDownload` 與 `funDownloadEqs` 而 `token` 不是非空白字串 |
| `invalid working folders: they must be paths whose real location can be read` | 某資料夾之實際位置無從判定 |
| `invalid working folders: they must not be the same or contain one another` | 七個資料夾有相同或互相包含者 |
| `invalid fdDwCurrent: must not be a symbolic link or junction` | `fdDwAttime` 或 `fdDwCurrent` 本身為連結 |
| `invalid fdResult: can not be created or used as a folder` | 資料夾建不起來或不是資料夾;有系統錯誤碼者設於 `code` |

### 執行中之錯誤訊息
由 `error` 事件之 `msg` 給出,不含路徑、網址、授權碼與系統原訊息;有代碼者另設於 `code`,取得 HTTP 狀態碼者另設於 `httpStatus`.

| 訊息 | 階段與結果 |
| --- | --- |
| `failed to download data: timeout` | 下載逾時 60 秒,`code` 為 `E_TIMEOUT`,已收到狀態碼者另有 `httpStatus`;取消本輪 |
| `failed to download data: connection failed` | 連線失敗或回應傳到一半斷線,`code` 為系統錯誤碼或 `E_NETWORK`,已收到狀態碼者另有 `httpStatus`;取消本輪 |
| `failed to download data: unexpected http status` | HTTP 狀態碼非 2xx(如授權碼無效),`code` 為 `E_HTTP`,`httpStatus` 為狀態碼;取消本輪 |
| `failed to download data: response is not valid json` | 回應不是 JSON,`code` 為 `E_RESPONSE`,`httpStatus` 為狀態碼;取消本輪 |
| `無法取得顯著有感地震之earthquake數據` | 回應沒有地震清單,`code` 為 `E_RESPONSE`;取消本輪 |
| `無法取得originTime` | 紀錄缺時間,`code` 為 `E_RESPONSE`;取消本輪 |
| `無法取得magnitudeType` | 紀錄缺規模種類,`code` 為 `E_RESPONSE`;取消本輪 |
| `無法取得magnitudeValue` | 紀錄缺規模,或規模不是十進位之有限數字,`code` 為 `E_RESPONSE`;取消本輪 |
| `無法解析originTime, 須為臺灣時間'YYYY-MM-DD HH:mm:ss'` | 紀錄之時間不可解讀,`code` 為 `E_RESPONSE`;取消本輪 |
| `failed to clean fdDwAttime` | 清空資料夾失敗;取消本輪 |
| `failed to copy fdDwCurrent to fdDwAttime` | 複製前次數據失敗,如檔案讀不到或夾內有連結;取消本輪 |
| `failed to list fdDwAttime`、`failed to list fdDwCurrent` | 列舉前次數據失敗;取消本輪 |
| `failed to read fdDwAttime`、`failed to read fdDwCurrent` | 讀取前次數據失敗;取消本輪 |
| `invalid fdDwAttime: must not contain a symbolic link or junction`、`invalid fdDwCurrent: must not contain a symbolic link or junction` | 讀取前次數據時,夾內第 1 層有連結;取消本輪 |
| `failed to write data file to fdDwStorage`、`failed to write data file to fdDwAttime` | 寫入數據檔失敗,既有之檔不變;取消本輪 |
| `invalid primary key value: must be a single file or folder name` | 新增項或變更項不符〈主鍵值〉之規則;該項失敗 |
| `invalid id for result folder` | 刪除項之主鍵值不能作檔名,不刪除;或組出之結果資料夾不在 `fdResult` 內;該項失敗 |
| `failed to create result folder` | 該項失敗 |
| `failed to copy result file` | 寫入結果檔失敗,舊結果不變;該項失敗 |
| `failed to clean result folder` | 新結果已寫入而舊檔刪除失敗;該項失敗 |
| `failed to delete result folder` | 刪除結果失敗;該項失敗 |

## Breaking changes

### Old results are removed in the folder that was written, also when its path has `..` after a symbolic link
Applies to the release after 1.0.131.

- **`fdResult` with `..` after a symbolic link** (for example `link/../result`) and the default `funAdd` and `funModify`, on systems other than Windows
    - **Before**: the new result was written to the folder that the system reaches, but the other items were removed from the path with `..` removed as text, which can be another folder. When that folder did not exist, the item was listed in `failed` in every round with `failed to clean result folder`. When it existed, its items were deleted, and the old items beside the new result stayed.
    - **After**: both steps use the folder that the system reaches, which is the parent of the folder the link points to.
- **`code` when the real location of `fdResult/<id>` cannot be read** (for example no permission), with the default `funRemove`
    - **Before**: the error `failed to delete result folder` had no `code`.
    - **After**: it has the system error code. The message is the same.
- **Migration**
    - If `fdResult` has `..` after a symbolic link, check whether files of the other folder were deleted by earlier versions.
    - If your code compares whole error objects, accept the additional `code`.

### Relative folders are fixed when the function is called, and folder names that cannot be created are rejected first
Applies to the release after 1.0.130.

- **Relative paths of the seven folders** (including the default ones)
    - **Before**: they were looked up again in every step. When the program changed its working directory after the call, for example with `process.chdir()`, the later steps read, wrote and removed files in the folders with the same names under the new working directory.
    - **After**: they are turned into absolute paths when `WDwdataTweqod` is called. A later change of the working directory has no effect. Absolute paths are used as before.
- **Folder names that cannot be created on Windows** (a name that ends with a dot or a space, a reserved name such as `con`, or a name with control characters or `< > : " | ? *`), Windows only
    - **Before**: the call was rejected with `invalid <key>: can not be created or used as a folder` when the folder was created, so the folders before it were left behind. A name of this kind as `fdTagRemove` was accepted when `timeToleranceRemove` was 0.
    - **After**: the call is rejected with `invalid opt.<key>: must not contain ...` for all seven folders, before any folder is created.
- **`fdDwAttime` or `fdDwCurrent` with `..` after a symbolic link** (for example `link/../current`), on systems other than Windows
    - **Before**: the check for a link looked at the path with `..` removed as text, which can be another item than the one the system uses. A plain folder could be rejected, and a link could be accepted.
    - **After**: the check looks at the item that the system reaches. The check of `w-dwdata-builder`, which runs after it, does the same in the releases after 1.1.79.
- **`httpStatus` when the response stops halfway** (timeout or lost connection while the body is read)
    - **Before**: the error had only `code`.
    - **After**: it also has the `httpStatus` that had been received. A failure before the status is received has none, as before.
- **A response with a status other than 2xx**
    - **Before**: its body was left unread, and the connection stayed open until the memory was released.
    - **After**: the body is canceled, and the connection is closed. The error is the same.
- **Migration**
    - Give the folders of the working directory you want at the time of the call, or absolute paths.
    - If your code compares the message for a folder name that cannot be created, or whole error objects, accept the new ones.

### Items with unusable ids are no longer passed to your own functions, and every unusable response has a `code`
Applies to the release after 1.0.129 (requires `w-dwdata-builder` 1.1.79 or later; its [Breaking changes](https://github.com/yuda-lyu/w-dwdata-builder#breaking-changes) apply to this package as well).

- **Added and changed items whose id cannot be a file name, or differs only in letter case from an item processed before it**: your own `funAdd` and `funModify` are no longer called for them. They are listed in `failed` in every round, and the message, also with the default functions, is `invalid primary key value: must be a single file or folder name`. Before: the message was `invalid id for result folder`, and your own functions were called; the item was listed in `success`, but it was found as added again in every round. Removed items are not concerned: your own `funRemove` is still called, and the default one still reports `invalid id for result folder`.
- **Unchanged items whose id cannot be a file name** (left in `fdDwCurrent` by an earlier version): while the list of the round has an id of this kind, successful items are applied one by one, and other files in `fdDwCurrent` are not cleared. A data file that your own `funDownload` writes for such an item is not copied to `fdDwCurrent`. Before: both happened after every round in which all items succeeded.
- **Letter case** is compared character by character, so ids such as `ΑΣ` and `ασ` now count as the same. Before: they were kept apart, because the lower case of a whole word ends with `ς`.
- **A link directly inside `fdDwCurrent`**, with your own `funDownload` and without `funGetCurrent`: the round is canceled with `invalid fdDwCurrent: must not contain a symbolic link or junction`. Before: your functions were called for all differences in every round, and the update of `fdDwCurrent` failed at the end.
- **Unusable responses** all have the `code` `E_RESPONSE`: a response that is not JSON (it also has `httpStatus`), a response without an earthquake list, and a record without a required field or with a time that cannot be read. Before: these errors had no `code`.
- **`httpStatus`** of a failed download is in the `error` event, next to `code`. Before: only the `code` was in the event.
- **A list with one record that is empty (`{}` or `null`)** is reported with the message of the first missing field, `無法取得originTime`, as in a longer list. Before: `無法取得顯著有感地震之earthquake數據`.
- **`MagnitudeValue`** must be a finite decimal number (a numeric string is accepted). Values such as `Infinity` or `0x10` cancel the round with `無法取得magnitudeValue`. Before: they were accepted.
- **Optional fields that are `null`** in the response are empty strings. Before: `description` and `location` were `null`. A stored item of this kind is reported as modified once after the upgrade.
- **`timeToleranceRemove` greater than 0**, with your own `funRemove`: a removed item whose id cannot be a file name is removed in the same round and listed in `success.remove`, with one `warn` event. Before: it was listed in `failed` with `failed to update task state` in every round.
- **Migration**: if you compare messages or whole events, accept the new message, `E_RESPONSE` and `httpStatus`; use ids that are valid Windows file names and do not differ only in letter case; remove links from `fdDwCurrent`.

### Damaged data files no longer stop every round, download failures are reported, and the old record format is no longer read
Applies to the release after 1.0.128 (requires `w-dwdata-builder` 1.1.78 or later).

- **Round result**: the object received by the `end` listeners has the additional field `compare`, `{ numRemove, numAdd, numModify, numSame }`. It is `null` when the round ended before the comparison was complete.
- **Old record format**: only `records.Earthquake` and the field names used by the CWA since 2023-01-03 (`EarthquakeInfo` and so on) are read. A response that only has `records.earthquake`, and a record that only has `earthquakeInfo`, cancel the round with the fixed messages listed in 〈執行中之錯誤訊息〉. Before: the time and the magnitude of an old record were read, while its other fields became empty strings.
- **`records.Earthquake` that is not an array** cancels the round with `無法取得顯著有感地震之earthquake數據`. Before: the round was canceled with an unrelated message.
- **Failed downloads**: the default download rejects with a fixed message and a `code` (`E_TIMEOUT`, `E_HTTP`, `E_NETWORK` or a system error code), and `fdDwAttime` is cleared only after the download has succeeded. A response that is not JSON or has no usable content has a `code` only since a later release, see above. Before: the round was canceled with an unrelated message, after `fdDwAttime` had been cleared. `msgCancel` is still `error at proc-callfun-download`.
- **Messages for missing fields** no longer contain the value: `無法取得originTime`, `無法取得magnitudeType`, `無法取得magnitudeValue`. Before: the value followed in brackets.
- **Console output**: the default download prints nothing. Before: the whole response or the whole record was printed when a field was missing, also with `useShowLog: false`.
- **`token`**: whitespace and a byte order mark around it are removed, and it is encoded before it is put into the address. Nothing changes for a token of letters, digits and hyphens.
- **Item ids that cannot be a file name**: the rules of Windows are now used on every system, and also cover reserved device names (`CON`, `CON.1`), names that end with a dot or a space, and `<id>.json` longer than 255 characters. The default `funAdd`, `funModify` and `funRemove` report such an item as failed with `invalid id for result folder` and touch no file, and the other items are processed. Before: on other systems most of these ids were accepted, `CON.1` was reported as successful although its data file was not moved to `fdDwCurrent`, a name that was too long canceled the round, and `funRemove` still deleted folders with reserved names.
- **Ids that differ only in letter case** within one round: the item processed first is kept, and the default `funAdd` and `funModify` report the others as failed with `invalid id for result folder`. Before: on file systems that ignore letter case they overwrote each other in every round.
- **Numeric ids** are changed to strings before the comparison. The functions `funAdd`, `funModify` and `funRemove`, the events, and the ids in the round result get strings, also when your own `funDownload` or `funGetCurrent` returns numbers. Before: they received the numbers, and a list with a number and one with a string of the same digits canceled the round. The data in `fdDwStorage` and `fdResult` is unchanged.
- **Other files in `fdDwCurrent`**: files that are not named `<id>.json` and subfolders are skipped. A `.json` file whose content is damaged or whose id does not match its name counts as missing, and one record is passed to `srLog.warn` (`read-data-from-current`). A byte order mark is accepted. Before: every file was read as a data file, and a subfolder or a file with other content canceled every round. A file that cannot be read (in use, no permission) and a folder that cannot be listed still cancel the round. The default `funDownload` copies the folder first, so the message is usually `failed to copy fdDwCurrent to fdDwAttime`. It is `failed to read <key>` or `failed to list <key>` (`fdDwAttime` or `fdDwCurrent`) when the copy has succeeded, and with your own `funDownload`. The `code` is set (before: `operation failed (code <code>)` for a folder that cannot be listed).
- **`fdDwAttime` or `fdDwCurrent` that is a symbolic link or a junction**: `WDwdataTweqod` rejects with `invalid <key>: must not be a symbolic link or junction`, and no folder is created. Before: it was accepted, and every round was canceled.
- **Writing `fdDwStorage` and `fdDwAttime`**: the default `funDownload` writes a temporary file and renames it, so a failed write no longer damages the existing file; the messages are `failed to write data file to fdDwStorage` and `failed to write data file to fdDwAttime`. The new file does not keep the permissions, the owner or the creation time of the old one. A file in `fdDwStorage` that is a hard link to another file is replaced, and the other file is no longer changed. Before: the file was overwritten in place, and the message contained the path.
- **From `w-dwdata-builder`**: the data file of an item whose id cannot be a Windows file name is not moved to `fdDwCurrent` on any system, and thenables returned by its options `funAfterStart` and `funBeforeEnd` are always awaited (`WDwdataTweqod` does not have these two options).
- **Migration**: allow the extra `compare` field if you compare whole result objects; accept string ids in your own functions; use ids that are valid Windows file names and do not differ only in letter case; for every other id that was left by earlier versions, delete by hand both the data file `<id>.json` in `fdDwCurrent` and the result folder `fdResult/<id>` (as long as the data file is there, the item stays in the list, and an id that differs from it only in letter case fails in every round; the file in `fdDwStorage` has no such effect); use real folders for `fdDwAttime` and `fdDwCurrent`; convert stored responses in the old format before passing them on.

### More failures carry a `code`, and a location that cannot be read is no longer treated as usable or missing
Applies to the release after 1.0.126 (requires `wsemi` 1.9.128 or later). Except where stated below, the messages are unchanged.

- **`code`**: failures that are not reported by the operating system itself now carry a `code` too, in the rejection of `WDwdataTweqod` and in the `error` events: `ENOTDIR` when a file is where a folder is needed (`invalid <key>: can not be created or used as a folder`, `failed to create result folder`, `failed to clean fdDwAttime`, `failed to copy fdDwCurrent to fdDwAttime`), `ENOENT` when `fdDwStorage/<id>.json` is missing, `EISDIR` or `EINVAL` when a folder or a link is at `fdResult/<id>/<id>.json` (`failed to copy result file`). Before: these errors had no `code`.
- **Working folders that cannot be read when the downloader is created** (`lstat` refused, for example `EACCES`): the promise returned by `WDwdataTweqod` rejects with `invalid <key>: can not be created or used as a folder` and that `code`; nothing is downloaded, and the results and `fdDwCurrent` stay as they are. Before: the downloader was created, and the round was canceled or went on. This can also be a refusal that lasts only a moment: call `WDwdataTweqod` again.
- **`fdDwAttime` or `fdDwCurrent` that cannot be read during a round**: when listing it fails, the round is canceled and the message in the `error` event is `operation failed (code <code>)`, with that `code`. Before: the round was canceled too, with `invalid fd: must be an existing folder` and no `code`.
- **Item ids that Windows does not keep as written** (reserved device names such as `CON` or `NUL`, and names ending with a dot or a space): the default `funAdd` and `funModify` report the item as failed with `failed to create result folder`, or with `failed to copy result file` when a result folder of that name exists already (it stays as it is), in every round. The default `funRemove` still deletes such a folder, and the other items are processed as usual. Before: the result was written to a folder that most programs cannot open or delete.
- **Migration**: handle the rejection of `WDwdataTweqod` and try again later; code that treats a missing `code` as a special case has to accept the codes above; on Windows, use item ids that are not reserved names and do not end with a dot or a space.

### Writing a result is retried while the file is in use, and the array returned by `funDownloadEqs` is not changed
Applies to the release after 1.0.124.

- **Writing results**: when the default `funAdd` or `funModify` cannot replace `fdResult/<id>/<id>.json` because another program has the file open (`EPERM`, `EBUSY`, `EACCES`; for example a virus scan), it tries up to 3 more times, waiting about 0.3 seconds in total (the wait is synchronous). Removing the temporary file after a failure is retried too. Before: the item was reported as failed at the first refusal, and the temporary file could stay in the folder until the next successful write. If it still fails, the item is reported as failed with `failed to copy result file` as before.
- **A folder or a link at `fdResult/<id>/<id>.json`** is not replaced: the item is reported as failed with `failed to copy result file`, without a `code` (see the section above for later releases), in every round until the folder or the link is removed. Before: with a folder or a junction the item failed too, but the error had a `code` (`EPERM` on Windows); a symbolic link to a file was replaced by the new file.
- **A result file that is the same file as `fdDwStorage/<id>.json`** (a hard link) counts as already written, and no separate copy is made: the two names keep sharing one file. Before: the result was replaced by a separate file.
- **The array returned by `funDownloadEqs`** keeps its order, and a frozen array is accepted. Before: the default `funDownload` reversed the array itself, so with an array that was returned again in the next round the processing order alternated from round to round, and a frozen array canceled the round.
- **Migration**: code that relied on the array being reversed by the call has to reverse it itself; remove folders and links at `fdResult/<id>/<id>.json`.

### Invalid options and overlapping working folders are rejected, and the download times out
Applies to the release after 1.0.123. `WDwdataTweqod` rejects, before any folder is created and before anything is downloaded, instead of silently using a default.

- **Options are read from own properties only.** `opt` may be omitted, `undefined` or `null`; anything else that is not a plain object is rejected with `invalid opt: must be a readable object`. Before: inherited values were used, and any value was accepted as `opt`.
- **`timeToleranceRemove`** must be a non-negative integer (a numeric string is accepted), otherwise `invalid opt.timeToleranceRemove: must be a non-negative integer`. Before: an invalid value such as `-1`, `'1h'` or `1.5` became `0` (debounce off), and `'0x10'` was read as `16`.
- **The seven folder options** (`fdTagRemove`, `fdDwStorage`, `fdDwAttime`, `fdDwCurrent`, `fdResult`, `fdTaskCpActualSrc`, `fdTaskCpSrc`) must be non-blank strings without NUL characters when given, otherwise `invalid opt.<key>: must be a non-empty string` (or `a non-blank string`, or `must not contain a NUL character`). Before: an invalid value fell back to the default folder in the working directory, which was then created, written and cleared.
- **The six functions** (`funDownloadEqs`, `funDownload`, `funGetCurrent`, `funAdd`, `funModify`, `funRemove`) must be functions when given, otherwise `invalid opt.<key>: must be a function`. Before: the default function ran instead, which can clear `fdDwAttime`, delete result folders and use your token.
- **`token`** must be a non-blank string when neither `funDownload` nor `funDownloadEqs` is given, otherwise `invalid token: must be a non-blank string`. When either of them is given, `token` is not used and not checked. Before: a request was sent with the invalid token and every round was canceled with `error at proc-callfun-download`.
- **The seven folders must not be the same or contain one another**, judged by their real location (symbolic links and junctions are followed; a path that does not exist yet is judged by its closest existing parent): `invalid working folders: they must not be the same or contain one another`. If the real location of one of them cannot be read (for example a dangling link or no permission): `invalid working folders: they must be paths whose real location can be read`. Before: nothing was checked, and, for example, the default `funDownload` emptied a `fdResult` placed inside `fdDwAttime`.
- **A folder that cannot be created or is not a folder** rejects with `invalid <key>: can not be created or used as a folder`, with the system error code in `code` when there is one. `fdTagRemove` is checked only when `timeToleranceRemove` is greater than 0. Folders created before the failing one remain. Before: the failure was ignored at creation.
- **The download** of the default `funDownloadEqs` times out after 60 seconds (including reading the response body) and is then treated like any other failed download: the round is canceled with `error at proc-callfun-download`. Before: a server that did not answer left the round running for ever.
- **Item ids** such as `constructor`, `toString` or `__proto__` are processed like any other id by the default `funDownload`. Before: they canceled the round or were left out.
- **Migration**: pass valid values or omit the option (`undefined` or `null`), give each folder its own location outside the others, and handle the rejection of `WDwdataTweqod`.

### A location that cannot be read is reported as a failure instead of being treated as empty or missing
Applies to the release after 1.0.110. `wsemi` 1.9.105 and later answer "not a folder" when `lstat` is refused, and its `fsDeleteFolder` reports success when both `lstat` and `stat` are refused, so the default processing functions now check the cases where "not there" and "cannot be read" must not be confused.

- **`funAdd`, `funModify`**: when it cannot be determined whether there is an entry at `fdResult/<id>` (`lstat` fails with an error other than `ENOENT` or `ENOTDIR`, for example `EACCES` or `EPERM`), nothing is created or written, and the item is reported as failed with `failed to create result folder` and that `code`. Before: the function went on with a location it could not read, and could report success.
- **`funRemove`**: an item is reported as removed only if there is no entry at `fdResult/<id>` after the deletion; otherwise it is reported as failed with `failed to delete result folder`. Before: if the location became unreadable during the deletion, the item could be reported as removed while its result was still there.
- **`funDownload`, `funGetCurrent`**: if the list of `fdDwAttime` or `fdDwCurrent` comes back empty although the folder has entries or cannot be read, the round is canceled with `failed to list fdDwAttime` or `failed to list fdDwCurrent`. Before: the empty list was taken as the real content, so items missing from the current download were judged as removed and their results deleted, or every item was processed again as new.
- **Migration**: nothing to change. Failed items and canceled rounds are processed again in the next round once the location can be read.

### `time` and `timeTag` are Taiwan time whatever the time zone of the host
Applies to the release after 1.0.106.

- **`time`** is the Taiwan local time of the earthquake with the fixed offset `+08:00` (for example `2025-06-15T05:07:13+08:00`), **`timeTag`** is the same local time as `YYYYMMDDHHmmss`, and `timeRec` is still the source string. Before: `time` and `timeTag` were formatted in the time zone of the host. On a host that is not set to UTC+8, `time` carried the offset of the host (on a UTC host it named an instant 8 hours late), and a daylight saving gap or a skipped day of the host zone also changed `timeTag`.
- **An `originTime` that is not a Taiwan local time `YYYY-MM-DD HH:mm:ss`** (a `T` separator is also accepted) makes the default download throw an error with the fixed message `無法解析originTime, 須為臺灣時間'YYYY-MM-DD HH:mm:ss'`, so the round is canceled. Before: other forms that `dayjs` can read (for example without seconds, with milliseconds or with an offset) were formatted too, a date that does not exist rolled over to another day (`2025-02-30 00:00:00` became `2025-03-02T00:00:00`), and text that cannot be read became `Invalid Date`.
- **Migration**: records formatted on a host that was at UTC+8 at the time of the earthquake are unchanged. Records formatted on other hosts differ from the new ones, so each of them that is still in the source is reported as modified and processed by `funModify` after the upgrade, again in later rounds until it succeeds.

### More item ids are invalid on Windows, and `wsemi` 1.9.86 changes how links and unusable folders are handled
Applies to the release after 1.0.97 (requires `wsemi` 1.9.86 and `w-dwdata-builder` 1.1.49 or later).

- **Item `id` on Windows**: besides `:`, an `id` containing `<`, `>`, `"`, `|`, `?`, `*` or a control character (U+0001 to U+001F) is now invalid. Such an item is handled like any other invalid `id`: the default `funDownload` writes no file for it, the default `funRemove`, `funAdd` and `funModify` report it as failed with `invalid id for result folder` without touching any file, and the other items are processed as usual. Before: the default `funDownload` threw while writing such an item and canceled the whole round, and the default `funRemove` reported it as removed. On other platforms these characters are still allowed. A custom `funAdd` or `funModify` used with the default `funDownload` now receives such an item, without an `fdDwStorage/<id>.json` file.
- **Mount-point type folder links on Windows** (a junction whose target is written as a `\\?\Volume{...}\` path and resolves outside the folder that contains the junction) are no longer treated as folders:
  - `fdResult/<id>` of this type: the default `funAdd` and `funModify` report the item as failed with `failed to create result folder`, and the default `funRemove` with `failed to delete result folder`. The link and its target are not changed (before: the link was treated as a real folder).
  - Such a link inside `fdResult/<id>`: the default `funAdd` and `funModify` remove only the link itself.
  - `fdDwAttime` or `fdDwCurrent` of this type: the default `funDownload` cancels the round with `failed to clean fdDwAttime` or `failed to copy fdDwCurrent to fdDwAttime`.
- **Task state folders** (from `w-data-scheduler` 1.0.80): if `fdTaskCpActualSrc` or `fdTaskCpSrc` cannot be used as a folder (for example, a file is at that path), creating the downloader fails: the promise returned by `WDwdataTweqod` rejects with `invalid fdTaskCpActualSrc: can not be created or used as a folder` or `invalid fdTaskCpSrc: can not be created or used as a folder`, no event object is returned and nothing is downloaded. Before: items were processed and reported as successful although the task state was not written.
- **Task record files**: if the record file `fpHash.json` in a task state folder is not a JSON object or cannot be written, each item that needs it is listed in `failed` with `failed to update task state` after its function has run, in every round until the file is fixed. Before: such errors were ignored.
- **Smaller differences**:
  - When `fdResult/<id>` is a junction whose target is missing, is a file, or is the junction itself, the error `failed to create result folder` no longer has a `code` (since the release after 1.0.126 it has the `code` `ENOTDIR`).
  - When a data file in `fdDwCurrent` is a hard link to another file, updating that item no longer changes the other file.
  - A folder option containing a NUL character is now rejected by the item checks: for `fdDwStorage`, the items are reported as failed instead of the round being canceled; for `fdResult`, they are reported with `invalid id for result folder`.
  - With `timeToleranceRemove` greater than 0, an item whose `id` cannot be a file name is listed in `failed` with `failed to update task state` even when a custom `funAdd` or `funRemove` succeeds.
  - An error while copying or deleting a file of `fdDwCurrent` at the end of a round now has the message `failed to copy data file to fdDwCurrent` or `failed to delete data file from fdDwCurrent`.
- **Migration**: on Windows, use item ids without these characters; use real folders for `fdDwAttime`, `fdDwCurrent` and `fdResult/<id>`; make sure the task state paths are folders, delete a damaged `fpHash.json`, and handle the rejection of `WDwdataTweqod`.

### On Windows, an item `id` must not contain a colon
Applies to the release after 1.0.95.

- On Windows, the default processing functions now also require each `id` to contain no `:`, because a colon has a special meaning in Windows file names. An item with such an `id` is handled like any other invalid `id`: the default `funDownload` writes no file for it, and the default `funRemove`, `funAdd` and `funModify` report it as failed with `invalid id for result folder` without touching any file. On other platforms a colon is still allowed.
- **Migration**: on Windows, use item ids without `:`.

### `fdResultTemp` is removed, and the default processing functions check each `id` and write the new result before removing old ones
Applies to the release after 1.0.94.

- **`fdResultTemp` is removed**: the folder is no longer created, cleared or written to, and passing `fdResultTemp` is ignored like any other unknown option, so a file or a link at that path does not affect the round. The messages `failed to clean fdResultTemp` and `failed to backup result folder` are no longer used.
- **Writing results**: the default `funAdd` and `funModify` first write the new `<id>.json` (a temporary file, then rename) and only after that remove the other entries of `fdResult/<id>`; if the new file cannot be written, the old result is kept and the item is reported as failed. There is no backup of the old result.
- **Item `id`**: the default processing functions require each `id` to be a single name (not empty, not `.` or `..`, and without `/`, `\` or NUL). The default `funRemove`, `funAdd` and `funModify` report an item with any other `id` as failed with `invalid id for result folder` and do not touch any file for it. The default `funDownload` writes no file for such an item but keeps it in the list (its hash is computed from the data string), so those functions report it as failed while the other items are processed as usual. Exception: an `id` that is not a non-empty string or a finite number (for example `''`, `null`, `undefined` or `NaN`) cancels the round when the lists are compared (by `w-data-scheduler`), with `error at proc-compare`. It is not listed in `failed`, no item is processed and `fdDwCurrent` is not changed.
- **`funRemove`**: when `fdResult/<id>` exists but is not a real folder (a file, a symbolic link or a junction, including a link whose target is missing), the default `funRemove` now reports the item as failed with `failed to delete result folder` (before: success, with the entry left in place). Nothing is deleted or followed, a path with no entry still counts as removed, and the item stays in `fdDwCurrent` until the entry is removed or replaced by a real folder.
- **Migration**: remove `fdResultTemp` from the options; the folder it pointed to is no longer used and can be deleted. If the previous result is needed, keep a copy of it in a custom `funModify`.

### The default processing functions report file operation errors instead of treating them as success
Applies to the release after 1.0.93.

- **Before**: the default `funDownload`, `funAdd`, `funModify` and `funRemove`, and the cleaning of `fdResultTemp`, ignored the `{ error }` returned by the `wsemi` file functions. A failed copy, clean or delete (for example a missing source file or a locked file) was reported as success: the item went into `fdDwCurrent` and was never processed again. If copying `fdDwCurrent` to `fdDwAttime` failed, older items could be judged as removed and their results deleted.
- **After**: a failure throws an `Error` with a fixed message that contains no path and no original error text. `code` is set when the original error has a system error code such as `EPERM`.
  - `funRemove`, `funAdd`, `funModify`: the item emits an `error` event, is listed in `failed` and in the `warn` event `fail-items-stage-main`, is not applied to `fdDwCurrent`, and is processed again in the next round.
  - `funDownload`, and the cleaning of `fdResultTemp` at the start of a round: the round is canceled (`msgCancel`) and `fdDwCurrent` is not changed.
  - The cleaning of `fdResultTemp` at the end of a round: only an `error` event; the successful items are still applied to `fdDwCurrent`.
- Messages: `failed to create result folder`, `failed to clean result folder`, `failed to copy result file`, `failed to backup result folder`, `failed to delete result folder`, `failed to clean fdDwAttime`, `failed to copy fdDwCurrent to fdDwAttime`, `failed to clean fdResultTemp`.
- The default `funModify` backs up the old result folder to `fdResultTemp` only when it exists.
- **Migration**:
  - If `fdResultTemp` is a file, a symbolic link or a junction, every round is now canceled. Use a real folder.
  - If a result item folder `fdResult/<id>` is a file, a symbolic link or a junction, the default `funAdd` and `funModify` now report that item as failed.
  - A custom `funDownload` used with the default `funAdd` or `funModify` must write `fdDwStorage/<id>.json`. Items without that file are now reported as failed (before: reported as success with no result file).

### One failing item no longer cancels the round; only successful items go into `fdDwCurrent`
Applies to the release after 1.0.91 (with `w-dwdata-builder` 1.1.46 and `w-data-scheduler` 1.0.77 or later).

- **Before**: when `funAdd`, `funModify` or `funRemove` failed for one item, the rest of the round was canceled, and `fdDwCurrent` was still made an exact copy of `fdDwAttime`, so the failed and the skipped items were never processed again.
- **After**: the other items are processed as usual; a failed item is reported by the `error` event of its stage and by the `warn` event `fail-items-stage-main`. Only the successful items are applied to `fdDwCurrent` (an exact copy when every item succeeded; nothing when the round was canceled), so the failed items are compared and processed again in the next round. `funBeforeEnd` and the `end` listeners receive the result `{ success, failed, msgCancel }`.
- **Migration**: `funAdd`, `funModify` and `funRemove` must be safe to call again. See the Breaking changes of [w-dwdata-builder](https://github.com/yuda-lyu/w-dwdata-builder) for the details.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-tweqod/global.html).
