// Ordinary words that are also character names. On its own, such a word in a
// folder or file name says nothing about a character: a month, a colour, part of
// a title. Names of two or more words are never affected (#2206).
export const ORDINARY_WORDS: ReadonlySet<string> = new Set(`
abominable air alpha angel animal animals april atlas babies baby balloon barrel bash
bashful bathroom beaker beast bee belt berry beta big birds blossom blue boom bounty branch bravo
broom brown bubbles buddy bull bullet bunny buttercup cake captain caterpillar chameleon chaos
cheese chef chief child chilly chip claws clover cotton crane cream crocodile crow crush crystal
custard daisy darling death delta devil dim doc doctor dogs dollhouse domino donkey dragon dragons
dreamer dreamy drip drummer duchess duck duckling duke dusk echo egghead elephants eve falcon fang
feathers fire fish five flash flounder flower fluffy fly food four fox frog gamma ghost girl glitter
godmother gopher gorilla granny gray groups grump grumpy guy happy hat hawk hemorrhage him holiday
holly hope hourglass hunk ice indigo infinite island jaguar jet joy junior karma kid king kitchen
kitten lady lamb letters lightning lips lock lockup logo lucky mantis marine mark marmalade
marshmallow max may mayor mercy mermaid merry mice midnight mighty mole mom monkey monkeys moody
mosquito mother mouse mummy mystery name neo nightmare nutcracker omega other owl pain panda panic
parasite parfait peach peacock pearl peg penguin pepper pinecone pixies prince princess professor
pumpkin puppy queen rabbit raven red rhino rider riot robin roll rouge ruby sandy scar scarecrow
scorpion shadow shark sheriff shock shooter silver skunk sleepy snake sneezy sparks spice spike
spirit splat splinter sprinkle star steel storm stretch stripe stuffy sugar summer table tails
tattoo teacup thing three tiger tim tiny tramp treasure undertaker unity vector vehicles viola
violet viper vision vulture walrus wasp wave wisp witch wizard wolf worm zero zombie
`.trim().split(/\s+/));

// Ordinary words that are also official property names or aliases. Inside a longer
// name ("somebody and friends") they are nearly always just the word, so they count
// only as the whole folder or file name, or as the ingested property field (#2206).
export const WHOLE_NAME_PROPERTY_WORDS: ReadonlySet<string> = new Set([
  "aliens", "astronaut", "blaze", "bolt", "chase", "creature", "elemental", "flash", "friends",
  "office", "planes", "soul", "spells", "villains", "wish",
]);
