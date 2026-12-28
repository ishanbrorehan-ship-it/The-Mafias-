const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

// =========================================================================
// OPTIONAL GEMINI API (Key = GEMINI_API_KEY, Value = your AIza... key)
// Even WITHOUT a key, the built-in Smart Game AI Brain plays & chats sharply!
// =========================================================================
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
if (GEMINI_API_KEY) {
  console.log(`[AI] GEMINI_API_KEY detected (${GEMINI_API_KEY.slice(0, 6)}...). Using model: ${GEMINI_MODEL}`);
} else {
  console.log('[AI] No GEMINI_API_KEY set. Running built-in Smart Tactical AI Brain.');
}

const BOT_PROFILES = [
  { name: 'Aria', mood: 'calm & observant', voicePitch: 1.12, voiceRate: 0.98 },
  { name: 'Kai', mood: 'playful & sarcastic', voicePitch: 0.92, voiceRate: 1.04 },
  { name: 'Noor', mood: 'sharp & logical', voicePitch: 1.08, voiceRate: 0.95 },
  { name: 'Leo', mood: 'chill but suspicious', voicePitch: 0.88, voiceRate: 1.0 },
  { name: 'Maya', mood: 'bold & outspoken', voicePitch: 1.18, voiceRate: 1.06 },
  { name: 'Zane', mood: 'quiet detective', voicePitch: 0.84, voiceRate: 0.92 },
  { name: 'Riya', mood: 'warm & clever', voicePitch: 1.15, voiceRate: 1.0 },
  { name: 'Omar', mood: 'skeptical strategist', voicePitch: 0.9, voiceRate: 0.96 },
  { name: 'Tara', mood: 'fast & sharp', voicePitch: 1.2, voiceRate: 1.08 },
  { name: 'Dev', mood: 'direct & observant', voicePitch: 0.9, voiceRate: 0.98 },
  { name: 'Nina', mood: 'careful & analytical', voicePitch: 1.14, voiceRate: 0.96 },
  { name: 'Sam', mood: 'casual & witty', voicePitch: 0.95, voiceRate: 1.02 },
  { name: 'Zoe', mood: 'quick & curious', voicePitch: 1.16, voiceRate: 1.05 },
  { name: 'Rehan', mood: 'grounded & strategic', voicePitch: 0.87, voiceRate: 0.95 },
  { name: 'Anya', mood: 'cool & intuitive', voicePitch: 1.1, voiceRate: 0.99 }
];

async function askGemini(prompt) {
  if (!GEMINI_API_KEY) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.88, maxOutputTokens: 65 }
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[AI] Gemini HTTP ${res.status}: ${errText.slice(0, 140)}`);
      return null;
    }
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '')
      .replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    return text ? text.slice(0, 175) : null;
  } catch (err) {
    console.error('[AI] Gemini fetch error:', err.message);
    return null;
  }
}

// =========================================================================
// SMART TACTICAL AI BRAIN (Memory, Suspicion Scores, Smart Voting & Replies)
// =========================================================================
function updateSuspicion(room, targetId, delta) {
  living(room).forEach(p => {
    if (!p.isBot || p.id === targetId) return;
    if (!p.suspicion) p.suspicion = {};
    p.suspicion[targetId] = Math.max(0, Math.min(100, (p.suspicion[targetId] || 30) + delta));
  });
}

function getTopSuspect(room, bot) {
  const cands = living(room).filter(p => p.id !== bot.id && !(isMafia(bot) && isMafia(p)));
  if (!cands.length) return null;

  // Citizen Spiritual Eye prioritizes confirmed RED card
  if (!isMafia(bot)) {
    const red = cands.find(c => bot.eyeCards && bot.eyeCards[c.id] === 'red');
    if (red) return red;
    if (bot.spottedMafiaName) {
      const spotted = cands.find(c => c.name === bot.spottedMafiaName);
      if (spotted) return spotted;
    }
  }

  cands.sort((a, b) => {
    const sa = (bot.suspicion?.[a.id] || 30) - (bot.eyeCards?.[a.id] === 'green' ? 40 : 0);
    const sb = (bot.suspicion?.[b.id] || 30) - (bot.eyeCards?.[b.id] === 'green' ? 40 : 0);
    return sb - sa;
  });
  return cands[0];
}

function smartBuiltInLine(room, bot, mode, latestMsg = null) {
  const suspect = getTopSuspect(room, bot);
  const lastDead = room.lastKilledName;
  const muted = room.mutedId ? getP(room, room.mutedId)?.name : null;

  // Direct response when a human mentions or accuses this bot!
  if (latestMsg && mode === 'day') {
    const lower = latestMsg.text.toLowerCase();
    const mentionedMe = lower.includes(bot.name.toLowerCase());
    const accused = ['mafia', 'sus', 'kill', 'vote', 'lie', 'lying', 'bad', 'did it', 'guilty'].some(w => lower.includes(w));
    if (mentionedMe && accused) {
      if (isMafia(bot)) {
        return suspect
          ? `Wait, why me ${latestMsg.sender}? ${suspect.name} is way more suspicious right now!`
          : `Relax ${latestMsg.sender}, I was literally asleep in my cabin. Don't jump at me.`;
      }
      return `I'm not Mafia, ${latestMsg.sender}! Check ${suspect ? suspect.name : 'someone else'}—don't waste our vote on me.`;
    }
    if (mentionedMe && lower.includes('?')) {
      return suspect
        ? `Honestly ${latestMsg.sender}, I think ${suspect.name} is hiding something. I'm leaning that way.`
        : `Not sure yet ${latestMsg.sender}, let's hear everyone around the fire first.`;
    }
    // Check if human named another living player
    const namedOther = living(room).find(p => p.id !== bot.id && p.id !== latestMsg.senderId && lower.includes(p.name.toLowerCase()));
    if (namedOther) {
      updateSuspicion(room, namedOther.id, accused ? 12 : 4);
      if (accused) {
        return bot.eyeCards?.[namedOther.id] === 'green'
          ? `Hold on, I actually trust ${namedOther.name}. Let's double check before voting them.`
          : `Good point about ${namedOther.name}. I've had a weird feeling about them too.`;
      }
    }
  }

  if (mode === 'mafia') {
    const victims = living(room).filter(p => !isMafia(p));
    victims.sort((a, b) => (room.lastSavedId === a.id ? 1 : 0) - (room.lastSavedId === b.id ? 1 : 0));
    const v = victims[Math.floor(Math.random() * Math.min(3, victims.length))];
    return v ? `I say we go for ${v.name} tonight—watch the lantern cones and traps!` : 'Who should we target tonight?';
  }

  // Real event-aware dialogue!
  if (!isMafia(bot) && bot.spottedMafiaName) {
    return `WAIT! I woke up to loud noise last night and literally saw ${bot.spottedMafiaName} sneaking around!`;
  }
  if (!isMafia(bot) && bot.roleId === 'spiritual_eye') {
    const redId = Object.keys(bot.eyeCards || {}).find(id => bot.eyeCards[id] === 'red' && getP(room, id)?.alive);
    if (redId) return `Everyone listen—I checked ${getP(room, redId).name} and got a RED card. Vote them out!`;
  }
  const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
  if (isMafia(bot)) {
    if (suspect) {
      return pickOne([
        `Poor ${lastDead || 'them'}... honestly ${suspect.name} was acting really quiet around the fire.`,
        `Wait, why is nobody questioning ${suspect.name}? They haven't explained where they were.`,
        `I'm worried about ${suspect.name}. Look how fast they deflected earlier.`,
        `Anyone else think ${suspect.name} is pushing blame too hard today?`,
      ]);
    }
    return pickOne([
      `Let's not panic—who had a reason to go after ${lastDead || 'them'}?`,
      `I stayed locked in my cabin all night. Did anyone hear footsteps outside?`,
    ]);
  }
  if (muted) {
    return pickOne([
      `Notice how ${muted} got muted today? Mafia might be scared of what ${muted} knows.`,
      `Whoever muted ${muted} is trying to silence a good player.`,
    ]);
  }
  if (room.lastSavedName) {
    return pickOne([
      `Huge save by the Doctor on ${room.lastSavedName}! Watch who looks mad right now.`,
      `Doctor came in clutch saving ${room.lastSavedName}! Let's figure out who tried that.`,
    ]);
  }
  if (suspect) {
    return pickOne([
      `${suspect.name} seems a little too nervous today. What do you think, everyone?`,
      `I'm keeping an eye on ${suspect.name} this round—something feels off.`,
      `Before we vote, I want to hear ${suspect.name}'s story.`,
      `Honestly, ${suspect.name} hasn't given us a solid read yet.`,
      `If we vote together carefully, I'd look closely at ${suspect.name}.`,
    ]);
  }
  return pickOne([
    `We need to talk carefully—if we tie the vote, nobody gets voted out.`,
    `Did Spiritual Eye get any red or green card info yet?`,
    `Don't rush the vote—let's hear what everyone noticed last night.`,
  ]);
}

async function generateBotReply(room, bot, mode, latestMsg = null) {
  if (GEMINI_API_KEY) {
    const aliveNames = living(room).map(p => p.name).join(', ');
    const recent = (mode === 'mafia' ? room.mafiaChat : room.dayChat).slice(-8).map(m => `${m.sender}: ${m.text}`).join('\n');
    const allies = isMafia(bot) ? room.players.filter(p => p.alive && isMafia(p) && p.id !== bot.id).map(p => p.name).join(', ') : '';
    const eyeInfo = Object.entries(bot.eyeCards || {}).map(([id, c]) => `${getP(room, id)?.name}=${c === 'red' ? 'RED/MAFIA' : 'GREEN/GOOD'}`).join(', ');
    const heard = bot.spottedMafiaName ? `You woke up at night and spotted ${bot.spottedMafiaName} sneaking!` : 'You slept quietly.';
    const secret = mode === 'mafia'
      ? `You are Mafia (${bot.roleId}) in PRIVATE Mafia chat. Allies: ${allies || 'none'}. Never kill another Mafia.`
      : isMafia(bot)
        ? `SECRET: You are Mafia (${bot.roleId}). Allies: ${allies || 'none'}. Act innocent, deflect blame onto non-Mafia.`
        : `SECRET: You are Citizen (${bot.roleId}). ${heard} Eye peeks: ${eyeInfo || 'none'}.`;
    const prompt = [
      `You are ${bot.name}, a real emotional human playing "The Mafias" around a 3D campfire.`,
      `Mood: ${bot.mood}. ${secret}`,
      `Round ${room.round}. Alive: ${aliveNames}. Last killed: ${room.lastKilledName || 'none'}. Doctor saved: ${room.lastSavedName || 'none'}. Muted today: ${room.mutedId ? getP(room, room.mutedId)?.name : 'none'}.`,
      latestMsg ? `Reply directly to ${latestMsg.sender}: "${latestMsg.text}".` : `Say one natural line reacting to what just happened.`,
      `Recent chat:\n${recent || '(none)'}`,
      `Write ONLY ONE short natural text (max 18 words). No "As an AI", no quotes.`
    ].join('\n');
    const ai = await askGemini(prompt);
    if (ai) return ai;
  }
  return smartBuiltInLine(room, bot, mode, latestMsg);
}

// =========================================================================
// ROLE DECK (4 to 20 PLAYERS! Max 3 Mafias; extra Martians above 10!)
// =========================================================================
function buildDeck(count) {
  if (count === 4) return ['mafia', 'doctor', 'martian', 'vengeful'];
  if (count === 5) return ['mafia', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  if (count === 6) return ['mafia', 'mafia', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  // >6 players: 2 Mafias + 1 Friend Zone Mafia = MAX 3 Mafias!
  const deck = ['mafia', 'mafia', 'friend_zone', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  if (count >= 8) deck.push('cubic');
  if (count >= 9) deck.push('slay');
  if (count >= 10) deck.push('timmy');
  // Above 10 (up to 20): add extra Martians!
  while (deck.length < count) deck.push('martian');
  return deck;
}

const rooms = new Map();
const delay = (ms) => new Promise(r => setTimeout(r, ms));
const isMafia = (p) => p && (p.roleId === 'mafia' || p.roleId === 'friend_zone');
const getP = (room, id) => room.players.find(p => p.id === id);
const living = (room) => room.players.filter(p => p.alive);
const livingMafia = (room) => room.players.filter(p => p.alive && isMafia(p));
const livingCitizens = (room) => room.players.filter(p => p.alive && !isMafia(p));

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(c) ? makeCode() : c;
}

function clearVoteCue(room) {
  if (room.voteCueTimer) { clearTimeout(room.voteCueTimer); room.voteCueTimer = null; }
}

function speakAll(room, text) {
  room.lastAnnouncement = text;
  io.to(room.code).emit('narrator:speak', { text });
}

function ensureKillVoter(room) {
  const cur = getP(room, room.killVoterId);
  if (cur && cur.alive && isMafia(cur)) return;
  const next = livingMafia(room).find(p => !p.isBot && p.roleId === 'mafia')
    || livingMafia(room).find(p => !p.isBot)
    || livingMafia(room).find(p => p.roleId === 'mafia')
    || livingMafia(room)[0];
  room.killVoterId = next ? next.id : null;
}

function broadcast(room) {
  ensureKillVoter(room);
  for (const p of room.players) {
    if (p.isBot || !p.socketId) continue;
    const sock = io.sockets.sockets.get(p.socketId);
    if (!sock) continue;
    const amMafia = isMafia(p);

    sock.emit('room:state', {
      code: room.code,
      phase: room.phase,
      round: room.round,
      hostId: room.hostId,
      aiEnabled: !!GEMINI_API_KEY,
      killVoterId: amMafia ? room.killVoterId : null,
      lastAnnouncement: room.lastAnnouncement,
      nightEndsAt: room.nightEndsAt || null,
      cardHoldEndsAt: room.cardHoldEndsAt || null,
      mafiaAlive: livingMafia(room).length,
      citizensAlive: livingCitizens(room).length,
      stealthTargetId: (amMafia && room.nightChoices?.mafia) ? room.nightChoices.mafia : null,
      // Simultaneous full-card table (NEVER exposes roleId of unpicked/other cards!)
      cardDeck: (room.cardDeck || []).map((c, idx) => ({
        index: idx,
        takenById: c.takenById || null,
        takenByName: c.takenByName || null
      })),
      me: {
        id: p.id, name: p.name, roleId: p.roleId, alive: p.alive,
        isMafia: amMafia,
        hasPickedCard: !!p.hasPickedCard,
        hasKillVote: room.killVoterId === p.id && p.alive && amMafia,
        isMuted: room.mutedId === p.id && p.alive,
        doctorSelfSavesLeft: p.doctorSelfSavesLeft,
        spiritualPeeksLeft: p.spiritualPeeksLeft,
        timmyCloneUsed: p.timmyCloneUsed,
        timmyClonedThisRound: p.timmyClonedThisRound,
        spottedMafiaName: p.spottedMafiaName || null
      },
      players: room.players.map((o, idx) => {
        const showRole = room.phase === 'gameover' || !o.alive || (o.id === p.id && o.hasPickedCard);
        return {
          id: o.id, seat: idx, name: o.name, isBot: !!o.isBot,
          isHost: o.id === room.hostId, alive: o.alive,
          connected: o.isBot ? true : o.connected,
          isMafiaAlly: amMafia && isMafia(o) && p.hasPickedCard,
          isMuted: room.mutedId === o.id && o.alive,
          roleId: showRole ? o.roleId : null,
          eyeCard: (p.eyeCards && p.eyeCards[o.id]) || null,
          voted: !!(room.votes && room.votes[o.id] !== undefined)
        };
      }),
      pendingReaction: room.pendingReaction ? { kind: room.pendingReaction.kind, actorId: room.pendingReaction.actorId } : null,
      nightDone: {
        mafia: !!room.nightChoices?.mafia,
        friend_zone: !!room.nightChoices?.friend_zone,
        doctor: !!room.nightChoices?.doctor,
        spiritual_eye: !!room.nightChoices?.spiritual_eye_done
      },
      dayChat: room.dayChat,
      mafiaChat: amMafia ? room.mafiaChat : [],
      winner: room.winner,
      winReason: room.winReason,
      hasCubicPending: room.phase === 'cubic' && p.roleId === 'cubic',
      timmyPending: room.phase === 'vote_timmy' && p.roleId === 'timmy' && p.alive && !p.timmyCloneUsed
    });
  }
}

function checkWin(room) {
  const m = livingMafia(room).length, c = livingCitizens(room).length;
  if (m === 0) {
    clearVoteCue(room);
    room.phase = 'gameover'; room.winner = 'citizen';
    room.winReason = 'All Mafias have been eliminated! Citizens win!';
    speakAll(room, 'Game over! The shadows are gone. Citizens win!');
    broadcast(room); return true;
  }
  if (m >= c) {
    clearVoteCue(room);
    room.phase = 'gameover'; room.winner = 'mafia';
    room.winReason = `Mafia (${m}) equals or outnumbers Citizens (${c}). Mafia wins!`;
    speakAll(room, 'Game over! Darkness takes the campfire. The Mafias win!');
    broadcast(room); return true;
  }
  return false;
}

function markDead(room, victim, reason, anns) {
  if (!victim || !victim.alive) return;
  victim.alive = false;
  room.lastKilledName = victim.name;
  if (reason) anns.push(`${victim.name} ${reason}.`);
  if (victim.roleId === 'vengeful') room.reactionQueue.push({ kind: 'vengeful', actorId: victim.id });
  if (room.linkedIds && room.linkedIds.includes(victim.id)) {
    const pid = room.linkedIds.find(id => id !== victim.id);
    const partner = getP(room, pid);
    if (partner && partner.alive) room.reactionQueue.push({ kind: 'cubic', actorId: victim.id, partnerId: pid });
  }
  if (victim.roleId === 'slay' && !victim.slayUsed) room.reactionQueue.push({ kind: 'slay', actorId: victim.id });
}

function applySlaySteal(room, slayP, target, anns) {
  slayP.slayUsed = true;
  slayP.roleId = target.roleId;
  slayP.alive = true;
  slayP.doctorSelfSavesLeft = target.doctorSelfSavesLeft;
  slayP.spiritualPeeksLeft = target.spiritualPeeksLeft;
  slayP.timmyCloneUsed = target.timmyCloneUsed;
  target.alive = false;
  anns.push(`Slay stole another player's card and returned! ${target.name} died.`);
  ensureKillVoter(room);
  if (target.roleId === 'vengeful') room.reactionQueue.push({ kind: 'vengeful', actorId: target.id });
  if (room.linkedIds && room.linkedIds.includes(target.id)) {
    const pid = room.linkedIds.find(id => id !== target.id);
    const partner = getP(room, pid);
    if (partner && partner.alive) room.reactionQueue.push({ kind: 'cubic', actorId: target.id, partnerId: pid });
  }
}

function runReactions(room, afterPhase, anns) {
  if (!room.reactionQueue.length) {
    room.pendingReaction = null;
    if (anns.length) speakAll(room, anns.join(' '));
    if (checkWin(room)) return;
    if (afterPhase === 'night') { room.round++; startNight(room); }
    else startDay(room, anns.length === 0);
    return;
  }
  const order = { vengeful: 1, cubic: 2, slay: 3 };
  room.reactionQueue.sort((a, b) => order[a.kind] - order[b.kind]);
  const rx = room.reactionQueue.shift();

  if (rx.kind === 'cubic') {
    const partner = getP(room, rx.partnerId), actor = getP(room, rx.actorId);
    if (partner && partner.alive) markDead(room, partner, `was linked to ${actor.name} and fell too`, anns);
    return runReactions(room, afterPhase, anns);
  }
  if (!living(room).length) return runReactions(room, afterPhase, anns);

  const actor = getP(room, rx.actorId);
  if (actor.isBot) {
    const target = rx.kind === 'vengeful'
      ? (getTopSuspect(room, actor) || living(room)[0])
      : living(room)[Math.floor(Math.random() * living(room).length)];
    if (rx.kind === 'vengeful') markDead(room, target, `was taken down by Vengeful ${actor.name}`, anns);
    else applySlaySteal(room, actor, target, anns);
    return runReactions(room, afterPhase, anns);
  }

  room.phase = 'reaction'; room.reactionAfter = afterPhase;
  room.reactionAnnouncements = []; room.pendingReaction = rx;
  speakAll(room, rx.kind === 'vengeful'
    ? `${anns.join(' ')} Vengeful ${actor.name}, choose someone to take down with you!`.trim()
    : `${anns.join(' ')} Slay ${actor.name}, pick a living player to steal their card!`.trim());
  broadcast(room);
}

function proceedAfterCardPick(room) {
  const cubic = room.players.find(p => p.roleId === 'cubic');
  if (cubic && !cubic.isBot) {
    room.phase = 'cubic';
    speakAll(room, 'All cards picked! Cubic, wake up and link two players.');
    broadcast(room);
  } else if (cubic && cubic.isBot) {
    const pool = [...room.players];
    const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    const b = pool[Math.floor(Math.random() * pool.length)];
    room.linkedIds = [a.id, b.id];
    startNight(room);
  } else {
    startNight(room);
  }
}

async function assignCardToPlayer(room, player, cardIndex) {
  const card = room.cardDeck[cardIndex];
  if (!card || card.takenById || player.hasPickedCard) return false;
  card.takenById = player.id;
  card.takenByName = player.name;
  player.roleId = card.roleId;
  player.hasPickedCard = true;
  player.alive = true;
  player.slayUsed = false;
  player.doctorSelfSavesLeft = 3;
  player.spiritualPeeksLeft = 4;
  player.timmyCloneUsed = false;
  player.timmyClonedThisRound = false;
  player.eyeCards = {};
  player.spottedMafiaName = null;
  player.suspicion = {};
  room.players.forEach(o => { if (o.id !== player.id) player.suspicion[o.id] = 30; });

  if (!player.isBot && player.socketId) {
    const sock = io.sockets.sockets.get(player.socketId);
    if (sock) sock.emit('card:revealed', { roleId: player.roleId });
  }
  broadcast(room);

  // When all players have picked simultaneously, hold 5 seconds so everyone can read their role!
  if (room.players.every(p => p.hasPickedCard)) {
    room.cardHoldEndsAt = Date.now() + 5000;
    broadcast(room);
    await delay(5000);
    if (room.phase === 'cardpick') {
      room.cardHoldEndsAt = null;
      ensureKillVoter(room);
      proceedAfterCardPick(room);
    }
  }
  return true;
}

async function runBotCardPicks(room) {
  const bots = room.players.filter(p => p.isBot);
  for (const bot of bots) {
    await delay(750 + Math.random() * 1100);
    if (room.phase !== 'cardpick' || bot.hasPickedCard) continue;
    const free = room.cardDeck.map((c, idx) => (!c.takenById ? idx : -1)).filter(i => i >= 0);
    if (!free.length) break;
    const pick = free[Math.floor(Math.random() * free.length)];
    await assignCardToPlayer(room, bot, pick);
  }
}

async function runBotNightActions(room) {
  await delay(2800 + Math.random() * 2600);
  if (room.phase !== 'night') return;

  const fz = room.players.find(p => p.alive && p.roleId === 'friend_zone' && p.isBot);
  if (fz && !room.nightChoices.friend_zone) {
    const c = living(room).filter(p => !isMafia(p));
    room.nightChoices.friend_zone = (c[Math.floor(Math.random() * c.length)] || {}).id || null;
  }
  const doc = room.players.find(p => p.alive && p.roleId === 'doctor' && p.isBot);
  if (doc && !room.nightChoices.doctor) {
    const c = living(room).filter(p => doc.doctorSelfSavesLeft > 0 || p.id !== doc.id);
    const pick = c[Math.floor(Math.random() * c.length)];
    if (pick) {
      if (pick.id === doc.id) doc.doctorSelfSavesLeft--;
      room.nightChoices.doctor = pick.id;
    }
  }
  const eye = room.players.find(p => p.alive && p.roleId === 'spiritual_eye' && p.isBot);
  if (eye && !room.nightChoices.spiritual_eye_done) {
    if (eye.spiritualPeeksLeft > 0) {
      const unk = living(room).filter(p => p.id !== eye.id && !eye.eyeCards[p.id]);
      if (unk.length) {
        const pick = unk[Math.floor(Math.random() * unk.length)];
        eye.spiritualPeeksLeft--;
        const card = isMafia(pick) ? 'red' : 'green';
        eye.eyeCards[pick.id] = card;
        if (card === 'red') eye.suspicion[pick.id] = 100;
        else eye.suspicion[pick.id] = 0;
      }
    }
    room.nightChoices.spiritual_eye_done = true;
  }
  const kv = getP(room, room.killVoterId);
  if (kv && kv.isBot && !room.nightChoices.mafia) {
    const victims = living(room).filter(p => !isMafia(p));
    const chosen = victims[Math.floor(Math.random() * victims.length)];
    if (chosen) {
      room.nightChoices.mafia = chosen.id;
      room.nightChoices.mafia_stealth_done = true;
      if (Math.random() < 0.32) {
        const spotter = livingCitizens(room)[Math.floor(Math.random() * livingCitizens(room).length)];
        if (spotter) {
          spotter.spottedMafiaName = kv.name;
          if (!spotter.suspicion) spotter.suspicion = {};
          spotter.suspicion[kv.id] = 100;
        }
      }
    }
  }
  broadcast(room);
  checkNightComplete(room);
}

function startNight(room) {
  if (checkWin(room)) return;
  clearVoteCue(room);
  room.phase = 'night'; room.mutedId = null; room.mafiaChat = [];
  room.nightStartedAt = Date.now();
  room.nightEndsAt = Date.now() + 10000;
  if (room.nightMinTimer) { clearTimeout(room.nightMinTimer); room.nightMinTimer = null; }
  room.lastKilledName = null; room.lastSavedName = null;
  room.players.forEach(p => { p.timmyClonedThisRound = false; p.spottedMafiaName = null; });
  room.nightChoices = { mafia: null, mafia_stealth_done: false, friend_zone: null, doctor: null, spiritual_eye_done: false };
  const hasEye = room.players.some(p => p.alive && p.roleId === 'spiritual_eye' && p.spiritualPeeksLeft > 0);
  if (!hasEye) room.nightChoices.spiritual_eye_done = true;
  ensureKillVoter(room);
  speakAll(room, `Night ${room.round}. Return to your cabins and sleep. Special roles, wake up.`);
  broadcast(room);
  runBotNightActions(room);
}

function checkNightComplete(room) {
  const needMafia = livingMafia(room).length > 0;
  const needFZ = room.players.some(p => p.alive && p.roleId === 'friend_zone');
  const needDoc = room.players.some(p => p.alive && p.roleId === 'doctor');
  const needEye = room.players.some(p => p.alive && p.roleId === 'spiritual_eye' && p.spiritualPeeksLeft > 0);
  if (needMafia && (!room.nightChoices.mafia || !room.nightChoices.mafia_stealth_done)) return;
  if (needFZ && !room.nightChoices.friend_zone) return;
  if (needDoc && !room.nightChoices.doctor) return;
  if (needEye && !room.nightChoices.spiritual_eye_done) return;

  // Enforce at least 10 seconds of Night sleep in the cabin!
  const remaining = (room.nightEndsAt || 0) - Date.now();
  if (remaining > 0) {
    if (!room.nightMinTimer) {
      room.nightMinTimer = setTimeout(() => {
        room.nightMinTimer = null;
        if (room.phase === 'night') checkNightComplete(room);
      }, remaining + 80);
    }
    return;
  }

  room.nightEndsAt = null;
  const anns = [];
  if (room.nightChoices.friend_zone) {
    const m = getP(room, room.nightChoices.friend_zone);
    if (m && m.alive) {
      room.mutedId = m.id;
      anns.push(`${m.name} has been muted and cannot talk or text today.`);
    }
  }
  room.reactionQueue = [];
  const killId = room.nightChoices.mafia;
  const saveId = room.nightChoices.doctor;
  if (killId) {
    const victim = getP(room, killId);
    if (killId === saveId) {
      room.lastSavedId = saveId;
      room.lastSavedName = victim.name;
      anns.push(`The Doctor saved ${victim.name}!`);
    } else if (victim && victim.alive) {
      io.to(room.code).emit('kill:private', { targetId: victim.id, killerId: room.killVoterId });
      markDead(room, victim, 'was killed in the night', anns);
    }
  }
  runReactions(room, 'day', anns);
}

async function botOpenDayChat(room) {
  const bots = living(room).filter(p => p.isBot && p.id !== room.mutedId).sort(() => Math.random() - 0.5).slice(0, 2);
  for (const b of bots) {
    await delay(3500 + Math.random() * 2500);
    if (room.phase !== 'day' || !b.alive || room.mutedId === b.id) return;
    const text = await generateBotReply(room, b, 'day');
    if (room.phase === 'day' && b.alive && room.mutedId !== b.id) {
      room.dayChat.push({ sender: b.name, text, isBot: true });
      io.to(room.code).emit('bot:speak', { name: b.name, text, pitch: b.voicePitch, rate: b.voiceRate });
      broadcast(room);
    }
  }
}

function startDay(room, peaceful = false) {
  room.phase = 'day'; room.nightEndsAt = null; if (room.nightMinTimer) { clearTimeout(room.nightMinTimer); room.nightMinTimer = null; } clearVoteCue(room);
  speakAll(room, peaceful ? 'Morning rises over the campfire. Nobody died. You have three minutes to discuss.' : 'Gather around the campfire. You have three minutes to discuss.');
  room.voteCueTimer = setTimeout(() => {
    if (room.phase === 'day') { speakAll(room, 'Please vote.'); broadcast(room); }
  }, 3 * 60 * 1000);
  broadcast(room);
  botOpenDayChat(room);
}

async function castBotVotes(room) {
  const bots = living(room).filter(p => p.isBot);
  for (const bot of bots) {
    await delay(1100 + Math.random() * 1400);
    if (room.phase !== 'vote' || !bot.alive || room.votes[bot.id] !== undefined) continue;
    const target = getTopSuspect(room, bot);
    room.votes[bot.id] = target ? target.id : 'skip';
    checkVotesComplete(room);
  }
}

function openVoting(room) {
  clearVoteCue(room);
  room.votes = {};
  const timmy = room.players.find(p => p.alive && p.roleId === 'timmy' && !p.timmyCloneUsed);
  if (timmy && !timmy.isBot) {
    room.phase = 'vote_timmy';
    speakAll(room, 'Time to vote.');
    broadcast(room); return;
  }
  if (timmy && timmy.isBot && room.round >= 2) {
    timmy.timmyCloneUsed = true; timmy.timmyClonedThisRound = true;
    speakAll(room, 'Timmy cloned himself for two votes!');
  }
  room.phase = 'vote';
  speakAll(room, 'Cast your votes around the campfire!');
  broadcast(room);
  castBotVotes(room);
}

function checkVotesComplete(room) {
  const alive = living(room);
  if (!alive.every(p => room.votes[p.id] !== undefined)) return broadcast(room);
  const tally = {};
  for (const p of alive) {
    const tid = room.votes[p.id];
    if (tid === 'skip') continue;
    tally[tid] = (tally[tid] || 0) + (p.timmyClonedThisRound ? 2 : 1);
  }
  let max = 0, tops = [];
  for (const [tid, count] of Object.entries(tally)) {
    if (count > max) { max = count; tops = [tid]; }
    else if (count === max) tops.push(tid);
  }
  room.reactionQueue = [];
  const anns = [];
  if (tops.length === 1 && max > 0) markDead(room, getP(room, tops[0]), 'was voted out around the campfire', anns);
  else anns.push('It is a tie vote! Skipping elimination—continuing to the next night.');
  runReactions(room, 'night', anns);
}

io.on('connection', (socket) => {
  let myRoom = null, myId = null;

  socket.on('room:create', ({ name }) => {
    const code = makeCode();
    const pid = `p_${Math.random().toString(36).slice(2, 9)}`;
    const room = {
      code, hostId: pid, phase: 'lobby', round: 1,
      players: [{ id: pid, socketId: socket.id, name: (name || 'Player 1').trim().slice(0, 18), isBot: false, connected: true, roleId: null, hasPickedCard: false, alive: true, eyeCards: {}, suspicion: {} }],
      cardDeck: [], killVoterId: null, linkedIds: null, mutedId: null,
      nightChoices: {}, votes: {}, dayChat: [], mafiaChat: [],
      reactionQueue: [], pendingReaction: null, winner: null, winReason: '',
      lastAnnouncement: '', lastKilledName: null, lastSavedName: null, lastSavedId: null,
      voteCueTimer: null, botReplyBusy: false
    };
    rooms.set(code, room);
    myRoom = room; myId = pid;
    socket.join(code);
    broadcast(room);
  });

  socket.on('room:join', ({ code, name }) => {
    const room = rooms.get(String(code || '').toUpperCase().trim());
    if (!room) return socket.emit('room:error', 'Room code not found.');
    if (room.phase !== 'lobby') return socket.emit('room:error', 'Game already started.');
    if (room.players.length >= 20) return socket.emit('room:error', 'Room full (20/20).');
    const pid = `p_${Math.random().toString(36).slice(2, 9)}`;
    room.players.push({ id: pid, socketId: socket.id, name: (name || 'Player').trim().slice(0, 18), isBot: false, connected: true, roleId: null, hasPickedCard: false, alive: true, eyeCards: {}, suspicion: {} });
    myRoom = room; myId = pid;
    socket.join(room.code);
    broadcast(room);
  });

  socket.on('room:addBot', () => {
    const room = myRoom;
    if (!room || room.hostId !== myId || room.phase !== 'lobby' || room.players.length >= 20) return;
    const used = new Set(room.players.map(p => p.name));
    const prof = BOT_PROFILES.find(b => !used.has(b.name)) || { name: `Bot ${room.players.length}`, mood: 'clever', voicePitch: 1, voiceRate: 1 };
    room.players.push({
      id: `bot_${Math.random().toString(36).slice(2, 8)}`,
      socketId: null, name: prof.name, mood: prof.mood,
      voicePitch: prof.voicePitch, voiceRate: prof.voiceRate,
      isBot: true, connected: true, roleId: null, hasPickedCard: false, alive: true, eyeCards: {}, suspicion: {}
    });
    broadcast(room);
  });

  socket.on('room:removeBot', ({ botId }) => {
    if (!myRoom || myRoom.hostId !== myId || myRoom.phase !== 'lobby') return;
    myRoom.players = myRoom.players.filter(p => !(p.id === botId && p.isBot));
    broadcast(myRoom);
  });

  socket.on('room:start', () => {
    const room = myRoom;
    if (!room || room.hostId !== myId || room.phase !== 'lobby') return;
    if (room.players.length < 4) return socket.emit('room:error', 'Need at least 4 players to start!');
    const deck = buildDeck(room.players.length);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    room.cardDeck = deck.map(roleId => ({ roleId, takenById: null, takenByName: null }));
    room.players.forEach(p => { p.hasPickedCard = false; p.roleId = null; });
    room.phase = 'cardpick'; room.cardHoldEndsAt = null; room.nightEndsAt = null;
    room.round = 1; room.linkedIds = null; room.mutedId = null;
    room.dayChat = []; room.mafiaChat = [];
    speakAll(room, 'Pick any face-down card from the table to reveal your secret role!');
    broadcast(room);
    runBotCardPicks(room);
  });

  socket.on('action:pickCard', ({ index }) => {
    const room = myRoom;
    if (!room || room.phase !== 'cardpick') return;
    const p = getP(room, myId);
    if (!p || p.hasPickedCard) return;
    assignCardToPlayer(room, p, Number(index));
  });

  socket.on('action:cubic', ({ targetIds }) => {
    if (!myRoom || myRoom.phase !== 'cubic') return;
    const p = getP(myRoom, myId);
    if (!p || p.roleId !== 'cubic' || !Array.isArray(targetIds) || targetIds.length !== 2) return;
    myRoom.linkedIds = targetIds;
    startNight(myRoom);
  });

  socket.on('action:mafiaTarget', ({ targetId }) => {
    if (!myRoom || myRoom.phase !== 'night' || myRoom.killVoterId !== myId) return;
    const t = getP(myRoom, targetId);
    if (!t || !t.alive || isMafia(t)) return socket.emit('room:error', 'Mafia cannot kill another Mafia!');
    myRoom.nightChoices.mafia = t.id;
    broadcast(myRoom);
  });

  socket.on('action:stealthResult', ({ caught }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night' || room.killVoterId !== myId) return;
    room.nightChoices.mafia_stealth_done = true;
    if (caught) {
      const spotter = livingCitizens(room)[Math.floor(Math.random() * livingCitizens(room).length)];
      if (spotter) {
        spotter.spottedMafiaName = getP(room, myId).name;
        if (!spotter.suspicion) spotter.suspicion = {};
        spotter.suspicion[myId] = 100;
      }
    }
    checkNightComplete(room);
  });

  socket.on('action:mute', ({ targetId }) => {
    const room = myRoom, p = getP(room, myId), t = getP(room, targetId);
    if (!room || room.phase !== 'night' || !p || p.roleId !== 'friend_zone' || !t || !t.alive) return;
    room.nightChoices.friend_zone = t.id;
    broadcast(room); checkNightComplete(room);
  });

  socket.on('action:doctor', ({ targetId }) => {
    const room = myRoom, p = getP(room, myId), t = getP(room, targetId);
    if (!room || room.phase !== 'night' || !p || p.roleId !== 'doctor' || !t || !t.alive) return;
    if (t.id === p.id) {
      if (p.doctorSelfSavesLeft <= 0) return socket.emit('room:error', 'No self-saves left!');
      p.doctorSelfSavesLeft--;
    }
    room.nightChoices.doctor = t.id;
    broadcast(room); checkNightComplete(room);
  });

  socket.on('action:eye', ({ targetId, skip }) => {
    const room = myRoom, p = getP(room, myId);
    if (!room || room.phase !== 'night' || !p || p.roleId !== 'spiritual_eye') return;
    if (skip) { room.nightChoices.spiritual_eye_done = true; broadcast(room); return checkNightComplete(room); }
    const t = getP(room, targetId);
    if (p.spiritualPeeksLeft <= 0 || !t || !t.alive || t.id === p.id) return;
    p.spiritualPeeksLeft--;
    const card = isMafia(t) ? 'red' : 'green';
    p.eyeCards[t.id] = card;
    room.nightChoices.spiritual_eye_done = true;
    socket.emit('eye:card', { name: t.name, card });
    broadcast(room); checkNightComplete(room);
  });

  socket.on('chat:mafia', async ({ text }) => {
    const room = myRoom, p = getP(room, myId);
    if (!room || room.phase !== 'night' || !p || !p.alive || !isMafia(p)) return;
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;
    room.mafiaChat.push({ sender: p.name, text: clean });
    broadcast(room);
    const bot = livingMafia(room).find(b => b.isBot);
    if (bot && !room.botReplyBusy) {
      room.botReplyBusy = true;
      await delay(750);
      const reply = await generateBotReply(room, bot, 'mafia', { sender: p.name, senderId: p.id, text: clean });
      room.botReplyBusy = false;
      if (room.phase === 'night' && bot.alive) { room.mafiaChat.push({ sender: bot.name, text: reply }); broadcast(room); }
    }
  });

  socket.on('chat:day', async ({ text }) => {
    const room = myRoom, p = getP(room, myId);
    if (!room || room.phase !== 'day' || !p || !p.alive) return;
    if (room.mutedId === p.id) return socket.emit('room:error', 'Muted! Cannot talk or text.');
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;
    room.dayChat.push({ sender: p.name, text: clean });
    broadcast(room);
    const bots = living(room).filter(b => b.isBot && b.id !== room.mutedId);
    if (bots.length && !room.botReplyBusy) {
      room.botReplyBusy = true;
      const bot = bots.find(b => clean.toLowerCase().includes(b.name.toLowerCase())) || bots[Math.floor(Math.random() * bots.length)];
      await delay(850);
      const reply = await generateBotReply(room, bot, 'day', { sender: p.name, senderId: p.id, text: clean });
      room.botReplyBusy = false;
      if (room.phase === 'day' && bot.alive && room.mutedId !== bot.id) {
        room.dayChat.push({ sender: bot.name, text: reply, isBot: true });
        io.to(room.code).emit('bot:speak', { name: bot.name, text: reply, pitch: bot.voicePitch, rate: bot.voiceRate });
        broadcast(room);
      }
    }
  });

  socket.on('action:startVote', () => {
    if (!myRoom || myRoom.phase !== 'day' || myRoom.hostId !== myId) return;
    openVoting(myRoom);
  });

  socket.on('action:timmy', ({ useClone }) => {
    if (!myRoom || myRoom.phase !== 'vote_timmy') return;
    const p = getP(myRoom, myId);
    if (!p || p.roleId !== 'timmy' || !p.alive) return;
    if (useClone && !p.timmyCloneUsed) {
      p.timmyCloneUsed = true; p.timmyClonedThisRound = true;
      speakAll(myRoom, 'Timmy cloned himself for two votes!');
    }
    myRoom.phase = 'vote';
    castBotVotes(myRoom); checkVotesComplete(myRoom);
  });

  socket.on('action:vote', ({ targetId }) => {
    if (!myRoom || myRoom.phase !== 'vote') return;
    const p = getP(myRoom, myId);
    if (!p || !p.alive) return;
    myRoom.votes[p.id] = targetId === 'skip' ? 'skip' : targetId;
    checkVotesComplete(myRoom);
  });

  socket.on('action:reaction', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'reaction' || room.pendingReaction?.actorId !== myId) return;
    const actor = getP(room, myId), target = getP(room, targetId);
    if (!target || !target.alive) return;
    const anns = room.reactionAnnouncements || [];
    if (room.pendingReaction.kind === 'vengeful') markDead(room, target, `was taken down by Vengeful ${actor.name}`, anns);
    else applySlaySteal(room, actor, target, anns);
    runReactions(room, room.reactionAfter, anns);
  });

  socket.on('rtc:signal', ({ toId, data }) => {
    if (!myRoom) return;
    const t = getP(myRoom, toId);
    if (t && t.socketId) io.to(t.socketId).emit('rtc:signal', { fromId: myId, data });
  });
  socket.on('voice:speaking', ({ speaking }) => {
    if (!myRoom || myRoom.mutedId === myId) return;
    io.to(myRoom.code).emit('voice:speaking', { playerId: myId, speaking: !!speaking });
  });

  socket.on('disconnect', () => {
    if (!myRoom) return;
    const p = getP(myRoom, myId);
    if (p) { p.connected = false; broadcast(myRoom); }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`The Mafias 3D listening on http://localhost:${PORT}`));
