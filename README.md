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
| WDwdataTweqod | token, [opt], [opt.keepAllData], [opt.fdTagRemove], [opt.fdDwStorage], [opt.fdDwAttime], [opt.fdDwCurrent], [opt.fdResult], [opt.fdTaskCpActualSrc], [opt.fdTaskCpSrc], [opt.srLog], [opt.useShowLog], [opt.funDownloadEqs], [opt.funDownload], [opt.funGetCurrent], [opt.funAdd], [opt.funModify], [opt.funRemove], [opt.timeToleranceRemove] | 基於檔案之下載台灣氣象署OpenData地震數據與任務建構器 |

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
// => {"success":{"add":["114115","114116"],"modify":[],"remove":[]},"failed":[],"msgCancel":""}

console.log(fs.readFileSync('./_result/114116/114116.json', 'utf8'))
// => {"id":"114116","time":"2025-08-22T14:06:15+08:00","ml":"5.4"}
```

## Breaking changes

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
  - When `fdResult/<id>` is a junction whose target is missing, is a file, or is the junction itself, the error `failed to create result folder` no longer has a `code`.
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
