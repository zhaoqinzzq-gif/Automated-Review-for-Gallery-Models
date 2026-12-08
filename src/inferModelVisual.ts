/** Filename is a framing hint, not quality evidence. Match compound vehicle words before human/animal modifiers. */
export function inferModelVisual(fileName: string) {
 const words = ' ' + fileName.replace(/\.[^.]+$/, '').replace(/[+_-]+/g, ' ').toLowerCase() + ' '
 if (/\b(motorcycle|motorbike|vehicle|car|truck|pickup|rover|tank|aircraft|airplane|helicopter|ship|spaceship|spacecraft|starship|warship|battleship|airship|shuttle|boat|train|bus)\b/.test(words)) return 'vehicle'
 if (/\b(anime|girl|boy|woman|man|female|male|human|humanoid|character|warrior|knight|orc|slayer|stormtrooper|soldier|samurai|ninja|witch|mage|attendant|dancer|princess|superhero|batman|fireman|cowgirl|mascot|bust|face)\b/.test(words)) return 'character'
 if (/\b(mecha|gundam|robot|weapon|gun|rifle|sword|dagger|sci-fi|industrial|machine|door|gate|armor|helmet)\b/.test(words)) return 'hard-surface'
 if (/\b(mushroom|creature|crab|rose|chicken|angel|statue|sculpture|figurine|animal|panda|fox|dog|bear|rabbit|monkey|cat|whale|fish|shiva)\b/.test(words)) return 'organic'
 return 'prop'
}
