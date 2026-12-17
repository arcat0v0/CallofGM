import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FiveEBitsDnd5eImporter, FoundryDnd5eImporter } from "@/rules/dnd5e/content-import";
import { FiveEBitsDnd5rImporter, FoundryDnd5rImporter } from "@/rules/dnd5r/content-import";
import { type AppConfig, loadConfig } from "@/config/app-config";
import {
	type ContentAssetStore,
	ContentImporterRegistry,
	type ContentPackRepository,
	DrizzleContentPackRepository,
	FsContentAssetStore,
	NativeCogmpackImporter,
	InstallContentPackUseCase,
	readBundledContentManifest,
	readBundledContentPack,
} from "@/modules/content-packs";
import { DrizzleTrashRepository, type TrashRepository } from "@/modules/admin";
import {
	type CatalogRepository,
	DrizzleCatalogRepository,
} from "@/modules/catalog";
import {
	type CharactersRepository,
	DrizzleCharactersRepository,
} from "@/modules/characters";
import {
	createAuthPlugin,
	DrizzleIdentityRepository,
	type IdentityRepository,
} from "@/modules/identity";
import {
	DrizzleMapsRepository,
	MapTempChannel,
	type MapsRepositoryFactory,
} from "@/modules/maps";
import {
	type AudioCoverExtractor,
	CleanupExpiredPendingUploadsUseCase,
	DrizzleMediaRepository,
	ExtractAudioCoverUseCase,
	LocalMediaStorage,
	MediaFileCleaner,
	type MediaImageProcessor,
	SharpAudioCoverSanitizer,
	SharpImageProcessor,
	type MediaRepository,
	type MediaStorage,
} from "@/modules/media";
import {
	DrizzleModerationRepository,
	type ModerationRepository,
} from "@/modules/moderation";
import {
	DrizzleMusicTrackAccessRepository,
	type MusicService,
	type MusicTrackAccessRepository,
	OfficialMusicService,
} from "@/modules/music";
import {
	BuildSessionSnapshotUseCase,
	type CommandHandler,
	ConnectionRegistry,
	DrizzleActiveClaimLookup,
	DrizzleVoiceSessionStore,
	EventRingBuffer,
	PresenceService,
	SessionCommandExecutor,
	SessionEventBus,
	SessionHistoryRecorder,
	VoiceService,
} from "@/modules/realtime";
import {
	DrizzleUserPreferencesRepository,
	type UserPreferencesRepository,
} from "@/modules/preferences";
import {
	DrizzleSessionsRepository,
	type SessionsRepository,
} from "@/modules/sessions";
import {
	DrizzleSiteSettingsRepository,
	SiteSettingsService,
	StorageMigrationService,
} from "@/modules/site-settings";
import {
	DrizzleTemplatesRepository,
	type TemplatesRepository,
} from "@/modules/templates";
import {
	DrizzleThemeMetadataRepository,
	DrizzleThemeUsageRepository,
	type ThemeMetadataRepository,
	ThemeRegistry,
	type ThemeUsageRepository,
} from "@/modules/themes";
import {
	DrizzleUiSettingsRepository,
	GetUiSettingsUseCase,
	type UiSettingsRepository,
	UpdateUiSettingsUseCase,
} from "@/modules/ui-settings";
import { createDb, type DbClient, type DbContext } from "@/platform/db/client";
import {
	DrizzleTransactionRunner,
	type TransactionRunner,
} from "@/platform/db/transaction";
import {
	type Clock,
	type IdGenerator,
	type RandomSource,
	SecureRandomSource,
	SystemClock,
	UuidGenerator,
} from "@/platform/ports";
import { HttpLimits } from "@/platform/security/http-limits";
import { SecretBox } from "@/platform/security/secret-box";
import { Coc7eRuleSystem } from "@/rules/coc7e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import { Dnd5rChmImporter } from "@/rules/dnd5r/content-import/chm";
import { DaggerheartRuleSystem } from "@/rules/daggerheart";
import { DaggerheartSrdImporter } from "@/rules/daggerheart/importers";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { RuleRegistry } from "@/rules/registry";
import { StartupService } from "./startup";

const CURSOR_SETTING_TTL_MS = 3_000;

export class Container {
	readonly config: AppConfig;
	readonly dbContext: DbContext;
	readonly db: DbClient;
	readonly transactionRunner: TransactionRunner;
	readonly clock: Clock;
	readonly idGenerator: IdGenerator;
	readonly randomSource: RandomSource;
	readonly startupService: StartupService;
	readonly ruleRegistry: RuleRegistry;
	readonly httpLimits: HttpLimits;
	readonly secretBox: SecretBox;
	readonly themeRegistry: ThemeRegistry;

	readonly identityRepo: IdentityRepository;
	readonly authPlugin: ReturnType<typeof createAuthPlugin>;
	readonly sessionsRepo: SessionsRepository;
	readonly charactersRepo: CharactersRepository;
	readonly catalogRepo: CatalogRepository;
	readonly moderationRepo: ModerationRepository;
	readonly templatesRepo: TemplatesRepository;
	readonly uiSettingsRepo: UiSettingsRepository;
	readonly userPreferencesRepo: UserPreferencesRepository;
	readonly siteSettingsRepo: DrizzleSiteSettingsRepository;
	readonly siteSettings: SiteSettingsService;
	readonly storageMigration: StorageMigrationService;
	readonly mediaStorage: MediaStorage;
	readonly mediaImageProcessor: MediaImageProcessor;
	readonly audioCoverExtractor: AudioCoverExtractor;
	readonly mediaFileCleaner: MediaFileCleaner;
	readonly mediaRepo: MediaRepository;
	readonly musicTrackAccessRepo: MusicTrackAccessRepository;
	readonly trashRepo: TrashRepository;
	readonly themeUsageRepo: ThemeUsageRepository;
	readonly contentPackRepo: ContentPackRepository;
	readonly contentAssetStore: ContentAssetStore;
	readonly contentImporters: ContentImporterRegistry;
	readonly requiredContentPacks: ReadonlySet<string> = new Set(["dnd5r-srd", "dnd5e-srd"]);
	readonly bundledContentPacks: ReadonlyMap<string, string> = new Map([
		["dnd5r-srd", fileURLToPath(new URL("../../content/dnd5r-srd/", import.meta.url))],
		["dnd5e-srd", fileURLToPath(new URL("../../content/dnd5e-srd/", import.meta.url))],
		...["dnd5r-srd-zh-llm", "dnd5e-srd-zh-llm"].flatMap((id) => {
			const directory = new URL("../../content/" + id + "/", import.meta.url);
			return existsSync(new URL("manifest.json", directory))
				? [[id, fileURLToPath(directory)] as const]
				: [];
		}),
	]);
	readonly themeMetadataRepo: ThemeMetadataRepository;

	readonly musicService: MusicService;
	readonly connectionRegistry: ConnectionRegistry;
	readonly eventRingBuffer: EventRingBuffer;
	readonly voiceService: VoiceService;
	readonly presenceService: PresenceService;
	readonly historyRecorder: SessionHistoryRecorder;
	readonly sessionEventBus: SessionEventBus;
	readonly sessionCommandExecutor: SessionCommandExecutor;
	readonly snapshotBuilder: BuildSessionSnapshotUseCase;
	readonly mapsRepoFactory: MapsRepositoryFactory;
	readonly mapTempChannel: MapTempChannel;

	constructor(
		commandHandlers: CommandHandler[] = [],
		overrides: {
			config?: AppConfig;
			clock?: Clock;
			idGenerator?: IdGenerator;
			randomSource?: RandomSource;
			httpLimits?: HttpLimits;
			musicService?: MusicService;
			secretBox?: SecretBox;
			fetchImpl?: typeof fetch;
			mediaImageProcessor?: MediaImageProcessor;
		} = {},
	) {
		this.config = overrides.config ?? loadConfig();
		this.dbContext = createDb(this.config.databaseUrl);
		this.db = this.dbContext.db;
		this.identityRepo = new DrizzleIdentityRepository(this.db);
		this.authPlugin = createAuthPlugin(this.identityRepo);
		this.sessionsRepo = new DrizzleSessionsRepository(this.db);
		this.charactersRepo = new DrizzleCharactersRepository(this.db);
		this.catalogRepo = new DrizzleCatalogRepository(this.db);
		this.moderationRepo = new DrizzleModerationRepository(this.db);
		this.templatesRepo = new DrizzleTemplatesRepository(this.db);
		this.uiSettingsRepo = new DrizzleUiSettingsRepository(this.db);
		this.userPreferencesRepo = new DrizzleUserPreferencesRepository(this.db);
		this.siteSettingsRepo = new DrizzleSiteSettingsRepository(this.db);
		this.mediaStorage = new LocalMediaStorage(this.config.mediaDir);
		this.mediaImageProcessor =
			overrides.mediaImageProcessor ?? new SharpImageProcessor();
		this.mediaRepo = new DrizzleMediaRepository(this.db);
		this.musicTrackAccessRepo = new DrizzleMusicTrackAccessRepository(this.db);
		this.trashRepo = new DrizzleTrashRepository(this.db);
		this.themeUsageRepo = new DrizzleThemeUsageRepository(this.db);
		this.contentPackRepo = new DrizzleContentPackRepository(this.db);
		this.contentAssetStore = new FsContentAssetStore(
			this.config.contentPacksDir,
		);
		this.contentImporters = new ContentImporterRegistry();
		this.contentImporters.register(new NativeCogmpackImporter());
		this.contentImporters.register(new DaggerheartSrdImporter());
		this.contentImporters.register(new FoundryDnd5eImporter());
		this.contentImporters.register(new FiveEBitsDnd5eImporter());
		this.contentImporters.register(new Dnd5rChmImporter(() => readBundledContentPack(this.bundledContentPacks.get("dnd5r-srd")!)));
		this.contentImporters.register(new FoundryDnd5rImporter());
		this.contentImporters.register(new FiveEBitsDnd5rImporter());
		this.themeMetadataRepo = new DrizzleThemeMetadataRepository(this.db);
		this.transactionRunner = new DrizzleTransactionRunner(this.db);
		this.clock = overrides.clock ?? new SystemClock();
		this.idGenerator = overrides.idGenerator ?? new UuidGenerator();
		this.randomSource = overrides.randomSource ?? new SecureRandomSource();
		this.httpLimits = overrides.httpLimits ?? new HttpLimits();
		this.secretBox =
			overrides.secretBox ??
			new SecretBox({
				databaseUrl: this.config.databaseUrl,
				envSecret: process.env.COGM_SETTINGS_SECRET,
			});

		let themeRegistryRef: ThemeRegistry | null = null;
		this.siteSettings = new SiteSettingsService(
			this.config,
			this.siteSettingsRepo,
			this.secretBox,
			this.httpLimits,
			this.clock,
			{
				getGmThemeId: async () => {
					if (!themeRegistryRef) return null;
					const result = await new GetUiSettingsUseCase(
						this.uiSettingsRepo,
						themeRegistryRef,
					).execute();
					return result.gmThemeId;
				},
				setGmThemeId: async (gmThemeId) => {
					if (!themeRegistryRef) return null;
					const result = await new UpdateUiSettingsUseCase(
						this.uiSettingsRepo,
						themeRegistryRef,
						this.clock,
					).execute({ gmThemeId });
					return result.gmThemeId;
				},
			},
			overrides.fetchImpl,
		);

		this.themeRegistry = new ThemeRegistry(
			this.config.themesDir,
			this.clock,
			this.themeMetadataRepo,
			this.siteSettings,
		);
		themeRegistryRef = this.themeRegistry;

		this.mediaFileCleaner = new MediaFileCleaner(
			this.mediaStorage,
			this.siteSettings,
		);

		this.audioCoverExtractor = new ExtractAudioCoverUseCase(
			this.mediaRepo,
			this.mediaStorage,
			this.siteSettings,
			new SharpAudioCoverSanitizer(),
			this.idGenerator,
			this.clock,
			this.mediaImageProcessor,
		);

		this.storageMigration = new StorageMigrationService(
			this.siteSettings,
			this.mediaStorage,
			this.siteSettingsRepo,
			this.themeRegistry,
			this.clock,
		);

		const cleanupPendingUploads = new CleanupExpiredPendingUploadsUseCase(
			this.mediaRepo,
			this.siteSettings,
			this.clock,
		);

		const dndRule = new Dnd5rRuleSystem();
		const legacyDndRule = new Dnd5eRuleSystem();
		this.startupService = new StartupService(
			this.dbContext.sqlite,
			this.db,
			this.config.databaseUrl,
			{
				onMigrated: async () => {
					await this.siteSettings.loadFromDb();
					const install = new InstallContentPackUseCase(this.ruleRegistry, this.contentPackRepo, this.contentAssetStore, this.clock);
					for (const id of this.requiredContentPacks) {
						const directory = this.bundledContentPacks.get(id);
						if (!directory) throw new Error("Missing required bundled content directory: " + id);
						const manifest = await readBundledContentManifest(directory);
						const current = await this.contentPackRepo.findPack(id);
						if (!current || Bun.semver.order(manifest.version, current.manifest.version) > 0) {
							await install.execute({ converted: await readBundledContentPack(directory), installedBy: null });
						}
						if (current && !current.enabled) await this.contentPackRepo.setEnabled(id, true);
					}
					dndRule.loadCatalog(await this.contentPackRepo.listPackEntries("dnd5r-srd"));
					legacyDndRule.loadCatalog(await this.contentPackRepo.listPackEntries("dnd5e-srd"));
				},
				onPeriodicMaintenance: async () => {
					await cleanupPendingUploads.execute();
				},
			},
		);

		this.musicService = overrides.musicService ?? new OfficialMusicService();
		this.ruleRegistry = new RuleRegistry();
		this.ruleRegistry.register(new Coc7eRuleSystem());
		this.ruleRegistry.register(dndRule);
		this.ruleRegistry.register(new DaggerheartRuleSystem(async ({ packId, entryId }) => {
			const pack = await this.contentPackRepo.findPack(packId);
			if (!pack?.enabled || pack.ruleId !== "daggerheart" || pack.manifest.kind !== "content") return null;
			return this.contentPackRepo.findEntry(packId, entryId);
		}));
		this.ruleRegistry.register(legacyDndRule);

		this.connectionRegistry = new ConnectionRegistry(
			new DrizzleActiveClaimLookup(this.db),
		);
		this.voiceService = new VoiceService(
			new DrizzleVoiceSessionStore(this.db),
			this.connectionRegistry,
			() => this.siteSettings.getVoiceConfig(),
		);
		this.eventRingBuffer = new EventRingBuffer();
		this.presenceService = new PresenceService(
			this.db,
			this.connectionRegistry,
		);
		this.historyRecorder = new SessionHistoryRecorder(
			this.idGenerator,
			this.clock,
		);
		this.sessionEventBus = new SessionEventBus(
			this.db,
			this.transactionRunner,
			this.eventRingBuffer,
			this.connectionRegistry,
			this.clock,
			this.idGenerator,
			this.historyRecorder,
			this.voiceService,
		);
		this.sessionCommandExecutor = new SessionCommandExecutor(
			this.db,
			this.transactionRunner,
			this.sessionEventBus,
			this.presenceService,
			this.connectionRegistry,
			this.clock,
			this.idGenerator,
			this.randomSource,
			this.historyRecorder,
			this.voiceService,
		);
		this.mapsRepoFactory = (tx) => new DrizzleMapsRepository(tx);
		this.mapTempChannel = new MapTempChannel(
			{
				broadcast: (sessionId, exceptConnectionId, message, options) =>
					this.connectionRegistry.sendToSessionExcept(
						sessionId,
						exceptConnectionId,
						message,
						options,
					),
			},
			this.mapTempSettings(),
		);
		this.connectionRegistry.onUnregister((conn) =>
			this.mapTempChannel.forgetConnection(conn.connectionId),
		);
		this.sessionCommandExecutor.registerHandlers(commandHandlers);
		this.snapshotBuilder = new BuildSessionSnapshotUseCase(
			this.db,
			this.ruleRegistry,
			this.presenceService,
		);
	}

	/** 地图临时通道的服务端权威校验（共享光标短缓存 + 共享目标实时校验） */
	private mapTempSettings() {
		const cache = new Map<string, { value: boolean; at: number }>();
		return {
			shareCursors: async (sessionId: string): Promise<boolean> => {
				const cached = cache.get(sessionId);
				const now = Date.now();
				if (cached && now - cached.at < CURSOR_SETTING_TTL_MS) {
					return cached.value;
				}
				const session = await this.sessionsRepo.findSessionById(sessionId);
				const value = session ? session.shareCursors === 1 : false;
				cache.set(sessionId, { value, at: now });
				return value;
			},
			authorizeSharedTargets: async ({
				sessionId,
				sceneId,
				connection,
				tokenIds,
			}: {
				sessionId: string;
				sceneId: string;
				connection: {
					holderKey: string;
					isGm: boolean;
					seatRole: "pc" | "ob" | null;
				};
				tokenIds: readonly string[];
			}) => {
				const session = await this.sessionsRepo.findActiveSessionById(sessionId);
				if (
					!session ||
					session.status === "ended" ||
					session.currentSessionSceneId !== sceneId
				) {
					return { allowed: false, publicTokenIds: [] };
				}
				if (connection.isGm) {
					const gmUserId = connection.holderKey.startsWith("gm:")
						? connection.holderKey.slice(3)
						: null;
					if (!gmUserId || session.ownerId !== gmUserId) {
						return { allowed: false, publicTokenIds: [] };
					}
				} else {
					if (
						connection.seatRole !== "pc" ||
						!connection.holderKey.startsWith("user:")
					) {
						return { allowed: false, publicTokenIds: [] };
					}
					const userId = connection.holderKey.slice(5);
					if (!userId) {
						return { allowed: false, publicTokenIds: [] };
					}
					const holder = {
						holderKind: "user" as const,
						userId,
						playerId: null,
					};
					const [claim, kick] = await Promise.all([
						this.sessionsRepo.findActiveClaimByHolder(sessionId, holder),
						this.sessionsRepo.findActiveSessionKick(sessionId, holder),
					]);
					if (kick || !claim || claim.role !== "pc") {
						return { allowed: false, publicTokenIds: [] };
					}
				}
				const uniqueIds = [...new Set(tokenIds)];
				if (uniqueIds.length === 0) {
					return { allowed: true, publicTokenIds: [] };
				}
				const mapsRepo = this.mapsRepoFactory(this.db);
				const scene = await mapsRepo.findSessionScene(sessionId, sceneId);
				if (!scene) {
					return { allowed: false, publicTokenIds: [] };
				}
				const docs = await mapsRepo.findDocs(
					{ kind: "session", id: scene.id },
					"tokens",
					uniqueIds,
				);
				const publicSet = new Set(
					docs.filter((doc) => !doc.hidden).map((doc) => doc.id),
				);
				return {
					allowed: true,
					publicTokenIds: uniqueIds.filter((id) => publicSet.has(id)),
				};
			},
		};
	}
}
