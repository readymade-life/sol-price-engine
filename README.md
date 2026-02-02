# SOL-USDC Price Engine 🚀

Real-time SOL/USDC price comparison across multiple CEX and DEX exchanges.

![Dashboard](https://img.shields.io/badge/Live-Dashboard-green)

## Features

- ⚡ **1-second updates** via WebSocket
- 📈 **Real-time charts** - Price history, spread comparison, deviation analysis
- 🏦 **8 CEX** - Binance, Bybit, OKX, Kraken, Gate.io, KuCoin, MEXC, HTX
- 🌊 **3 DEX** - Raydium, Jupiter, Orca (via DexScreener)
- 🎯 **Best price detection** - Instantly find optimal buy/sell venues
- ⚡ **Arbitrage alerts** - Real-time profit opportunity detection

## Quick Start

```bash
npm install
npm start
```

Open `http://localhost:3847`

## API Endpoints

- `GET /api/prices` - Current prices from all exchanges
- `GET /api/health` - Health check
- `WS /` - Real-time price stream

## Tech Stack

- Node.js + Express
- WebSocket (ws)
- Chart.js
- Cloudflare Tunnel (optional deployment)

## License

MIT
