import { writeFileSync } from 'node:fs';
const SREF = 'assets-src/twierdza-hd/probe-cannon-head.png', GREF = 'assets-src/twierdza-hd/ground.jpg';
const ground = (d) => `Use the attached image only as a STYLE reference (same hand-painted look, same top-down camera, same level of detail and low contrast). Paint a different biome: a top-down game map ground texture of ${d} Very even, low-contrast, uniform density across the whole image so game pieces stay readable on top. NO roads, NO large objects, NO strong shadows, NO vignette, flat even lighting. Fills the entire frame edge to edge, no text, no border.`;
const road = (d) => `Use the attached image only as a STYLE reference for the hand-painted look. Paint a seamless tileable top-down texture viewed from directly above: ${d}, non-directional pattern, even density, no large features, flat even lighting, no shadows, no border, fills the entire frame edge to edge. Hand-painted stylized fantasy game art, no text.`;
const obj = (d) => `Use the attached image only as a STYLE reference (painting style, detail, outline). Paint a different object: ${d} Compact, about 80% of the image.`;
const boss = (d) => `Use the attached image only as a STYLE reference (painting style, detail, outline). Paint a boss creature seen from directly above, facing UP (its head toward the top edge of the image): ${d} About 80% of the image.`;
const TOWERS = 'defensive towers guard the road - a glowing blue frost crystal spire, a copper tesla coil crackling with blue lightning, a rocket battery firing missiles, a bronze cannon, a wooden archer tower';
const key = (d, aspect) => `Epic painted key art for a fantasy tower defense game: ${d.replace('{T}', TOWERS)} Rich detail, cinematic lighting, hand-painted stylized fantasy illustration. Keep the ${aspect === '9:16' ? 'lower third of the image' : 'bottom center of the image'} calm and slightly darker. No text, no logo, no watermark, no UI.`;
const M = {
  14: { g: 'the paved plaza of a clockwork city: warm grey-brown stone tiles with thin inlaid brass lines, a few small flat brass cogs set into the floor, faint oil stains.',
    r: 'a street of dark riveted iron plates with polished brass edges and small rivets',
    a: 'a pile of large interlocking brass and copper gears, seen from directly above.',
    b: 'a round steam boiler of riveted copper with pressure gauges, pipes and a puff of white steam, seen from directly above.',
    bosses: { zegarmistrz: 'a sinister clockmaster villain with a top hat, a long dark green coat spread wide, four thin brass mechanical arms holding tools, a glowing clock face on his back. Dominant colors: dark green, brass, amber glow.',
      'golem-mosiadz': 'a massive brass golem automaton with huge piston fists, riveted round plates, steam vents and a glowing orange furnace core in its back. Dominant colors: polished brass, orange.',
      automat: 'a gigantic spider-like war machine of copper and dark steel with eight mechanical legs, a big spinning cog on its back, a crystal blue lens eye at the front. Dominant colors: copper, dark steel, bright blue.' },
    key: 'a grand clockwork castle of brass and stone with a giant glowing clock tower, copper domes and turning gears, stands above a steampunk city at dusk; the iron road forks at a large railway-style switch lever into a short and a long route; {T}; a horde of goblins marches in led by a brass golem, while a giant eight-legged war machine climbs over the rooftops. Amber lamplight, steam clouds, teal evening sky.' },
  15: { g: 'a candy land meadow: soft mint-green sugar frosting lawn with tiny colorful sprinkles, faint pastel pink swirls.',
    r: 'a road of golden-brown gingerbread tiles with thin white icing lines in the joints',
    a: 'a big round swirl lollipop in red and white lying among a few colorful gumdrops, seen from directly above.',
    b: 'a pink frosted cupcake with cream swirl, sprinkles and a cherry on top, seen from directly above.',
    bosses: { piernik: 'a giant gingerbread king with a golden candy crown, white icing decorations, a red licorice cape, angry icing eyebrows, holding a huge candy cane as a mace. Dominant colors: gingerbread brown, white icing, red.',
      zelek: 'a giant translucent ruby-red gummy bear, glossy jelly body with glowing highlights and small bubbles inside, fierce eyes. Dominant color: glossy ruby red.',
      lukier: 'an evil frosting queen with a wide flowing dress made of swirling white and pink icing, a crown of crystal sugar shards, a sceptre with a pink rock candy crystal. Dominant colors: white, hot pink, crystal.' },
    key: 'a whimsical castle of gingerbread, wafer towers and candy cane pillars with pink icing roofs stands on a mint-green hill under a cotton-candy pink sky; a gingerbread road with a sticky pool of golden caramel leads to it; {T}; a horde of goblins gets stuck in the caramel, led by a giant gingerbread king, while a colossal red gummy bear walks behind the hills. Bright cheerful pastel light, sparkling sugar.' },
  16: { g: 'the surface of the moon: fine pale grey lunar dust with very small soft craters and tiny pebbles, faint footprints, slightly bluish tint.',
    r: 'a landing-strip road of white and grey hexagonal metal panels with thin glowing cyan light strips between them',
    a: 'a small deep lunar crater with a raised rocky rim and a few glowing cyan crystals inside, seen from directly above.',
    b: 'a crashed small satellite with two broken blue solar panels half buried in moon dust, seen from directly above.',
    bosses: { pasozyt: 'a cosmic parasite worm with a segmented purple chitin body, a round mouth full of teeth, rows of tiny legs and glowing green sacs. Dominant colors: purple, acid green.',
      krater: 'a crater guardian: a hulking golem of pale grey moon rock with glowing cyan crystals growing from its shoulders and back, massive fists. Dominant colors: pale grey, glowing cyan.',
      'krolowa-obcych': 'an alien queen with a long elegant black and teal exoskeleton, a huge crested head shield, four long clawed arms, translucent wings and glowing magenta markings. Dominant colors: black, teal, magenta.' },
    key: 'a white futuristic fortress base with glass domes and cyan lights stands on the surface of the moon, planet Earth hangs huge in the black starry sky; a glowing panel road leads through a shining teleport ring; {T}; a horde of goblins in little glass space helmets hops across the craters led by a rock guardian with cyan crystals, while a gigantic alien queen spreads her wings on the horizon. Crisp cold light, cyan and magenta glow, stars.' },
};
const jobs = [];
for (const [n, m] of Object.entries(M)) {
  jobs.push({ name: `ground-${n}`, transparent: false, style: false, aspect: '3:4', size: '2K', refs: [GREF], prompt: ground(m.g) });
  jobs.push({ name: `road-${n}`, transparent: false, style: false, aspect: '1:1', size: '1K', refs: [GREF], prompt: road(m.r) });
  jobs.push({ name: `rock-${n}a`, refs: [SREF], prompt: obj(m.a) });
  jobs.push({ name: `rock-${n}b`, refs: [SREF], prompt: obj(m.b) });
  for (const [b, d] of Object.entries(m.bosses)) jobs.push({ name: `boss-${b}`, refs: [SREF], prompt: boss(d) });
  for (const [s, a] of [['tall', '9:16'], ['wide', '16:9']]) jobs.push({ name: `key${n}-${s}`, transparent: false, style: false, aspect: a, size: '2K', prompt: key(m.key, a) });
}
jobs.sort((a, b) => /wide/.test(a.name) - /wide/.test(b.name)); // wide backdrops last: they have a fallback if the credits run out
writeFileSync('jobsD.json', JSON.stringify(jobs, null, 1));
console.log(jobs.length, 'jobs');
