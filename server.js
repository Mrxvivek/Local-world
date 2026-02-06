const express = require('express');
const fs = require('fs');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, { 
    maxHttpBufferSize: 2.5e8 // 250MB Capacity
});
const os = require('os');

const PORT = 3822;
app.use(express.static('public'));

// Persistence Logic: Load data from files
let feedPosts = []; 
let chatHistory = [];
let sharedFiles = [];

try {
    if (fs.existsSync('database.json')) {
        const data = JSON.parse(fs.readFileSync('database.json'));
        feedPosts = data.feedPosts || [];
        chatHistory = data.chatHistory || [];
    }
} catch (e) { console.log("Initializing new database..."); }

const saveData = () => {
    fs.writeFileSync('database.json', JSON.stringify({ feedPosts, chatHistory }));
};

// System Monitoring
setInterval(() => {
    const clients = Array.from(io.sockets.sockets).map(([id, s]) => ({
        id: id,
        name: s.ghostName || "Ghost User"
    }));
    io.emit('online-ghosts', clients);
    
    io.emit('server-stats', {
        memUsed: ((os.totalmem() - os.freemem()) / 1024 / 1024 / 1024).toFixed(2),
        memTotal: (os.totalmem() / 1024 / 1024 / 1024).toFixed(2),
        uptime: (os.uptime() / 3600).toFixed(1),
        clients: io.engine.clientsCount
    });
}, 3000);

io.on('connection', (socket) => {
    socket.emit('load-chat', chatHistory);
    socket.emit('sync-feed', feedPosts);
    socket.emit('sync-files', sharedFiles);

    socket.on('set-ghost-name', (name) => { socket.ghostName = name; });

    socket.on('chat-msg', (msg) => { 
        chatHistory.push(msg); 
        saveData();
        io.emit('chat-msg', msg); 
    });

    socket.on('new-post', (p) => {
        const post = { ...p, id: Date.now(), reactions: {like:0}, comments: [], timestamp: new Date().toLocaleTimeString() };
        feedPosts.unshift(post);
        saveData();
        io.emit('post-broadcast', post);
    });

    socket.on('react-post', ({ postId, type }) => {
        const post = feedPosts.find(p => p.id === postId);
        if (post) { post.reactions[type]++; saveData(); io.emit('update-reactions', { postId, reactions: post.reactions }); }
    });

    socket.on('add-comment', (d) => {
        const post = feedPosts.find(p => p.id === d.postId);
        if (post) { post.comments.push(d); saveData(); io.emit('update-comments', d); }
    });

    socket.on('send-targeted-file', (payload) => {
        const fileObj = { ...payload.file, sender: payload.sender, id: Date.now(), isPrivate: payload.targetId !== "BROADCAST" };
        if (payload.targetId === "BROADCAST") {
            sharedFiles.unshift(fileObj);
            io.emit('file-received', fileObj);
        } else {
            io.to(payload.targetId).emit('file-received', fileObj);
            socket.emit('file-received', fileObj); 
        }
    });
});

http.listen(PORT, '0.0.0.0', () => { console.log(`Ghost Persistent Hub: http://localhost:${PORT}`); });