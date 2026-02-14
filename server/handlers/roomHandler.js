const { validateUsername, validateRoomName, sanitizeInput } = require('../utils/validation');
const { log } = require('../utils/logger');
const { checkRateLimit } = require('../utils/rateLimit');
const Player = require('../models/Player');
const Room = require('../models/Room');
const { INITIAL_PRICES } = require('../data/constants');

function generateRoomId() {
    return 'room_' + Math.random().toString(36).substr(2, 9);
}

function calculatePortfolioValue(portfolio, prices) {
    let total = 0;
    for (const [product, quantity] of Object.entries(portfolio)) {
        total += quantity * prices[product];
    }
    return total;
}

function calculateTotalWealth(player, prices) {
    return player.cash + calculatePortfolioValue(player.portfolio, prices);
}

module.exports = (io, socket, { rooms, playerRooms, playerSockets, disconnectTimeouts }) => {
    // Get list of available rooms
    socket.on('getRooms', () => {
        if (!checkRateLimit(socket.id, 'getRooms', 5, 2000)) {
            socket.emit('error', { message: 'Çok fazla istek. Lütfen bekleyin.' });
            return;
        }

        try {
            const roomList = Array.from(rooms.values())
                .map(room => ({
                    id: room.id,
                    name: room.name,
                    playerCount: room.players.filter(p => !p.disconnected).length,
                    maxPlayers: 6,
                    gameStarted: room.gameStarted
                }))
                .filter(room => !room.gameStarted && room.playerCount < 6);

            socket.emit('roomList', roomList);
            socket.connectionState.lastActivity = Date.now();
        } catch (error) {
            log(`Error in getRooms for ${socket.id}: ${error.message}`, 'error');
            socket.emit('error', { message: 'Odalar yüklenirken bir hata oluştu' });
        }
    });

    // Create new room
    socket.on('createRoom', ({ username, roomName }) => {
        try {
            if (!validateUsername(username)) {
                socket.emit('error', { message: 'Geçersiz kullanıcı adı. 1-20 karakter arası olmalı.' });
                return;
            }

            if (!validateRoomName(roomName)) {
                socket.emit('error', { message: 'Geçersiz oda adı. 1-30 karakter arası olmalı.' });
                return;
            }

            if (!checkRateLimit(socket.id, 'createRoom', 3, 5000)) {
                socket.emit('error', { message: 'Çok fazla istek. Lütfen bekleyin.' });
                return;
            }

            if (socket.connectionState.roomId) {
                socket.emit('error', { message: 'Zaten bir odadasınız' });
                return;
            }

            const sanitizedUsername = sanitizeInput(username);
            const sanitizedRoomName = sanitizeInput(roomName);
            const roomId = generateRoomId();

            const player = new Player(socket.id, sanitizedUsername);
            const room = new Room(roomId, sanitizedRoomName, socket.id);
            room.addPlayer(player);

            rooms.set(roomId, room);
            playerRooms.set(socket.id, roomId);
            playerSockets.set(socket.id, { username: sanitizedUsername, roomId });
            socket.connectionState.roomId = roomId;
            socket.connectionState.username = sanitizedUsername;
            socket.join(roomId);

            log(`Room created: ${roomId} by ${sanitizedUsername}`, 'info');
            socket.emit('roomCreated', { roomId, room });
            io.to(roomId).emit('playerJoined', room.players.map(p => ({
                id: p.id,
                username: p.username,
                disconnected: p.disconnected
            })));
            socket.connectionState.lastActivity = Date.now();
        } catch (error) {
            log(`Error in createRoom for ${socket.id}: ${error.message}`, 'error');
            socket.emit('error', { message: 'Oda oluşturulurken bir hata oluştu' });
        }
    });

    // Join existing room
    socket.on('joinRoom', ({ username, roomId }) => {
        try {
            if (!validateUsername(username)) {
                socket.emit('error', { message: 'Geçersiz kullanıcı adı' });
                return;
            }

            if (!roomId || typeof roomId !== 'string') {
                socket.emit('error', { message: 'Geçersiz oda ID' });
                return;
            }

            if (!checkRateLimit(socket.id, 'joinRoom', 5, 3000)) {
                socket.emit('error', { message: 'Çok fazla istek. Lütfen bekleyin.' });
                return;
            }

            if (socket.connectionState.roomId && socket.connectionState.roomId !== roomId) {
                socket.emit('error', { message: 'Zaten başka bir odadasınız' });
                return;
            }

            const room = rooms.get(roomId);
            if (!room) {
                socket.emit('error', { message: 'Oda bulunamadı' });
                return;
            }

            if (room.gameStarted) {
                socket.emit('error', { message: 'Oyun zaten başlamış' });
                return;
            }

            const activePlayers = room.players.filter(p => !p.disconnected).length;
            if (activePlayers >= 6) {
                socket.emit('error', { message: 'Oda dolu' });
                return;
            }

            const usernameExists = room.players.some(p => p.username === sanitizeInput(username) && !p.disconnected);
            if (usernameExists) {
                socket.emit('error', { message: 'Bu kullanıcı adı odada zaten kullanılıyor' });
                return;
            }

            const sanitizedUsername = sanitizeInput(username);
            const player = new Player(socket.id, sanitizedUsername);

            room.addPlayer(player);
            playerRooms.set(socket.id, roomId);
            playerSockets.set(socket.id, { username: sanitizedUsername, roomId });
            socket.connectionState.roomId = roomId;
            socket.connectionState.username = sanitizedUsername;
            socket.join(roomId);

            log(`Player ${sanitizedUsername} joined room ${roomId}`, 'info');
            socket.emit('roomJoined', { roomId, room });
            io.to(roomId).emit('playerJoined', room.players.map(p => ({
                id: p.id,
                username: p.username,
                disconnected: p.disconnected
            })));
            socket.connectionState.lastActivity = Date.now();
        } catch (error) {
            log(`Error in joinRoom for ${socket.id}: ${error.message}`, 'error');
            socket.emit('error', { message: 'Odaya katılırken bir hata oluştu' });
        }
    });

    // Reconnect handler
    socket.on('reconnectPlayer', ({ username, roomId }) => {
        try {
            if (!validateUsername(username) || !roomId) {
                socket.emit('error', { message: 'Geçersiz yeniden bağlanma bilgileri' });
                return;
            }

            if (!checkRateLimit(socket.id, 'reconnectPlayer', 5, 5000)) {
                socket.emit('error', { message: 'Çok fazla yeniden bağlanma denemesi' });
                return;
            }

            const room = rooms.get(roomId);
            if (!room) {
                socket.emit('error', { message: 'Oda bulunamadı' });
                return;
            }

            const sanitizedUsername = sanitizeInput(username);
            let existingPlayer = room.players.find(p => p.username === sanitizedUsername && p.disconnected);
            if (!existingPlayer) {
                existingPlayer = room.players.find(p => p.username === sanitizedUsername);
            }

            if (existingPlayer) {
                const timeoutId = disconnectTimeouts.get(existingPlayer.id);
                if (timeoutId) {
                    clearTimeout(timeoutId);
                    disconnectTimeouts.delete(existingPlayer.id);
                }

                const oldSocketId = existingPlayer.id;
                existingPlayer.id = socket.id;
                existingPlayer.disconnected = false;
                existingPlayer.lastSeen = Date.now();

                playerRooms.delete(oldSocketId);
                playerRooms.set(socket.id, roomId);
                playerSockets.delete(oldSocketId);
                playerSockets.set(socket.id, { username, roomId });
                socket.join(roomId);

                if (room.founder === oldSocketId) {
                    room.founder = socket.id;
                }

                if (room.gameStarted) {
                    socket.emit('gameStarted', {
                        turn: room.currentTurn,
                        news: room.currentNews,
                        insiderNews: room.insiderNews,
                        products: room.products,
                        players: room.players.map(p => ({
                            id: p.id,
                            username: p.username,
                            cash: p.cash,
                            portfolio: p.portfolio,
                            fakeNewsUsed: p.fakeNewsUsed,
                            disconnected: p.disconnected
                        }))
                    });

                    if (existingPlayer.insiderInfo) {
                        socket.emit('insiderInfo', existingPlayer.insiderInfo);
                    } else {
                        socket.emit('insiderInfo', null);
                    }

                    // Send current leaderboard
                    const leaderboard = room.players
                        .map(p => ({
                            id: p.id,
                            username: p.username,
                            totalWealth: calculateTotalWealth(p, room.products)
                        }))
                        .sort((a, b) => b.totalWealth - a.totalWealth);

                    socket.emit('newTurn', {
                        turn: room.currentTurn,
                        news: room.currentNews,
                        insiderNews: room.insiderNews,
                        products: room.products,
                        priceHistory: room.priceHistory,
                        leaderboard: leaderboard,
                        blockedSector: room.blockedSector
                    });

                    if (room.auction && room.auction.active) {
                        socket.emit('auctionStarted', {
                            card: room.auction.card,
                            turn: room.currentTurn,
                            endTime: room.auction.endTime
                        });

                        Object.entries(room.auction.bids).forEach(([bidderId, amount]) => {
                            socket.emit('bidUpdate', {
                                playerId: bidderId,
                                amount: amount,
                                bidsCount: Object.keys(room.auction.bids).length,
                                totalPlayers: room.players.filter(p => !p.disconnected).length
                            });
                        });
                    }
                } else {
                    socket.emit('roomJoined', { roomId, room });
                }

                io.to(roomId).emit('playerReconnected', {
                    playerId: socket.id,
                    username: sanitizedUsername,
                    players: room.players.map(p => ({
                        id: p.id,
                        username: p.username,
                        disconnected: p.disconnected
                    }))
                });

                socket.connectionState.roomId = roomId;
                socket.connectionState.username = sanitizedUsername;
                socket.connectionState.lastActivity = Date.now();
                log(`Player ${sanitizedUsername} reconnected to room ${roomId}`, 'info');
            } else {
                socket.emit('error', { message: 'Yeniden bağlanma başarısız - oyuncu bulunamadı' });
            }
        } catch (error) {
            log(`Error in reconnectPlayer for ${socket.id}: ${error.message}`, 'error');
            socket.emit('error', { message: 'Yeniden bağlanma sırasında bir hata oluştu' });
        }
    });

    socket.on('disconnect', (reason) => {
        log(`Player disconnected: ${socket.id}, reason: ${reason}`, 'warn');
        socket.connectionState.connected = false;

        const roomId = playerRooms.get(socket.id) || socket.connectionState.roomId;
        if (roomId) {
            const room = rooms.get(roomId);
            if (room) {
                const player = room.players.find(p => p.id === socket.id);

                if (player) {
                    player.disconnected = true;
                    player.lastSeen = Date.now();

                    if (room.gameStarted) {
                        io.to(roomId).emit('playerDisconnected', {
                            playerId: socket.id,
                            username: player.username,
                            players: room.players.map(p => ({
                                id: p.id,
                                username: p.username,
                                disconnected: p.disconnected
                            }))
                        });

                        const timeoutId = setTimeout(() => {
                            if (player.disconnected) {
                                room.removePlayer(player.id);
                                playerRooms.delete(player.id);
                                playerSockets.delete(player.id);
                                disconnectTimeouts.delete(player.id);

                                io.to(roomId).emit('playerLeft', {
                                    playerId: player.id,
                                    players: room.players.map(p => ({
                                        id: p.id,
                                        username: p.username,
                                        disconnected: p.disconnected
                                    }))
                                });

                                if (room.players.every(p => p.disconnected)) {
                                    rooms.delete(roomId);
                                    log(`Room ${roomId} deleted (empty)`, 'info');
                                }
                            }
                        }, 60000); // 1 minute to reconnect

                        disconnectTimeouts.set(player.id, timeoutId);
                    } else {
                        room.removePlayer(player.id);
                        playerRooms.delete(socket.id);
                        playerSockets.delete(socket.id);

                        io.to(roomId).emit('playerLeft', {
                            playerId: socket.id,
                            players: room.players.map(p => ({
                                id: p.id,
                                username: p.username,
                                disconnected: p.disconnected
                            }))
                        });

                        if (room.players.length === 0) {
                            rooms.delete(roomId);
                            log(`Room ${roomId} deleted (empty)`, 'info');
                        } else if (room.founder === socket.id) {
                            room.founder = room.players[0].id;
                            io.to(roomId).emit('roomJoined', { roomId, room });
                        }
                    }
                }
            }
        }
    });
};
