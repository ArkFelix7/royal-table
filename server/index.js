/**
 * index.js — Express + Socket.io server entry point
 */

require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const {
    createRoom, joinRoom, leaveRoom, getRoom, getRoomBySocket, getPublicPlayers
} = require('./roomManager');
const { startGame, handleAction } = require('./gameManager');

const PORT = process.env.PORT || 3000;
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*' },
    pingTimeout: 60000,
});

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// ——— REST API ———

// Create a room (called by host screen)
app.get('/api/room/create', async (req, res) => {
    try {
        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const room = await createRoom('__pending__', baseUrl);
        res.json({
            roomCode: room.code,
            qrDataUrl: room.qrDataUrl,
            joinUrl: room.joinUrl,
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Get room info
app.get('/api/room/:code', (req, res) => {
    const room = getRoom(req.params.code.toUpperCase());
    if (!room) return res.status(404).json({ error: 'Room not found' });
    res.json({
        code: room.code,
        status: room.status,
        playerCount: room.players.size,
        players: getPublicPlayers(room),
    });
});

// ——— Socket.io Events ———

io.on('connection', (socket) => {
    console.log(`[+] Socket connected: ${socket.id}`);

    // Host registers their socket to a room
    socket.on('host:register', ({ roomCode }) => {
        const room = getRoom(roomCode);
        if (!room) return socket.emit('error', { message: 'Room not found' });
        room.hostSocketId = socket.id;
        socket.join(roomCode);
        socket.emit('host:registered', { roomCode, joinUrl: room.joinUrl, qrDataUrl: room.qrDataUrl });
        // Immediately push current player list to host (handles reconnects + late registration)
        socket.emit('room:updated', {
            players: getPublicPlayers(room),
            playerCount: room.players.size,
        });
        console.log(`[host] ${socket.id} registered as host for room ${roomCode}`);
    });

    // Player joins a room (also handles reconnection after lobby→game page redirect)
    socket.on('room:join', ({ roomCode, playerName }) => {
        const code = String(roomCode).toUpperCase().trim();
        const name = String(playerName).trim().substring(0, 20);
        if (!name) return socket.emit('error', { message: 'Name required' });

        const result = joinRoom(code, socket.id, name);
        if (result.error) return socket.emit('error', { message: result.error });

        const { room, player, reconnect } = result;
        socket.join(code);

        socket.emit('room:joined', {
            player: {
                socketId: player.socketId,
                name: player.name,
                credits: player.credits,
            },
            room: {
                code: room.code,
                status: room.status,
                players: getPublicPlayers(room),
            },
        });

        if (reconnect && room.gameState) {
            // Player reconnected after page navigation — resend their hand and current game state
            const gs = room.gameState;
            socket.emit('game:started', {
                hand: player.hand,
                round: gs.round,
                credits: player.credits,
            });
            const allPlayers = [...room.players.values()];
            const currentPlayer = allPlayers[gs.currentTurnIndex % allPlayers.length];
            socket.emit('game:state', {
                phase: gs.phase,
                communityCards: gs.communityCards,
                pot: gs.pot,
                currentBet: gs.currentBet,
                currentTurn: currentPlayer?.socketId,
                players: getPublicPlayers(room),
                round: gs.round,
            });
            // If it's this player's turn right now, re-notify them
            if (currentPlayer?.socketId === socket.id && !player.folded) {
                socket.emit('game:your_turn', {
                    timeLimit: parseInt(process.env.TURN_TIMEOUT_SECONDS || '30'),
                    callAmount: Math.max(0, gs.currentBet - player.totalBetThisRound),
                });
            }
            console.log(`[room] ${name} reconnected to room ${code}`);
        } else {
            // Fresh join — notify everyone in the room
            io.to(code).emit('room:updated', {
                players: getPublicPlayers(room),
                playerCount: room.players.size,
            });
            console.log(`[room] ${name} joined room ${code}`);
        }
    });

    // Host starts the game
    socket.on('host:start', ({ roomCode }) => {
        const code = String(roomCode).toUpperCase().trim();
        const room = getRoom(code);
        if (!room) return socket.emit('error', { message: 'Room not found' });
        if (room.players.size < 2) return socket.emit('error', { message: 'Need at least 2 players' });

        const result = startGame(room, io);
        if (result.error) return socket.emit('error', { message: result.error });

        console.log(`[game] Game started in room ${code} with ${room.players.size} players`);
    });

    // Player takes an action
    socket.on('game:action', ({ action, amount }) => {
        const room = getRoomBySocket(socket.id);
        if (!room) return socket.emit('error', { message: 'Not in a room' });

        const result = handleAction(room, socket.id, action, amount, io);
        if (result.error) return socket.emit('error', { message: result.error });
    });

    // Chat message (bonus feature)
    socket.on('chat:message', ({ message }) => {
        const room = getRoomBySocket(socket.id);
        if (!room) return;
        const player = room.players.get(socket.id);
        if (!player) return;

        io.to(room.code).emit('chat:message', {
            player: player.name,
            message: String(message).substring(0, 200),
            timestamp: Date.now(),
        });
    });

    // Handle disconnect
    socket.on('disconnect', () => {
        console.log(`[-] Socket disconnected: ${socket.id}`);
        const room = getRoomBySocket(socket.id);
        if (!room) return;

        const player = room.players.get(socket.id);
        if (player) {
            player.connected = false;
            // Do NOT auto-fold here — the turn timer will auto-fold after timeout.
            // This allows the player to reconnect (e.g. after lobby→game page redirect)
            // without being immediately folded out of the round.
            io.to(room.code).emit('room:updated', { players: getPublicPlayers(room) });
            io.to(room.code).emit('game:action', {
                player: player.name,
                action: 'disconnected',
                amount: 0,
            });
        }

        // Clean up room if host disconnected
        if (room.hostSocketId === socket.id) {
            io.to(room.code).emit('room:host_left', {});
        }
    });
});

server.listen(PORT, () => {
    console.log(`\n🃏 Card Game Server running on http://localhost:${PORT}`);
    console.log(`   Host screen: http://localhost:${PORT}/host.html`);
    console.log(`   Press Ctrl+C to stop\n`);
});
