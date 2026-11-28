# D&D 2024 SRD 5.2.1 import coverage

- Foundry VTT data: https://github.com/foundryvtt/dnd5e/tree/7cc004e7c1d99ed37c83fec81e28c48f17e28b07
- 5e-bits conversion audit: https://github.com/5e-bits/5e-database/tree/a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f/src/2024/en
- Official SRD: https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf

Foundry candidates require the modern pack location, the per-document 2024 and CC-BY-4.0 flags, and a name present in the official PDF or a documented match to an official species variant. Modern documents without a matching name are excluded conservatively, including Foundry helper entries. Embedded monster items also require the 2024 and CC-BY-4.0 flags. Artwork is excluded.
The 5e-bits repository declares OGL 1.0a for the underlying material and does not supply per-entry CC-BY/SRD 5.2.1 flags. Its conversions are counted for audit. The CC-BY artifact contains Foundry and official-SRD material only.

| Type | Pack / Foundry | 5e-bits converted |
| --- | ---: | ---: |
| background | 4 | 4 |
| class | 12 | 12 |
| consumable | 129 | 55 |
| container | 33 | 0 |
| equipment | 258 | 292 |
| feat | 299 | 316 |
| loot | 35 | 0 |
| monster | 331 | 341 |
| species | 14 | 33 |
| spell | 338 | 339 |
| subclass | 12 | 12 |
| tool | 36 | 37 |
| weapon | 87 | 74 |

Pack size: 3052937 bytes of manifest and JSONL. Entries: 1588.

Modern Foundry documents: 1857; without 2024 CC-BY flags: 160; names absent from the PDF text: 87.
Skipped auxiliary 5e-bits records: 498.

## Foundry conversion failures (22)

- phbmobOtherworld (line 1): actors24/companions/otherworldly-steeds/otherworldly-steed.yml: cr: Invalid input: expected string, received undefined
- phbsplArcaneEye0 (line 1): actors24/conjurations/arcane-eye.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/arcane-eye.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/arcane-eye.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/arcane-eye.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/arcane-eye.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/arcane-eye.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/arcane-eye.yml: abilities.cha: Too small: expected number to be >=1
- phbsplBigbysHand (line 1): actors24/conjurations/arcane-hand.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/arcane-hand.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/arcane-hand.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/arcane-hand.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/arcane-hand.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/arcane-hand.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/arcane-hand.yml: abilities.cha: Too small: expected number to be >=1; actors24/conjurations/arcane-hand.yml: hp.average: Invalid input: expected number, received undefined
- phbsplMordSword0 (line 1): actors24/conjurations/arcane-sword.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/arcane-sword.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/arcane-sword.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/arcane-sword.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/arcane-sword.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/arcane-sword.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/arcane-sword.yml: abilities.cha: Too small: expected number to be >=1
- phbDuplicate0000 (line 1): actors24/conjurations/duplicate.yml: creatureType: Invalid input: expected string, received undefined; actors24/conjurations/duplicate.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/duplicate.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/duplicate.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/duplicate.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/duplicate.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/duplicate.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/duplicate.yml: abilities.cha: Too small: expected number to be >=1
- phbmobFaithfulHo (line 1): actors24/conjurations/faithful-hound.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/faithful-hound.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/faithful-hound.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/faithful-hound.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/faithful-hound.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/faithful-hound.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/faithful-hound.yml: abilities.cha: Too small: expected number to be >=1
- phbsplFlamingSph (line 1): actors24/conjurations/flaming-sphere.yml: creatureType: Invalid input: expected string, received undefined; actors24/conjurations/flaming-sphere.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/flaming-sphere.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/flaming-sphere.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/flaming-sphere.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/flaming-sphere.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/flaming-sphere.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/flaming-sphere.yml: abilities.cha: Too small: expected number to be >=1
- phbsplFloatingDi (line 1): actors24/conjurations/floating-disk.yml: cr: Invalid input: expected string, received undefined
- phbsplGuardianof (line 1): actors24/conjurations/guardian-of-faith.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/guardian-of-faith.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/guardian-of-faith.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/guardian-of-faith.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/guardian-of-faith.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/guardian-of-faith.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/guardian-of-faith.yml: abilities.cha: Too small: expected number to be >=1
- phbiluCreature00 (line 1): actors24/conjurations/illusory-creature.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/illusory-creature.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/illusory-creature.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/illusory-creature.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/illusory-creature.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/illusory-creature.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/illusory-creature.yml: abilities.cha: Too small: expected number to be >=1
- phbInvisibleSens (line 1): actors24/conjurations/invisible-sensor.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/invisible-sensor.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/invisible-sensor.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/invisible-sensor.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/invisible-sensor.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/invisible-sensor.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/invisible-sensor.yml: abilities.cha: Too small: expected number to be >=1
- phbsplLight00000 (line 1): actors24/conjurations/light.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/light.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/light.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/light.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/light.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/light.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/light.yml: abilities.cha: Too small: expected number to be >=1
- phbsplMageHand00 (line 1): actors24/conjurations/mage-hand.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/mage-hand.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/mage-hand.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/mage-hand.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/mage-hand.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/mage-hand.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/mage-hand.yml: abilities.cha: Too small: expected number to be >=1
- phbsplSecretChes (line 1): actors24/conjurations/secret-chest.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/secret-chest.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/secret-chest.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/secret-chest.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/secret-chest.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/secret-chest.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/secret-chest.yml: abilities.cha: Too small: expected number to be >=1
- phbsplSpiritualW (line 1): actors24/conjurations/spiritual-weapon.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/spiritual-weapon.yml: abilities.str: Too small: expected number to be >=1; actors24/conjurations/spiritual-weapon.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/spiritual-weapon.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/spiritual-weapon.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/spiritual-weapon.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/spiritual-weapon.yml: abilities.cha: Too small: expected number to be >=1
- phbsplUnseenServ (line 1): actors24/conjurations/unseen-servant.yml: cr: Invalid input: expected string, received undefined; actors24/conjurations/unseen-servant.yml: abilities.dex: Too small: expected number to be >=1; actors24/conjurations/unseen-servant.yml: abilities.con: Too small: expected number to be >=1; actors24/conjurations/unseen-servant.yml: abilities.int: Too small: expected number to be >=1; actors24/conjurations/unseen-servant.yml: abilities.wis: Too small: expected number to be >=1; actors24/conjurations/unseen-servant.yml: abilities.cha: Too small: expected number to be >=1
- dmgAvatarofDeath (line 1): actors24/magic-items/avatar-of-death.yml: cr: Invalid input: expected string, received undefined; actors24/magic-items/avatar-of-death.yml: hp.average: Invalid input: expected number, received undefined
- dmggwsDancingSwo (line 1): actors24/magic-items/dancing-sword.yml: cr: Invalid input: expected string, received undefined; actors24/magic-items/dancing-sword.yml: abilities.con: Too small: expected number to be >=1; actors24/magic-items/dancing-sword.yml: abilities.int: Too small: expected number to be >=1; actors24/magic-items/dancing-sword.yml: abilities.wis: Too small: expected number to be >=1; actors24/magic-items/dancing-sword.yml: abilities.cha: Too small: expected number to be >=1
- dmgqftFloatingWh (line 1): actors24/magic-items/floating-whip.yml: cr: Invalid input: expected string, received undefined; actors24/magic-items/floating-whip.yml: abilities.str: Too small: expected number to be >=1; actors24/magic-items/floating-whip.yml: abilities.dex: Too small: expected number to be >=1; actors24/magic-items/floating-whip.yml: abilities.con: Too small: expected number to be >=1; actors24/magic-items/floating-whip.yml: abilities.int: Too small: expected number to be >=1; actors24/magic-items/floating-whip.yml: abilities.wis: Too small: expected number to be >=1; actors24/magic-items/floating-whip.yml: abilities.cha: Too small: expected number to be >=1
- dmgIllusoryCreat (line 1): actors24/magic-items/illusory-creature.yml: cr: Invalid input: expected string, received undefined; actors24/magic-items/illusory-creature.yml: abilities.str: Too small: expected number to be >=1; actors24/magic-items/illusory-creature.yml: abilities.dex: Too small: expected number to be >=1; actors24/magic-items/illusory-creature.yml: abilities.con: Too small: expected number to be >=1; actors24/magic-items/illusory-creature.yml: abilities.int: Too small: expected number to be >=1; actors24/magic-items/illusory-creature.yml: abilities.wis: Too small: expected number to be >=1; actors24/magic-items/illusory-creature.yml: abilities.cha: Too small: expected number to be >=1
- phbmobDraconicSp (line 1): actors24/summons/draconic-spirit.yml: cr: Invalid input: expected string, received undefined
- phbmobGiantInsec (line 1): actors24/summons/summon-templates/giant-insect.yml: cr: Invalid input: expected string, received undefined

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
