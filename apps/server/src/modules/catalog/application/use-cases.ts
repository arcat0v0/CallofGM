import { type CreateTrackRequest, MapConfig } from "@cogm/shared";
import type { AudioCoverExtractor } from "@/modules/media";
import type { MusicService } from "@/modules/music";
import type { Clock, IdGenerator } from "@/platform/ports";
import {
	HandoutNotFoundError,
	MediaAssetInvalidError,
	MediaAssetNotFoundError,
	ModuleInUseError,
	ModuleNotFoundError,
	SceneNotFoundError,
	TrackSourceUpdateError,
} from "../domain/errors";
import type {
	CatalogHandout,
	CatalogModule,
	CatalogRepository,
	CatalogScene,
	CatalogTrack,
} from "./ports";

async function requireImageAsset(
	repo: CatalogRepository,
	assetId: string,
): Promise<void> {
	const asset = await repo.findMediaAsset(assetId);
	if (!asset) {
		throw new MediaAssetNotFoundError();
	}
	if (!asset.mimeType.startsWith("image/")) {
		throw new MediaAssetInvalidError();
	}
}

/** 地图底图 / 前景：素材必须存在，且媒体类别与声明的 kind 一致（图片或视频） */
async function requireMapMedia(
	repo: CatalogRepository,
	map: MapConfig,
): Promise<void> {
	for (const layer of [map.background, map.foreground, ...map.levels.map(({ background }) => background)]) {
		if (!layer) {
			continue;
		}
		const asset = await repo.findMediaAsset(layer.assetId);
		if (!asset) {
			throw new MediaAssetNotFoundError();
		}
		if (!asset.mimeType.startsWith(`${layer.kind}/`)) {
			throw new MediaAssetInvalidError();
		}
	}
}

async function requireAudioAsset(
	repo: CatalogRepository,
	assetId: string,
): Promise<void> {
	const asset = await repo.findMediaAsset(assetId);
	if (!asset) {
		throw new MediaAssetNotFoundError();
	}
	if (asset.purpose !== "audio" || !asset.mimeType.startsWith("audio/")) {
		throw new MediaAssetInvalidError();
	}
}

export class CreateModuleUseCase {
	constructor(
		private readonly repo: CatalogRepository,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(input: {
		ownerId: string;
		name: string;
		description: string;
		ruleId: string;
		themeId?: string | null;
		sourceTemplateId?: string | null;
		sourceTemplateVersion?: number | null;
	}): Promise<CatalogModule> {
		const now = this.clock.nowEpochMs();
		const module: CatalogModule = {
			id: this.idGenerator.nextId(),
			ownerId: input.ownerId,
			name: input.name,
			description: input.description,
			ruleId: input.ruleId,
			themeId: input.themeId ?? null,
			sourceTemplateId: input.sourceTemplateId ?? null,
			sourceTemplateVersion: input.sourceTemplateVersion ?? null,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		};
		await this.repo.saveModule(module);
		return module;
	}
}

export class DeleteModuleUseCase {
	constructor(
		private readonly repo: CatalogRepository,
		private readonly clock: Clock,
	) {}

	async execute(id: string): Promise<void> {
		const inUse = await this.repo.isModuleInUse(id);
		if (inUse) {
			throw new ModuleInUseError();
		}
		await this.repo.softDeleteModule(id, this.clock.nowEpochMs());
	}
}

export class CreateSceneUseCase {
	constructor(
		private readonly repo: CatalogRepository,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(input: {
		moduleId: string;
		name: string;
		sortOrder: number;
		bgAssetId?: string | null;
		kind?: "stage" | "map";
		map?: MapConfig;
	}): Promise<CatalogScene> {
		const moduleExists = await this.repo.findModuleById(input.moduleId);
		if (!moduleExists) {
			throw new ModuleNotFoundError();
		}
		if (input.bgAssetId) {
			await requireImageAsset(this.repo, input.bgAssetId);
		}
		if (input.kind === "map" && input.map) {
			await requireMapMedia(this.repo, input.map);
		}
		const scene: CatalogScene = {
			id: this.idGenerator.nextId(),
			moduleId: input.moduleId,
			name: input.name,
			sortOrder: input.sortOrder,
			bgAssetId: input.bgAssetId || null,
			kind: input.kind ?? "stage",
			mapJson:
				input.kind === "map"
					? JSON.stringify(input.map ?? MapConfig.parse({}))
					: null,
			createdAt: this.clock.nowEpochMs(),
		};
		if (scene.kind === "map" && !scene.bgAssetId) {
			const background = (input.map ?? MapConfig.parse({})).background;
			scene.bgAssetId = background?.kind === "image" ? background.assetId : null;
		}
		await this.repo.saveScene(scene);
		return scene;
	}
}

export class UpdateSceneUseCase {
	constructor(private readonly repo: CatalogRepository) {}

	async execute(
		id: string,
		updates: Partial<Omit<CatalogScene, "id" | "moduleId" | "createdAt">> & {
			map?: MapConfig;
		},
	): Promise<CatalogScene> {
		const scene = await this.repo.findSceneById(id);
		if (!scene) {
			throw new SceneNotFoundError();
		}
		const { map, ...rest } = updates;
		if (rest.bgAssetId) {
			await requireImageAsset(this.repo, rest.bgAssetId);
		}
		if (map && scene.kind === "map") {
			await requireMapMedia(this.repo, map);
			rest.mapJson = JSON.stringify(map);
			// 地图卡片预览：底图为图片时同步封面
			rest.bgAssetId = map.background?.kind === "image" ? map.background.assetId : null;
		}
		// 舞台场景收到只含 map 的请求时没有任何可写字段：原样返回，避免空 UPDATE
		if (Object.keys(rest).length === 0) {
			return scene;
		}
		return this.repo.updateScene(id, rest);
	}
}

export class ListScenesUseCase {
	constructor(private readonly repo: CatalogRepository) {}

	async execute(
		moduleId: string,
		options: {
			limit: number;
			offset?: number;
			cursor?: string;
		},
	): Promise<{ items: CatalogScene[]; nextCursor: string | null }> {
		const module = await this.repo.findModuleById(moduleId);
		if (!module) {
			throw new ModuleNotFoundError();
		}
		return this.repo.listScenesByModuleId(moduleId, options);
	}
}

export class CreateTrackUseCase {
	constructor(
		private readonly repo: CatalogRepository,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
		private readonly musicService: MusicService,
		private readonly audioCoverExtractor?: AudioCoverExtractor,
	) {}

	async execute(
		module: CatalogModule,
		input: CreateTrackRequest,
	): Promise<CatalogTrack> {
		if (input.source === "upload") {
			await requireAudioAsset(this.repo, input.audioAssetId);
			const coverAssetId =
				(await this.audioCoverExtractor?.extractCoverAssetId(
					input.audioAssetId,
					module.ownerId,
				)) ?? null;
			const track: CatalogTrack = {
				id: this.idGenerator.nextId(),
				moduleId: module.id,
				name: input.name,
				source: "upload",
				audioAssetId: input.audioAssetId,
				coverAssetId,
				coverUrl: null,
				externalId: null,
				artists: [],
				album: null,
				sourceUrl: null,
				type: input.type,
				duration: input.duration,
				audioSize: null,
				audioUploadedAt: null,
				createdAt: this.clock.nowEpochMs(),
			};
			await this.repo.saveTrack(track);
			return track;
		}
		const resolved = await this.musicService.resolve(
			input.source,
			input.reference,
		);
		const track: CatalogTrack = {
			id: this.idGenerator.nextId(),
			moduleId: module.id,
			name: input.name ?? resolved.name,
			source: input.source,
			audioAssetId: null,
			coverAssetId: null,
			coverUrl: resolved.coverUrl ?? null,
			externalId: resolved.externalId,
			artists: resolved.artists,
			album: resolved.album,
			sourceUrl: resolved.sourceUrl,
			type: input.type,
			duration: resolved.durationMs,
			audioSize: null,
			audioUploadedAt: null,
			createdAt: this.clock.nowEpochMs(),
		};
		await this.repo.saveTrack(track);
		return track;
	}
}

export class UpdateTrackUseCase {
	constructor(
		private readonly repo: CatalogRepository,
		private readonly audioCoverExtractor?: AudioCoverExtractor,
	) {}

	async execute(
		track: CatalogTrack,
		updates: Partial<Omit<CatalogTrack, "id" | "moduleId" | "createdAt">>,
		ownerId?: string,
	): Promise<CatalogTrack> {
		const nextUpdates = { ...updates };
		if (nextUpdates.audioAssetId) {
			if (track.source !== "upload") {
				throw new TrackSourceUpdateError();
			}
			await requireAudioAsset(this.repo, nextUpdates.audioAssetId);
			if (
				nextUpdates.audioAssetId !== track.audioAssetId &&
				this.audioCoverExtractor &&
				ownerId
			) {
				nextUpdates.coverAssetId =
					(await this.audioCoverExtractor.extractCoverAssetId(
						nextUpdates.audioAssetId,
						ownerId,
					)) ?? null;
			}
		}
		return this.repo.updateTrack(track.id, nextUpdates);
	}
}

export class CreateHandoutUseCase {
	constructor(
		private readonly repo: CatalogRepository,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(input: {
		moduleId: string;
		title: string;
		content: string;
		imageAssetId?: string | null;
	}): Promise<CatalogHandout> {
		const moduleExists = await this.repo.findModuleById(input.moduleId);
		if (!moduleExists) {
			throw new ModuleNotFoundError();
		}
		if (input.imageAssetId) {
			await requireImageAsset(this.repo, input.imageAssetId);
		}
		const handout: CatalogHandout = {
			id: this.idGenerator.nextId(),
			moduleId: input.moduleId,
			title: input.title,
			content: input.content,
			imageAssetId: input.imageAssetId || null,
			createdAt: this.clock.nowEpochMs(),
		};
		await this.repo.saveHandout(handout);
		return handout;
	}
}

export class UpdateHandoutUseCase {
	constructor(private readonly repo: CatalogRepository) {}

	async execute(
		id: string,
		updates: Partial<Omit<CatalogHandout, "id" | "moduleId" | "createdAt">>,
	): Promise<CatalogHandout> {
		const handout = await this.repo.findHandoutById(id);
		if (!handout) {
			throw new HandoutNotFoundError();
		}
		if (updates.imageAssetId) {
			await requireImageAsset(this.repo, updates.imageAssetId);
		}
		return this.repo.updateHandout(id, updates);
	}
}

export class ListHandoutsUseCase {
	constructor(private readonly repo: CatalogRepository) {}

	async execute(
		moduleId: string,
		options: {
			limit: number;
			offset?: number;
			cursor?: string;
		},
	): Promise<{ items: CatalogHandout[]; nextCursor: string | null }> {
		const module = await this.repo.findModuleById(moduleId);
		if (!module) {
			throw new ModuleNotFoundError();
		}
		return this.repo.listHandoutsByModuleId(moduleId, options);
	}
}
