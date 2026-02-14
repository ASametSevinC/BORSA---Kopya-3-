const { validateQuantity } = require('../utils/validation');
const { checkRateLimit } = require('../utils/rateLimit');
const { log } = require('../utils/logger');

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

module.exports = (io, socket, { rooms }) => {

    socket.on('marketBuy', ({ roomId, product, quantity }) => {
        try {
            if (!roomId || !product || !validateQuantity(quantity)) {
                socket.emit('error', { message: 'Geçersiz işlem parametreleri' });
                return;
            }
            if (!checkRateLimit(socket.id, 'marketBuy', 20, 1000)) {
                socket.emit('error', { message: 'Çok hızlı işlem.' });
                return;
            }

            const room = rooms.get(roomId);
            if (!room || !room.gameStarted) { socket.emit('error', { message: 'Oyun başlamadı' }); return; }
            if (room.auction && room.auction.active) { socket.emit('error', { message: 'Müzayede sırasında işlem yapılamaz!' }); return; }

            // Check blocked sector (Grev Çağrısı) - Grev prevents Sales, actually text said "kimse satış yapamaz, sadece alım yapılabilir."
            // So Buy is OK?
            // "kimse satış yapamaz, sadece alım yapılabilir." -> Sell impossible, Buy possible.
            // Checking 'sell' handler logic for handling block.

            const player = room.players.find(p => p.id === socket.id && !p.disconnected);
            if (!player) { socket.emit('error', { message: 'Oyuncu bulunamadı' }); return; }
            if (!room.products[product]) { socket.emit('error', { message: 'Geçersiz ürün' }); return; }
            if (player.isFrozen) { socket.emit('error', { message: 'Hesaplarınız donduruldu! İşlem yapamazsınız.' }); return; }

            const cost = room.products[product] * quantity;
            if (player.cash < cost) { socket.emit('error', { message: 'Yetersiz bakiye' }); return; }

            // Apply Whale Discount if active
            let discount = 0;
            const whaleBuff = player.activeEffects.find(e => e.id === 6); // Balina İndirimi
            if (whaleBuff) {
                discount = cost * 0.20;
            }
            const finalCost = cost - discount;

            player.cash -= finalCost;
            player.portfolio[product] = (player.portfolio[product] || 0) + quantity;
            player.lastSeen = Date.now();
            socket.connectionState.lastActivity = Date.now();

            io.to(roomId).emit('playerUpdate', {
                playerId: player.id,
                cash: player.cash,
                portfolio: player.portfolio
            });

            socket.emit('transactionSuccess', { type: 'buy', product, quantity, price: room.products[product] });
            log(`Player ${player.username} bought ${quantity} ${product}`, 'info');
        } catch (error) {
            log(`Error in marketBuy: ${error.message}`, 'error');
            socket.emit('error', { message: 'Hata oluştu' });
        }
    });

    socket.on('marketSell', ({ roomId, product, quantity }) => {
        try {
            if (!roomId || !product || !validateQuantity(quantity)) {
                socket.emit('error', { message: 'Geçersiz işlem parametreleri' });
                return;
            }
            if (!checkRateLimit(socket.id, 'marketSell', 20, 1000)) {
                socket.emit('error', { message: 'Çok hızlı işlem.' });
                return;
            }

            const room = rooms.get(roomId);
            if (!room || !room.gameStarted) { socket.emit('error', { message: 'Oyun başlamadı' }); return; }
            if (room.auction && room.auction.active) { socket.emit('error', { message: 'Müzayede sırasında işlem yapılamaz!' }); return; }

            // Check blocked sector
            if (room.blockedSector === product) {
                socket.emit('error', { message: `${product.toUpperCase()} sektöründe grev var! Satış yapılamaz.` });
                return;
            }

            const player = room.players.find(p => p.id === socket.id && !p.disconnected);
            if (!player) { socket.emit('error', { message: 'Oyuncu bulunamadı' }); return; }
            if (!room.products[product]) { socket.emit('error', { message: 'Geçersiz ürün' }); return; }
            if (player.isFrozen) { socket.emit('error', { message: 'Hesaplarınız donduruldu! İşlem yapamazsınız.' }); return; }

            if ((player.portfolio[product] || 0) < quantity) { socket.emit('error', { message: 'Yetersiz stok' }); return; }

            const baseRevenue = room.products[product] * quantity;

            // Check Offshore Account (No Tax)
            let taxRate = 0.20;
            const offshoreBuff = player.activeEffects.find(e => e.id === 7);
            if (offshoreBuff) taxRate = 0;

            const tax = baseRevenue * taxRate;
            const netRevenue = baseRevenue - tax;

            // Whale Effect Check
            const playerWealth = calculateTotalWealth(player, room.products);
            const leaderboard = room.players
                .filter(p => !p.disconnected)
                .map(p => ({ ...p, wealth: calculateTotalWealth(p, room.products) }))
                .sort((a, b) => b.wealth - a.wealth);

            const isWhale = leaderboard.length > 0 && leaderboard[0].id === player.id;
            const isLargeSell = baseRevenue >= 50000;

            if (isWhale && isLargeSell) {
                room.products[product] = Math.max(1, room.products[product] * 0.95);
                io.to(roomId).emit('whaleEffect', {
                    player: player.username,
                    product,
                    newPrice: room.products[product]
                });
            }

            player.cash += netRevenue;
            player.portfolio[product] = (player.portfolio[product] || 0) - quantity;
            player.lastSeen = Date.now();
            socket.connectionState.lastActivity = Date.now();

            io.to(roomId).emit('playerUpdate', {
                playerId: player.id,
                cash: player.cash,
                portfolio: player.portfolio
            });

            socket.emit('transactionSuccess', {
                type: 'sell',
                product,
                quantity,
                price: room.products[product],
                tax: tax,
                netRevenue: netRevenue
            });
            log(`Player ${player.username} sold ${quantity} ${product}`, 'info');

        } catch (error) {
            log(`Error in marketSell: ${error.message}`, 'error');
            socket.emit('error', { message: 'Hata oluştu' });
        }
    });
};
