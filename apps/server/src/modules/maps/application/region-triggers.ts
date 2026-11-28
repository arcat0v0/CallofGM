import {
	RegionDoc, TokenData, regionAt, tokenCenter, type RegionTriggerEvent, type RuleActionCommand,
	type SceneDoc, type RegionTriggerAction, type RegionTriggeredEvent, type RegionSceneRequestedEvent,
} from "@cogm/shared";
import type { CommandHandler, CommandHandlerContext, ProducedEvent } from "@/modules/realtime";
import type { RuleRegistry } from "@/rules/registry";
import type { MapsRepository, MapsRepositoryFactory, StoredSceneDoc } from "./ports";
import { parseMapConfig } from "./scene-doc-service";
import { buildUpdatedEvents, type DocChange } from "./scene-docs";

export interface RegionCommands {
	rule: CommandHandler;
	grantHandout: CommandHandler;
	switchScene: CommandHandler;
	registry: RuleRegistry;
}

export function storedRegion(doc: StoredSceneDoc): SceneDoc<"regions"> {
	return RegionDoc.parse({ ...doc.data, id: doc.id, sort: doc.sort, hidden: doc.hidden, createdBy: doc.createdBy });
}

function elevated(ctx: CommandHandlerContext): CommandHandlerContext {
	return { ...ctx, actor: { type: "user", role: "gm", userId: ctx.session.ownerId, username: "", loginSessionId: "" }, seat: null };
}

export class RegionTriggers {
	private readonly seen = new Set<string>();
	private switched = false;

	constructor(
		private readonly ctx: CommandHandlerContext,
		private readonly repo: MapsRepository,
		private readonly sceneId: string,
		private readonly gridSize: number,
		private readonly regions: readonly SceneDoc<"regions">[],
		private readonly commands?: RegionCommands,
	) {}

	async fire(region: SceneDoc<"regions">, type: RegionTriggerEvent, movement: DocChange): Promise<ProducedEvent[]> {
		const { ctx, sceneId } = this;
		const token = TokenData.parse(movement.after.data);
		const players = token.ownerUserIds.length > 0 || !!token.characterId &&
			(await this.repo.findSessionCharacter(ctx.sessionId, token.characterId))?.kind === "pc";
		const events: ProducedEvent[] = [];
		for (const [index, behavior] of region.behaviors.entries()) {
			if (behavior.type !== "trigger" || !behavior.events.includes(type) || behavior.playersOnly && !players) continue;
			const key = JSON.stringify([sceneId, region.id, index]);
			if (behavior.once && await this.hasFired(key)) continue;
			const effects = await this.action(behavior.action, movement);
			if (effects === null) continue;
			this.seen.add(key);
			events.push(...effects, {
				type: "region:triggered",
				visibility: { type: "gmOnly" },
				payload: { key, sceneId, regionId: region.id, tokenId: movement.after.id, event: type, action: behavior.action.type } satisfies RegionTriggeredEvent,
			});
		}
		return events;
	}

	private async hasFired(key: string): Promise<boolean> {
		if (this.seen.has(key)) return true;
		return this.repo.hasRegionTrigger(this.ctx.sessionId, key);
	}

	private async action(action: RegionTriggerAction, movement: DocChange): Promise<ProducedEvent[] | null> {
		const ref = { kind: "session", id: this.sceneId } as const;
		const { ctx, commands } = this;
		switch (action.type) {
			case "teleport": {
				let { x, y } = action;
				if (action.regionId) {
					const shape = this.regions.find(({ id }) => id === action.regionId)?.shapes[0];
					if (!shape) return null;
					const destination = shape.type === "polygon" ? shape.points[0]! : shape.type === "rect"
						? { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 } : shape;
					({ x, y } = destination);
				}
				if (x === undefined || y === undefined) return null;
				const before = movement.after;
				const token = TokenData.parse(before.data);
				const after = { ...before, data: { ...before.data, x: x - token.width * this.gridSize / 2, y: y - token.height * this.gridSize / 2 } };
				await this.repo.updateDocs(ref, "tokens", [after]);
				movement.after = after;
				return buildUpdatedEvents(this.sceneId, "tokens", [{ before, after }]);
			}
			case "showNote": {
				const [before] = await this.repo.findDocs(ref, "notes", [action.noteId]);
				if (!before) return null;
				const events: ProducedEvent[] = [];
				const handoutId = before.data.handoutId;
				const previousAudiences = await this.repo.listHandoutAudiences(ctx.sessionId);
				if (typeof handoutId === "string" && !previousAudiences.has(handoutId) && commands) {
					const characterId = TokenData.parse(movement.after.data).characterId;
					const character = characterId ? await this.repo.findSessionCharacter(ctx.sessionId, characterId) : undefined;
					const recipientCharacterIds = character?.kind === "pc" ? [character.characterId] : [];
					events.push(...((await commands.grantHandout.execute(elevated(ctx), { handoutId, recipientCharacterIds })).events ?? []));
				}
				const after = { ...before, hidden: false, updatedAt: ctx.clock.nowEpochMs() };
				await this.repo.updateDocs(ref, "notes", [after]);
				return [...events, ...buildUpdatedEvents(this.sceneId, "notes", [{ before, after }], await this.repo.listHandoutAudiences(ctx.sessionId))];
			}
			case "switchScene": {
				if (this.switched) return null;
				const target = await this.repo.findModuleScene(action.sceneId);
				if (!target || target.moduleId !== ctx.session.moduleId || target.deletedAt !== null) return null;
				if (action.confirm) return [{ type: "region:scene-requested", visibility: { type: "gmOnly" }, payload: { sceneId: action.sceneId, name: target.name } satisfies RegionSceneRequestedEvent }];
				if (!commands) return null;
				this.switched = true;
				return (await commands.switchScene.execute(elevated(ctx), { sceneId: action.sceneId })).events ?? [];
			}
			default: {
				if (!commands) return null;
				const characterId = TokenData.parse(movement.after.data).characterId ?? undefined;
				const rule = commands.registry.get(ctx.session.ruleId);
				const payload: RuleActionCommand | undefined = rule.regionAction?.(action, characterId);
				if (!payload) return null;
				return (await commands.rule.execute(elevated(ctx), payload)).events ?? [];
			}
		}
	}

	async turn(type: "turnStart" | "turnEnd", token: StoredSceneDoc): Promise<ProducedEvent[]> {
		const data = TokenData.parse(token.data);
		const events: ProducedEvent[] = [];
		const movement = { before: token, after: token };
		for (const region of this.regions) {
			if (regionAt(region, tokenCenter(data, this.gridSize), data.elevation)) events.push(...await this.fire(region, type, movement));
		}
		return events;
	}
}

export function triggerRegionsOnTurn(
	handler: CommandHandler, repoFactory: MapsRepositoryFactory, commands: RegionCommands,
): CommandHandler {
	return {
		type: handler.type,
		allowWhenEnded: handler.allowWhenEnded,
		async execute(ctx, payload) {
			const result = await handler.execute(ctx, payload);
			const sceneId = ctx.session.currentSessionSceneId;
			const update = result.events?.find((event) => event.type === "rule:state-changed" && event.visibility.type === "gmOnly");
			if (!sceneId || !update) return result;
			const rule = commands.registry.get(ctx.session.ruleId);
			const previous = ctx.session.ruleStateJson ? rule.viewTurnTracker?.(JSON.parse(ctx.session.ruleStateJson), { isGm: true, characterIds: [] }) : null;
			const next = (update.payload as { turnTracker?: import("@cogm/shared").TurnTrackerView | null }).turnTracker;
			const acting = (view: typeof next) => view?.active ? view.combatants.filter(({ acting }) => acting) : [];
			const before = acting(previous);
			const after = acting(next);
			const changedRound = previous?.round !== next?.round;
			const ending = before.filter(({ id }) => changedRound || !after.some((combatant) => combatant.id === id));
			const starting = after.filter(({ id }) => changedRound || !before.some((combatant) => combatant.id === id));
			if (!ending.length && !starting.length) return result;
			const repo = repoFactory(ctx.tx);
			const scene = await repo.findSessionScene(ctx.sessionId, sceneId);
			if (!scene) return result;
			const ref = { kind: "session", id: sceneId } as const;
			const regions = (await repo.listDocs(ref, "regions")).map(storedRegion);
			if (!regions.length) return result;
			const tokens = await repo.listDocs(ref, "tokens");
			const triggers = new RegionTriggers(ctx, repo, sceneId, parseMapConfig(scene.mapJson).grid.size, regions, commands);
			const events = [...(result.events ?? [])];
			for (const [event, combatants] of [["turnEnd", ending], ["turnStart", starting]] as const) {
				for (const combatant of combatants) {
					const token = combatant.tokenId
						? tokens.find(({ id }) => id === combatant.tokenId)
						: combatant.characterId ? tokens.find(({ data }) => data.characterId === combatant.characterId) : undefined;
					if (!token) continue;
					const [current] = await repo.findDocs(ref, "tokens", [token.id]);
					if (current) events.push(...await triggers.turn(event, current));
				}
			}
			return { ...result, events };
		},
	};
}
