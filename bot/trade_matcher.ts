import { squadStorage } from './storage';
import { catalog } from '../electron/ocr/catalog';
import type { TradeMatchRecommendation, RivenMatchRecommendation, SquadMember } from './types';
import type { RivenEvaluation } from '../shared/types';

export class SquadTradeMatcher {
  /**
   * Scans all registered squad members' inventories to discover cross-player
   * trading opportunities (Player A has an extra part that Player B needs to finish an unmastered set).
   */
  public findSquadTradeOpportunities(): TradeMatchRecommendation[] {
    const members = squadStorage.getAllMembers();
    if (members.length < 2) return [];

    const recommendations: TradeMatchRecommendation[] = [];

    // Map each member's missing parts vs surplus parts
    const memberSets = new Map<string, ReturnType<typeof catalog.evaluatePrimeSets>>();
    const memberSurplus = new Map<string, Map<string, { quantity: number; platPrice: number; ducats: number; name: string }>>();

    for (const member of members) {
      if (!member.inventory || member.inventory.length === 0) continue;

      const sets = catalog.evaluatePrimeSets(member.inventory);
      memberSets.set(member.discordId, sets);

      const surplus = new Map<string, { quantity: number; platPrice: number; ducats: number; name: string }>();

      // Surplus: duplicate leftover components OR items where player has duplicates
      for (const item of member.inventory) {
        if (!item.name || !item.name.includes('Prime')) continue;

        // If mastered, any copy is surplus; if not mastered, copies > 1 are surplus
        const keepCount = item.isMastered ? 0 : 1;
        const availableToTrade = Math.max(0, item.quantity - keepCount);

        if (availableToTrade > 0) {
          const normKey = item.name.toLowerCase().replace(/ blueprint$/, '').trim();
          surplus.set(normKey, {
            quantity: availableToTrade,
            platPrice: item.platPrice || (item.ducatValue === 100 ? 25 : item.ducatValue === 45 ? 6 : 2),
            ducats: item.ducatValue || 45,
            name: item.name
          });
        }
      }

      memberSurplus.set(member.discordId, surplus);
    }

    // Now cross-reference: Check if Member B is missing a part that Member A has in surplus
    for (const memberB of members) {
      const setsB = memberSets.get(memberB.discordId) || [];

      for (const set of setsB) {
        // Skip sets that are already complete
        if (set.isComplete) continue;

        const missingComponents = set.components.filter(c => c.owned < c.quantityNeeded);

        for (const missing of missingComponents) {
          const normMissing = missing.name.toLowerCase().replace(/ blueprint$/, '').trim();

          // Check if any other member has this in surplus
          for (const memberA of members) {
            if (memberA.discordId === memberB.discordId) continue;

            const surplusA = memberSurplus.get(memberA.discordId);
            if (!surplusA) continue;

            const matchedSurplus = surplusA.get(normMissing);
            if (matchedSurplus && matchedSurplus.quantity > 0) {
              recommendations.push({
                fromUser: memberA.displayName || memberA.username,
                fromUserId: memberA.discordId,
                toUser: memberB.displayName || memberB.username,
                toUserId: memberB.discordId,
                itemName: matchedSurplus.name,
                slug: matchedSurplus.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
                ducatValue: matchedSurplus.ducats,
                platValue: matchedSurplus.platPrice,
                reason: `${memberA.displayName || memberA.username} has extra duplicate(s). ${memberB.displayName || memberB.username} has ${set.components.filter(c => c.owned >= c.quantityNeeded).length}/${set.components.length} parts for ${set.name}!`,
                targetSet: set.name
              });
            }
          }
        }
      }
    }

    return recommendations;
  }

  /**
   * Matches a newly rolled/unveiled Riven with squad members who use or main that weapon.
   */
  public findRivenSquadMatches(ownerId: string, riven: RivenEvaluation): RivenMatchRecommendation[] {
    const members = squadStorage.getAllMembers();
    const matches: RivenMatchRecommendation[] = [];

    const weaponLower = (riven.weaponName || '').toLowerCase().trim();
    if (!weaponLower) return matches;

    for (const member of members) {
      if (member.discordId === ownerId) continue;

      // Check favorite weapons or weapons owned in inventory
      const ownsWeapon = member.inventory.some(i => i.name.toLowerCase().includes(weaponLower));
      const isFavorite = member.favoriteWeapons?.some(w => w.toLowerCase().includes(weaponLower));

      if (ownsWeapon || isFavorite) {
        matches.push({
          ownerName: squadStorage.getMember(ownerId)?.displayName || 'Squad Member',
          ownerId,
          interestedName: member.displayName || member.username,
          interestedId: member.discordId,
          weaponName: riven.weaponName,
          rivenTitle: riven.rivenTitle,
          grade: riven.rollGrade || 'A',
          estimatedPlat: riven.estimatedPlat?.avg || 200
        });
      }
    }

    return matches;
  }
}

export const squadTradeMatcher = new SquadTradeMatcher();
