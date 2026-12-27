// Names people type when they describe a tone, under the character closest to
// their best-known guitar sound. Search only: never show a name in the interface.
// Written as fold() leaves text (lower case, no accents or punctuation); parts of
// a pattern. Leave out names that are ordinary words, such as Queen or Tool.
export const ARTISTS = {
  "studio-clean": ["dire straits", "(?:mark )?knopfler", "andy summers"],
  "jazz-warm": ["wes montgomery", "(?:pat )?metheny", "joe pass", "george benson"],
  "country-twang": ["johnny cash", "chet atkins", "brad paisley"],
  "funk-chop": ["nile rodgers", "james brown", "red hot chili peppers", "rhcp", "(?:john )?frusciante"],
  "brit-chime": ["beatles", "byrds", "johnny marr", "the smiths", "tom petty", "arctic monkeys"],
  "blues-mid": ["stevie ray vaughan", "srv", "b ?b king", "(?:eric )?clapton", "john mayer", "buddy guy", "rory gallagher", "(?:joe )?bonamassa"],
  "anatolian-crunch": ["erkin koray", "baris manco", "cem karaca", "mogollar", "(?:3|uc) hurel", "nirvana", "(?:kurt )?cobain", "pearl jam", "soundgarden", "alice in chains"],
  "classic-rock": ["(?:jimi )?hendrix", "ac ?dc", "led zeppelin", "jimmy page", "guns (?:n|and) roses", "slash(?! (?:chord|akor))", "aerosmith", "deep purple", "van halen", "zz top", "rolling stones", "iron maiden", "foo fighters"],
  "punk-edge": ["ramones", "sex pistols", "green day", "the clash", "blink 182", "the offspring"],
  "ambient-post": ["u2", "sigur ros", "mogwai", "explosions in the sky"],
  "shoegaze": ["my bloody valentine", "slowdive", "cocteau twins"],
  "tight-modern": ["metall?ica", "megadeth", "slayer", "pantera", "slipknot", "meshuggah", "gojira", "lamb of god", "rammstein", "sepultura", "system of a down"],
  "doom-slow": ["black sabbath", "(?:tony )?iommi", "electric wizard", "kyuss"],
  "solo-sustain": ["pink floyd", "(?:david )?gilmour", "santana", "(?:joe )?satriani", "steve vai", "gary moore", "brian may", "(?:yngwie )?malmsteen"]
};
