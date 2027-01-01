import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import _ from 'lodash-es'
import assert from 'assert/strict'
import { getEq, getRec, compareOf, successOf } from './tools/roundTools.mjs'


//工作資料夾於呼叫當下定案為絕對路徑(sgud/rule R-OPT-11): 呼叫後使用端改變工作目錄者, 各階段仍只操作呼叫當下所指之資料夾
//切換工作目錄只於子行程(test/tools/cwdChild.mjs)內為之
describe('cwd', function() {

    let fdRoot = path.resolve('./test/_tmp/cwd')
    let fpChild = path.resolve('./test/tools/cwdChild.mjs')

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) //曾作子行程工作目錄之夾, 子行程結束後短時間內可能刪不掉
    })

    let names = {
        fdTagRemove: '_tagRemove',
        fdDwStorage: '_dwStorage',
        fdDwAttime: '_dwAttime',
        fdDwCurrent: '_dwCurrent',
        fdResult: '_result',
        fdTaskCpActualSrc: '_taskCpActualSrc',
        fdTaskCpSrc: '_taskCpSrc',
    }

    //same內容未變, mod變更, neu新增, old只在前次
    let same = getEq('same', '1.1')
    let mod1 = getEq('mod', '2.1')
    let mod2 = getEq('mod', '2.2')
    let neu = getEq('neu', '3.1')
    let old = getEq('old', '4.1')

    //snap, 資料夾內全部檔案(以/分隔之相對路徑)與其內容; 空資料夾以結尾為/之鍵表示
    let snap = (fd, rel = '') => {
        let r = {}
        for (let e of fs.readdirSync(path.join(fd, rel), { withFileTypes: true })) {
            let k = `${rel}${e.name}`
            if (e.isDirectory()) {
                let sub = snap(fd, `${k}/`)
                Object.assign(r, _.isEmpty(sub) ? { [`${k}/`]: '' } : sub)
            }
            else {
                r[k] = fs.readFileSync(path.join(fd, k), 'utf8')
            }
        }
        return r
    }

    //write, 於fd寫入前次之結果: 各項之完整數據、雜湊紀錄與結果檔
    let write = (fd, eqs) => {
        _.each(eqs, (eq) => {
            let j = JSON.stringify(eq)
            fs.writeFileSync(path.join(fd, names.fdDwStorage, `${eq.id}.json`), j, 'utf8')
            fs.writeFileSync(path.join(fd, names.fdDwCurrent, `${eq.id}.json`), JSON.stringify(getRec(eq)), 'utf8')
            fs.mkdirSync(path.join(fd, names.fdResult, eq.id))
            fs.writeFileSync(path.join(fd, names.fdResult, eq.id, `${eq.id}.json`), j, 'utf8')
        })
    }

    //runChild, 甲夾有前次數據, 乙夾有同名資料夾與同名項目而內容不同; 於甲夾呼叫後切換到乙夾, 回傳子行程之結果與甲夾各資料夾之內容
    let runChild = (tag, genOpt, useDownload) => {
        let fdA = path.join(fdRoot, tag, 'a')
        let fdB = path.join(fdRoot, tag, 'b')
        fs.rmSync(path.join(fdRoot, tag), { recursive: true, force: true })
        _.each(names, (name) => {
            fs.mkdirSync(path.join(fdA, name), { recursive: true })
            fs.mkdirSync(path.join(fdB, name), { recursive: true })
        })
        write(fdA, [same, mod1, old])
        write(fdB, [getEq('same', '9.1'), getEq('old', '9.2'), getEq('decoy', '9.3')])
        let before = snap(fdB)
        let r = spawnSync(process.execPath, [fpChild, fdA, fdB, JSON.stringify(genOpt(fdA)), JSON.stringify([same, mod2, neu]), useDownload ? '1' : ''], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
        assert.equal(r.status, 0, r.stderr)
        assert.deepEqual(snap(fdB), before, '呼叫後所切換到之資料夾不得改變')
        return { ...JSON.parse(r.stdout), fd: _.mapValues(names, (v) => snap(path.join(fdA, v))) }
    }

    let recsOf = (...eqs) => _.fromPairs(_.map(eqs, (eq) => [`${eq.id}.json`, JSON.stringify(getRec(eq))]))
    let dataOf = (...eqs) => _.fromPairs(_.map(eqs, (eq) => [`${eq.id}.json`, JSON.stringify(eq)]))
    let resultOf = (...eqs) => _.fromPairs(_.map(eqs, (eq) => [`${eq.id}/${eq.id}.json`, JSON.stringify(eq)]))

    _.each({
        '相對路徑': () => _.mapValues(names, (v) => `./${v}`),
        '未給(用預設之相對路徑)': () => ({}),
        '絕對路徑': (fdA) => _.mapValues(names, (v) => path.join(fdA, v)),
    }, (genOpt, name) => {

        it(`資料夾${name}而呼叫後改變工作目錄, 預設之下載、新增與變更皆於呼叫當下之資料夾`, function() {
            let r = runChild(`def-${name}`, genOpt, false)
            assert.deepEqual(r.errors, [])
            assert.deepEqual(r.result, { success: successOf({ add: ['neu'], modify: ['mod'] }), failed: [], msgCancel: '', compare: compareOf({ numAdd: 1, numModify: 1, numSame: 2 }) })
            assert.deepEqual(r.fd.fdDwStorage, dataOf(same, mod2, neu, old))
            assert.deepEqual(r.fd.fdDwCurrent, recsOf(same, mod2, neu, old))
            assert.deepEqual(r.fd.fdResult, resultOf(same, mod2, neu, old))
        })

        it(`資料夾${name}而呼叫後改變工作目錄, 預設之刪除與待刪標記皆於呼叫當下之資料夾`, function() {
            let r = runChild(`rm-${name}`, (fdA) => ({ ...genOpt(fdA), timeToleranceRemove: 3600000 }), true)
            assert.deepEqual(r.errors, [])
            assert.deepEqual(r.result.success, successOf({ add: ['neu'], modify: ['mod'], remove: ['old'] }))
            assert.deepEqual(r.fd.fdResult, resultOf(same, mod2, neu))
            assert.deepEqual(r.fd.fdDwCurrent, recsOf(same, mod2, neu))
            assert.equal(_.size(r.fd.fdTagRemove), 1)
        })

    })

})
