import { PrototypeToken } from "@cogm/shared";
import type { IdGenerator } from "@/platform/ports";
import type { RuleRegistry } from "@/rules/registry";
import { TokenSpawnInvalidError } from "../domain/errors";
import type { LibraryNpcRecord, MapsRepository } from "./ports";

export interface TokenInstanceDeps {
	repo: MapsRepository;
	ids: IdGenerator;
	ruleRegistry: RuleRegistry;
	now: number;
}

export interface TokenSession {
	id: string;
	ownerId: string;
	ruleId: string;
}

export interface SpawnedTokenInstance {
	instanceId: string;
	source: LibraryNpcRecord;
	prototype: PrototypeToken | null;
}

/** 放置怪物/NPC token 的来源：GM 自己资料库里、与规则一致的 NPC，附带解析好的原型 token */
export interface LibraryNpcSource {
	source: LibraryNpcRecord;
	prototype: PrototypeToken | null;
}

/**
 * 校验并读取 NPC 来源。团内放置（生成实例）与模组模板预置（只引用来源、开团复制时再生成实例）共用，
 * 保证两处对「什么算合法来源」的判断一致。
 */
export async function resolveLibraryNpc(
	repo: MapsRepository,
	ownerId: string,
	ruleId: string,
	characterId: string,
): Promise<LibraryNpcSource> {
	const source = await repo.findLibraryNpc(ownerId, characterId);
	if (!source || source.kind !== "npc" || source.ruleId !== ruleId) {
		throw new TokenSpawnInvalidError(
			"Spawn source must be an NPC of this session's rule system",
		);
	}
	const prototype = source.prototypeTokenJson
		? PrototypeToken.safeParse(JSON.parse(source.prototypeTokenJson))
		: null;
	return { source, prototype: prototype?.success ? prototype.data : null };
}

/**
 * 怪物/NPC token 默认不关联：每只 token 对应一个独立的团内人物实例
 * （`characters` 行标记 `origin_type = token-instance` + `session_characters.token_instance`），
 * 复用全部规则状态机制。删除 token 时随之移除。
 */
export async function spawnTokenInstance(
	deps: TokenInstanceDeps,
	session: TokenSession,
	sourceCharacterId: string,
): Promise<SpawnedTokenInstance> {
	const { source, prototype } = await resolveLibraryNpc(
		deps.repo,
		session.ownerId,
		session.ruleId,
		sourceCharacterId,
	);
	const rule = deps.ruleRegistry.get(session.ruleId);
	const instanceId = deps.ids.nextId();
	const sheet = rule.characterSheetSchema.parse(JSON.parse(source.sheetJson));
	const state = rule.initializeSessionState(sheet, {
		sessionId: session.id,
		characterId: instanceId,
	});
	await deps.repo.createTokenInstance({
		id: instanceId,
		sessionCharacterRowId: deps.ids.nextId(),
		sessionId: session.id,
		source,
		ownerId: session.ownerId,
		stateJson: JSON.stringify(state),
		now: deps.now,
	});
	return { instanceId, source, prototype };
}
