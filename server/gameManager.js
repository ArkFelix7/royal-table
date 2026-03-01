/**
 * gameManager.js — Texas Hold'em game state machine
 * Phases: WAITING → DEALING → PRE_FLOP → FLOP → TURN → RIVER → SHOWDOWN → WAITING
 */

const { createDeck, shuffle, deal, evaluateBestHand } = require('./cardEngine');
const { placeBet, resetRoundBets, settlePot } = require('./creditManager');
const { getPublicPlayers } = require('./roomManager');

const PHASES = ['PRE_FLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN'];
const TURN_TIMEOUT = parseInt(process.env.TURN_TIMEOUT_SECONDS || '30') * 1000;

const timers = new Map(); // roomCode -> timer handle

function clearTurnTimer(roomCode) {
    if (timers.has(roomCode)) {
        clearTimeout(timers.get(roomCode));
        timers.delete(roomCode);
    }
}

function startGame(room, io) {
    if (room.players.size < 2) return { error: 'Need at least 2 players' };

    // Reset game state
    resetRoundBets([...room.players.values()]);
    room.status = 'PLAYING';

    const deck = shuffle(createDeck());
    const players = [...room.players.values()];

    // Deal 2 hole cards to each player
    players.forEach(p => {
        p.hand = deal(deck, 2);
    });

    room.gameState = {
        deck,
        communityCards: [],
        pot: 0,
        phase: 'PRE_FLOP',
        turnOrder: players.map(p => p.socketId),
        currentTurnIndex: 0,
        currentBet: 0,        // current highest bet to call
        lastRaiser: null,
        roundStartIndex: 0,
        dealerIndex: room.gameState?.dealerIndex ?? 0,  // preserve rotating dealer
        round: (room.gameState?.round || 0) + 1,
    };

    const gs = room.gameState;

    // Small blind & big blind
    const smallBlindPlayer = players[gs.dealerIndex % players.length];
    const bigBlindPlayer = players[(gs.dealerIndex + 1) % players.length];
    const SB = 10, BB = 20;

    const sbResult = placeBet(smallBlindPlayer, SB, 0);
    gs.pot = sbResult.pot;
    const bbResult = placeBet(bigBlindPlayer, BB, gs.pot);
    gs.pot = bbResult.pot;
    gs.currentBet = BB;

    // UTG starts
    gs.currentTurnIndex = (gs.dealerIndex + 2) % players.length;
    gs.roundStartIndex = gs.currentTurnIndex;

    // Emit private hands to each player
    players.forEach(p => {
        io.to(p.socketId).emit('game:started', {
            hand: p.hand,
            round: gs.round,
            credits: p.credits,
        });
    });

    // Broadcast game state
    broadcastGameState(room, io);
    startTurnTimer(room, io);

    return { ok: true };
}

function broadcastGameState(room, io) {
    const gs = room.gameState;
    const players = [...room.players.values()];
    const currentPlayer = players[gs.currentTurnIndex % players.length];

    const payload = {
        phase: gs.phase,
        communityCards: gs.communityCards,
        pot: gs.pot,
        currentBet: gs.currentBet,
        currentTurn: currentPlayer?.socketId,
        players: getPublicPlayers(room),
        round: gs.round,
        dealerIndex: gs.dealerIndex % players.length,
        sbIndex: gs.dealerIndex % players.length,
        bbIndex: (gs.dealerIndex + 1) % players.length,
        sbAmount: 10,
        bbAmount: 20,
    };

    io.to(room.code).emit('game:state', payload);

    // Notify current player it's their turn
    if (currentPlayer && !currentPlayer.folded && currentPlayer.connected) {
        io.to(currentPlayer.socketId).emit('game:your_turn', {
            timeLimit: TURN_TIMEOUT / 1000,
            callAmount: Math.max(0, gs.currentBet - currentPlayer.totalBetThisRound),
        });
    }
}

function startTurnTimer(room, io) {
    clearTurnTimer(room.code);
    const timer = setTimeout(() => {
        // Auto-fold on timeout
        const gs = room.gameState;
        if (!gs) return;
        const players = [...room.players.values()];
        const player = players[gs.currentTurnIndex % players.length];
        if (player && !player.folded) {
            player.folded = true;
            io.to(room.code).emit('game:action', {
                player: player.name,
                action: 'auto-fold',
                amount: 0,
            });
            advanceTurn(room, io);
        }
    }, TURN_TIMEOUT + 2000);
    timers.set(room.code, timer);
}

function handleAction(room, socketId, action, amount, io) {
    const gs = room.gameState;
    if (!gs) return { error: 'No active game' };

    const players = [...room.players.values()];
    const currentPlayer = players[gs.currentTurnIndex % players.length];

    if (!currentPlayer || currentPlayer.socketId !== socketId) {
        return { error: 'Not your turn' };
    }
    if (currentPlayer.folded) return { error: 'You have folded' };

    clearTurnTimer(room.code);

    const callAmount = Math.max(0, gs.currentBet - currentPlayer.totalBetThisRound);

    switch (action) {
        case 'fold':
            currentPlayer.folded = true;
            break;

        case 'check':
            if (callAmount > 0) return { error: `Must call ${callAmount} or fold` };
            break;

        case 'call': {
            const result = placeBet(currentPlayer, callAmount, gs.pot);
            gs.pot = result.pot;
            break;
        }

        case 'raise': {
            const raiseAmount = parseInt(amount);
            // raiseAmount = the new totalBetThisRound target (raise-to amount)
            const minRaise = gs.currentBet > 0 ? gs.currentBet * 2 : 20;
            if (isNaN(raiseAmount) || raiseAmount < minRaise) {
                return { error: `Minimum raise is ${minRaise}` };
            }
            const toAdd = raiseAmount - currentPlayer.totalBetThisRound;
            if (toAdd <= 0 || toAdd > currentPlayer.credits) {
                return { error: 'Invalid raise amount' };
            }
            const result = placeBet(currentPlayer, toAdd, gs.pot);
            gs.pot = result.pot;
            gs.currentBet = currentPlayer.totalBetThisRound;
            gs.lastRaiser = socketId;
            gs.roundStartIndex = gs.currentTurnIndex;
            break;
        }

        default:
            return { error: 'Unknown action' };
    }

    // Broadcast action
    io.to(room.code).emit('game:action', {
        player: currentPlayer.name,
        action,
        amount: action === 'call' ? callAmount : (action === 'raise' ? parseInt(amount) : 0),
        pot: gs.pot,
    });

    advanceTurn(room, io);
    return { ok: true };
}

function advanceTurn(room, io) {
    const gs = room.gameState;
    const players = [...room.players.values()];
    // Active = not folded (disconnected players may still reconnect and act)
    const activePlayers = players.filter(p => !p.folded);

    // Only one player left — they win
    if (activePlayers.length === 1) {
        endRound(room, io, activePlayers);
        return;
    }

    // Find next non-folded, non-all-in player (disconnected players keep their turn; timer folds them)
    let next = (gs.currentTurnIndex + 1) % players.length;
    let loops = 0;
    while ((players[next].folded || players[next].allIn) && loops < players.length) {
        next = (next + 1) % players.length;
        loops++;
    }

    // If the roundStartIndex player has since folded, advance it to the next active player
    // so the "back to start" check doesn't get stuck forever.
    // Safety: cap iterations at players.length to avoid an infinite loop if somehow all fold.
    let startAdjust = 0;
    while (players[gs.roundStartIndex % players.length]?.folded && startAdjust < players.length) {
        gs.roundStartIndex = (gs.roundStartIndex + 1) % players.length;
        startAdjust++;
    }

    // Check if betting round is complete
    const allActed = checkBettingRoundComplete(room, players, next);

    if (allActed) {
        advancePhase(room, io, players, activePlayers);
    } else {
        gs.currentTurnIndex = next;
        broadcastGameState(room, io);
        startTurnTimer(room, io);
    }
}

function checkBettingRoundComplete(room, players, nextIndex) {
    const gs = room.gameState;
    // Active betting players: not folded, not all-in (connected or not — they'll time out if disconnected)
    const activePlayers = players.filter(p => !p.folded && !p.allIn);

    // Everyone has matched the current bet or gone all-in
    const allMatched = activePlayers.every(p => p.totalBetThisRound >= gs.currentBet);

    // We've gone around the table back to the raiser/start
    const backToStart = nextIndex === gs.roundStartIndex;

    return allMatched && backToStart;
}

function advancePhase(room, io, players, activePlayers) {
    const gs = room.gameState;

    // Reset bets for new street
    players.forEach(p => {
        p.bet = 0;
        p.totalBetThisRound = 0;
    });
    gs.currentBet = 0;

    const phaseIdx = PHASES.indexOf(gs.phase);
    const nextPhase = PHASES[phaseIdx + 1];

    if (!nextPhase || nextPhase === 'SHOWDOWN') {
        endRound(room, io, activePlayers);
        return;
    }

    gs.phase = nextPhase;

    // Deal community cards
    if (nextPhase === 'FLOP') {
        gs.communityCards.push(...deal(gs.deck, 3));
    } else if (nextPhase === 'TURN' || nextPhase === 'RIVER') {
        gs.communityCards.push(...deal(gs.deck, 1));
    }

    // Next player after dealer starts
    gs.currentTurnIndex = (gs.dealerIndex + 1) % players.length;
    gs.roundStartIndex = gs.currentTurnIndex;

    // Skip folded
    while (players[gs.currentTurnIndex % players.length]?.folded) {
        gs.currentTurnIndex = (gs.currentTurnIndex + 1) % players.length;
    }

    broadcastGameState(room, io);
    startTurnTimer(room, io);
}

function endRound(room, io, activePlayers) {
    clearTurnTimer(room.code);
    const gs = room.gameState;

    // Evaluate hands for showdown
    if (activePlayers.length > 1) {
        activePlayers.forEach(p => {
            p.handResult = evaluateBestHand(p.hand, gs.communityCards);
        });
    } else {
        activePlayers[0].handResult = { score: 9999999 };
    }

    const winners = settlePot([...room.players.values()], gs.pot);

    const showdownData = {
        hands: activePlayers.map(p => ({
            socketId: p.socketId,
            name: p.name,
            hand: p.hand,
            handResult: p.handResult,
            isWinner: winners.some(w => w.socketId === p.socketId),
        })),
        communityCards: gs.communityCards,
        winners: winners.map(w => ({ name: w.name, credits: w.credits })),
        pot: gs.pot,
        players: getPublicPlayers(room),
    };

    io.to(room.code).emit('game:showdown', showdownData);

    // Check if anyone is broke — game over condition
    const bustedPlayers = [...room.players.values()].filter(p => p.credits <= 0);
    const allPlayers = [...room.players.values()];

    setTimeout(() => {
        if (allPlayers.filter(p => p.credits > 0).length < 2) {
            // Game over
            const leaderboard = allPlayers
                .sort((a, b) => b.credits - a.credits)
                .map((p, i) => ({ rank: i + 1, name: p.name, credits: p.credits }));

            io.to(room.code).emit('game:over', { leaderboard });
            room.status = 'ENDED';
            room.gameState = { round: gs.round };
        } else {
            // Auto start next round after 5s
            startNextRound(room, io);
        }
    }, 5000);
}

function startNextRound(room, io) {
    resetRoundBets([...room.players.values()]);
    const gs = room.gameState;

    // Rotate dealer
    const players = [...room.players.values()];
    const nextDealer = ((gs.dealerIndex || 0) + 1) % players.length;

    room.gameState = { round: gs.round, dealerIndex: nextDealer };
    room.status = 'WAITING';

    // Brief pause then auto-start
    io.to(room.code).emit('game:next_round', { countdown: 5 });
    setTimeout(() => {
        if (room.status === 'WAITING') {
            startGame(room, io);
        }
    }, 5000);
}

module.exports = { startGame, handleAction, advanceTurn };
