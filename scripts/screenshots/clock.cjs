// Lets readme.mjs date its chats in the past, so the list doesn't say "now" on every row. Loaded
// before the app (launch's `requires`), as the chat store keeps the Date.now it was made with.
/* global module */
const now = Date.now.bind(Date)
globalThis.__ago = 0
Date.now = () => now() - globalThis.__ago
module.exports = {}
