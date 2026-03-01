const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*" }
});

app.use(cors());
app.use((req, res, next) => {
    console.log('Получен запрос:', req.method, req.url);
    next();
});
app.use(express.json({ limit: '50mb' }));

const DB_FILE = path.join(__dirname, 'database.json');

// Функции для работы с базой данных
function readDB() {
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        return JSON.parse(data);
    } catch (err) {
        console.error('Ошибка чтения БД:', err);
        return { users: [], messages: [] };
    }
}

function writeDB(data) {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
    } catch (err) {
        console.error('Ошибка записи БД:', err);
    }
}

// --- API ROUTES ---

// Регистрация
app.post('/api/register', async (req, res) => {
    const { username, position, password, inviteCode } = req.body;
    console.log('Полученные данные:', req.body); // Логирование
    if (inviteCode !== 'COMPANY2024') {
        console.log('Неверный код:', inviteCode); // Логирование
        return res.status(400).json({ msg: 'Неверный инвайт-код' });
    }
    const db = readDB();
    if (db.users.find(u => u.username === username)) {
        return res.status(400).json({ msg: 'User already exists' });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = {
        id: Date.now().toString(),
        username,
        position,
        password: hashedPassword
    };
    db.users.push(newUser);
    writeDB(db);
    res.json({ msg: 'User created' });
});

// Вход
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    const db = readDB();
    const user = db.users.find(u => u.username === username);
    if (!user || !await bcrypt.compare(password, user.password)) {
        return res.status(400).json({ msg: 'Неверные данные' });
    }
    const token = jwt.sign({ id: user.id, username: user.username }, 'secretkey123');
    res.json({ token, user: { id: user.id, username: user.username, position: user.position } });
});

// Получить сообщения
app.get('/api/messages', (req, res) => {
    const db = readDB();
    res.json(db.messages);
});

// --- SOCKET.IO ---
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('send_message', (data) => {
        const db = readDB();
        const newMessage = {
            _id: Date.now().toString(),
            sender: { _id: data.senderId, username: data.senderName, position: data.senderPosition },
            content: data.content,
            type: data.type,
            timestamp: new Date()
        };
        db.messages.push(newMessage);
        writeDB(db);
        io.emit('receive_message', newMessage);
    });

    socket.on('disconnect', () => {
        console.log('User disconnected');
    });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));