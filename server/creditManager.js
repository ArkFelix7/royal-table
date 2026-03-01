/**
 * creditManager.js — Player credit tracking and pot management
 */

const DEFAULT_CREDITS = parseInt(process.env.DEFAULT_CREDITS || '1000');

function createPlayer(socketId, name) {
    return {
        socketId,
        name,
        credits: DEFAULT_CREDITS,
        hand: [],
        bet: 0,
        totalBetThisRound: 0,
        folded: false,
        allIn: false,
        connected: true,
    };
}

function placeBet(player, amount, pot) {
    const actual = Math.min(amount, player.credits);
    player.credits -= actual;
    player.bet += actual;
    player.totalBetThisRound += actual;
    if (player.credits === 0) player.allIn = true;
    return { actual, pot: pot + actual };
}

function resetRoundBets(players) {
    for (const p of players) {
        p.bet = 0;
        p.totalBetThisRound = 0;
        p.folded = false;
        p.allIn = false;
        p.hand = [];
    }
}

function settlePot(players, pot) {
    // Include disconnected players who haven't folded — they're still in the hand
    const activePlayers = players.filter(p => !p.folded);
    if (activePlayers.length === 0) return [];

    const winners = [];
    let bestScore = -1;

    for (const p of activePlayers) {
        if (p.handResult && p.handResult.score > bestScore) {
            bestScore = p.handResult.score;
        }
    }

    for (const p of activePlayers) {
        if (p.handResult && p.handResult.score === bestScore) {
            winners.push(p);
        }
    }

    const share = Math.floor(pot / winners.length);
    const remainder = pot - share * winners.length;

    winners.forEach((w, i) => {
        w.credits += share + (i === 0 ? remainder : 0);
    });

    return winners;
}

module.exports = { createPlayer, placeBet, resetRoundBets, settlePot, DEFAULT_CREDITS };
