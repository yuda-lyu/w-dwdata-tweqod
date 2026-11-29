import path from 'path'


//isItemName, 主鍵值id字串化後可否作為資料夾fd內之單一項目名稱, 預設處理函數以主鍵值組路徑前須先判定
//須為單一名稱(非空、非'.'與'..'、不含'/'、反斜線與NUL), Windows另不得含冒號(冒號在Windows檔名中另有語意);
//且<fd>/<id>須嚴格位於fd內(以path.relative分段判斷: 非空、非'..'、不以'..'加分隔字元起首、非絕對路徑)
//platform為執行平台, 預設本機, 供測試指定
let isItemName = (fd, id, platform = process.platform) => {

    //name
    let name = `${id}`

    //check, 單一名稱
    if (name === '' || name === '.' || name === '..' || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf('\0') >= 0) {
        return false
    }

    //check, Windows不得含冒號
    if (platform === 'win32' && name.indexOf(':') >= 0) {
        return false
    }

    //check, 嚴格位於fd內
    let rel = path.relative(fd, `${fd}/${name}`)

    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}


export default isItemName
