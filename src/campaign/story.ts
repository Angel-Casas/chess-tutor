/**
 * "The Long Game": a story campaign through five centuries of chess.
 *
 * Four acts, each told by its own narrator (fictional characters of the era), and eleven chapters set at real
 * moments in chess history. Every chapter ends in a trial on the board:
 *   walk  – play a historic opening from the era (first with arrows, then from memory); it unlocks that opening
 *   combo – the game is replayed up to its famous moment, then you find the winning moves yourself
 *   duel  – play out a position (or a whole game) against the engine and reach the goal
 *
 * All moves here are checked against chess.js by tests/campaign.test.ts.
 * The narrators' texts below are the offline versions; with an AI key the narrator retells them in character.
 */
import type { Color } from 'chess.js';

export interface Narrator {
  id: string;
  name: string;
  /** One line under the name: who they are. */
  role: string;
  /** Prompt description for the AI: voice, manner, what they care about. */
  persona: string;
  /** Monogram shown in the narrator's seal. */
  initials: string;
}

export interface Act {
  id: string;
  numeral: string;
  title: string;
  years: string;
  narrator: Narrator;
}

export type Trial =
  | {
      kind: 'walk';
      side: Color;
      /** Name of the opening in the bundled ECO list, used when adding it to the repertoire. */
      opening: string;
      moves: string[];
      /** What the narrator says while you play each of your moves (keyed by ply, 0 = White's first). */
      notes?: Record<number, string>;
    }
  | {
      kind: 'combo';
      side: Color;
      /** The game from the first move up to the moment the trial starts. */
      prelude: string[];
      /** From the trial position: your move, their reply, your move… */
      solution: string[];
      /** A question from the narrator for each of your moves in the solution (never names the move). */
      hints: string[];
      /** Short captions while the prelude is replayed, keyed by ply. */
      captions?: Record<number, string>;
    }
  | {
      kind: 'duel';
      side: Color;
      /** Start position; omitted = the normal starting position. */
      fen?: string;
      /** mate: deliver checkmate within maxMoves of your moves. survive: do not lose (win or draw). */
      goal: 'mate' | 'survive';
      maxMoves?: number;
      /** full: the engine at full strength. player: the strength set for Play in Settings. */
      strength: 'full' | 'player';
      hints: string[];
    };

export interface Chapter {
  id: string;
  act: string;
  number: number;
  year: string;
  place: string;
  title: string;
  /** The historical fact behind the chapter, given to the AI narrator as ground truth. */
  history: string;
  /** The chess idea the chapter teaches. */
  lesson: string;
  intro: string;
  outro: string;
  /** What finishing the chapter adds to the cabinet. */
  keepsake: { name: string; line: string };
  /** The opening this chapter unlocks (shown on the map and offered for the repertoire). */
  unlocks?: string;
  trial: Trial;
}

const san = (s: string) => s.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);

export const NARRATORS = {
  ines: {
    id: 'ines',
    name: 'Doña Inés',
    role: 'Court scribe of Valencia',
    persona:
      'Doña Inés, a sharp, warm court scribe in late-15th-century Valencia who copies chess manuscripts by candlelight. She speaks with quiet wonder about the "new chess" where the queen became the strongest piece, and teaches through stories of courtiers and quills.',
    initials: 'DI',
  },
  gaspard: {
    id: 'gaspard',
    name: 'Gaspard',
    role: 'Waiter at the Café de la Régence',
    persona:
      'Gaspard, a witty, theatrical Parisian waiter at the Café de la Régence who has served coffee to every great player since the 1740s (he never admits his age). He gossips, teases the player kindly, and loves daring sacrifices.',
    initials: 'G',
  },
  weiss: {
    id: 'weiss',
    name: 'Professor Weiss',
    role: 'Chess columnist, Vienna',
    persona:
      'Professor Weiss, a precise, dry-humoured Viennese chess columnist of the early 20th century. He believes in method, endgame technique and understanding plans, and rewards careful thinking with understated praise.',
    initials: 'W',
  },
  unit7: {
    id: 'unit7',
    name: 'UNIT-7',
    role: 'Chess computer, 1990s',
    persona:
      'UNIT-7, a polite 1990s chess computer with a beige case and a green screen. It speaks in short, slightly literal sentences, reports positions as data, admires human intuition, and occasionally prints a small joke.',
    initials: '07',
  },
} satisfies Record<string, Narrator>;

export const ACTS: Act[] = [
  { id: 'queen', numeral: 'I', title: 'The New Queen', years: '1475 – 1620', narrator: NARRATORS.ines },
  { id: 'cafe', numeral: 'II', title: 'The Café Age', years: '1749 – 1858', narrator: NARRATORS.gaspard },
  { id: 'masters', numeral: 'III', title: 'The Masters', years: '1921 – 1953', narrator: NARRATORS.weiss },
  { id: 'machine', numeral: 'IV', title: 'The Machine Age', years: '1972 – 1997', narrator: NARRATORS.unit7 },
];

export const CHAPTERS: Chapter[] = [
  // ---- Act I · The New Queen -------------------------------------------------------------------
  {
    id: 'mad-queen',
    act: 'queen',
    number: 1,
    year: '1475',
    place: 'Valencia',
    title: 'The Mad Queen',
    history:
      'Around 1475 in Valencia the old Persian-Arabic game changed: the queen, once a weak piece moving one square diagonally, became the strongest piece on the board. People called it "chess of the mad queen". The Italian Game (1.e4 e5 2.Nf3 Nc6 3.Bc4) is among the oldest openings of this new, faster chess, recorded in the Göttingen manuscript around 1500.',
    lesson: 'Develop fast: centre pawn, knight, bishop aimed at the weak f7 square.',
    intro:
      'Come closer to the candle. Last night the court played a new kind of chess: the queen, who used to shuffle one square at a time, now crosses the whole board. Games end in minutes now, so a player must bring out pieces quickly or be swept away. Let me show you the opening our copyists write down most often: a pawn to the centre, a knight, and a bishop that stares straight at the weakest square in the enemy camp.',
    outro:
      'You played it like someone who has read the manuscript twice. Centre, knight, bishop: in three moves your pieces are ready and f7 already trembles. Keep this quill; you will be copying many more games.',
    keepsake: { name: 'The Valencian quill', line: 'Used to copy the first games of the new chess.' },
    unlocks: 'Italian Game',
    trial: {
      kind: 'walk',
      side: 'w',
      opening: 'Italian Game',
      moves: san('1.e4 e5 2.Nf3 Nc6 3.Bc4'),
      notes: {
        0: 'A pawn takes the centre and opens lines for the queen and bishop.',
        2: 'The knight attacks the pawn on e5 and develops toward the centre.',
        4: 'The bishop looks at f7, defended only by the king.',
      },
    },
  },
  {
    id: 'bishops-book',
    act: 'queen',
    number: 2,
    year: '1561',
    place: 'Zafra',
    title: "The Bishop's Book",
    history:
      'In 1561 Ruy López de Segura, a priest from Zafra in Spain, published "Libro de la invención liberal y arte del juego del axedrez", one of the first great chess books. He analysed the move 3.Bb5, pressuring the knight that defends e5. The opening is still called the Ruy Lopez, or the Spanish Game.',
    lesson: 'Pressure the defender: attack the piece that guards the centre.',
    intro:
      'A priest from Zafra has written a whole book on chess, and the court is quarrelling about it. Ruy López says the bishop should not stare at f7 at all. He sends it to b5, to bother the knight that guards Black’s centre pawn. It is a slower idea, and a deeper one: you do not attack the pawn itself, you attack its guard.',
    outro:
      'There it is: the bishop on b5, leaning on the knight. Four and a half centuries later, masters still play this. Keep the bookmark from the priest’s book. It suits a player who thinks before striking.',
    keepsake: { name: 'A bookmark from Zafra', line: 'Left in Ruy López’s book of 1561.' },
    unlocks: 'Ruy Lopez',
    trial: {
      kind: 'walk',
      side: 'w',
      opening: 'Ruy Lopez',
      moves: san('1.e4 e5 2.Nf3 Nc6 3.Bb5'),
      notes: {
        0: 'The same start as the Italian: the centre first.',
        2: 'The knight attacks e5, and Black defends it with the knight on c6.',
        4: 'Now the idea of Ruy López: the bishop pins its eyes on the defender of e5.',
      },
    },
  },
  {
    id: 'greco',
    act: 'queen',
    number: 3,
    year: '1620',
    place: 'Rome',
    title: "Greco's Trap",
    history:
      'Gioachino Greco, an Italian player of the early 1600s, wrote manuscripts full of short, sparkling games that taught generations of players. In one of them Black plays 1...b6 and greedily grabs the rook with 4...Bxg2, and White answers with a queen sacrifice and checkmate on move 8.',
    lesson: 'Greed punished: when the king is exposed, checks and sacrifices come before material.',
    intro:
      'A traveller from Rome left us a manuscript by a young man named Greco. He writes games like little plays, each with a villain who is too greedy. In this one, Black opens the diagonal to his own king and then runs off with his bishop to eat a rook. Watch the game, and when Black takes the rook, it is your turn to make him pay.',
    outro:
      'Mate with a bishop, after giving away your queen! Greco would have kissed your hand. Remember the lesson of the greedy bishop: a pawn moved in front of the king is a door left open. This little lantern is for you, so you always see the open door first.',
    keepsake: { name: "Greco's lantern", line: 'For seeing the open door before the enemy does.' },
    trial: {
      kind: 'combo',
      side: 'w',
      prelude: san('1.e4 b6 2.d4 Bb7 3.Bd3 f5 4.exf5 Bxg2'),
      solution: san('5.Qh5+ g6 6.fxg6 Nf6 7.gxh7+ Nxh5 8.Bg6#'),
      hints: [
        'Black moved the f-pawn. Which diagonal toward his king is open now, and which of your pieces can use it with check?',
        'The g6 pawn has blocked the check. Can you remove it, and what does your pawn threaten next?',
        'Black attacks your queen. Is there a move that gives check and opens a line at the same time?',
        'The queen is gone, but the diagonal to e8 is still open. Which piece can finish the story?',
      ],
      captions: {
        1: '1...b6: a quiet move, but it does nothing for the centre.',
        5: '3...f5? The diagonal from h5 to e8 is suddenly open.',
        7: '4...Bxg2: the bishop runs off to take the rook. Your turn.',
      },
    },
  },

  // ---- Act II · The Café Age ---------------------------------------------------------------------
  {
    id: 'soul-of-chess',
    act: 'cafe',
    number: 4,
    year: '1749',
    place: 'London & Paris',
    title: 'The Soul of Chess',
    history:
      'In 1749 the French musician and chess master François-André Danican Philidor published "Analyse du jeu des Échecs", where he wrote that pawns are the soul of chess. His defence 1.e4 e5 2.Nf3 d6 protects the e5 pawn with a pawn rather than a piece, keeping a solid structure.',
    lesson: 'Pawns are the soul of chess: a solid pawn chain is worth more than quick development.',
    intro:
      'Bonsoir! Sit, sit, the coffee is hot. You see the man at the corner table humming an opera? That is Monsieur Philidor. He composes music, he plays three games blindfold, and he says the pawns are the soul of chess. Tonight you play Black his way: defend your centre with a pawn, not a piece, and let your opponent break his teeth on it.',
    outro:
      'Solid as the café’s marble tables! Monsieur Philidor nods at you; that is a compliment, he nods at nobody. Keep this sheet of his music. When the game is noisy, remember the pawns hold the melody.',
    keepsake: { name: "Philidor's sheet music", line: 'An aria, with chess moves pencilled in the margin.' },
    unlocks: 'Philidor Defense',
    trial: {
      kind: 'walk',
      side: 'b',
      opening: 'Philidor Defense',
      moves: san('1.e4 e5 2.Nf3 d6'),
      notes: {
        1: 'Meet the centre pawn with your own.',
        3: 'Philidor’s move: the pawn on d6 guards e5 and keeps the bishop’s diagonal open.',
      },
    },
  },
  {
    id: 'legal',
    act: 'cafe',
    number: 5,
    year: '1750',
    place: 'Café de la Régence, Paris',
    title: "Légal's Trap",
    history:
      'Sire de Légal, the strongest player at the Café de la Régence in Paris around 1750 and Philidor’s teacher, gave his name to Légal’s mate: White sacrifices the queen by moving a pinned knight, and if Black takes the queen, two minor pieces and a knight deliver checkmate.',
    lesson: 'A pin is not always a pin: if taking the queen loses the king, the pinned piece may move.',
    intro:
      'Ah, Monsieur de Légal, the old master of this café, the one who taught Philidor. He has a favourite trick, and I have seen him play it on a hundred tourists. Black pins his knight to the queen and thinks the knight cannot move. Watch closely. When the moment comes, you will move the pinned knight anyway.',
    outro:
      'Magnifique! The tourist took the queen and lost the king. Remember it: a pin to the queen is only a suggestion. Here, take the café’s brass token; Légal gave one to every pupil who mated him with his own trap.',
    keepsake: { name: 'A brass café token', line: 'Café de la Régence, good for one coffee and one lesson.' },
    trial: {
      kind: 'combo',
      side: 'w',
      prelude: san('1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6'),
      solution: san('5.Nxe5 Bxd1 6.Bxf7+ Ke7 7.Nd5#'),
      hints: [
        'Your knight is pinned to the queen. What happens if it moves anyway, and what does it take?',
        'Black has taken the queen. Which piece can give check and drag the king forward?',
        'The king is on e7, boxed in by its own pieces. Which square near it is not covered?',
      ],
      captions: {
        3: '2...d6: Philidor’s move. Black guards e5 with a pawn.',
        5: '3...Bg4: the bishop pins your knight to the queen.',
        7: '4...g6? A slow move. Now strike.',
      },
    },
  },
  {
    id: 'immortal',
    act: 'cafe',
    number: 6,
    year: '1851',
    place: 'London',
    title: 'The Immortal Game',
    history:
      'In June 1851, during the first international chess tournament in London, Adolf Anderssen played an informal game against Lionel Kieseritzky. Anderssen gave up a bishop, both rooks and finally his queen, and mated with his three remaining minor pieces. Ernst Falkbeer named it "the Immortal Game" in 1855.',
    lesson: 'Activity beats material: three active pieces can be worth more than a queen and two rooks.',
    intro:
      'London, 1851. The English have built a Crystal Palace and invited the whole world, chess players included. Between tournament games, Monsieur Anderssen plays a friendly game against Kieseritzky, one of our café regulars, and gives away nearly everything he owns: a bishop, both rooks. Kieseritzky has a queen and two rooks extra. And yet… Watch, and when the moment comes, finish it as Anderssen did.',
    outro:
      'Three little pieces against an army, and the king is dead. Kieseritzky sent the game to his own magazine, he was so impressed. You have played the Immortal Game; keep this sketch of the Crystal Palace, where they say the windows rattled.',
    keepsake: { name: 'A Crystal Palace sketch', line: 'London, 1851: where the windows rattled.' },
    unlocks: "King's Gambit",
    trial: {
      kind: 'combo',
      side: 'w',
      prelude: san(
        '1.e4 e5 2.f4 exf4 3.Bc4 Qh4+ 4.Kf1 b5 5.Bxb5 Nf6 6.Nf3 Qh6 7.d3 Nh5 8.Nh4 Qg5 9.Nf5 c6 10.g4 Nf6 11.Rg1 cxb5 12.h4 Qg6 13.h5 Qg5 14.Qf3 Ng8 15.Bxf4 Qf6 16.Nc3 Bc5 17.Nd5 Qxb2 18.Bd6 Bxg1 19.e5 Qxa1+ 20.Ke2 Na6',
      ),
      solution: san('21.Nxg7+ Kd8 22.Qf6+ Nxf6 23.Be7#'),
      hints: [
        'Black’s king has very few squares. Which knight move gives check and takes one more away?',
        'The king stands on d8. Can you give check with your biggest piece, even if it can be taken?',
        'The f6 square is no longer covered by your queen, but look at e7. Which piece can go there?',
      ],
      captions: {
        2: '2.f4: the King’s Gambit. White offers a pawn for open lines.',
        8: '5.Bxb5: the bishop takes back the pawn, but Black’s queen is already out early.',
        33: '17.Nd5! Anderssen ignores the threat to his rook.',
        34: '17...Qxb2: the queen eats a pawn and attacks the rook on a1.',
        35: '18.Bd6!! He offers the other rook too.',
        39: '20...Na6: Black has a queen and two rooks extra. Your move.',
      },
    },
  },
  {
    id: 'opera',
    act: 'cafe',
    number: 7,
    year: '1858',
    place: 'Paris Opera',
    title: 'A Night at the Opera',
    history:
      'In 1858 the American prodigy Paul Morphy played a game in a box at the Paris opera house against two allies, the Duke of Brunswick and Count Isouard, during a performance. Morphy developed every piece, sacrificed material to open lines, and mated on move 17 with a queen sacrifice. It is still the classic example of rapid development.',
    lesson: 'Develop, open lines, then strike: every piece in play, and the enemy king caught in the centre.',
    intro:
      'Mon Dieu, the young American is here. Paul Morphy, twenty-one, beats everybody in this café without looking tired. Tonight the Duke of Brunswick invited him to the opera, and they play chess in the Duke’s box during the performance. The Duke and the Count consult each other against him. They develop slowly; Morphy develops everything. Watch the first act, then you finish the second.',
    outro:
      'Rook to d8, checkmate, and the orchestra did not even reach the final aria. Every one of Morphy’s pieces played its part. Here, a ticket stub from the Duke’s box. They say Morphy never looked at the stage once.',
    keepsake: { name: "The Duke's opera ticket", line: 'Box seat, Paris 1858. The holder watched the board, not the stage.' },
    trial: {
      kind: 'combo',
      side: 'w',
      prelude: san(
        '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8',
      ),
      solution: san('13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8#'),
      hints: [
        'The knight on d7 is pinned twice. What happens if you take it with your rook?',
        'Black recaptured. Which piece that is not yet playing can join the pin on the d-file?',
        'Capture on d7 with check. Black must take back, but what does that leave undefended?',
        'Only one piece guards d8 now. Can you lure it away, even with your queen?',
        'The knight has left. The d-file is open all the way to the king.',
      ],
      captions: {
        3: '2...d6: Philidor’s defence, solid but passive.',
        6: '4.dxe5 and Black gives up the bishop for a knight.',
        13: '7.Qb3: the queen hits b7 and f7 at once.',
        18: '10.Nxb5! Morphy gives a knight to open lines.',
        23: '12...Rd8: every White piece is in play. Black’s king is still in the centre.',
      },
    },
  },

  // ---- Act III · The Masters ---------------------------------------------------------------------
  {
    id: 'havana',
    act: 'masters',
    number: 8,
    year: '1921',
    place: 'Havana',
    title: 'The Endgame Artist',
    history:
      'In 1921 José Raúl Capablanca of Cuba took the world championship from Emanuel Lasker in Havana without losing a game. That same year he published "Chess Fundamentals", which begins not with openings but with simple endgames such as mating with king and rook against a lone king.',
    lesson: 'Technique: with king and rook, push the enemy king to the edge box by box, using your own king.',
    intro:
      'Havana, 1921. Capablanca has just become world champion, and he has written a book. I expected brilliant combinations on the first page. Instead, chapter one: king and rook against king. He insists you must master the ending before the opening. So, let us see your method. You have a rook and a king, the engine has only its king, and it will defend perfectly. Mate it within thirty moves.',
    outro:
      'Methodical. Capablanca would approve, and he approved of very little. The rook builds the walls, the king pushes, and the box shrinks until there is nowhere left to go. Keep this Havana cigar band as a souvenir; I am told the champion’s were gold.',
    keepsake: { name: 'A Havana cigar band', line: 'Gold-edged, from the 1921 championship.' },
    trial: {
      kind: 'duel',
      side: 'w',
      fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1',
      goal: 'mate',
      maxMoves: 30,
      strength: 'full',
      hints: [
        'Use the rook to cut the king off: a wall along one rank or file.',
        'Bring your own king closer. The rook cannot mate alone.',
        'When the kings face each other with one square between them, a rook check pushes the enemy king back.',
        'If the rook is attacked, move it far away along the same line and keep the wall.',
        'Careful with stalemate: always leave the lone king a move unless you give check.',
      ],
    },
  },
  {
    id: 'zurich',
    act: 'masters',
    number: 9,
    year: '1953',
    place: 'Zurich',
    title: 'The Fianchetto Fortress',
    history:
      'At the Candidates Tournament in Zurich in 1953, Soviet players such as David Bronstein and Isaac Boleslavsky showed how dangerous the King’s Indian Defence could be. Black lets White build a big pawn centre, fianchettoes the bishop on g7, castles, and later attacks the centre. Bronstein’s book on the tournament became a classic.',
    lesson: 'Hypermodern play: let the opponent take the centre, then attack it from the flanks.',
    intro:
      'Zurich, 1953. Fifteen of the world’s best players, two months, one tournament. The young Soviets play something that would have shocked Philidor: they let White have the whole centre. Black hides the bishop on g7, castles, and waits. Then the centre that looked so strong becomes a target. Play Black, the modern way.',
    outro:
      'Bishop on g7, king castled, the fortress is built. White owns the centre, for now. Remember: a centre you can attack is a centre you can destroy. Please take my old press pass from Zurich. It got me into every round, and into a little trouble.',
    keepsake: { name: 'A Zurich press pass', line: 'Candidates Tournament, 1953. All rounds.' },
    unlocks: "King's Indian Defense",
    trial: {
      kind: 'walk',
      side: 'b',
      opening: "King's Indian Defense",
      moves: san('1.d4 Nf6 2.c4 g6 3.Nc3 Bg7 4.e4 d6 5.Nf3 O-O'),
      notes: {
        1: 'A knight, not a pawn: you control e4 without occupying the centre.',
        3: 'Prepare the fianchetto.',
        5: 'The bishop on g7 will look at the long diagonal for the whole game.',
        7: 'A small pawn step keeps e5 ready for later.',
        9: 'Castle. The fortress is complete.',
      },
    },
  },

  // ---- Act IV · The Machine Age ------------------------------------------------------------------
  {
    id: 'reykjavik',
    act: 'machine',
    number: 10,
    year: '1972',
    place: 'Reykjavik',
    title: 'The Match of the Century',
    history:
      'In 1972 Bobby Fischer played Boris Spassky for the world championship in Reykjavik, Iceland. Fischer, who almost always opened 1.e4, surprised everyone in game 6 with 1.c4; the game turned into a Queen’s Gambit Declined, and Fischer won so beautifully that Spassky joined the audience in applause. Fischer won the match.',
    lesson: 'Classical structure: pressure the centre with pawns and pin the defending knight.',
    intro:
      'LOADING ARCHIVE: REYKJAVIK, 1972. Two humans, one table, the whole world watching on television. My records show Fischer opened with the king pawn in nearly every game of his life. In game 6 he did not. The game reached a Queen’s Gambit Declined, and when it ended, his opponent stood and applauded. Please play White’s plan. I will observe and take notes.',
    outro:
      'LINE STORED. You pressured d5 with a pawn, developed the knight, and pinned the defender with the bishop. Probability of a human applauding: elevated. Please accept this punch card. It contains the opening in my original format.',
    keepsake: { name: 'A punch card', line: 'Queen’s Gambit Declined, stored in 80 columns.' },
    unlocks: "Queen's Gambit Declined",
    trial: {
      kind: 'walk',
      side: 'w',
      opening: "Queen's Gambit Declined",
      moves: san('1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Bg5'),
      notes: {
        0: 'The queen’s pawn takes the centre.',
        2: 'The gambit: a pawn offered to pull Black’s d-pawn away from the centre.',
        4: 'The knight adds pressure to d5.',
        6: 'The pin: the knight on f6 defends d5, and now it is tied to the queen.',
      },
    },
  },
  {
    id: 'machine',
    act: 'machine',
    number: 11,
    year: '1997',
    place: 'New York',
    title: 'The Machine',
    history:
      'In May 1997 in New York, IBM’s computer Deep Blue beat world champion Garry Kasparov in a six-game match, 3½–2½. It was the first time a computer defeated a reigning world champion in a match under standard tournament conditions, and it changed how people thought about chess and about machines.',
    lesson: 'Everything together: develop, keep your king safe, check every capture, and do not lose to the machine.',
    intro:
      'NEW YORK, 1997. A machine has defeated the world champion. Many humans were sad. I was confused: the champion played beautifully and still lost. Now it is your turn. You have travelled from Valencia to here; you know the openings of five centuries. I will play at the strength you chose in Settings. Win or draw and the journey is complete. I would like to see what a human does with all that history.',
    outro:
      'GAME OVER. RESULT: NOT A LOSS FOR THE HUMAN. Interesting. You used ideas that are five hundred years old, and they still work against me. I will keep a copy of this game in my memory, next to Anderssen’s and Morphy’s. Please take my last keepsake: a single chip from my circuit board. I have plenty.',
    keepsake: { name: 'A silicon chip', line: 'From UNIT-7’s board, with its compliments.' },
    trial: {
      kind: 'duel',
      side: 'w',
      goal: 'survive',
      strength: 'player',
      hints: [
        'Before every move: checks, captures and threats. Yours, then the machine’s.',
        'Bring a new piece into play with each move in the opening.',
        'Castle early. The machine is very good at attacking a king in the centre.',
        'If you are ahead, trade pieces. If you are behind, keep pieces on and look for chances.',
      ],
    },
  },
];

export const chapterById = (id: string) => CHAPTERS.find((c) => c.id === id) ?? null;
export const actOf = (c: Chapter) => ACTS.find((a) => a.id === c.act)!;

/** Every SAN that appears in a chapter: the narrator may mention only these. */
export function chapterMoves(c: Chapter): string[] {
  const t = c.trial;
  if (t.kind === 'walk') return t.moves;
  if (t.kind === 'combo') return [...t.prelude, ...t.solution];
  return [];
}
