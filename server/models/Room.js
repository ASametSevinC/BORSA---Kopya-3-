const { INITIAL_PRICES, NEWS_DATABASE } = require('../data/constants');

class Room {
    constructor(id, name, founderId) {
        this.id = id;
        this.name = name;
        this.founder = founderId;
        this.players = [];
        this.gameStarted = false;
        this.currentTurn = 0;
        this.phase = 'waiting';
        this.products = { ...INITIAL_PRICES };
        this.priceHistory = [{ ...INITIAL_PRICES }];
        this.currentNews = [];
        this.insiderNews = null;
        this.usedNewsIds = [];
        this.p2pOffers = [];
        this.nullifiedNewsIndex = null;
        this.blockedSector = null; // For Grev Çağrısı
        this.auction = {
            active: false,
            pending: false,
            card: null,
            bids: {}, // playerId -> amount
            winner: null,
            status: 'idle', // idle, bidding, selection
            endTime: null,
            targetSelectionTimeout: null,
            biddingTimeout: null
        };
        this.createdAt = Date.now();
    }

    addPlayer(player) {
        this.players.push(player);
    }

    removePlayer(playerId) {
        this.players = this.players.filter(p => p.id !== playerId);
    }

    getPlayer(playerId) {
        return this.players.find(p => p.id === playerId);
    }

    getActivePlayers() {
        return this.players.filter(p => !p.disconnected);
    }

    selectNewsForTurn(turn) {
        const isMajorTurn = [3, 6, 9, 12].includes(turn);
        const tier = isMajorTurn ? 3 : 2;

        const availableNews = NEWS_DATABASE.filter(news =>
            news.tier === tier && !this.usedNewsIds.includes(news.id)
        );

        // Shuffle and pick 4 (3 public + 1 insider)
        const shuffled = availableNews.sort(() => Math.random() - 0.5);
        return shuffled.slice(0, 4);
    }
}

module.exports = Room;
