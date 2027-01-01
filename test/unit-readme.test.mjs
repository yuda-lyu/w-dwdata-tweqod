import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import { mock } from 'node:test'
import assert from 'assert'
import _ from 'lodash-es'
import { fdsOf, initFolders, readTree, runRound, rejectOf } from './tools/roundTools.mjs'


//規格(sgud/rule/rulebook.md之R-DOC-01): README〈建立時之拒絕訊息〉之表逐列與實際訊息逐字相同, 〈執行中之錯誤訊息〉之表與src及w-dwdata-builder內之固定訊息互相一致, 〈用法〉之結果列與實際相同
describe('readme', function() {

    let fdRoot = './test/_tmp/readme'
    let readme = fs.readFileSync('./README.md', 'utf8').replace(/\r\n/g, '\n')

    //sectionOf, 取README內標題title(含井號)至下一個標題之文字
    let sectionOf = (title) => {
        let s = `\n${readme}`.split(`\n${title}\n`)
        assert.strict.equal(s.length, 2, `${title}須恰有1處`)
        return s[1].split(/\n#{2,3} /)[0]
    }

    //msgsOf, 取表格首欄以反引號括住之各訊息
    let msgsOf = (title) => _.flatMap(_.filter(sectionOf(title).split('\n'), (v) => v.startsWith('| `')), (v) => {
        return _.map([...v.split(' | ')[0].matchAll(/`([^`]+)`/g)], (m) => m[1].replaceAll('\\|', '|')) //表格內之直線以\|表示
    })

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    let funDownloadEqs = async() => [{ id: '1' }]

    //rejects, 各訊息之造法: 回傳選項(以夾具資料夾為底), 與權杖(未給為有效值)
    let rejects = {
        'invalid opt: must be a readable object': () => ({ opt: [] }),
        'invalid opt.timeToleranceRemove: must be a non-negative integer': () => ({ kp: { timeToleranceRemove: '1h' } }),
        'invalid opt.fdResult: must be a non-empty string': () => ({ kp: { fdResult: '' } }),
        'invalid opt.fdResult: must be a non-blank string': () => ({ kp: { fdResult: '  ' } }),
        'invalid opt.fdResult: must not contain a NUL character': (fds) => ({ kp: { fdResult: `${fds.fdResult}\0` } }),
        'invalid opt.fdResult: must not contain a blank path segment': (fds) => ({ kp: { fdResult: `${fds.fdResult}/ /b` } }),
        'invalid opt.fdResult: must not contain a name that is reserved on Windows or ends with a dot or space': (fds) => ({ kp: { fdResult: `${fds.fdResult}/con` }, win: true }),
        'invalid opt.fdResult: must not contain a name with control characters or <>:"|?*': (fds) => ({ kp: { fdResult: `${fds.fdResult}/a<b` }, win: true }),
        'invalid opt.fdResult: must not contain a parent folder name with control characters or <>:"|?*': (fds) => ({ kp: { fdResult: `${fds.fdResult}/a<b/c` }, win: true }),
        'invalid opt.funAdd: must be a function': () => ({ kp: { funAdd: 'x' } }),
        'invalid token: must be a non-blank string': () => ({ kp: { funDownloadEqs: null }, token: ' ' }),
        'invalid working folders: they must be paths whose real location can be read': (fds) => {
            fs.symlinkSync(path.resolve(`${path.dirname(fds.fdResult)}/none`), fds.fdResult, 'junction')
            return {}
        },
        'invalid working folders: they must not be the same or contain one another': (fds) => ({ kp: { fdResult: `${fds.fdDwStorage}/sub` } }),
        'invalid fdDwCurrent: must not be a symbolic link or junction': (fds) => {
            let fdOut = path.resolve(`${path.dirname(fds.fdResult)}/out`)
            fs.mkdirSync(fdOut)
            fs.symlinkSync(fdOut, fds.fdDwCurrent, 'junction')
            return {}
        },
        'invalid fdResult: can not be created or used as a folder': (fds) => {
            fs.writeFileSync(fds.fdResult, 'x', 'utf8')
            return { created: true }
        },
    }

    it('test readme: 〈建立時之拒絕訊息〉之表所列者與本檔各案一致', function() {
        assert.strict.deepEqual(msgsOf('### 建立時之拒絕訊息'), _.keys(rejects))
    })

    _.each(msgsOf('### 建立時之拒絕訊息'), (msg, i) => {
        it(`test readme: 建立時之拒絕訊息與實際逐字相同: ${msg}`, async function() {
            let base = `${fdRoot}/reject-${i}`
            fs.rmSync(base, { recursive: true, force: true })
            fs.mkdirSync(base, { recursive: true })
            let fds = fdsOf(base)
            let { opt, kp, token, created, win } = rejects[msg](fds)
            if (win && process.platform !== 'win32') {
                this.skip() //其他平台為合法名稱
            }
            let before = readTree(base)
            let m = mock.method(globalThis, 'fetch', () => Promise.reject(new Error('blocked')))
            let err
            try {
                err = await rejectOf(opt || { ...fds, funDownloadEqs, ...kp }, token)
            }
            finally {
                m.mock.restore()
            }
            assert.strict.deepEqual([err && err.message, m.mock.callCount()], [msg, 0])
            //除資料夾建不起來者外, 不建立任何資料夾
            assert.strict.deepEqual(_.isEqual(readTree(base), before), created !== true)
        })
    })

    it('test readme: 〈執行中之錯誤訊息〉之表與src及w-dwdata-builder內之固定訊息互相一致', function() {
        //codeOf, 資料夾內各檔之程式碼(不含整列註解)
        let codeOf = (fd) => _.filter(_.map(_.filter(fs.readdirSync(fd), (fn) => fn.endsWith('.mjs')), (fn) => fs.readFileSync(`${fd}/${fn}`, 'utf8')).join('\n').split(/\r?\n/), (v) => !/^\s*(\/\/|\*|\/\*)/.test(v)).join('\n')
        //srcMsgs, src內以failed to、invalid id、無法起首之字串; 以name插值者展開為所傳入之各資料夾名
        let raws = _.uniq(_.map([...codeOf('./src').matchAll(/(['`])((?:failed to|invalid id|無法)(?:(?!\1).)*)\1/g)], (m) => m[2]))
        let names = {
            'failed to write data file to ${name}': ['fdDwStorage', 'fdDwAttime'], // eslint-disable-line no-template-curly-in-string
        }
        let expand = (v, ns) => (ns ? _.map(ns, (n) => v.replace(/\$\{name\}/, n)) : [v])
        let srcMsgs = _.flatMap(raws, (v) => expand(v, names[v]))
        //builderMsgs, 由w-dwdata-builder讀取前次數據與判定主鍵值時拋出者, 其寫法須確實存在於所裝版本
        let namesBuilder = {
            'failed to list ${name}': ['fdDwAttime', 'fdDwCurrent'], // eslint-disable-line no-template-curly-in-string
            'failed to read ${name}': ['fdDwAttime', 'fdDwCurrent'], // eslint-disable-line no-template-curly-in-string
            'invalid ${name}: must not contain a symbolic link or junction': ['fdDwAttime', 'fdDwCurrent'], // eslint-disable-line no-template-curly-in-string
            'invalid primary key value: must be a single file or folder name': null,
        }
        let codeBuilder = codeOf('./node_modules/w-dwdata-builder/src')
        assert.strict.deepEqual(_.filter(_.keys(namesBuilder), (v) => !codeBuilder.includes(`\`${v}\``) && !codeBuilder.includes(`'${v}'`)), [])
        let builderMsgs = _.flatMap(_.keys(namesBuilder), (v) => expand(v, namesBuilder[v]))
        //'failed to create folder'只作為chkFsResult之引數, 由prepFolder改以〈建立時之拒絕訊息〉所列者拋出
        assert.strict.deepEqual(_.sortBy(msgsOf('### 執行中之錯誤訊息')), _.sortBy([..._.without(srcMsgs, 'failed to create folder'), ...builderMsgs]))
    })

    it('test readme: 〈用法〉範例之本輪結果與結果檔內容與實際相同', async function() {
        let lines = _.map([...sectionOf('## 用法').matchAll(/\n\/\/ => (.*)/g)], (m) => m[1])
        assert.strict.equal(lines.length, 2)
        let fds = initFolders(`${fdRoot}/usage`)
        let r = await runRound(fds, {
            funDownloadEqs: async() => [
                { id: '114116', time: '2025-08-22T14:06:15+08:00', ml: '5.4' },
                { id: '114115', time: '2025-08-21T16:37:47+08:00', ml: '5.1' },
            ],
        })
        assert.strict.deepEqual([JSON.stringify(r.res), r.fd.fdResult['114116/114116.json']], lines)
    })

})
