const express = require('express');
const axios = require('axios');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const http = require('http');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// 가격 히스토리 (차트용)
const priceHistory = {
  timestamps: [],
  exchanges: {}
};
const MAX_HISTORY = 120; // 2분치 데이터 (1초 간격)

// 가격 데이터 저장소
let priceData = {
  cex: {},
  dex: {},
  lastUpdate: null,
  bestBuy: null,
  bestSell: null,
  history: priceHistory
};

// CEX API 설정
const cexSources = [
  {
    name: 'Binance',
    url: 'https://api.binance.com/api/v3/ticker/bookTicker?symbol=SOLUSDC',
    parser: (data) => ({
      bid: parseFloat(data.bidPrice),
      ask: parseFloat(data.askPrice),
      mid: (parseFloat(data.bidPrice) + parseFloat(data.askPrice)) / 2
    })
  },
  {
    name: 'Bybit',
    url: 'https://api.bybit.com/v5/market/tickers?category=spot&symbol=SOLUSDC',
    parser: (data) => {
      const ticker = data.result.list[0];
      return {
        bid: parseFloat(ticker.bid1Price),
        ask: parseFloat(ticker.ask1Price),
        mid: (parseFloat(ticker.bid1Price) + parseFloat(ticker.ask1Price)) / 2
      };
    }
  },
  {
    name: 'OKX',
    url: 'https://www.okx.com/api/v5/market/ticker?instId=SOL-USDC',
    parser: (data) => {
      const ticker = data.data[0];
      return {
        bid: parseFloat(ticker.bidPx),
        ask: parseFloat(ticker.askPx),
        mid: (parseFloat(ticker.bidPx) + parseFloat(ticker.askPx)) / 2
      };
    }
  },
  {
    name: 'Kraken',
    url: 'https://api.kraken.com/0/public/Ticker?pair=SOLUSD',
    parser: (data) => {
      const key = Object.keys(data.result)[0];
      const ticker = data.result[key];
      return {
        bid: parseFloat(ticker.b[0]),
        ask: parseFloat(ticker.a[0]),
        mid: (parseFloat(ticker.b[0]) + parseFloat(ticker.a[0])) / 2
      };
    }
  },
  {
    name: 'Gate.io',
    url: 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=SOL_USDC',
    parser: (data) => {
      const ticker = data[0];
      return {
        bid: parseFloat(ticker.highest_bid),
        ask: parseFloat(ticker.lowest_ask),
        mid: (parseFloat(ticker.highest_bid) + parseFloat(ticker.lowest_ask)) / 2
      };
    }
  },
  {
    name: 'KuCoin',
    url: 'https://api.kucoin.com/api/v1/market/orderbook/level1?symbol=SOL-USDC',
    parser: (data) => ({
      bid: parseFloat(data.data.bestBid),
      ask: parseFloat(data.data.bestAsk),
      mid: (parseFloat(data.data.bestBid) + parseFloat(data.data.bestAsk)) / 2
    })
  },
  {
    name: 'MEXC',
    url: 'https://api.mexc.com/api/v3/ticker/bookTicker?symbol=SOLUSDC',
    parser: (data) => ({
      bid: parseFloat(data.bidPrice),
      ask: parseFloat(data.askPrice),
      mid: (parseFloat(data.bidPrice) + parseFloat(data.askPrice)) / 2
    })
  },
  {
    name: 'HTX',
    url: 'https://api.huobi.pro/market/depth?symbol=solusdt&type=step0&depth=5',
    parser: (data) => {
      if (data.tick && data.tick.bids && data.tick.asks) {
        return {
          bid: parseFloat(data.tick.bids[0][0]),
          ask: parseFloat(data.tick.asks[0][0]),
          mid: (parseFloat(data.tick.bids[0][0]) + parseFloat(data.tick.asks[0][0])) / 2
        };
      }
      return null;
    }
  }
];

// DEX API
const dexSources = [
  {
    name: 'Raydium',
    url: 'https://api-v3.raydium.io/pools/info/mint?mint1=So11111111111111111111111111111111111111112&mint2=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=1&page=1',
    parser: (data) => {
      if (data.data && data.data.data && data.data.data[0]) {
        const pool = data.data.data[0];
        const price = parseFloat(pool.price);
        return { bid: price * 0.997, ask: price * 1.003, mid: price, liquidity: pool.tvl };
      }
      return null;
    }
  },
  {
    name: 'Jupiter',
    url: 'https://api.dexscreener.com/latest/dex/pairs/solana/7qbRF6YsyGuLUVs6Y1sfC93Vd1d63K6CMFf8GZZRPYTD',
    parser: (data) => {
      if (data.pair) {
        const price = parseFloat(data.pair.priceUsd);
        return { bid: price * 0.9985, ask: price * 1.0015, mid: price, liquidity: data.pair.liquidity?.usd };
      }
      return null;
    }
  },
  {
    name: 'Orca',
    url: 'https://api.dexscreener.com/latest/dex/pairs/solana/Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',
    parser: (data) => {
      if (data.pair) {
        const price = parseFloat(data.pair.priceUsd);
        return { bid: price * 0.998, ask: price * 1.002, mid: price, liquidity: data.pair.liquidity?.usd };
      }
      return null;
    }
  }
];

// 가격 가져오기
async function fetchPrice(source) {
  try {
    const response = await axios.get(source.url, { 
      timeout: 5000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PriceBot/1.0)' }
    });
    return source.parser(response.data);
  } catch (error) {
    return null;
  }
}

// 히스토리 업데이트
function updateHistory() {
  const now = Date.now();
  priceHistory.timestamps.push(now);
  
  // 모든 거래소 가격 기록
  [...Object.entries(priceData.cex), ...Object.entries(priceData.dex)].forEach(([name, data]) => {
    if (!priceHistory.exchanges[name]) {
      priceHistory.exchanges[name] = [];
    }
    priceHistory.exchanges[name].push(data?.mid || null);
  });
  
  // 오래된 데이터 제거
  if (priceHistory.timestamps.length > MAX_HISTORY) {
    priceHistory.timestamps.shift();
    Object.keys(priceHistory.exchanges).forEach(name => {
      priceHistory.exchanges[name].shift();
    });
  }
}

// 모든 가격 업데이트
async function updateAllPrices() {
  const promises = [
    ...cexSources.map(async (source) => {
      const price = await fetchPrice(source);
      if (price) priceData.cex[source.name] = { ...price, timestamp: Date.now() };
    }),
    ...dexSources.map(async (source) => {
      const price = await fetchPrice(source);
      if (price) priceData.dex[source.name] = { ...price, timestamp: Date.now() };
    })
  ];

  await Promise.all(promises);
  
  calculateBestPrices();
  updateHistory();
  priceData.lastUpdate = new Date().toISOString();
  priceData.history = priceHistory;
  broadcastPrices();
}

// 최적 가격 계산
function calculateBestPrices() {
  const allPrices = [
    ...Object.entries(priceData.cex).map(([name, data]) => ({ exchange: name, type: 'CEX', ...data })),
    ...Object.entries(priceData.dex).map(([name, data]) => ({ exchange: name, type: 'DEX', ...data }))
  ].filter(p => p.ask && p.bid);
  
  if (allPrices.length === 0) return;
  
  priceData.bestBuy = allPrices.reduce((best, curr) => !best || curr.ask < best.ask ? curr : best, null);
  priceData.bestSell = allPrices.reduce((best, curr) => !best || curr.bid > best.bid ? curr : best, null);
  
  if (priceData.bestBuy && priceData.bestSell && priceData.bestSell.bid > priceData.bestBuy.ask) {
    priceData.arbitrage = {
      buyAt: priceData.bestBuy.exchange,
      sellAt: priceData.bestSell.exchange,
      buyPrice: priceData.bestBuy.ask,
      sellPrice: priceData.bestSell.bid,
      profit: ((priceData.bestSell.bid - priceData.bestBuy.ask) / priceData.bestBuy.ask * 100).toFixed(4),
      profitUsd: (priceData.bestSell.bid - priceData.bestBuy.ask).toFixed(4)
    };
  } else {
    priceData.arbitrage = null;
  }
}

// WebSocket
function broadcastPrices() {
  const data = JSON.stringify(priceData);
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(data);
  });
}

wss.on('connection', (ws) => {
  console.log('📱 Client connected');
  ws.send(JSON.stringify(priceData));
  ws.on('close', () => console.log('📴 Client disconnected'));
});

// REST API
app.get('/api/prices', (req, res) => res.json(priceData));
app.get('/api/health', (req, res) => res.json({ status: 'ok', lastUpdate: priceData.lastUpdate }));

// 서버 시작
const PORT = process.env.PORT || 3847;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 SOL-USDC Price Engine v2.0`);
  console.log(`📊 Dashboard: http://localhost:${PORT}`);
  console.log(`⚡ Update interval: 1 second\n`);
  
  updateAllPrices();
  setInterval(updateAllPrices, 1000); // 1초마다 업데이트
});
