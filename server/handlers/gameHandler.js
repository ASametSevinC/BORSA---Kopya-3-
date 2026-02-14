const { checkRateLimit } = require('../utils/rateLimit');
const { log } = require('../utils/logger');
const { calculateTotalWealth, calculatePortfolioValue } = require('../models/Room').prototype; // Or helper?
// Re-implementing helpers locally or importing them if they are in Room.js
// Actually I didn't export helpers from Room.js cleanly. Let's redefine them or move to utils.
// I'll redefine them here for now to avoid circular deps or complex requires, 
// OR better move them to a shared helper file if used in multiple places.
// They are used in roomHandler too.
// I'll assume they are available or simple enough to duplicate for now to save tool calls/context switching.
const { AUCTION_CARDS } = require('../data/constants');

// Redefining helpers for simplicity in this file
function calculatePortfolioValueLocal(portfolio, prices) {
    let total = 0;
    for (const [product, quantity] of Object.entries(portfolio)) {
        total += quantity * prices[product];
    }
    return total;
}

function calculateTotalWealthLocal(player, prices) {
    return player.cash + calculatePortfolioValueLocal(player.portfolio, prices);
}

module.exports = (io, socket, { rooms }) => {

    // --- Auction Logic (Internal Helper) ---
    function startAuction(room) {
        const card = AUCTION_CARDS[Math.floor(Math.random() * AUCTION_CARDS.length)];
        const duration = 20000;
        const endTime = Date.now() + duration;

        room.auction = {
            active: true,
            pending: false,
            card: card,
            bids: {},
            winner: null,
            status: 'bidding',
            endTime: endTime,
            targetSelectionTimeout: null,
            biddingTimeout: setTimeout(() => {
                log(`Auction time expired for room ${room.id}. Resolving.`, 'info');
                resolveAuction(room);
            }, duration)
        };

        io.to(room.id).emit('auctionStarted', {
            card: card,
            turn: room.currentTurn,
            endTime: endTime
        });

        log(`Auction started in room ${room.id} for card ${card.name}`, 'info');
    }

    function resolveAuction(room) {
        if (room.auction.biddingTimeout) {
            clearTimeout(room.auction.biddingTimeout);
            room.auction.biddingTimeout = null;
        }

        const bids = Object.entries(room.auction.bids);
        if (bids.length === 0) {
            io.to(room.id).emit('notification', { message: 'Teklif gelmediği için müzayede iptal edildi.', type: 'info' });
            endAuction(room);
            return;
        }

        bids.sort((a, b) => b[1] - a[1]);
        const highestBid = bids[0][1];
        const winners = bids.filter(bid => bid[1] === highestBid);
        const winnerEntry = winners[Math.floor(Math.random() * winners.length)]; // Random winner among ties
        const winnerId = winnerEntry[0];

        const winner = room.players.find(p => p.id === winnerId);

        if (winner) {
            winner.cash -= highestBid;
            room.auction.winner = winnerId;
            winner.pendingCard = room.auction.card;

            io.to(room.id).emit('auctionResult', {
                winner: winner.username,
                amount: highestBid,
                card: room.auction.card,
                winnerId: winnerId
            });

            io.to(winner.id).emit('playerUpdate', {
                playerId: winner.id,
                cash: winner.cash,
                portfolio: winner.portfolio,
                pendingCard: winner.pendingCard
            });

            setTimeout(() => endAuction(room), 2000);
        } else {
            endAuction(room);
        }
    }

    function endAuction(room) {
        room.auction.active = false;
        room.auction.status = 'idle';
        room.auction.bids = {};

        setTimeout(() => {
            const allNews = room.selectNewsForTurn(room.currentTurn);
            room.currentNews = allNews.slice(0, 3);
            room.insiderNews = allNews[3];
            room.usedNewsIds.push(...allNews.map(n => n.id));

            if (room.currentTurn < 15) {
                const randomPlayerIndex = Math.floor(Math.random() * room.players.length);
                room.players.forEach(p => p.insiderInfo = null);
                room.players[randomPlayerIndex].insiderInfo = room.insiderNews;

                const insiderPlayer = room.players[randomPlayerIndex];
                io.to(insiderPlayer.id).emit('insiderInfo', room.insiderNews);

                room.players.forEach(player => {
                    if (player.id !== insiderPlayer.id) {
                        io.to(player.id).emit('insiderInfo', null);
                    }
                });
            }

            room.players.forEach(player => {
                player.activeEffects = player.activeEffects.filter(effect => {
                    effect.duration--;
                    return effect.duration > 0;
                });
            });

            room.players.forEach(p => p.isFrozen = false);
            room.blockedSector = null;

            room.players.forEach(player => {
                player.activeEffects.forEach(effect => {
                    if (effect.id === 1) {
                        const target = room.players.find(p => p.id === effect.targetId);
                        if (target) target.isFrozen = true;
                    }
                    if (effect.id === 4) {
                        room.blockedSector = effect.targetSector;
                    }
                });
            });

            const leaderboard = room.players
                .filter(p => !p.disconnected)
                .map(p => ({
                    id: p.id,
                    username: p.username,
                    totalWealth: calculateTotalWealthLocal(p, room.products)
                }))
                .sort((a, b) => b.totalWealth - a.totalWealth);

            io.to(room.id).emit('newTurn', {
                turn: room.currentTurn,
                news: room.currentNews,
                insiderNews: room.insiderNews,
                products: room.products,
                priceHistory: room.priceHistory,
                leaderboard: leaderboard,
                blockedSector: room.blockedSector
            });

        }, 1000);
    }

    function applyCardEffect(room, winner, target) {
        const card = room.auction.card;

        if (card.id === 1) { // Mali Şube
            const targetPlayer = room.players.find(p => p.id === target);
            if (targetPlayer) {
                winner.activeEffects.push({ id: 1, name: card.name, targetId: targetPlayer.id, duration: card.duration });
                io.to(room.id).emit('effectApplied', { message: `${winner.username}, ${targetPlayer.username}'in hesaplarını dondurdu!`, type: 'error' });
            }
        } else if (card.id === 2) { // Kara Propaganda
            const targetPlayer = room.players.find(p => p.id === target);
            if (targetPlayer) {
                winner.activeEffects.push({ id: 2, name: card.name, targetId: targetPlayer.id, duration: card.duration });
                io.to(room.id).emit('effectApplied', { message: `${winner.username}, ${targetPlayer.username}'e kara propaganda yapıyor!`, type: 'warn' });
            }
        } else if (card.id === 3) { // Siber Saldırı
            const targetPlayer = room.players.find(p => p.id === target);
            if (targetPlayer) {
                const loss = Math.floor(targetPlayer.cash * 0.10);
                targetPlayer.cash -= loss;
                io.to(room.id).emit('effectApplied', { message: `${winner.username} siber saldırı ile ${targetPlayer.username}'den ${loss}$ sildi!`, type: 'error' });
                io.to(targetPlayer.id).emit('playerUpdate', { playerId: targetPlayer.id, cash: targetPlayer.cash, portfolio: targetPlayer.portfolio });
            }
        } else if (card.id === 4) { // Grev Çağrısı
            if (room.products[target]) {
                winner.activeEffects.push({ id: 4, name: card.name, targetSector: target, duration: card.duration });
                io.to(room.id).emit('effectApplied', { message: `${target.toUpperCase()} sektöründe grev başladı! Satış yapılamaz.`, type: 'warn' });
            }
        } else if (card.type === 'self_buff') {
            winner.activeEffects.push({ id: card.id, name: card.name, duration: card.duration });
            io.to(room.id).emit('effectApplied', { message: `${winner.username} ${card.name} özelliğini kazandı!`, type: 'success' });
        }
    }


    function proceedToNextTurn(room) {
        // Apply news effects
        if (room.currentNews && Array.isArray(room.currentNews)) {
            const allNewsToApply = [...room.currentNews];
            if (room.insiderNews) allNewsToApply.push(room.insiderNews);

            allNewsToApply.forEach((news, index) => {
                if (!news || !news.effects) return;

                if (room.nullifiedNewsIndex !== null) {
                    if (index < room.currentNews.length && index === room.nullifiedNewsIndex) return;
                    if (index === room.currentNews.length && room.insiderNews && room.nullifiedNewsIndex === 3) return;
                }
                Object.entries(news.effects).forEach(([product, effect]) => {
                    if (room.products[product] !== undefined) {
                        const multiplier = 1 + (effect / 100);
                        room.products[product] = Math.max(1, room.products[product] * multiplier);
                    }
                });
            });
        }

        room.nullifiedNewsIndex = null;
        if (room.products) {
            room.priceHistory.push({ ...room.products });
            if (room.priceHistory.length > 15) room.priceHistory.shift();
        }

        room.currentTurn++;

        // Game Over Check
        if (room.currentTurn > 15) {
            const finalRankings = room.players.filter(p => !p.disconnected).map(p => ({
                username: p.username, cash: p.cash,
                portfolioValue: calculatePortfolioValueLocal(p.portfolio, room.products),
                totalWealth: calculateTotalWealthLocal(p, room.products)
            })).sort((a, b) => b.totalWealth - a.totalWealth);

            io.to(room.id).emit('gameOver', { rankings: finalRankings });
            room.gameStarted = false;
            return;
        }

        // Auction Check
        if (room.currentTurn % 5 === 0) {
            startAuction(room);
            return;
        }

        // Initialize Next Turn
        const allNews = room.selectNewsForTurn(room.currentTurn);
        room.currentNews = allNews.slice(0, 3);
        room.insiderNews = allNews[3];
        room.usedNewsIds.push(...allNews.map(n => n.id));

        if (room.currentTurn < 15 && room.players.length > 0) {
            const randomPlayerIndex = Math.floor(Math.random() * room.players.length);
            room.players.forEach(p => p.insiderInfo = null);
            room.players[randomPlayerIndex].insiderInfo = room.insiderNews;

            const insiderPlayer = room.players[randomPlayerIndex];
            if (insiderPlayer) {
                io.to(insiderPlayer.id).emit('insiderInfo', room.insiderNews);
                room.players.forEach(player => {
                    if (player.id !== insiderPlayer.id) {
                        io.to(player.id).emit('insiderInfo', null);
                    }
                });
            }
        }

        room.players.forEach(player => {
            player.activeEffects = player.activeEffects.filter(effect => {
                effect.duration--;
                return effect.duration > 0;
            });
        });

        room.players.forEach(p => p.isFrozen = false);
        room.blockedSector = null;

        room.players.forEach(player => {
            player.activeEffects.forEach(effect => {
                if (effect.id === 1) {
                    const target = room.players.find(p => p.id === effect.targetId);
                    if (target) target.isFrozen = true;
                }
                if (effect.id === 4) {
                    room.blockedSector = effect.targetSector;
                }
            });
        });

        const leaderboard = room.players
            .filter(p => !p.disconnected)
            .map(p => ({
                id: p.id,
                username: p.username,
                totalWealth: calculateTotalWealthLocal(p, room.products)
            }))
            .sort((a, b) => b.totalWealth - a.totalWealth);

        io.to(room.id).emit('newTurn', {
            turn: room.currentTurn,
            news: room.currentNews,
            insiderNews: room.insiderNews,
            products: room.products,
            priceHistory: room.priceHistory,
            leaderboard: leaderboard,
            blockedSector: room.blockedSector
        });

        log(`Turn ${room.currentTurn} started in room ${room.id}`, 'info');
    }

    // --- Socket Events ---

    socket.on('startGame', ({ roomId }) => {
        try {
            if (!roomId) { socket.emit('error', { message: 'Geçersiz oda ID' }); return; }
            if (!checkRateLimit(socket.id, 'startGame', 3, 5000)) { socket.emit('error', { message: 'Çok fazla istek.' }); return; }

            const room = rooms.get(roomId);
            if (!room) { socket.emit('error', { message: 'Oda bulunamadı' }); return; }
            if (room.founder !== socket.id) { socket.emit('error', { message: 'Sadece kurucu oyunu başlatabilir' }); return; }

            const activePlayers = room.players.filter(p => !p.disconnected);
            if (activePlayers.length < 1) { socket.emit('error', { message: 'En az 1 aktif oyuncu gerekli' }); return; }
            if (room.gameStarted) { socket.emit('error', { message: 'Oyun zaten başlamış' }); return; }

            room.gameStarted = true;
            room.currentTurn = 1;
            room.phase = 'news';
            socket.connectionState.lastActivity = Date.now();

            const allNews = room.selectNewsForTurn(1);
            room.currentNews = allNews.slice(0, 3);
            room.insiderNews = allNews[3];
            room.usedNewsIds.push(...allNews.map(n => n.id));

            const randomPlayerIndex = Math.floor(Math.random() * room.players.length);
            room.players[randomPlayerIndex].insiderInfo = room.insiderNews;

            io.to(roomId).emit('gameStarted', {
                turn: room.currentTurn,
                news: room.currentNews,
                insiderNews: room.insiderNews,
                products: room.products,
                players: room.players.map(p => p.toJSON())
            });

            const insiderPlayer = room.players[randomPlayerIndex];
            io.to(insiderPlayer.id).emit('insiderInfo', room.insiderNews);
            room.players.forEach(player => {
                if (player.id !== insiderPlayer.id) io.to(player.id).emit('insiderInfo', null);
            });

            log(`Game started in room ${roomId}`, 'info');
        } catch (error) {
            log(`Error in startGame: ${error.message}`, 'error');
            socket.emit('error', { message: 'Oyun başlatılırken hata oluştu' });
        }
    });

    socket.on('playerReady', ({ roomId }) => {
        try {
            const room = rooms.get(roomId);
            if (!room || !room.gameStarted) return;
            if (room.auction && (room.auction.active || room.auction.pending)) {
                socket.emit('error', { message: 'Müzayede sırasında tur geçilemez.' });
                return;
            }

            const player = room.players.find(p => p.id === socket.id);
            if (!player) return;

            player.isReady = true;

            const activePlayers = room.players.filter(p => !p.disconnected);
            const readyPlayers = activePlayers.filter(p => p.isReady);

            io.to(roomId).emit('readyUpdate', {
                readyCount: readyPlayers.length,
                totalCount: activePlayers.length
            });

            if (readyPlayers.length === activePlayers.length) {
                room.players.forEach(p => p.isReady = false);
                proceedToNextTurn(room);
            }
        } catch (error) {
            log(`Error in playerReady: ${error.message}`, 'error');
        }
    });

    socket.on('placeBid', ({ roomId, amount }) => {
        const room = rooms.get(roomId);
        if (!room || !room.auction.active || room.auction.status !== 'bidding') return;

        const player = room.players.find(p => p.id === socket.id);
        if (!player) return;

        if (amount < 0 || amount > player.cash) {
            socket.emit('error', { message: 'Geçersiz teklif miktarı' });
            return;
        }

        room.auction.bids[player.id] = amount;

        io.to(roomId).emit('bidUpdate', {
            playerId: player.id,
            amount: amount,
            bidsCount: Object.keys(room.auction.bids).length,
            totalPlayers: room.players.filter(p => !p.disconnected).length
        });
    });

    socket.on('useAuctionCard', ({ roomId, targetId }) => {
        const room = rooms.get(roomId);
        if (!room) return;

        const player = room.players.find(p => p.id === socket.id);
        if (!player || !player.pendingCard) return;

        applyCardEffect(room, player, targetId);
        player.pendingCard = null;

        io.to(player.id).emit('playerUpdate', {
            playerId: player.id,
            cash: player.cash,
            portfolio: player.portfolio,
            pendingCard: null
        });
    });

    socket.on('selectCardTarget', ({ roomId, targetId }) => {
        const room = rooms.get(roomId);
        if (!room || !room.auction.active || room.auction.status !== 'selection') return;
        if (room.auction.winner !== socket.id) return;

        if (room.auction.targetSelectionTimeout) {
            clearTimeout(room.auction.targetSelectionTimeout);
            room.auction.targetSelectionTimeout = null;
        }

        const winner = room.players.find(p => p.id === socket.id);
        if (winner) applyCardEffect(room, winner, targetId);
        endAuction(room);
    });
};
