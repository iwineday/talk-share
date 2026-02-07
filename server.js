const express = require('express');
const path = require('path');
const fs = require('fs');
const morgan = require('morgan');
const busboy = require('busboy');

const app = express();
const PORT = 3001;

const PROJECT_DIR = __dirname;
const UPLOADS_DIR = path.join(PROJECT_DIR, 'uploads');
const PUBLIC_DIR = path.join(PROJECT_DIR, 'public');
const METADATA_FILE = path.join(PROJECT_DIR, 'metadata.json');

[UPLOADS_DIR, PUBLIC_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});
if (!fs.existsSync(METADATA_FILE)) fs.writeFileSync(METADATA_FILE, JSON.stringify([]));

app.use(morgan('dev'));
app.use(express.json());
app.use(express.static(PUBLIC_DIR));
app.use('/archives', express.static(UPLOADS_DIR));

app.get('/api/list', (req, res) => {
    try {
        const data = JSON.parse(fs.readFileSync(METADATA_FILE));
        res.json(data);
    } catch (e) { res.json([]); }
});

app.delete('/api/archive/:id', (req, res) => {
    const { id } = req.params;
    let metadata = JSON.parse(fs.readFileSync(METADATA_FILE));
    const item = metadata.find(i => i.id === id);
    if (item) {
        const targetDir = path.join(UPLOADS_DIR, item.rootFolder);
        if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
        metadata = metadata.filter(i => i.id !== id);
        fs.writeFileSync(METADATA_FILE, JSON.stringify(metadata, null, 2));
        return res.json({ ok: true });
    }
    res.status(404).send('Not found');
});

app.post('/api/upload', (req, res) => {
    // preservePath: true 确保收到 "Folder/css/style.css"
    const bb = busboy({ headers: req.headers, preservePath: true });
    let title = '';
    let firstFolderName = '';
    let filePromises = [];
    
    bb.on('field', (name, val) => {
        if (name === 'title') title = val;
    });

    bb.on('file', (name, file, info) => {
        const fullRelativePath = info.filename; // 如 "ChatExport/messages.html"
        const parts = fullRelativePath.split('/');
        
        // 记录第一层文件夹名（作为 ID 和 URL 根）
        if (!firstFolderName && parts.length > 0) {
            firstFolderName = parts[0];
        }

        // 直接存入 uploads/ 下，保持原样。路径即 uploads/ChatExport/messages.html
        const savePath = path.join(UPLOADS_DIR, fullRelativePath);
        fs.mkdirSync(path.dirname(savePath), { recursive: true });
        
        const promise = new Promise((resolve, reject) => {
            const writeStream = fs.createWriteStream(savePath);
            file.pipe(writeStream);
            writeStream.on('finish', resolve);
            writeStream.on('error', reject);
        });
        filePromises.push(promise);
    });

    bb.on('finish', async () => {
        try {
            await Promise.all(filePromises);
            
            if (!firstFolderName) return res.status(400).send('上传失败：未检测到文件夹结构');

            const metadata = JSON.parse(fs.readFileSync(METADATA_FILE));
            // 覆盖同名记录
            const cleanMetadata = metadata.filter(m => m.rootFolder !== firstFolderName);
            
            cleanMetadata.unshift({
                id: Date.now().toString(),
                title: title || firstFolderName,
                date: new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
                rootFolder: firstFolderName,
                entry: 'messages.html' // 假设 messages.html 总是在拖入的文件夹的第一级
            });
            
            fs.writeFileSync(METADATA_FILE, JSON.stringify(cleanMetadata, null, 2));
            res.status(200).json({ ok: true });
        } catch (err) {
            res.status(500).send('服务器错误: ' + err.message);
        }
    });

    req.pipe(bb);
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Archive server running at http://0.0.0.0:${PORT}`);
});
