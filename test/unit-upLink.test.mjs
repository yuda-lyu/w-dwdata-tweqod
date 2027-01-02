import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import _ from 'lodash-es'
import assert from 'assert/strict'
import { keysFd, getEq, getRec, successOf, readTree, runRound } from './tools/roundTools.mjs'


//工作資料夾之路徑為「連結/../x」(sgud/rule R-FSE-14、R-OPT-11): 各階段之檔案操作須落在系統解析該寫法所到之資料夾
//Windows之系統先依字面消去「..」(所到者為連結旁之x), 其他平台由連結所指處往上(所到者為連結目標旁之x); 另一處另置同名之他檔, 須全程不變
describe('upLink', function() {

    let fdRoot = path.resolve('./test/_tmp/upLink')
    let isWin = process.platform === 'win32'
    let idA = '114101'
    let idB = '114102'

    let lk = ''

    afterEach(function() {
        if (lk !== '') {
            fs.unlinkSync(lk)
            lk = ''
        }
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    //start, 建立連結lk(指向real/sub), 回傳{ fds, hit, miss }: fds為「連結/../w/<鍵>」, hit為系統所到之w, miss為另一處之w
    let start = (tag) => {
        let cs = `${fdRoot}/${tag}`
        fs.mkdirSync(`${cs}/real/sub`, { recursive: true })
        fs.symlinkSync(`${cs}/real/sub`, `${cs}/lk`, 'junction')
        lk = `${cs}/lk`
        let [hit, miss] = isWin ? [`${cs}/w`, `${cs}/real/w`] : [`${cs}/real/w`, `${cs}/w`]
        return { fds: _.fromPairs(_.map(keysFd, (k) => [k, `${lk}/../w/${k}`])), hit, miss }
    }

    //resultOf, 結果資料夾之預期內容
    let resultOf = (...eqs) => _.assign({}, ..._.map(eqs, (eq) => ({ [eq.id]: '<dir>', [`${eq.id}/${eq.id}.json`]: JSON.stringify(eq) })))

    _.each([false, true], (useDecoy) => {
        it(`test upLink: 變更時移除舊項目、刪除時刪除結果皆作用於系統所到之資料夾, 另一處${useDecoy ? '之同名項目不變' : '不建立任何項目'}`, async function() {
            let { fds, hit, miss } = start(`w${useDecoy}`)
            if (useDecoy) {
                fs.mkdirSync(`${miss}/fdResult/${idA}/sub`, { recursive: true })
                fs.writeFileSync(`${miss}/fdResult/${idA}/old.txt`, 'others', 'utf8')
                fs.writeFileSync(`${miss}/fdResult/${idA}/sub/x.txt`, 'others', 'utf8')
            }
            let treeMiss = readTree(miss)

            //第1輪: 新增
            let a = getEq(idA, '10.1')
            let b = getEq(idB, '10.2')
            let r1 = await runRound(fds, { funDownloadEqs: async() => [b, a] })
            assert.deepEqual([r1.res.success, r1.errEvs], [successOf({ add: [idA, idB] }), []])
            assert.deepEqual(readTree(`${hit}/fdResult`), resultOf(a, b))

            //第2輪: 變更idA, 其結果資料夾內另有舊項目(檔案與資料夾)
            fs.writeFileSync(`${hit}/fdResult/${idA}/old.txt`, 'old', 'utf8')
            fs.mkdirSync(`${hit}/fdResult/${idA}/sub`)
            fs.writeFileSync(`${hit}/fdResult/${idA}/sub/x.txt`, 'old', 'utf8')
            let a2 = getEq(idA, '20.1')
            let r2 = await runRound(fds, { funDownloadEqs: async() => [b, a2] })
            assert.deepEqual([r2.res.success, r2.errEvs], [successOf({ modify: [idA] }), []])
            assert.deepEqual(readTree(`${hit}/fdResult`), resultOf(a2, b))
            assert.deepEqual(readTree(`${hit}/fdDwCurrent`), { [`${idA}.json`]: JSON.stringify(getRec(a2)), [`${idB}.json`]: JSON.stringify(getRec(b)) })

            //第3輪: 刪除idA(預設之下載保留前次各項, 故以自給之清單造出)
            let r3 = await runRound(fds, { funDownload: async() => [getRec(b)] })
            assert.deepEqual([r3.res.success, r3.errEvs], [successOf({ remove: [idA] }), []])
            assert.deepEqual(readTree(`${hit}/fdResult`), resultOf(b))

            assert.deepEqual(readTree(miss), treeMiss)
        })
    })

})
