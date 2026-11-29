# w-dwdata-tweqod
A downloader for earthquake data from Taiwan CWA OpenData.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-tweqod.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqod) 
[![license](https://img.shields.io/npm/l/w-dwdata-tweqod.svg?style=flat)](https://npmjs.org/package/w-dwdata-tweqod) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-tweqod.svg)](https://npmjs.org/package/w-dwdata-tweqod) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-tweqod.svg)](https://npmjs.org/package/w-dwdata-tweqod) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-tweqod.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-tweqod)

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-tweqod/global.html).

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

## Breaking changes

### On Windows, an item `id` must not contain a colon
Applies to the release after 1.0.95.

- On Windows, the default processing functions now also require each `id` to contain no `:`, because a colon has a special meaning in Windows file names. An item with such an `id` is handled like any other invalid `id`: the default `funDownload` writes no file for it, and the default `funRemove`, `funAdd` and `funModify` report it as failed with `invalid id for result folder` without touching any file. On other platforms a colon is still allowed.
- **Migration**: on Windows, use item ids without `:`.

### `fdResultTemp` is removed, and the default processing functions check each `id` and write the new result before removing old ones
Applies to the release after 1.0.94.

- **`fdResultTemp` is removed**: the folder is no longer created, cleared or written to, and passing `fdResultTemp` is ignored like any other unknown option, so a file or a link at that path does not affect the round. The messages `failed to clean fdResultTemp` and `failed to backup result folder` are no longer used.
- **Writing results**: the default `funAdd` and `funModify` first write the new `<id>.json` (a temporary file, then rename) and only after that remove the other entries of `fdResult/<id>`; if the new file cannot be written, the old result is kept and the item is reported as failed. There is no backup of the old result.
- **Item `id`**: the default processing functions require each `id` to be a single name (not empty, not `.` or `..`, and without `/`, `\` or NUL). The default `funRemove`, `funAdd` and `funModify` report an item with any other `id` as failed with `invalid id for result folder` and do not touch any file for it. The default `funDownload` writes no file for such an item but keeps it in the list (its hash is computed from the data string), so those functions report it as failed while the other items are processed as usual.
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
