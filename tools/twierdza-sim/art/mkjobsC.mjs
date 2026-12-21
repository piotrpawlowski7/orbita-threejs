import { writeFileSync } from 'node:fs';
const SREF = 'assets-src/twierdza-hd/probe-cannon-head.png', GREF = 'assets-src/twierdza-hd/ground.jpg';
const ground = (d) => `Use the attached image only as a STYLE reference (same hand-painted look, same top-down camera, same level of detail and low contrast). Paint a different biome: a top-down game map ground texture of ${d} Very even, low-contrast, uniform density across the whole image so game pieces stay readable on top. NO roads, NO large objects, NO strong shadows, NO vignette, flat even lighting. Fills the entire frame edge to edge, no text, no border.`;
const road = (d) => `Use the attached image only as a STYLE reference for the hand-painted look. Paint a seamless tileable top-down texture viewed from directly above: ${d}, non-directional pattern, even density, no large features, flat even lighting, no shadows, no border, fills the entire frame edge to edge. Hand-painted stylized fantasy game art, no text.`;
const obj = (d) => `Use the attached image only as a STYLE reference (painting style, detail, outline). Paint a different object: ${d} Compact, about 80% of the image.`;
const boss = (d) => `Use the attached image only as a STYLE reference (painting style, detail, outline). Paint a boss creature seen from directly above, facing UP (its head toward the top edge of the image): ${d} About 80% of the image.`;
const TOWERS = 'defensive towers guard the road - a glowing blue frost crystal spire, a copper tesla coil crackling with blue lightning, a rocket battery firing missiles, a bronze cannon, a wooden archer tower';
const key = (d, aspect) => `Epic painted key art for a fantasy tower defense game: ${d.replace('{T}', TOWERS)} Rich detail, cinematic lighting, hand-painted stylized fantasy illustration. Keep the ${aspect === '9:16' ? 'lower third of the image' : 'bottom center of the image'} calm and slightly darker. No text, no logo, no watermark, no UI.`;
const M = {
  11: { g: 'a sunken ancient city floor: weathered pale turquoise and sand-colored stone slabs with moss, thin film of shallow clear water, scattered tiny shells and algae.',
    r: 'an ancient causeway of worn cream marble slabs with thin turquoise water in the joints and a little moss',
    a: 'a toppled ancient greek marble column in three pieces overgrown with green algae, seen from directly above.',
    b: 'a cluster of orange and pink coral with a large open shell, seen from directly above.',
    bosses: { nimfa: 'a giant water nymph sorceress made of flowing turquoise water with long wavy hair spread out, pearl crown, holding a coral staff. Dominant colors: turquoise, pearl white.',
      straznik: 'an ancient stone temple guardian golem of cream marble with golden plates, a round bronze shield on one arm, overgrown with seaweed, glowing cyan eyes. Dominant colors: cream marble, gold, sea green.',
      lewiatan: 'a leviathan sea serpent with a long thick coiled body, dark teal scales, large fins like fans, a horned dragon head with glowing yellow eyes. Dominant colors: dark teal, deep blue, yellow.' },
    key: 'a marble fortress with teal banners rises among the flooded ruins of an ancient sunken city at golden hour, toppled columns and arches stand in shallow turquoise water while a huge tide wave rolls in; {T}; a horde of goblins wades along a marble causeway led by a stone guardian, while a gigantic leviathan sea serpent rises from the sea. Turquoise and gold light, spray, glittering water.' },
  12: { g: 'a soft sea of fluffy white and pale blue clouds, viewed from directly above, gentle hazy pastel sky, tiny hints of golden light, very soft shapes.',
    r: 'a sky bridge of polished white stone planks with thin golden inlays, light and airy',
    a: 'a small round floating grassy island seen from directly above: flat trimmed green lawn plateau with a low ring of white stones around the edge and a bit of brown rock visible at the rim. The center is empty and flat. Round shape, about 92% of the image.',
    b: 'a small floating rock with a pink blossoming cherry tree on it, seen from directly above.',
    bosses: { zywiolak: 'a storm elemental, a swirling humanoid body of dark thunderclouds with bright lightning veins, glowing white eyes, arms of wind. Dominant colors: slate violet, electric blue, white.',
      wieloryb: 'a majestic armored sky whale with wide wing-like fins, pale blue skin with golden runes and brass armor plates on its back carrying a tiny goblin crew. Dominant colors: pale blue, gold.',
      'smok-chmur': 'an eastern cloud dragon with a long serpentine body of pearl white and sky-blue scales, golden mane and antlers, whiskers, trailing wisps of cloud. Dominant colors: pearl white, sky blue, gold.' },
    key: 'a white and gold castle with sky-blue banners stands on a floating island high above a sea of clouds at sunrise, more small green floating islands are linked by white stone sky bridges; {T} on the islands; goblins march across the bridges, a flock of red-winged stone gargoyles fills the sky led by a pearl-white cloud dragon. Pink and gold sunrise, huge sense of height.' },
  13: { g: 'the floor of an otherworldly void realm: dark charcoal and deep crimson cracked rock with faint glowing magenta and orange veins, scattered tiny embers and dust.',
    r: 'a road of dark basalt slabs with glowing crimson and orange cracks between them',
    a: 'a jagged black crystal shard cluster with a glowing magenta core, seen from directly above.',
    b: 'a twisted ribcage and skull of a giant beast half sunken in black rock with faint red glow, seen from directly above.',
    bosses: { pozeracz: 'a soul devourer: a huge hunched spectral beast with a gaping glowing mouth full of teeth, tattered ghostly smoke body, many small glowing souls swirling into it. Dominant colors: dark teal smoke, pale green glow.',
      oko: 'a giant floating abyssal eye with a burning orange iris and a slit pupil, surrounded by ten black tentacles spread radially. Dominant colors: black, burning orange, crimson.',
      'pan-pustki': 'the lord of the void: a colossal horned king in broken black and crimson armor with a cape of starry void spread wide behind, a burning crown, a black hole swirling in his chest, two huge clawed gauntlets. Dominant colors: black, crimson, burning gold.' },
    key: 'the last golden-white fortress stands alone in the center of a shattered void realm, three glowing portals open around it one after another, basalt roads with burning cracks lead to it; {T}; endless legions pour out of the portals led by a giant burning eye with tentacles, while the colossal horned lord of the void looms over the horizon in front of a black hole. Crimson, magenta and gold light, floating rocks, epic finale.' },
};
const jobs = [];
for (const [n, m] of Object.entries(M)) {
  jobs.push({ name: `ground-${n}`, transparent: false, style: false, aspect: '3:4', size: '2K', refs: [GREF], prompt: ground(m.g) });
  jobs.push({ name: `road-${n}`, transparent: false, style: false, aspect: '1:1', size: '1K', refs: [GREF], prompt: road(m.r) });
  jobs.push({ name: n === '12' ? 'pad-12' : `rock-${n}a`, refs: [SREF], prompt: obj(m.a) });
  jobs.push({ name: `rock-${n}b`, refs: [SREF], prompt: obj(m.b) });
  for (const [b, d] of Object.entries(m.bosses)) jobs.push({ name: `boss-${b}`, refs: [SREF], prompt: boss(d) });
  for (const [s, a] of [['tall', '9:16'], ['wide', '16:9']]) jobs.push({ name: `key${n}-${s}`, transparent: false, style: false, aspect: a, size: '2K', prompt: key(m.key, a) });
}
writeFileSync('jobsC.json', JSON.stringify(jobs, null, 1));
console.log(jobs.length, 'jobs');
