class Player {
    constructor(id, username) {
        this.id = id;
        this.username = username;
        this.cash = 15000;
        this.portfolio = { altin: 0, petrol: 0, kripto: 0, tahil: 0, teknoloji: 0, enerji: 0 };
        this.insiderInfo = null;
        this.fakeNewsUsed = false;
        this.disconnected = false;
        this.lastSeen = Date.now();
        this.activeEffects = [];
        this.isReady = false;
        this.isFrozen = false;
        this.pendingCard = null; // For auction cards
    }

    toJSON() {
        return {
            id: this.id,
            username: this.username,
            cash: this.cash,
            portfolio: this.portfolio,
            fakeNewsUsed: this.fakeNewsUsed,
            disconnected: this.disconnected,
            isReady: this.isReady,
            isFrozen: this.isFrozen
        };
    }
}

module.exports = Player;
