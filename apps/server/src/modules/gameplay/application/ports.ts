export interface CharacterSummary {
	id: string;
	name: string;
	kind: string;
	ruleId: string;
	sheetJson: string;
}

export interface SessionCharacterSummary {
	kind: string;
	name: string;
	stateJson: string;
	sheetJson: string;
	publicStateFieldsJson: string;
}

export interface CheckRequestRecord {
	id: string;
	sessionId: string;
	characterId: string;
	skillKey: string;
	hidden: number;
	optionsJson: string | null;
	status: string;
	resolvedCheckResultJson: string | null;
	createdAt: number;
}

export interface HistoryEventRecord {
	eventId: number;
	type: string;
	payloadJson: string;
	occurredAt: number;
}

export interface GameplayRepository {
	readDiceScriptScope(sessionId: string, actorKey: string): Promise<string | null>;
	writeDiceScriptScope(sessionId: string, actorKey: string, scopeJson: string): Promise<void>;

	findSceneActivationEventId?(sessionId: string): number | undefined;
	listPlayerCharacterIds?(sessionId: string): Promise<string[]>;
	findContentEntry?(ruleId: string, packId: string, entryId: string, type: string): Promise<unknown>;
	findCharacter(characterId: string): Promise<CharacterSummary | null>;
	listSessionCharacterIds(sessionId: string): Promise<string[]>;
	findSessionCharacter(
		sessionId: string,
		characterId: string,
	): Promise<SessionCharacterSummary | null>;
	updateSessionCharacterState(
		sessionId: string,
		characterId: string,
		stateJson: string,
	): Promise<void>;
	updateAutomationWindows?(sessionId: string, json: string): Promise<void>;
	updateSessionRuleState(
		sessionId: string,
		ruleStateJson: string | null,
	): Promise<void>;
	insertCheckRequest(row: {
		id: string;
		sessionId: string;
		characterId: string;
		skillKey: string;
		hidden: number;
		optionsJson?: string | null;
		status: string;
		resolvedCheckResultJson: string | null;
		createdAt: number;
	}): Promise<void>;
	findCheckRequest(id: string): Promise<CheckRequestRecord | null>;
	resolveCheckRequestIfPending(
		id: string,
		resolvedCheckResultJson: string,
	): Promise<boolean>;
	/** 最近的检定/修正事件，按 eventId 倒序；用于校验幸运只能改最新一条 */
	findRecentCheckEvents(
		sessionId: string,
		limit: number,
	): Promise<HistoryEventRecord[]>;
}
