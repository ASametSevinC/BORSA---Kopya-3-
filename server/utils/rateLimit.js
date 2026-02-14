const rateLimits = new Map();

function checkRateLimit(socketId, action, maxRequests = 10, windowMs = 1000) {
    const key = `${socketId}:${action}`;
    const now = Date.now();
    const record = rateLimits.get(key);

    if (!record || now - record.firstRequest > windowMs) {
        rateLimits.set(key, { firstRequest: now, count: 1 });
        return true;
    }

    if (record.count >= maxRequests) {
        return false;
    }

    record.count++;
    return true;
}

module.exports = { checkRateLimit };
