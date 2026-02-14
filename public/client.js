// Socket.io connection with reconnection handling
const socket = io({
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: Infinity
});

// Store username and roomId for reconnection
let reconnectData = {
    username: null,
    roomId: null
};

// Game state
let currentRoom = null;
let currentPlayer = null;
let gameState = {
    turn: 1,
    products: {},
    priceHistory: [],
    players: [],
    news: [],
    insiderNews: null, // 4th news (insider info)
    leaderboard: []
};
let selectedProduct = null;
let currentP2POffer = null;

// Product names mapping
const PRODUCT_NAMES = {
    altin: 'Altın',
    petrol: 'Petrol',
    kripto: 'Kripto',
    tahil: 'Tahıl',
    teknoloji: 'Teknoloji',
    enerji: 'Enerji'
};

const PRODUCT_ICONS = {
    altin: '🪙',
    petrol: '🛢️',
    kripto: '₿',
    tahil: '🌾',
    teknoloji: '💻',
    enerji: '⚡'
};

// ===== UTILITY FUNCTIONS =====
function formatCurrency(amount) {
    return new Intl.NumberFormat('tr-TR', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    }).format(amount);
}

function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });
    document.getElementById(screenId).classList.add('active');
}

function showModal(modalId) {
    document.getElementById(modalId).classList.add('active');
}

function hideModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = ''; // Clear inline style
    }
}

function showNotification(message, type = 'info') {
    // Simple notification system
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: ${type === 'success' ? '#10b981' : type === 'error' ? '#ef4444' : '#4c6ef5'};
        color: white;
        padding: 1rem 2rem;
        border-radius: 12px;
        z-index: 10000;
        animation: slideIn 0.3s ease;
    `;
    document.body.appendChild(notification);

    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// ===== USERNAME SCREEN =====
document.getElementById('username-submit').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    if (username) {
        currentPlayer = { username };
        reconnectData.username = username;
        document.getElementById('player-username').textContent = username;
        showScreen('room-screen');
        socket.emit('getRooms');
    } else {
        showNotification('Lütfen bir kullanıcı adı girin', 'error');
    }
});

document.getElementById('username-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        document.getElementById('username-submit').click();
    }
});

// ===== ROOM SCREEN =====
document.getElementById('create-room-btn').addEventListener('click', () => {
    showModal('create-room-modal');
});

document.getElementById('refresh-rooms-btn').addEventListener('click', () => {
    socket.emit('getRooms');
});

document.getElementById('confirm-create-room').addEventListener('click', () => {
    const roomName = document.getElementById('room-name-input').value.trim();
    if (roomName) {
        socket.emit('createRoom', { username: currentPlayer.username, roomName });
        hideModal('create-room-modal');
        document.getElementById('room-name-input').value = '';
    } else {
        showNotification('Lütfen bir oda adı girin', 'error');
    }
});

document.getElementById('cancel-create-room').addEventListener('click', () => {
    hideModal('create-room-modal');
    document.getElementById('room-name-input').value = '';
});

// ===== WAITING ROOM =====
document.getElementById('leave-room-btn').addEventListener('click', () => {
    location.reload();
});

document.getElementById('start-game-btn').addEventListener('click', () => {
    if (currentRoom) {
        socket.emit('startGame', { roomId: currentRoom.id });
    }
});

// ===== GAME SCREEN =====
// Old nextTurn handler removed (replaced by dynamic handler in gameStarted/newTurn)

document.getElementById('buy-fake-news-btn').addEventListener('click', () => {
    if (currentPlayer.cash < 50000) {
        showNotification('Yetersiz bakiye! 50,000$ gerekli.', 'error');
        return;
    }

    if (currentPlayer.fakeNewsUsed) {
        showNotification('Spekülasyon zaten kullanıldı!', 'error');
        return;
    }

    // Open speculation modal
    openSpeculationModal();
});

// Speculation modal functions
function openSpeculationModal() {
    const modal = document.getElementById('speculation-modal');
    const newsList = document.getElementById('speculation-news-list');
    newsList.innerHTML = '';

    // Render current turn news (3 public news)
    gameState.news.forEach((news, index) => {
        const effects = Object.values(news.effects);
        const avgEffect = effects.reduce((a, b) => a + b, 0) / effects.length;
        const newsClass = avgEffect > 0 ? 'positive' : avgEffect < 0 ? 'negative' : '';

        const affectedProduct = Object.keys(news.effects)[0];
        const icon = PRODUCT_ICONS[affectedProduct] || '📰';

        const newsItem = createSpeculationNewsItem(news, index, icon, newsClass);
        newsList.appendChild(newsItem);
    });

    // Add 4th news (insider info) if player has it
    if (gameState.insiderNews && currentPlayer && currentPlayer.insiderInfo &&
        currentPlayer.insiderInfo.id === gameState.insiderNews.id) {
        const news = gameState.insiderNews;
        const effects = Object.values(news.effects);
        const avgEffect = effects.reduce((a, b) => a + b, 0) / effects.length;
        const newsClass = avgEffect > 0 ? 'positive' : avgEffect < 0 ? 'negative' : '';

        const affectedProduct = Object.keys(news.effects)[0];
        const icon = PRODUCT_ICONS[affectedProduct] || '📰';

        const newsItem = createSpeculationNewsItem(news, 3, icon, newsClass, true);
        newsList.appendChild(newsItem);
    }

    showModal('speculation-modal');
}

function createSpeculationNewsItem(news, index, icon, newsClass, isInsider = false) {
    const newsItem = document.createElement('div');
    newsItem.className = `speculation-news-item ${newsClass}`;
    newsItem.dataset.index = index;
    newsItem.innerHTML = `
        <div class="speculation-news-number">${index + 1}</div>
        <div class="speculation-news-icon">${icon}</div>
        <div class="speculation-news-text">${isInsider ? '🕵️‍♂️ ' : ''}${news.text}</div>
    `;

    newsItem.addEventListener('click', () => {
        // Remove previous selection
        document.querySelectorAll('.speculation-news-item').forEach(item => {
            item.classList.remove('selected');
        });
        // Select this item
        newsItem.classList.add('selected');

        // Show confirm button
        const confirmBtn = document.getElementById('confirm-speculation-btn');
        if (!confirmBtn) {
            const actionsDiv = document.querySelector('#speculation-modal .modal-actions');
            const cancelBtn = document.getElementById('cancel-speculation');
            const newConfirmBtn = document.createElement('button');
            newConfirmBtn.id = 'confirm-speculation-btn';
            newConfirmBtn.className = 'btn-primary';
            newConfirmBtn.textContent = 'ONAYLA (50,000$)';
            newConfirmBtn.addEventListener('click', () => {
                socket.emit('buyFakeNews', {
                    roomId: currentRoom.id,
                    newsIndex: index
                });
                hideModal('speculation-modal');
            });
            actionsDiv.insertBefore(newConfirmBtn, cancelBtn);
        }
    });

    return newsItem;
}

// Close speculation modal
document.getElementById('cancel-speculation').onclick = () => {
    hideModal('speculation-modal');
};

// Auction Bidding
document.getElementById('place-bid-btn').addEventListener('click', () => {
    const amount = parseInt(document.getElementById('bid-input').value);

    if (isNaN(amount) || amount <= 0) {
        showNotification('Geçerli bir miktar girin', 'error');
        return;
    }

    if (amount > currentPlayer.cash) {
        showNotification('Yetersiz bakiye', 'error');
        return;
    }

    socket.emit('placeBid', {
        roomId: currentRoom.id,
        amount: amount
    });

    document.getElementById('bid-input').value = '';
    showNotification('Teklif verildi', 'success');
});
document.getElementById('cancel-speculation').addEventListener('click', () => {
    hideModal('speculation-modal');
});

// Close modal when clicking X
document.querySelectorAll('.modal-close').forEach(closeBtn => {
    closeBtn.addEventListener('click', (e) => {
        const modal = e.target.closest('.modal');
        if (modal) {
            modal.classList.remove('active');
        }
    });
});

// ===== TRADE MODAL =====
document.querySelectorAll('.trade-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        const tabName = tab.dataset.tab;

        // Update tabs
        document.querySelectorAll('.trade-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');

        // Update content
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        document.getElementById(`${tabName}-tab`).classList.add('active');
    });
});

document.querySelector('.modal-close').addEventListener('click', () => {
    hideModal('trade-modal');
});

// Buy tab
document.getElementById('buy-quantity').addEventListener('input', updateBuyTotal);

document.getElementById('buy-max-btn').addEventListener('click', () => {
    if (selectedProduct && gameState.products[selectedProduct]) {
        const price = gameState.products[selectedProduct];
        const maxQuantity = Math.floor(currentPlayer.cash / price);
        document.getElementById('buy-quantity').value = maxQuantity;
        updateBuyTotal();
    }
});

document.getElementById('confirm-buy').addEventListener('click', () => {
    const quantity = parseInt(document.getElementById('buy-quantity').value);
    if (quantity > 0 && selectedProduct) {
        socket.emit('marketBuy', { roomId: currentRoom.id, product: selectedProduct, quantity });
        hideModal('trade-modal');
    }
});

function updateBuyTotal() {
    const quantity = parseInt(document.getElementById('buy-quantity').value) || 0;
    const price = gameState.products[selectedProduct] || 0;
    const total = quantity * price;
    document.getElementById('buy-total').textContent = formatCurrency(total);
}

// Sell tab
document.getElementById('sell-quantity').addEventListener('input', updateSellTotal);

document.getElementById('sell-max-btn').addEventListener('click', () => {
    if (selectedProduct && currentPlayer.portfolio[selectedProduct]) {
        document.getElementById('sell-quantity').value = currentPlayer.portfolio[selectedProduct];
        updateSellTotal();
    }
});

document.getElementById('confirm-sell').addEventListener('click', () => {
    const quantity = parseInt(document.getElementById('sell-quantity').value);
    if (quantity > 0 && selectedProduct) {
        socket.emit('marketSell', { roomId: currentRoom.id, product: selectedProduct, quantity });
        hideModal('trade-modal');
    }
});

function updateSellTotal() {
    const quantity = parseInt(document.getElementById('sell-quantity').value) || 0;
    const price = gameState.products[selectedProduct] || 0;
    const gross = quantity * price;
    const tax = gross * 0.20;
    const net = gross - tax;

    document.getElementById('sell-gross').textContent = formatCurrency(gross);
    document.getElementById('sell-tax').textContent = formatCurrency(tax);
    document.getElementById('sell-net').textContent = formatCurrency(net);
}

// Transfer tab
document.getElementById('transfer-quantity').addEventListener('input', updateTransferTotal);
document.getElementById('transfer-price').addEventListener('input', updateTransferTotal);

document.getElementById('transfer-max-btn').addEventListener('click', () => {
    if (selectedProduct && currentPlayer.portfolio[selectedProduct]) {
        document.getElementById('transfer-quantity').value = currentPlayer.portfolio[selectedProduct];
        updateTransferTotal();
    }
});

document.getElementById('confirm-transfer').addEventListener('click', () => {
    const quantity = parseInt(document.getElementById('transfer-quantity').value);
    const price = parseFloat(document.getElementById('transfer-price').value);
    const targetPlayerId = document.getElementById('transfer-player').value;

    if (quantity > 0 && price > 0 && targetPlayerId && selectedProduct) {
        socket.emit('p2pOffer', {
            roomId: currentRoom.id,
            targetPlayerId,
            product: selectedProduct,
            quantity,
            price
        });
        hideModal('trade-modal');
        showNotification('Teklif gönderildi!', 'success');
    }
});

function updateTransferTotal() {
    const quantity = parseInt(document.getElementById('transfer-quantity').value) || 0;
    const price = parseFloat(document.getElementById('transfer-price').value) || 0;
    const total = quantity * price;
    document.getElementById('transfer-total').textContent = formatCurrency(total);
}

// ===== P2P OFFER MODAL =====
document.getElementById('accept-offer').addEventListener('click', () => {
    if (currentP2POffer) {
        socket.emit('acceptP2pOffer', { roomId: currentRoom.id, offerId: currentP2POffer.id });
        hideModal('p2p-offer-modal');
        currentP2POffer = null;
    }
});

document.getElementById('reject-offer').addEventListener('click', () => {
    if (currentP2POffer) {
        socket.emit('rejectP2pOffer', { roomId: currentRoom.id, offerId: currentP2POffer.id });
        hideModal('p2p-offer-modal');
        currentP2POffer = null;
    }
});

// ===== GAME OVER MODAL =====
document.getElementById('return-lobby').addEventListener('click', () => {
    location.reload();
});

// ===== RENDERING FUNCTIONS =====
function renderRoomList(rooms) {
    const roomList = document.getElementById('room-list');
    roomList.innerHTML = '';

    if (rooms.length === 0) {
        roomList.innerHTML = '<p style="text-align: center; color: var(--text-secondary);">Aktif oda bulunamadı</p>';
        return;
    }

    rooms.forEach(room => {
        const roomCard = document.createElement('div');
        roomCard.className = 'room-card';
        roomCard.innerHTML = `
            <h4>${room.name}</h4>
            <p>Oyuncular: ${room.playerCount}/${room.maxPlayers}</p>
        `;
        roomCard.addEventListener('click', () => {
            socket.emit('joinRoom', { username: currentPlayer.username, roomId: room.id });
        });
        roomList.appendChild(roomCard);
    });
}

function renderPlayerList(players) {
    const playerList = document.getElementById('player-list');
    playerList.innerHTML = '';

    players.forEach(player => {
        const playerItem = document.createElement('div');
        playerItem.className = 'player-item';
        if (player.id === currentRoom.founder) {
            playerItem.classList.add('founder');
        }
        if (player.disconnected) {
            playerItem.classList.add('disconnected');
            playerItem.textContent = `${player.username} (Bağlantı Koptu)`;
        } else {
            playerItem.textContent = player.username;
        }
        playerList.appendChild(playerItem);
    });
}

function renderProducts() {
    const productsSection = document.getElementById('products-section');
    productsSection.innerHTML = '';

    Object.keys(gameState.products).forEach(productKey => {
        const price = gameState.products[productKey];
        const prevPrice = gameState.priceHistory.length > 1
            ? gameState.priceHistory[gameState.priceHistory.length - 2][productKey]
            : price;

        const trend = price > prevPrice ? 'up' : price < prevPrice ? 'down' : 'neutral';
        const trendArrow = trend === 'up' ? '↑' : trend === 'down' ? '↓' : '→';

        const stock = currentPlayer.portfolio ? currentPlayer.portfolio[productKey] : 0;

        const card = document.createElement('div');
        card.className = 'product-card';

        // Check if we can use a sector card on this product
        let useCardBtn = '';
        if (currentPlayer && currentPlayer.pendingCard &&
            currentPlayer.pendingCard.type === 'target_sector') {
            useCardBtn = `<button class="btn-use-sector-card" onclick="event.stopPropagation(); useCard('${productKey}')">KART KULLAN</button>`;
        }

        card.innerHTML = `
            <div class="product-header">
                <div class="product-icon">${PRODUCT_ICONS[productKey]}</div>
                <div class="product-name">${PRODUCT_NAMES[productKey]}</div>
            </div>
            <div class="product-price ${trend}">
                ${formatCurrency(price)}
                <span class="trend-arrow">${trendArrow}</span>
            </div>
            <div class="sparkline" id="sparkline-${productKey}"></div>
            <div class="product-stock">
                Stoğunuz: <span>${stock}</span> adet
                ${useCardBtn}
            </div>
        `;

        card.addEventListener('click', () => openTradeModal(productKey));
        productsSection.appendChild(card);

        // Render sparkline
        renderSparkline(productKey);
    });
}

function renderSparkline(productKey) {
    const container = document.getElementById(`sparkline-${productKey}`);
    if (!container || gameState.priceHistory.length < 2) return;

    const data = gameState.priceHistory.map(h => h[productKey]);
    const max = Math.max(...data);
    const min = Math.min(...data);
    const range = max - min || 1;

    const width = container.clientWidth;
    const height = 40;
    const points = data.map((value, index) => {
        const x = (index / (data.length - 1)) * width;
        const y = height - ((value - min) / range) * height;
        return `${x},${y}`;
    }).join(' ');

    container.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
            <polyline 
                points="${points}" 
                fill="none" 
                stroke="#4c6ef5" 
                stroke-width="2"
            />
        </svg>
    `;
}

function renderNews(news) {
    const newsCards = document.getElementById('news-cards');
    newsCards.innerHTML = '';

    news.forEach((item, index) => {
        const card = document.createElement('div');
        card.className = 'news-card';

        // Determine if positive or negative
        const effects = Object.values(item.effects);
        const avgEffect = effects.reduce((a, b) => a + b, 0) / effects.length;
        if (avgEffect > 0) card.classList.add('positive');
        if (avgEffect < 0) card.classList.add('negative');

        // Get product icon for affected product
        const affectedProduct = Object.keys(item.effects)[0];
        const icon = PRODUCT_ICONS[affectedProduct] || '📰';

        card.innerHTML = `
            <div class="news-icon">${icon}</div>
            <div class="news-text">${item.text}</div>
        `;

        newsCards.appendChild(card);
    });
}

function renderLeaderboard(leaderboard) {
    const leaderboardList = document.getElementById('leaderboard-list');
    leaderboardList.innerHTML = '';

    leaderboard.forEach((player, index) => {
        const item = document.createElement('div');
        item.className = 'leaderboard-item';

        const rank = index + 1;
        const rankClass = `rank-${rank}`;

        // Check if we can use an attack card on this player
        let useCardBtn = '';
        if (currentPlayer && currentPlayer.pendingCard &&
            currentPlayer.pendingCard.type === 'target_player' &&
            player.id !== socket.id) {
            useCardBtn = `<button class="btn-use-card" onclick="useCard('${player.id}')">KART KULLAN</button>`;
        }

        item.innerHTML = `
            <div class="leaderboard-rank ${rankClass}">${rank}</div>
            <div class="leaderboard-name">${player.username}</div>
            <div class="leaderboard-wealth">${formatCurrency(player.totalWealth)}</div>
            ${useCardBtn}
        `;

        leaderboardList.appendChild(item);
    });
}

function updatePlayerStats() {
    if (!currentPlayer) return;

    document.getElementById('player-cash').textContent = formatCurrency(currentPlayer.cash);

    let portfolioValue = 0;
    if (currentPlayer.portfolio) {
        Object.keys(currentPlayer.portfolio).forEach(product => {
            portfolioValue += currentPlayer.portfolio[product] * gameState.products[product];
        });
    }

    document.getElementById('portfolio-value').textContent = formatCurrency(portfolioValue);
    document.getElementById('total-wealth').textContent = formatCurrency(currentPlayer.cash + portfolioValue);

    // Update speculation button state
    const speculationBtn = document.getElementById('buy-fake-news-btn');
    if (speculationBtn) {
        if (currentPlayer.fakeNewsUsed) {
            speculationBtn.disabled = true;
            speculationBtn.style.opacity = '0.5';
            speculationBtn.style.cursor = 'not-allowed';
            speculationBtn.textContent = '🎭 SPEKÜLASYON YAYGINLAŞTIR (KULLANILDI)';
        } else {
            speculationBtn.disabled = false;
            speculationBtn.style.opacity = '1';
            speculationBtn.style.cursor = 'pointer';
            speculationBtn.textContent = '🎭 SPEKÜLASYON YAYGINLAŞTIR (50,000$)';
        }
    }
}

function openTradeModal(productKey) {
    selectedProduct = productKey;

    document.getElementById('trade-modal-title').textContent = `${PRODUCT_ICONS[productKey]} ${PRODUCT_NAMES[productKey]} - Ticaret`;

    // Update buy tab
    document.getElementById('buy-price').textContent = formatCurrency(gameState.products[productKey]);
    document.getElementById('buy-balance').textContent = formatCurrency(currentPlayer.cash);
    document.getElementById('buy-quantity').value = 0;
    updateBuyTotal();

    // Update sell tab
    document.getElementById('sell-price').textContent = formatCurrency(gameState.products[productKey]);
    document.getElementById('sell-stock').textContent = currentPlayer.portfolio[productKey] || 0;
    document.getElementById('sell-quantity').value = 0;
    updateSellTotal();

    // Update transfer tab
    document.getElementById('transfer-stock').textContent = currentPlayer.portfolio[productKey] || 0;
    document.getElementById('transfer-quantity').value = 0;
    document.getElementById('transfer-price').value = gameState.products[productKey];
    updateTransferTotal();

    // Populate player list for transfer
    const playerSelect = document.getElementById('transfer-player');
    playerSelect.innerHTML = '<option value="">Oyuncu Seçin</option>';
    gameState.players.forEach(player => {
        if (player.id !== socket.id) {
            const option = document.createElement('option');
            option.value = player.id;
            option.textContent = player.username;
            playerSelect.appendChild(option);
        }
    });

    showModal('trade-modal');
}

function updateAuctionUI(auction) {
    if (!auction || !auction.active) return;

    // Update card details
    const card = auction.card;
    document.querySelector('.auction-card-icon').textContent = card.icon || '🏛️';
    document.querySelector('.auction-card-name').textContent = card.name;
    document.querySelector('.auction-card-desc').textContent = card.description;

    // Update bids list
    const list = document.getElementById('bids-list');
    list.innerHTML = '';

    if (auction.bids) {
        Object.entries(auction.bids).forEach(([playerId, amount]) => {
            const player = gameState.players.find(p => p.id === playerId);
            const username = player ? player.username : 'Bilinmeyen Oyuncu';
            const item = document.createElement('div');
            item.className = 'bid-item';
            item.textContent = `${username}: ${formatCurrency(amount)}`;
            list.appendChild(item);
        });

        const bidCount = Object.keys(auction.bids).length;
        const totalPlayers = gameState.players.filter(p => !p.disconnected).length;
        document.getElementById('bid-status').textContent = `${bidCount}/${totalPlayers} oyuncu teklif verdi`;
    }

    // Update player cash display
    document.getElementById('auction-player-cash').textContent = formatCurrency(currentPlayer ? currentPlayer.cash : 0);
}

// ===== SOCKET EVENT HANDLERS =====
socket.on('roomList', (rooms) => {
    renderRoomList(rooms);
});

socket.on('roomCreated', ({ roomId, room }) => {
    currentRoom = room;
    reconnectData.roomId = roomId;
    document.getElementById('room-name-display').textContent = room.name;
    showScreen('waiting-screen');
    renderPlayerList(room.players);

    // Show start button for founder
    if (socket.id === room.founder) {
        document.getElementById('start-game-btn').style.display = 'block';
    } else {
        document.getElementById('start-game-btn').style.display = 'none';
    }
});

socket.on('roomJoined', ({ roomId, room }) => {
    currentRoom = room;
    reconnectData.roomId = roomId;
    document.getElementById('room-name-display').textContent = room.name;
    showScreen('waiting-screen');
    renderPlayerList(room.players);

    // Show start button for founder
    if (socket.id === room.founder) {
        document.getElementById('start-game-btn').style.display = 'block';
    } else {
        // Check for Auction Mode
        if (room.auction && room.auction.active) {
            showScreen('game-screen'); // Ensure game screen is visible background
            updateAuctionUI(room.auction);
            showModal('auction-modal');
        } else {
            hideModal('auction-modal');
        }
    }
});

socket.on('playerJoined', (players) => {
    if (currentRoom) {
        currentRoom.players = players;
        renderPlayerList(players);
    }
});

socket.on('playerLeft', ({ playerId, players }) => {
    if (currentRoom) {
        currentRoom.players = players;
        renderPlayerList(players);
        showNotification('Bir oyuncu ayrıldı', 'info');
    }
});

socket.on('playerDisconnected', ({ playerId, username, players }) => {
    if (currentRoom) {
        currentRoom.players = players;
        renderPlayerList(players);
        showNotification(`${username} bağlantısı koptu. Yeniden bağlanmayı bekliyor...`, 'warning');
    }
});

socket.on('playerReconnected', ({ playerId, username, players }) => {
    if (currentRoom) {
        currentRoom.players = players;
        renderPlayerList(players);
        // Only show notification if it's not us
        if (playerId !== socket.id) {
            showNotification(`${username} yeniden bağlandı!`, 'success');
        }
    }
});

socket.on('gameStarted', ({ turn, news, insiderNews, products, players }) => {
    gameState.turn = turn;
    gameState.news = news;
    gameState.insiderNews = insiderNews;
    gameState.products = products;
    gameState.players = players;
    gameState.priceHistory = [{ ...products }];

    // Find current player data
    const playerData = players.find(p => p.id === socket.id);
    if (playerData) {
        currentPlayer.cash = playerData.cash;
        currentPlayer.portfolio = playerData.portfolio;
        currentPlayer.fakeNewsUsed = playerData.fakeNewsUsed || false;
    }

    // Update currentRoom with latest data
    if (currentRoom) {
        currentRoom.players = players;
    }

    showScreen('game-screen');
    document.getElementById('current-turn').textContent = turn;
    renderNews(news);
    renderProducts();
    updatePlayerStats();

    // Show next turn button for ALL players
    const nextTurnBtn = document.getElementById('next-turn-btn');
    if (nextTurnBtn) {
        nextTurnBtn.textContent = 'TURU BİTİR';
        nextTurnBtn.style.display = 'block';
        nextTurnBtn.disabled = false;
        nextTurnBtn.onclick = () => {
            socket.emit('playerReady', { roomId: currentRoom.id });
            nextTurnBtn.disabled = true;
            nextTurnBtn.textContent = 'BEKLENİYOR...';
            document.getElementById('waiting-message').style.display = 'block';

            // Lock other actions?
            // Disable trade buttons maybe?
            // For now, just disabling the ready button is a good visual indicator.
        };
    }

    showNotification('Oyun başladı! İyi şanslar!', 'success');
});

socket.on('newTurn', ({ turn, news, insiderNews, products, priceHistory, leaderboard, blockedSector }) => {
    // Explicitly hide auction modal by overriding potentially lingering inline styles
    const auctionModal = document.getElementById('auction-modal');
    if (auctionModal) {
        auctionModal.style.display = 'none';
        auctionModal.classList.remove('active');
    }

    if (gameState.auctionInterval) clearInterval(gameState.auctionInterval); // Stop timer
    gameState.turn = turn;
    gameState.news = news;
    gameState.insiderNews = insiderNews;
    gameState.products = products;
    gameState.priceHistory = priceHistory;
    gameState.leaderboard = leaderboard;
    gameState.blockedSector = blockedSector;

    // Clear any frozen overlays
    const overlay = document.querySelector('.frozen-overlay');
    if (overlay) overlay.remove();

    document.getElementById('current-turn').textContent = turn;
    renderNews(news);
    renderProducts();
    renderLeaderboard(leaderboard);
    updatePlayerStats();

    showNotification(`Tur ${turn} başladı!`, 'info');

    if (blockedSector) {
        showNotification(`${blockedSector.toUpperCase()} sektöründe grev var! Satış yapılamaz.`, 'warning');
    }

    // Reset Ready Button
    const nextTurnBtn = document.getElementById('next-turn-btn');
    if (nextTurnBtn) {
        nextTurnBtn.disabled = false;
        nextTurnBtn.textContent = 'TURU BİTİR';
        document.getElementById('waiting-message').style.display = 'none';

        // Ensure event listener is set (it persists, but just in case of redraws)
        // Since we don't redraw the button, we don't need to re-attach.
    }
});

socket.on('readyUpdate', ({ readyCount, totalCount }) => {
    // Optional: Update waiting message with count
    const msg = document.getElementById('waiting-message');
    if (msg && msg.style.display !== 'none') {
        msg.textContent = `Diğer oyuncular bekleniyor... (${readyCount}/${totalCount})`;
    }
});

socket.on('playerUpdate', ({ playerId, cash, portfolio, fakeNewsUsed, pendingCard }) => {
    if (playerId === socket.id) {
        currentPlayer.cash = cash;
        currentPlayer.portfolio = portfolio;
        if (fakeNewsUsed !== undefined) {
            currentPlayer.fakeNewsUsed = fakeNewsUsed;
        }
        if (pendingCard !== undefined) {
            currentPlayer.pendingCard = pendingCard;
        }
        updatePlayerStats();
        renderProducts(); // Update stock displays and potential card buttons
        renderLeaderboard(gameState.leaderboard); // Update card buttons

        // Update auction cash display if modal is open
        const auctionCash = document.getElementById('auction-player-cash');
        if (auctionCash) {
            auctionCash.textContent = formatCurrency(cash);
        }
    }

    // Update in players list
    const player = gameState.players.find(p => p.id === playerId);
    if (player) {
        player.cash = cash;
        player.portfolio = portfolio;
    }
});

socket.on('insiderInfo', (newsInfo) => {
    const tickerText = document.getElementById('ticker-text');
    if (newsInfo) {
        // Player received insider info (4th news)
        tickerText.textContent = `🕵️‍♂️ GİZLİ BİLGİ: ${newsInfo.text}`;
        // Store insider info in currentPlayer
        if (currentPlayer) {
            currentPlayer.insiderInfo = newsInfo;
        }
        showNotification('Gizli bilgi aldınız! Üstteki şeride bakın.', 'success');
    } else {
        // Player did not receive insider info
        tickerText.textContent = 'SİNYAL YOK';
        if (currentPlayer) {
            currentPlayer.insiderInfo = null;
        }
    }
});

socket.on('fakeNewsActivated', ({ newsIndex, newsText, message }) => {
    const newsCards = document.querySelectorAll('.news-card');
    if (newsCards[newsIndex]) {
        newsCards[newsIndex].classList.add('fake');
    }
    // Show detailed message to the buyer
    showNotification(message || 'Spekülasyon yayınlandı!', 'success');

    // Disable speculation button
    if (currentPlayer) {
        currentPlayer.fakeNewsUsed = true;
        updatePlayerStats();
    }
});

socket.on('speculationUsed', ({ playerName, message }) => {
    // Other players only see that speculation was used, not which news
    showNotification(message, 'warning');
});

socket.on('whaleEffect', ({ player, product, newPrice }) => {
    showNotification(`🐋 BALİNA ALARMI: ${player} yüklü satış yaptı! ${PRODUCT_NAMES[product]} fiyatı düştü.`, 'warning');
    gameState.products[product] = newPrice;
    renderProducts();
});

socket.on('p2pOfferReceived', (offer) => {
    currentP2POffer = offer;
    const offerDetails = document.getElementById('offer-details');
    offerDetails.innerHTML = `
        <p><strong>Gönderen:</strong> ${offer.senderName}</p>
        <p><strong>Ürün:</strong> ${PRODUCT_NAMES[offer.product]} ${PRODUCT_ICONS[offer.product]}</p>
        <p><strong>Miktar:</strong> ${offer.quantity}</p>
        <p><strong>Birim Fiyat:</strong> ${formatCurrency(offer.price)}</p>
        <p><strong>Toplam Tutar:</strong> ${formatCurrency(offer.price * offer.quantity)}</p>
    `;
    showModal('p2p-offer-modal');
    showNotification('Yeni bir ticaret teklifi aldınız!', 'info');
});

socket.on('p2pTradeCompleted', ({ buyer, seller, product, quantity, price }) => {
    const total = quantity * price;
    if (currentPlayer.username === buyer) {
        showNotification(`Ticaret tamamlandı! ${quantity} ${PRODUCT_NAMES[product]} aldınız (-${formatCurrency(total)})`, 'success');
    } else if (currentPlayer.username === seller) {
        showNotification(`Ticaret tamamlandı! ${quantity} ${PRODUCT_NAMES[product]} sattınız (+${formatCurrency(total)})`, 'success');
    }
});

socket.on('offerSent', (offer) => {
    showNotification('Teklif gönderildi, cevap bekleniyor...', 'info');
});

socket.on('offerRejected', ({ offerId }) => {
    showNotification('Teklifiniz reddedildi.', 'warning');
});

socket.on('transactionSuccess', ({ type, product, quantity, price, tax, netRevenue }) => {
    if (type === 'buy') {
        const total = price * quantity;
        showNotification(`${quantity} adet ${PRODUCT_NAMES[product]} alındı (-${formatCurrency(total)})`, 'success');
    } else if (type === 'sell') {
        showNotification(`${quantity} adet ${PRODUCT_NAMES[product]} satıldı (+${formatCurrency(netRevenue)})`, 'success');
    }
    hideModal('trade-modal');
});

socket.on('gameOver', ({ rankings }) => {
    const finalRankings = document.getElementById('final-rankings');
    finalRankings.innerHTML = '';

    rankings.forEach((player, index) => {
        const rank = index + 1;
        const item = document.createElement('div');
        item.className = `ranking-item rank-${rank}`;
        item.innerHTML = `
            <div>
                <strong>${rank}. ${player.username}</strong>
                <p>Nakit: ${formatCurrency(player.cash)} | Portföy: ${formatCurrency(player.portfolioValue)}</p>
            </div>
            <div class="leaderboard-wealth">${formatCurrency(player.totalWealth)}</div>
        `;
        finalRankings.appendChild(item);
    });

    showModal('game-over-modal');
});

// Auction Handlers
socket.on('auctionStarted', ({ card, turn, endTime }) => {
    console.log('Auction started!', card);
    console.log('Auction Turn:', turn); // Log turn to console

    // Explicitly update Turn Display
    if (turn) {
        gameState.turn = turn;
        const turnElement = document.getElementById('current-turn');
        if (turnElement) {
            turnElement.textContent = turn;
            console.log('Turn display updated to:', turn);
        } else {
            console.error('current-turn element not found!');
        }
    }

    // Switch to game screen if not already
    showScreen('game-screen');

    // Hide waiting message and reset button
    const waitingMsg = document.getElementById('waiting-message');
    if (waitingMsg) {
        waitingMsg.style.display = 'none';
    }

    const nextTurnBtn = document.getElementById('next-turn-btn');
    if (nextTurnBtn) {
        nextTurnBtn.disabled = true; // Keep disabled 
        nextTurnBtn.textContent = 'MÜZAYEDE';
    }

    // Update UI
    document.querySelector('.auction-card-icon').textContent = card.icon || '🏛️';
    document.querySelector('.auction-card-name').textContent = card.name;
    document.querySelector('.auction-card-desc').textContent = card.description;
    // Clear results UI
    document.getElementById('bid-status').textContent = 'Teklifler bekleniyor...';
    document.getElementById('bid-input').value = '';
    document.getElementById('bids-list').innerHTML = '';

    document.getElementById('bids-list').innerHTML = '';

    // Update player cash display
    const cashDisplay = document.getElementById('auction-player-cash');
    if (cashDisplay) {
        cashDisplay.textContent = formatCurrency(currentPlayer ? currentPlayer.cash : 0);
    }

    // Force modal display with a slight delay to ensure user sees it
    setTimeout(() => {
        const modal = document.getElementById('auction-modal');
        if (modal) {
            showModal('auction-modal'); // Add active class
            modal.style.display = 'flex'; // FORCE display flex
        }
    }, 100);

    // Countdown Timer
    const timerElement = document.getElementById('auction-timer');
    // Clear any existing interval
    if (gameState.auctionInterval) clearInterval(gameState.auctionInterval);

    // Ensure endTime is valid, otherwise fallback to 20s from now
    const targetTime = endTime || (Date.now() + 20000);

    gameState.auctionInterval = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((targetTime - Date.now()) / 1000));
        if (timerElement) {
            timerElement.textContent = `Kalan Süre: ${remaining}s`;
            if (remaining <= 5) {
                timerElement.classList.add('urgent');
            } else {
                timerElement.classList.remove('urgent');
            }
        }

        if (remaining <= 0) {
            clearInterval(gameState.auctionInterval);
            if (timerElement) timerElement.textContent = 'Süre Doldu!';
        }
    }, 1000);
});

socket.on('bidUpdate', ({ playerId, amount, bidsCount, totalPlayers }) => {
    const list = document.getElementById('bids-list');
    const existingItem = document.getElementById(`bid-${playerId}`);

    // Find player name
    const player = gameState.players.find(p => p.id === playerId);
    const username = player ? player.username : 'Bilinmeyen Oyuncu';

    if (existingItem) {
        existingItem.textContent = `${username}: ${formatCurrency(amount)}`;
        existingItem.classList.add('updated-bid');
        setTimeout(() => existingItem.classList.remove('updated-bid'), 500);
    } else {
        const item = document.createElement('div');
        item.id = `bid-${playerId}`;
        item.className = 'bid-item';
        item.textContent = `${username}: ${formatCurrency(amount)}`;
        list.appendChild(item);
    }

    document.getElementById('bid-status').textContent = `${bidsCount}/${totalPlayers} oyuncu teklif verdi`;
});

socket.on('auctionResult', ({ winner, amount, card, winnerId }) => {
    document.getElementById('bid-status').textContent = `Müzayede Sona Erdi!`;

    // If we won, update player card immediately
    if (winnerId === socket.id) {
        currentPlayer.pendingCard = card;
        showNotification(`${card.name} kartını kazandınız! Onu sağdaki listeden kullanabilirsiniz.`, 'success');
        renderLeaderboard(gameState.leaderboard);
        renderProducts();
    }

    // Auto-close modal after result (backup to newTurn)
    setTimeout(() => {
        hideModal('auction-modal');
    }, 3000);

    showNotification(`${winner}, ${formatCurrency(amount)} karşılığında ${card.name} kazandı!`, 'info');
});




// Function to use the held card
function useCard(targetId) {
    if (currentRoom) {
        socket.emit('useAuctionCard', { roomId: currentRoom.id, targetId });
    }
}

socket.on('requestTarget', ({ cardType, timeout }) => {
    // Show target selection modal
    const modal = document.getElementById('target-selection-modal');
    const list = document.getElementById('target-list');
    list.innerHTML = '';

    document.getElementById('target-selection-title').textContent =
        cardType === 'target_player' ? 'HEDEF OYUNCU SEÇİN' : 'HEDEF SEKTÖR SEÇİN';

    if (cardType === 'target_player') {
        gameState.players.forEach(p => {
            if (p.id === socket.id || p.disconnected) return; // Don't target self or disconnected

            const btn = document.createElement('button');
            btn.className = 'target-btn';
            btn.textContent = p.username;
            btn.onclick = () => {
                socket.emit('selectCardTarget', { roomId: currentRoom.id, targetId: p.id });
                hideModal('target-selection-modal');
            };
            list.appendChild(btn);
        });
    } else if (cardType === 'target_sector') {
        PRODUCT_NAMES.forEach((name, key) => {
            const btn = document.createElement('button');
            btn.className = 'target-btn';
            btn.innerHTML = `${PRODUCT_ICONS[key]} ${name}`;
            btn.onclick = () => {
                socket.emit('selectCardTarget', { roomId: currentRoom.id, targetId: key });
                hideModal('target-selection-modal');
            };
            list.appendChild(btn);
        });
    }

    showModal('target-selection-modal');
});

socket.on('effectApplied', ({ message, type }) => {
    showNotification(message, type || 'info');
});

socket.on('error', (error) => {
    showNotification(error.message, 'error');
});

// Reconnection handling
socket.on('connect', () => {
    console.log('Connected to server');

    // Try to reconnect to room if we were in one
    if (reconnectData.username && reconnectData.roomId) {
        console.log('Attempting to reconnect to room...');
        socket.emit('reconnectPlayer', {
            username: reconnectData.username,
            roomId: reconnectData.roomId
        });
    }
});

socket.on('disconnect', () => {
    console.log('Disconnected from server');
    showNotification('Bağlantı koptu. Yeniden bağlanılıyor...', 'warning');
});

socket.on('reconnect', (attemptNumber) => {
    console.log('Reconnected to server after', attemptNumber, 'attempts');
    showNotification('Yeniden bağlandı!', 'success');

    // Try to reconnect to room if we were in one
    if (reconnectData.username && reconnectData.roomId) {
        console.log('Attempting to reconnect to room after reconnection...');
        socket.emit('reconnectPlayer', {
            username: reconnectData.username,
            roomId: reconnectData.roomId
        });
    }
});

// Socket.io handles heartbeat automatically - no need for custom ping/pong
// Connection state is monitored by Socket.io's built-in mechanism

// Add CSS for notifications
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(400px); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(400px); opacity: 0; }
    }
`;
document.head.appendChild(style);
