// All the words in the game. Voice: aunt Wren, dry, warm, allergic to speeches.

export const INTRO = ['The rain started eleven years ago.', 'The streets went first.', 'We moved up.'];

/** Said after the first lantern, whichever it is. */
export const FIRST = 'Four more. The glove will wake up as you go.';
export const LETTER = 'If you are reading this, I went up. The lanterns are yours now. So is the glove. Mind the bird. - Aunt Wren';

/** Shown as subtitles the first time a move becomes useful. {jump} etc. are replaced by the current key names. */
export const HINTS = {
  move: 'Run. The roofs are wet. You will be fine.',
  sprint: 'Hold {sprint} to run faster.',
  jump: '{jump} to jump. Edges are friendlier than they look.',
  tether: 'Hold {tether} to throw the tether. Let go to fly.',
  slide: 'Hold {slide} to slide. Do it just before you land and you will roll.',
  wall: 'Run at a wall and keep going. The glove holds on to almost anything.',
  hop: 'Keep {jump} held down and you keep hopping. Let go of forward, steer left or right and turn the same way: you get faster with every hop.',
  surf: 'Steep glass: steer into it and you stay on it. You go where you look.',
  guide: 'Hold {hint} and look for red. Or follow the swift.',
  water: 'You only ever get wet.',
};

export const LANTERNS = {
  saltmarket: {
    name: 'Saltmarket',
    goal: 'Light the Saltmarket lantern',
    weather: 'drizzle',
    say: ['There. Hear that? The whole street just exhaled.'],
  },
  gantries: {
    name: 'The Gantries',
    goal: 'Light the Gantries lantern',
    weather: 'hail',
    say: ['Hail on a tin roof is only applause.', 'Take the bow. Then take the crane.'],
  },
  glasshouse: {
    name: 'Glasshouse Hill',
    goal: 'Light the Glasshouse lantern',
    weather: 'mist',
    say: ['Somebody kept watering the tomatoes. In this weather. Bless them.', 'Listen to it on the glass.'],
  },
  lanternway: {
    name: 'Lanternway',
    goal: 'Light the Lanternway lantern',
    weather: 'downpour',
    say: ['Every sign on this street was somebody showing off.', 'Look down. Now there are two of them.'],
  },
  cisterns: {
    name: 'The Cisterns',
    goal: 'Light the Cisterns lantern',
    weather: 'break',
    say: ['Eleven years of it, sitting in a tank, holding very still.', 'Best mirror in the city.'],
  },
};

export const UPGRADES = { 2: 'The glove hums. Two throws before you land.', 4: 'Three throws before you land. She never told anyone about three.' };

/** Said when the crowns of the skyscrapers come on, by how many there are. */
export const CROWNS = {
  1: ['Every tower has one of those. Nobody has been up there in years.', 'Twelve of them. I counted from the bathtub.'],
  4: ['Mrs. Adeyemi says she can read in bed again.'],
  8: ['It is starting to look like a city from down here.'],
  all: ['All twelve. Now they can see us from the moon.', 'Wave.'],
};

export const SPIRE = {
  wake: ['That is all five. Look up.', 'The Spire is awake. The rain stops somewhere above it.'],
  goal: 'Climb above the rainline',
  climb: ['Do not look down. Actually, do. It is lovely.'],
};

/** Wren at the top. {mins} is replaced with the player's own time in words. */
export const ENDING = [
  'There you are.',
  'Took you {mins}. I said I could do it in ten. I was showing off.',
  'Sit. The kettle is on.',
  'You can still hear it from up here. Every roof. That is you, that sound. You lit that.',
];
export const ENDING_AFTER = 'Go back down whenever you like. It is better once you know what is above it.';

/** Notes hidden around the city, by id. Districts place them with kit.note(id, x, y, z). */
export const NOTES = {
  letter: LETTER,
  s1: 'Day 40. Everybody is buying umbrellas. Buy boots.',
  s2: 'If you fall, you get wet. That is the entire penalty. Jump anyway.',
  s3: 'Mrs. Adeyemi on the sixth floor leaves her window lit so the gulls can find it. Wave.',
  s4: 'There is a switch on top of every one of these towers. I never found the time. You have young knees.',
  g1: 'The crane driver left his thermos and his radio. He is coming back, then.',
  g2: 'Day 212. The bus stop is underwater. The bus still comes. Do not ask.',
  h1: 'Tomatoes do not need sun. They need someone to be stubborn at them.',
  h2: 'Taught the swift to follow you today. You were asleep on the sofa. It landed on your shoe.',
  l1: 'The noodle place has moved up one floor every year. Same noodles.',
  l2: 'Someone fixed the pink sign. Nobody asked them to. This is how cities work.',
  l3: 'There is a market down here. They do not ask how you came. They ask if you want soup.',
  c1: 'Sat by the big tank for an hour. Saw the whole sky and did not have to look up.',
  c2: 'Your mother says hello. She also says wear a coat.',
  b1: 'You can see all of it from here. Every roof I ever fell off.',
  b2: 'This is as far as the city goes. I checked. Then I turned round, and it was lit up like somebody expected me.',
  u1: 'They carried the whole park up here, one wheelbarrow at a time. It took two years. Nobody complained about their back.',
  u2: 'From here the city looks like something somebody left switched on.',
  u3: 'Proposed to your uncle under this tree. It was two hundred years old and at ground level. The tree, I mean.',
  m1: 'You can cross midtown without touching the ground. There is no ground. I still say it counts.',
  m2: 'Run first. Be frightened at the other side, where there is somewhere to sit.',
  p1: 'Halfway. My knees want it noted that they object.',
  p2: 'The rain gets thinner here. Like it is running out of things to say.',
};
