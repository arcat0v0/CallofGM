# D&D 2024 SRD 5.2.1 import coverage

- Foundry VTT data: https://github.com/foundryvtt/dnd5e/tree/7cc004e7c1d99ed37c83fec81e28c48f17e28b07
- 5e-bits conversion audit: https://github.com/5e-bits/5e-database/tree/a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f/src/2024/en
- Official SRD: https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf

Foundry candidates require the modern pack location, the per-document 2024 and CC-BY-4.0 flags, and a name present in the official PDF or a documented match to an official species variant. Modern documents without a matching name are excluded conservatively, including Foundry helper entries. Embedded monster items also require the 2024 and CC-BY-4.0 flags. Artwork is excluded.
The official PDF supplies missing Ice Knife and the Elf, Gnome and Tiefling parent species for legacy sheets.
The 5e-bits repository declares OGL 1.0a for the underlying material and does not supply per-entry CC-BY/SRD 5.2.1 flags. Its conversions are counted for audit. The CC-BY artifact contains Foundry and official-SRD material only.

| Type | Pack (Foundry + official supplements) | 5e-bits converted |
| --- | ---: | ---: |
| background | 4 | 4 |
| class | 12 | 12 |
| consumable | 129 | 55 |
| container | 33 | 0 |
| equipment | 258 | 292 |
| feat | 299 | 316 |
| loot | 35 | 0 |
| monster | 353 | 341 |
| species | 17 | 33 |
| spell | 339 | 339 |
| subclass | 12 | 12 |
| tool | 36 | 37 |
| weapon | 87 | 74 |

Pack size: 3124903 bytes of manifest and JSONL. Entries: 1614.

Modern Foundry documents: 1857; without 2024 CC-BY flags: 160; names absent from the PDF text: 87.
Skipped auxiliary 5e-bits records: 498.

## Foundry conversion failures (0)

None.

## 5e-bits conversion failures (0)

None.

## Foundry documents excluded by the name check

- actors24/companions/otherworldly-steeds/celestial-steed.yml
- actors24/companions/otherworldly-steeds/fey-steed.yml
- actors24/companions/otherworldly-steeds/fiend-steed.yml
- actors24/conjurations/animated-objects/huge-animated-object.yml
- actors24/conjurations/animated-objects/large-animated-object.yml
- actors24/conjurations/animated-objects/medium-animated-object.yml
- actors24/conjurations/animated-objects/small-animated-object.yml
- actors24/conjurations/animated-objects/tiny-animated-object.yml
- actors24/conjurations/conjured-animals.yml
- actors24/conjurations/conjured-elementals/conjured-air-elemental.yml
- actors24/conjurations/conjured-elementals/conjured-earth-elemental.yml
- actors24/conjurations/conjured-elementals/conjured-fire-elemental.yml
- actors24/conjurations/conjured-elementals/conjured-water-elemental.yml
- actors24/conjurations/conjured-fey.yml
- actors24/conjurations/dancing-light-medium.yml
- actors24/conjurations/dancing-light-tiny.yml
- actors24/conjurations/illusory-object.yml
- actors24/conjurations/illusory-phenomenon.yml
- actors24/magic-items/carpet-of-flying-3-by-5-ft.yml
- actors24/magic-items/carpet-of-flying-4-by-6-ft.yml
- actors24/magic-items/carpet-of-flying-5-by-7-ft.yml
- actors24/magic-items/carpet-of-flying-6-by-9-ft.yml
- classes24/barbarian/class-features/improved-brutal-strike-2.yml
- classes24/cleric/class-features/blessed-strikes-divine-strike.yml
- classes24/cleric/class-features/blessed-strikes-potent-spellcasting.yml
- classes24/cleric/class-features/divine-order-protector.yml
- classes24/cleric/class-features/divine-order-thaumaturge.yml
- classes24/druid/class-features/elemental-fury-potent-spellcasting.yml
- classes24/druid/class-features/elemental-fury-primal-strike.yml
- classes24/druid/class-features/primal-order-magician.yml
- classes24/druid/class-features/primal-order-warden.yml
- equipment24/adventuring-gear/burglars-pack/waterskin/water-pint.yml
- equipment24/adventuring-gear/dungeoneers-pack/waterskin/water-pint.yml
- equipment24/adventuring-gear/entertainers-pack/waterskin/water-pint.yml
- equipment24/adventuring-gear/explorers-pack/waterskin/water-pint.yml
- equipment24/adventuring-gear/water-pint.yml
- equipment24/adventuring-gear/waterskin/water-pint.yml
- equipment24/consumables/elemental-gems/elemental-gem-blue-sapphire.yml
- equipment24/consumables/elemental-gems/elemental-gem-emerald.yml
- equipment24/consumables/elemental-gems/elemental-gem-red-corundum.yml
- equipment24/consumables/elemental-gems/elemental-gem-yellow-diamond.yml
- equipment24/consumables/feather-tokens/feather-token-anchor.yml
- equipment24/consumables/feather-tokens/feather-token-bird.yml
- equipment24/consumables/feather-tokens/feather-token-fan.yml
- equipment24/consumables/feather-tokens/feather-token-swan-boat.yml
- equipment24/consumables/feather-tokens/feather-token-tree.yml
- equipment24/consumables/feather-tokens/feather-token-whip.yml
- equipment24/consumables/potions/potions-of-giant-strength/potion-of-giant-strength-stone.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-1st-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-2nd-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-3rd-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-4th-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-5th-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-6th-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-7th-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-8th-level.yml
- equipment24/consumables/scrolls/spell-scrolls/spell-scroll-9th-level.yml
- equipment24/consumables/water-fresh-pint.yml
- equipment24/consumables/water-salt-pint.yml
- equipment24/containers/folding-boat/activate-folding-boat.yml
- equipment24/equipment/belts-of-giant-strength/belt-of-giant-strength-stone.yml
- equipment24/equipment/horns-of-valhalla/brass-horn-of-valhalla.yml
- equipment24/equipment/horns-of-valhalla/bronze-horn-of-valhalla.yml
- equipment24/equipment/horns-of-valhalla/iron-horn-of-valhalla.yml
- equipment24/equipment/horns-of-valhalla/silver-horn-of-valhalla.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-absorption.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-agility.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-awareness.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-fortitude.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-greater-absorption.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-insight.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-intellect.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-leadership.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-mastery.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-protection.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-regeneration.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-reserve.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-strength.yml
- equipment24/equipment/ioun-stones/ioun-stone-of-sustenance.yml
- equipment24/equipment/rings/air-ring-of-elemental-command.yml
- equipment24/equipment/rings/earth-ring-of-elemental-command.yml
- equipment24/equipment/rings/fire-ring-of-elemental-command.yml
- equipment24/equipment/rings/water-ring-of-elemental-command.yml
- equipment24/supplemental/clawed-gauntlet.yml
- equipment24/tools/other/musical-instrument/dulcimer.yml
- spells24/2nd-level/arcane-vigor.yml
- spells24/supplemental-items/magical-berries.yml
