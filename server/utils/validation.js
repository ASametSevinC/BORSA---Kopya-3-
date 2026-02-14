function sanitizeInput(input) {
    if (typeof input === 'string') {
        return input.trim().slice(0, 100); // Limit length
    }
    return input;
}

function validateUsername(username) {
    if (!username || typeof username !== 'string') return false;
    const sanitized = sanitizeInput(username);
    return sanitized.length >= 1 && sanitized.length <= 20 && /^[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ\s_-]+$/.test(sanitized);
}

function validateRoomName(roomName) {
    if (!roomName || typeof roomName !== 'string') return false;
    const sanitized = sanitizeInput(roomName);
    return sanitized.length >= 1 && sanitized.length <= 30;
}

function validateQuantity(quantity) {
    return typeof quantity === 'number' && quantity > 0 && quantity <= 1000000 && Number.isInteger(quantity);
}

function validatePrice(price) {
    return typeof price === 'number' && price > 0 && price <= 10000000;
}

module.exports = {
    sanitizeInput,
    validateUsername,
    validateRoomName,
    validateQuantity,
    validatePrice
};
