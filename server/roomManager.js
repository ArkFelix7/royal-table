/**
 * roomManager.js — Room creation, joining, and lookup
 */

const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const { createPlayer } = require('./creditManager');

const rooms = new Map(); // roomCode -> Room

function generateRoomCode() {
    return Math.random().toString(36).substring(2, 7).toUpperCase();
}

async function createRoom(hostSocketId, baseUrl) {
    let code = generateRoomCode();
    while (rooms.has(code)) code = generateRoomCode();

    const joinUrl = `${baseUrl}/lobby.html?room=${code}`;
    const qrDataUrl = await QRCode.toDataURL(joinUrl, {
        width: 400,
        margin: 2,
        color: { dark: '#0a0e1a', light: '#ffffff' },
    });

    const room = {
        code,
        hostSocketId,
        players: new Map(),
        gameState: null,
        status: 'WAITING', // WAITING | PLAYING | ENDED
        joinUrl,
        qrDataUrl,
        createdAt: Date.now(),
    };

    rooms.set(code, room);
    return room;
}

function joinRoom(code, socketId, playerName) {
    const room = rooms.get(code);
    if (!room) return { error: 'Room not found' };

    // Allow reconnection by name during an active game (handles lobby→game page redirect)
    if (room.status === 'PLAYING') {
        const existing = [...room.players.values()].find(p => p.name === playerName);
        if (existing) {
            // Transfer player to the new socket
            room.players.delete(existing.socketId);
            existing.socketId = socketId;
            existing.connected = true;
            room.players.set(socketId, existing);
            return { room, player: existing, reconnect: true };
        }
        return { error: 'Game already in progress' };
    }

    // Deduplicate: if the same name re-joins during WAITING (e.g. browser refresh),
    // reuse the existing player entry under the new socket ID.
    const existingWaiting = [...room.players.values()].find(p => p.name === playerName);
    if (existingWaiting) {
        room.players.delete(existingWaiting.socketId);
        existingWaiting.socketId = socketId;
        existingWaiting.connected = true;
        room.players.set(socketId, existingWaiting);
        return { room, player: existingWaiting };
    }

    if (room.players.size >= parseInt(process.env.MAX_PLAYERS || '8')) {
        return { error: 'Room is full' };
    }

    const player = createPlayer(socketId, playerName);
    room.players.set(socketId, player);
    return { room, player };
}

function leaveRoom(code, socketId) {
    const room = rooms.get(code);
    if (!room) return null;
    room.players.delete(socketId);
    if (room.players.size === 0) {
        rooms.delete(code);
        return null;
    }
    // Reassign host if host left
    if (room.hostSocketId === socketId) {
        room.hostSocketId = [...room.players.keys()][0];
    }
    return room;
}

function getRoom(code) {
    return rooms.get(code) || null;
}

function getRoomBySocket(socketId) {
    for (const [, room] of rooms) {
        if (room.players.has(socketId) || room.hostSocketId === socketId) {
            return room;
        }
    }
    return null;
}

function getPublicPlayers(room) {
    return [...room.players.values()].map(p => ({
        socketId: p.socketId,
        name: p.name,
        credits: p.credits,
        bet: p.bet,
        folded: p.folded,
        allIn: p.allIn,
        connected: p.connected,
        handCount: p.hand.length,
    }));
}

module.exports = { createRoom, joinRoom, leaveRoom, getRoom, getRoomBySocket, getPublicPlayers };
