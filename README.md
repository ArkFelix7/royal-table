# Royal Table 🃏  — Real-Time Multiplayer Poker

A full-stack, real-time multiplayer **Texas Hold'em** card game. A host screen displays a QR code; players scan it on their phones to join a shared room and compete with a credit-based betting system.

---

## ✨ Features

- **QR Code Room System** — Host displays a QR code; players scan to join instantly — no app required
- **Real-time Gameplay** — All actions (bets, cards, showdowns) propagate in <100ms using Socket.io WebSockets
- **Full Texas Hold'em Rules** — Pre-flop, Flop, Turn, River, Showdown with complete hand evaluation (all 9 hand ranks)
- **Credit Betting System** — Every player starts with **1,000 credits**. Bet, raise, and bluff your way to the top
- **30s Turn Timer** — Animated countdown ring; auto-fold on timeout
- **Reconnection Support** — Players who navigate lobby → game reconnect seamlessly and get their hand back
- **Live Chat** — In-game text chat during play
- **Disconnect Handling** — Disconnected players are auto-folded gracefully; game continues
- **Auto Round Rotation** — New round starts 5 seconds after a previous round ends; dealer button rotates

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) 18+

### Installation

```bash
git clone https://github.com/YOUR_USERNAME/royal-table.git
cd royal-table
npm install
```

### Run

```bash
npm start
```

Server starts at **http://localhost:3000**

### Development (auto-reload)

```bash
npm run dev
```

---

## 🎮 How to Play

1. **Host** opens `http://localhost:3000/host.html` on a TV or shared screen
2. A QR code and 5-letter room code appear automatically
3. **Players** scan the QR code (or visit `http://localhost:3000/lobby.html?room=XXXXX`) on their phones
4. Players enter their name and click **Join Game**
5. Host watches the player list grow in real time, then clicks **🚀 Start Game**
6. Everyone is dealt 2 private hole cards and the Texas Hold'em round begins!

---

## 📁 Project Structure

```
├── server/
│   ├── index.js          # Express + Socket.io server entry point
│   ├── roomManager.js    # Room lifecycle & QR code generation
│   ├── gameManager.js    # Full Texas Hold'em state machine
│   ├── cardEngine.js     # Deck, deal, hand evaluation (best 5 of 7)
│   └── creditManager.js  # Credits, pot management, settlement
└── public/
    ├── index.html        # Landing page (Host a Room / Scan & Play)
    ├── host.html         # Host/TV QR display screen
    ├── lobby.html        # Player join & waiting room
    ├── game.html         # Main game table UI
    └── css/style.css     # Full design system (dark poker aesthetic)
```

---

## ⚙️ Configuration

Edit `.env` to customize game settings:

```env
PORT=3000                  # Server port
DEFAULT_CREDITS=1000       # Starting credits per player
MAX_PLAYERS=8              # Max players per room
TURN_TIMEOUT_SECONDS=30    # Seconds per turn before auto-fold
```

---

## 🔌 Socket.io Event Reference

### Server → Client

| Event | Description |
|---|---|
| `room:updated` | Player list changed |
| `game:started` | Round begins — private hole cards sent |
| `game:state` | Full game state (phase, community cards, pot, current turn) |
| `game:your_turn` | It's your turn — includes call amount and time limit |
| `game:action` | Broadcast of a player action (fold/check/call/raise) |
| `game:showdown` | All hands revealed, winner announced |
| `game:over` | Final leaderboard |

### Client → Server

| Event | Description |
|---|---|
| `room:join` | Join a room with a name |
| `host:start` | Host starts the game |
| `game:action` | Player acts: `{ action, amount }` |
| `chat:message` | Send a chat message |

---

## 🎨 Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 20 |
| Server | Express 4, Socket.io 4 |
| QR Code | `qrcode` npm |
| Frontend | Vanilla HTML/CSS/JS |
| Design | Custom dark design system (Outfit font, glassmorphism, CSS animations) |
| State | In-memory (Node.js Maps — no database required) |

---

## 📸 Screenshots

### Host Screen
![Host screen with QR code](./docs/host_screen.png)

### Game Table
A full poker table with:
- Oval felt table with community cards
- Player seats around the table with live credit counts
- Action panel: Fold / Check / Call / Raise (with slider)
- Animated turn timer ring
- Action log sidebar

---

## 📄 License

MIT — use freely, fork freely.
