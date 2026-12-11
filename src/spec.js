// The rules, the points and the decoder table for all languages.
// `pnpm sync` copies them to the Python, Go and Rust packages as spec.json.
const T = "ETH|WETH|STETH|USDC|USDT|DAI|USDG|WBTC|BTC|SOL|ARB|LINK|UNI|AAVE|PEPE|SHIB|HYPE|BNB|AVAX|DOGE|XRP|MKR|LDO|CRV|ENA|NASK";
const low = "eth|weth|usdc|usdt|dai|wbtc|btc|bitcoin|ether";
const num = String.raw`\d[\d,]*(?:\.\d+)?[kKmM]?`;
const re = String.raw;

export default {
  // points = what the type adds to the score, one time. code = the name that nullask-mask uses.
  kinds: {
    secret: { name: "Secret", points: 100, code: "SECRET" },
    identity: { name: "Identity", points: 15, code: "PERSON" },
    wallet: { name: "Wallet", points: 20, code: "WALLET" },
    token: { name: "Token", points: 20, code: "TOKEN" },
    amount: { name: "Size", points: 20, code: "AMOUNT" },
    side: { name: "Action", points: 15 },
    time: { name: "Time or price", points: 10, code: "TIME" },
    chain: { name: "Chain", points: 5, code: "CHAIN" },
    plan: { name: "Plan", points: 10 },
  },

  // The points for two tokens or more: the pair is known, not only one side.
  pair: 10,

  verdicts: [
    { min: 80, text: "A provider can read the full trade." },
    { min: 50, text: "A provider can guess the trade." },
    { min: 20, text: "A provider sees part of the plan." },
    { min: 1, text: "A provider sees little." },
    { min: 0, text: "A provider sees no trade." },
  ],

  // The first rule that takes a piece of the text wins. The value is the group that matched, or the full match.
  // any = small and capital letters are the same. mixed = the value must have a digit, a small letter and a capital letter.
  // Go and Rust have no lookahead and no lookbehind, so the rules do not use them.
  rules: [
    { kind: "secret", re: re`\bsk-[\w-]{16,}|\b(?:0x)?[0-9a-fA-F]{64}\b` },
    { kind: "secret", re: re`\b(?:seed phrase|seed|mnemonic)\s*(?:is|:|=)?\s*((?:[a-z]{3,8} ){11,23}[a-z]{3,8})\b`, any: true },
    { kind: "identity", re: re`[\w.+-]+@[\w-]+\.[\w.-]*\w|(?:^|[^\w.])(@\w{3,})` },
    { kind: "wallet", re: re`\b0x[0-9a-fA-F]{40}\b|\b[a-z0-9-]+\.eth\b` },
    { kind: "wallet", re: re`\b[1-9A-HJ-NP-Za-km-z]{32,44}\b`, mixed: true },
    { kind: "time", re: re`\b(?:before|after|at|by|until)\s+\d{1,2}(?::\d{2}(?:\s?(?:am|pm|utc|gmt))?|\s?(?:am|pm|utc|gmt))\b`, any: true },
    { kind: "time", re: re`\b(?:today|tonight|tomorrow|(?:this|next) (?:week|month|hour|morning|afternoon|evening|block)|(?:in|every) (?:\d+ )?(?:minutes?|hours?|days?|weeks?)|\d{4}-\d{2}-\d{2})\b`, any: true },
    { kind: "time", re: re`\b(?:below|above|under|reaches|hits)\s+\$?${num}\b`, any: true },
    { kind: "chain", re: re`\bon (Base)\b|\b(?:ethereum|mainnet|arbitrum|optimism|polygon|solana|avalanche|hyperliquid|hyperevm|elysium|robinhood chain|bnb chain)\b`, any: true },
    { kind: "amount", re: re`(\$${num})\b|\b(${num})\s*(?:%|(?:${T}|${low})\b)|\b(\d{1,3}(?:,\d{3})+(?:\.\d+)?)\b` },
    { kind: "token", re: re`\$[A-Z]{2,10}\b|\b(?:\d[\d,.]*[kKmM]?)?(${T}|${low})\b` },
    { kind: "side", re: re`\b(?:buy|sell|swap|quote|bridge|pay|send|transfer|rebalance|go long|go short)(?:s|ing)?\b`, any: true },
    { kind: "plan", re: re`\b(?:we|i) (?:hold|own|plan to|want to)\b|\bmy (?:fund|bag|position|portfolio|strategy)\b|\b(?:stop[- ]loss|take[- ]profit)\b`, any: true },
  ],

  // The tokens that the decoder knows by address (Ethereum).
  tokens: [
    { symbol: "ETH", address: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", decimals: 18 },
    { symbol: "USDC", address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
    { symbol: "USDT", address: "0xdac17f958d2ee523a2206206994597c13d831ec7", decimals: 6 },
    { symbol: "DAI", address: "0x6b175474e89094c44da98b954eedeac495271d0f", decimals: 18 },
    { symbol: "WBTC", address: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", decimals: 8 },
    { symbol: "UNI", address: "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984", decimals: 18 },
    { symbol: "LINK", address: "0x514910771af9ca656af840dff83e8264ecf986ca", decimals: 18 },
    { symbol: "AAVE", address: "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9", decimals: 18 },
    { symbol: "PEPE", address: "0x6982508145454ce325ddbe47a25d4ec3d2311933", decimals: 18 },
    { symbol: "SHIB", address: "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce", decimals: 18 },
  ],

  // The calls that the decoder knows. words = the minimum number of 32-byte words after the selector.
  // sell, buy, amount, wallet and path = the place of that word. own = the contract of the call is the token.
  calls: [
    { name: "quoteExactInputSingle", selector: "c6a5026a", words: 5, side: "quote", sell: 0, buy: 1, amount: 2 },
    { name: "exactInputSingle", selector: "04e45aaf", words: 7, side: "swap", sell: 0, buy: 1, wallet: 3, amount: 4 },
    { name: "getAmountsOut", selector: "d06ca61f", words: 5, side: "quote", amount: 0, path: 1 },
    { name: "swapExactTokensForTokens", selector: "38ed1739", words: 8, side: "swap", amount: 0, path: 2, wallet: 3 },
    { name: "swapExactTokensForETH", selector: "18cbafe5", words: 8, side: "swap", amount: 0, path: 2, wallet: 3 },
    { name: "swapExactETHForTokens", selector: "7ff36ab5", words: 7, side: "swap", path: 1, wallet: 2 },
    { name: "balanceOf", selector: "70a08231", words: 1, side: "read balance", own: true, wallet: 0 },
    { name: "allowance", selector: "dd62ed3e", words: 2, side: "read allowance", own: true, wallet: 0 },
    { name: "approve", selector: "095ea7b3", words: 2, side: "approve", own: true, amount: 1 },
    { name: "transfer", selector: "a9059cbb", words: 2, side: "transfer", own: true, wallet: 0, amount: 1 },
  ],
};
