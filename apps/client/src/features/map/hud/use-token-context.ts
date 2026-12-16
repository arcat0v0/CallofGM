import type { SnapshotCharacter } from "@cogm/shared";
import { getRuleComponent } from "@/rules/registry";
import type { RuleComponent } from "@/rules/types";
import { useExternalList } from "../host/use-external-list";
import { useMapSession } from "../map-session";
import type { TokenDoc } from "../tokens/token-geometry";

export interface TokenContext {
	/** token 关联的团内人物（没有关联或看不到时为 undefined） */
	character: SnapshotCharacter | undefined;
	/** token 适用的规则：人物所属规则，没有人物则用本团规则 */
	rule: RuleComponent | null;
	state: unknown;
}

/** 只使用服务端按席位裁剪后下发的卡片。公开的 NPC 状态不代表人物卡可见。 */
export function canOpenSheet(character: SnapshotCharacter | undefined, isGm: boolean) {
	return character?.sheet != null && (isGm || character.kind === "pc");
}

/** 取 token 的人物与规则：HUD 与环形菜单经它读取规则钩子，不认识具体规则 */
export function useTokenContext(token: TokenDoc | undefined): TokenContext {
	const session = useMapSession();
	const characters = useExternalList(session?.host.characters);
	const sessionRuleId = session?.host.getRuleId() ?? null;
	const character =
		token?.characterId != null
			? characters.find((entry) => entry.characterId === token.characterId)
			: undefined;
	return {
		character,
		rule: getRuleComponent(character?.ruleId ?? sessionRuleId),
		state: character ? (character.state ?? character.publicState ?? null) : null,
	};
}
