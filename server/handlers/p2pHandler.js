module.exports = (io, socket, { rooms }) => {

    socket.on('p2pOffer', ({ roomId, targetPlayerId, product, quantity, price }) => {
        const room = rooms.get(roomId);
        if (!room) return;

        const sender = room.players.find(p => p.id === socket.id);
        if (!sender || sender.portfolio[product] < quantity) {
            socket.emit('error', { message: 'Yetersiz stok' });
            return;
        }
        if (sender.isFrozen) { socket.emit('error', { message: 'Hesaplarınız donduruldu!' }); return; }

        const offer = {
            id: Date.now(),
            senderId: socket.id,
            senderName: sender.username,
            targetPlayerId,
            product,
            quantity,
            price
        };

        room.p2pOffers.push(offer);
        io.to(targetPlayerId).emit('p2pOfferReceived', offer);
        socket.emit('offerSent', offer);
    });

    socket.on('acceptP2pOffer', ({ roomId, offerId }) => {
        const room = rooms.get(roomId);
        if (!room) return;

        const offerIndex = room.p2pOffers.findIndex(o => o.id === offerId);
        if (offerIndex === -1) return;

        const offer = room.p2pOffers[offerIndex];
        const buyer = room.players.find(p => p.id === socket.id);
        const seller = room.players.find(p => p.id === offer.senderId);

        if (!buyer || !seller) return;
        if (buyer.isFrozen || seller.isFrozen) {
            socket.emit('error', { message: 'İşlem başarısız - hesap dondurulmuş.' });
            return;
        }

        const totalCost = offer.price * offer.quantity;
        if (buyer.cash < totalCost) { socket.emit('error', { message: 'Yetersiz bakiye' }); return; }
        if (seller.portfolio[offer.product] < offer.quantity) { socket.emit('error', { message: 'Satıcının stoğu yetersiz' }); return; }

        buyer.cash -= totalCost;
        buyer.portfolio[offer.product] += offer.quantity;
        seller.cash += totalCost;
        seller.portfolio[offer.product] -= offer.quantity;

        room.p2pOffers.splice(offerIndex, 1);

        io.to(roomId).emit('p2pTradeCompleted', {
            buyer: buyer.username,
            seller: seller.username,
            product: offer.product,
            quantity: offer.quantity,
            price: offer.price
        });

        io.to(buyer.id).emit('playerUpdate', { playerId: buyer.id, cash: buyer.cash, portfolio: buyer.portfolio });
        io.to(seller.id).emit('playerUpdate', { playerId: seller.id, cash: seller.cash, portfolio: seller.portfolio });
    });

    socket.on('rejectP2pOffer', ({ roomId, offerId }) => {
        const room = rooms.get(roomId);
        if (!room) return;

        const offerIndex = room.p2pOffers.findIndex(o => o.id === offerId);
        if (offerIndex !== -1) {
            const offer = room.p2pOffers[offerIndex];
            room.p2pOffers.splice(offerIndex, 1);
            io.to(offer.senderId).emit('offerRejected', { offerId });
        }
    });

    socket.on('buyFakeNews', ({ roomId, newsIndex }) => {
        const room = rooms.get(roomId);
        if (!room) return;

        const player = room.players.find(p => p.id === socket.id);
        if (!player) return;

        if (player.fakeNewsUsed) { socket.emit('error', { message: 'Spekülasyon zaten kullanıldı' }); return; }
        if (player.cash < 50000) { socket.emit('error', { message: 'Yetersiz bakiye (50,000$ gerekli)' }); return; }
        if (newsIndex < 0 || newsIndex > 3) { socket.emit('error', { message: 'Geçersiz haber seçimi' }); return; }

        if (newsIndex === 3 && (!player.insiderInfo || !room.insiderNews || player.insiderInfo.id !== room.insiderNews.id)) {
            socket.emit('error', { message: 'Bu haberi görmüyorsunuz' });
            return;
        }

        player.cash -= 50000;
        player.fakeNewsUsed = true;
        room.nullifiedNewsIndex = newsIndex;
        const nullifiedNews = newsIndex < 3 ? room.currentNews[newsIndex] : room.insiderNews;

        socket.emit('fakeNewsActivated', {
            newsIndex,
            newsText: nullifiedNews.text,
            message: `Spekülasyon başarıyla yayınlandı! "${nullifiedNews.text}" haberi sonraki turda etkisiz olacak.`
        });

        socket.emit('playerUpdate', {
            playerId: player.id,
            cash: player.cash,
            portfolio: player.portfolio,
            fakeNewsUsed: player.fakeNewsUsed
        });

        socket.to(roomId).emit('speculationUsed', {
            playerName: player.username,
            message: `${player.username} bir spekülasyon yayınladı! Bir haber sonraki turda etkisiz olacak.`
        });
    });
};
