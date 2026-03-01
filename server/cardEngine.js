/**
 * cardEngine.js — Deck management, deal, and hand evaluation
 */

const SUITS = ['♠', '♥', '♦', '♣'];
const VALUES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const VALUE_RANK = { '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'10':10,'J':11,'Q':12,'K':13,'A':14 };

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const value of VALUES) {
      deck.push({ suit, value, rank: VALUE_RANK[value] });
    }
  }
  return deck;
}

function shuffle(deck) {
  const d = [...deck];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

function deal(deck, n) {
  return deck.splice(0, n);
}

// ——— Hand Evaluation ———

function getCombinations(arr, k) {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  const withFirst = getCombinations(rest, k - 1).map(c => [first, ...c]);
  const withoutFirst = getCombinations(rest, k);
  return [...withFirst, ...withoutFirst];
}

function rankHand(cards5) {
  const ranks = cards5.map(c => c.rank).sort((a, b) => b - a);
  const suits = cards5.map(c => c.suit);
  const values = cards5.map(c => c.value);

  const isFlush = new Set(suits).size === 1;
  const isStraight = (() => {
    const unique = [...new Set(ranks)].sort((a, b) => b - a);
    if (unique.length !== 5) return false;
    // ace-low straight: A-2-3-4-5
    if (JSON.stringify(unique) === JSON.stringify([14, 5, 4, 3, 2])) return true;
    return unique[0] - unique[4] === 4;
  })();

  const freq = {};
  ranks.forEach(r => freq[r] = (freq[r] || 0) + 1);
  const counts = Object.values(freq).sort((a, b) => b - a);
  const ranksByFreq = Object.entries(freq)
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .map(e => parseInt(e[0]));

  let score = 0;
  let name = '';

  if (isFlush && isStraight) {
    const isRoyal = Math.max(...ranks) === 14 && Math.min(...ranks) === 10;
    score = isRoyal ? 9000000 : 8000000 + Math.max(...ranks);
    name = isRoyal ? 'Royal Flush' : 'Straight Flush';
  } else if (counts[0] === 4) {
    score = 7000000 + ranksByFreq[0] * 100 + ranksByFreq[1];
    name = 'Four of a Kind';
  } else if (counts[0] === 3 && counts[1] === 2) {
    score = 6000000 + ranksByFreq[0] * 100 + ranksByFreq[1];
    name = 'Full House';
  } else if (isFlush) {
    score = 5000000 + ranks[0] * 10000 + ranks[1] * 1000 + ranks[2] * 100 + ranks[3] * 10 + ranks[4];
    name = 'Flush';
  } else if (isStraight) {
    score = 4000000 + Math.max(...ranks);
    name = 'Straight';
  } else if (counts[0] === 3) {
    score = 3000000 + ranksByFreq[0] * 100;
    name = 'Three of a Kind';
  } else if (counts[0] === 2 && counts[1] === 2) {
    score = 2000000 + Math.max(ranksByFreq[0], ranksByFreq[1]) * 1000 + Math.min(ranksByFreq[0], ranksByFreq[1]) * 10 + ranksByFreq[2];
    name = 'Two Pair';
  } else if (counts[0] === 2) {
    score = 1000000 + ranksByFreq[0] * 10000 + ranks[0] * 100 + ranks[1];
    name = 'One Pair';
  } else {
    score = ranks[0] * 100000 + ranks[1] * 10000 + ranks[2] * 1000 + ranks[3] * 100 + ranks[4];
    name = 'High Card';
  }

  return { score, name, cards: cards5, ranks: ranksByFreq };
}

function evaluateBestHand(holeCards, communityCards) {
  const allCards = [...holeCards, ...communityCards];
  const combos = getCombinations(allCards, 5);
  let best = null;
  for (const combo of combos) {
    const result = rankHand(combo);
    if (!best || result.score > best.score) best = result;
  }
  return best;
}

module.exports = { createDeck, shuffle, deal, evaluateBestHand };
