import './tools/netGuard.mjs'
import fs from 'fs'
import path from 'path'
import _ from 'lodash-es'
import assert from 'assert/strict'
import chkFolderLink from '../src/chkFolderLink.mjs'


//工作資料夾之連結檢查所看之項目(sgud/rule R-OPT-10); 轉絕對路徑(R-OPT-11)用wsemi之fsGetAbsPath, 其行為見unit-cwd與unit-upLink
describe('paths', function() {

    let fdRoot = path.resolve('./test/_tmp/paths')

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true })
    })

    describe('chkFolderLink', function() {

        //real(資料夾), file(檔案), link(指向real), 其內之sub(資料夾)與inner(指向real/sub)
        let fd = path.join(fdRoot, 'link')
        let link = path.join(fd, 'link')
        let inner = path.join(fd, 'real', 'inner')

        before(function() {
            fs.mkdirSync(path.join(fd, 'real', 'sub'), { recursive: true })
            fs.writeFileSync(path.join(fd, 'file'), 'x', 'utf8')
            fs.symlinkSync(path.join(fd, 'real'), link, 'junction')
            fs.symlinkSync(path.join(fd, 'real', 'sub'), inner, 'junction')
        })

        after(function() {
            fs.unlinkSync(inner)
            fs.unlinkSync(link)
        })

        //expectLink, 須以固定訊息拋錯
        let expectLink = (fp) => {
            assert.throws(() => chkFolderLink(fp, 'fdX'), (err) => {
                assert.deepEqual([err.message, err.code], ['invalid fdX: must not be a symbolic link or junction', undefined])
                return true
            })
        }

        _.each(['', '/', '///', '/.', '/./', '/.//.'], (tail) => {
            it(`連結本身(結尾為「${tail}」)拋固定訊息, 訊息以所給鍵名稱之`, function() {
                expectLink(`${link}${tail}`)
            })
            it(`上層含「..」之連結(結尾為「${tail}」)亦拋固定訊息`, function() {
                expectLink(`${path.join(fd, 'real', 'sub')}/../inner${tail}`)
            })
        })

        _.each([
            ['資料夾', () => path.join(fd, 'real')],
            ['資料夾加分隔字元', () => `${path.join(fd, 'real')}/`],
            ['上層含「..」之資料夾', () => `${path.join(fd, 'real', 'sub')}/../sub/`],
            ['上層為連結之資料夾', () => path.join(link, 'sub')],
            ['上層為連結而不存在者', () => path.join(link, 'none')],
            ['不存在者', () => path.join(fd, 'none', 'x')],
            ['檔案(由其後之建立資料夾回報)', () => path.join(fd, 'file')],
        ], ([name, gen]) => {
            it(`${name}不拋錯`, function() {
                chkFolderLink(gen(), 'fdX')
            })
        })

        it('種類判不出者拋固定訊息, 系統錯誤碼設於code', function() {
            let fp = path.join(fd, 'real')
            let ori = fs.lstatSync
            fs.lstatSync = (v, ...args) => {
                if (path.resolve(v) === fp) {
                    throw Object.assign(new Error(`EPERM: operation not permitted, lstat '${v}'`), { code: 'EPERM' })
                }
                return ori(v, ...args)
            }
            try {
                assert.throws(() => chkFolderLink(fp, 'fdX'), (err) => {
                    assert.deepEqual([err.message, err.code], ['invalid fdX: can not be created or used as a folder', 'EPERM'])
                    return true
                })
            }
            finally {
                fs.lstatSync = ori
            }
        })

    })

})
