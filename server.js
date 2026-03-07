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
app.use(express.json({ limit: '50mb' }));

const DB_FILE = path.join(__dirname, 'database.json');

function readDB() {
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        return JSON.parse(data);
    } catch (err) {
        return { users: [], messages: [], onlineUsers: [] };
    }
}

function writeDB(data) {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
    } catch (err) {
        console.error('Ошибка записи БД:', err);
    }
}

app.post('/api/register', async (req, res) => {
    const { username, position, password, inviteCode } = req.body;
    if (inviteCode !== 'COMPANY2024') {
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
        password: hashedPassword,
        avatar: null,
        darkMode: false
    };
    db.users.push(newUser);
    writeDB(db);
    res.json({ msg: 'User created' });
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    const db = readDB();
    const user = db.users.find(u => u.username === username);
    if (!user || !await bcrypt.compare(password, user.password)) {
        return res.status(400).json({ msg: 'Неверные данные' });
    }
    const token = jwt.sign({ id: user.id, username: user.username }, 'secretkey123');
    res.json({ token, user: { id: user.id, username: user.username, position: user.position, darkMode: user.darkMode } });
});

app.get('/api/messages', (req, res) => {
    const db = readDB();
    res.json(db.messages);
});

app.get('/api/users', (req, res) => {
    const db = readDB();
    res.json(db.users);
});

app.post('/api/online', (req, res) => {
    const { userId, isOnline } = req.body;
    const db = readDB();
    if (isOnline) {
        if (!db.onlineUsers.includes(userId)) {
            db.onlineUsers.push(userId);
        }
    } else {
        db.onlineUsers = db.onlineUsers.filter(id => id !== userId);
    }
    writeDB(db);
    res.json({ success: true });
});

app.get('/api/online', (req, res) => {
    const db = readDB();
    res.json(db.onlineUsers);
});

app.post('/api/change-password', async (req, res) => {
    const { userId, oldPassword, newPassword } = req.body;
    const db = readDB();
    const user = db.users.find(u => u.id === userId);
    if (!user || !await bcrypt.compare(oldPassword, user.password)) {
        return res.status(400).json({ msg: 'Неверный старый пароль' });
    }
    user.password = await bcrypt.hash(newPassword, 10);
    writeDB(db);
    res.json({ msg: 'Пароль изменен' });
});

app.post('/api/theme', (req, res) => {
    const { userId, darkMode } = req.body;
    const db = readDB();
    const user = db.users.find(u => u.id === userId);
    if (user) {
        user.darkMode = darkMode;
        writeDB(db);
    }
    res.json({ success: true });
});

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('send_message', (data) => {
        const db = readDB();
        const newMessage = {
            _id: Date.now().toString(),
            sender: { _id: data.senderId, username: data.senderName, position: data.senderPosition },
            content: data.content,
            type: data.type,
            chatType: data.chatType || 'general',
            chatId: data.chatId || 'general',
            recipients: data.recipients || [],
            timestamp: new Date(),
            readBy: []
        };
        db.messages.push(newMessage);
        writeDB(db);
        io.emit('receive_message', newMessage);
    });

    socket.on('mark_read', (data) => {
        const db = readDB();
        const message = db.messages.find(m => m._id === data.messageId);
        if (message && !message.readBy.includes(data.userId)) {
            message.readBy.push(data.userId);
            writeDB(db);
        }
    });

    socket.on('edit_message', (data) => {
        const db = readDB();
        const message = db.messages.find(m => m._id === data.messageId);
        if (message && message.sender._id === data.userId) {
            message.content = data.newContent;
            writeDB(db);
            io.emit('message_edited', message);
        }
    });

    socket.on('delete_message', (data) => {
        const db = readDB();
        const messageIndex = db.messages.findIndex(m => m._id === data.messageId);
        if (messageIndex !== -1) {
            db.messages.splice(messageIndex, 1);
            writeDB(db);
            io.emit('message_deleted', data.messageId);
        }
    });

    socket.on('add_reaction', (data) => {
        const db = readDB();
        const message = db.messages.find(m => m._id === data.messageId);
        if (message) {
            if (!message.reactions) message.reactions = {};
            if (!message.reactions[data.emoji]) message.reactions[data.emoji] = [];
            if (!message.reactions[data.emoji].includes(data.userId)) {
                message.reactions[data.emoji].push(data.userId);
                writeDB(db);
                io.emit('reaction_added', { messageId: data.messageId, emoji: data.emoji, userId: data.userId });
            }
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected');
    });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));