const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, {
    pingTimeout: 60000,
    pingInterval: 25000,
    transports: ['websocket', 'polling'],
    allowEIO3: true,
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});
const path = require('path');
const { log } = require('./server/utils/logger');

// Handlers
const registerRoomHandlers = require('./server/handlers/roomHandler');
const registerGameHandlers = require('./server/handlers/gameHandler');
const registerMarketHandlers = require('./server/handlers/marketHandler');
const registerP2PHandlers = require('./server/handlers/p2pHandler');

const PORT = process.env.PORT || 3000;

// Serve static files (Legacy frontend for now, will be replaced)
app.use(express.static('public'));

// Global Game State
const rooms = new Map();
const playerRooms = new Map(); // socket.id -> roomId
const playerSockets = new Map(); // socket.id -> { username, roomId }
const disconnectTimeouts = new Map(); // playerId -> timeoutId

io.on('connection', (socket) => {
    log(`New player connected: ${socket.id}`, 'info');

    socket.connectionState = {
        connected: true,
        lastActivity: Date.now(),
        roomId: null,
        username: null
    };

    // Context object passed to all handlers
    const context = {
        rooms,
        playerRooms,
        playerSockets,
        disconnectTimeouts
    };

    // Register Handlers
    registerRoomHandlers(io, socket, context);
    registerGameHandlers(io, socket, context);
    registerMarketHandlers(io, socket, context);
    registerP2PHandlers(io, socket, context);

    // Global Error Handler for socket
    socket.on('error', (error) => {
        log(`Socket error for ${socket.id}: ${error.message}`, 'error');
    });

    // Activity Monitor (optional, socket.io handles keep-alive)
    const originalEmit = socket.emit.bind(socket);
    socket.emit = function (...args) {
        socket.connectionState.lastActivity = Date.now();
        return originalEmit(...args);
    };
});

http.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log(`Modular architecture initialized.`);
});
