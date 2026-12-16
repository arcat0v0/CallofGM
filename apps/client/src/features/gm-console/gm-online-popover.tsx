import { ShieldBan, Users, UserX } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { BanPlayerDialog } from "@/features/gm-admin/dialogs/ban-player-dialog";
import { PresenceList } from "@/features/session-live/presence-list";
import { t } from "@/i18n";
import { formatClock } from "@/lib/format";
import { sendSessionCommand } from "@/lib/session-socket";
import { usePlayStore } from "@/stores/play-store";

function GmOnlinePopover() {
	const presence = usePlayStore((state) => state.presence);
	const kickedPlayers = usePlayStore((state) => state.kickedPlayers);
	const characters = usePlayStore((state) => state.characters);
	const [banTargetKey, setBanTargetKey] = useState<string | null>(null);
	const banTarget = presence.find(
		(player) => `${player.holderKind}:${player.holderId}` === banTargetKey,
	);
	const banName =
		banTarget?.displayName ??
		characters.find(
			(character) => character.characterId === banTarget?.characterId,
		)?.name ??
		t("common.player");

	return (
		<>
			<Popover>
				<PopoverTrigger asChild>
					<Button
						type="button"
						variant="tertiary"
						size="sm"
						aria-label={t("gm.workbench.onlineCount", {
							count: presence.length,
						})}
						className="bg-md-surface-container-low text-md-tertiary data-[state=open]:bg-md-secondary-container data-[state=open]:text-md-on-secondary-container border border-md-outline-variant/50 h-9 gap-1 rounded-full px-2.5 sm:px-3 lg:h-10 lg:gap-1 lg:px-2.5 2xl:gap-2 2xl:px-3.5"
					>
						<Users className="size-4" />
						<span className="hidden sm:inline lg:hidden 2xl:inline">
							{t("gm.workbench.onlineCount", { count: presence.length })}
						</span>
						<span className="font-mono text-label-medium tabular-nums sm:hidden lg:inline 2xl:hidden">
							{presence.length}
						</span>
					</Button>
				</PopoverTrigger>
				<PopoverContent
					align="end"
					className="bg-md-surface-container-low w-[min(20rem,calc(100vw-1.5rem))] p-0"
				>
					<div className="flex max-h-[min(60dvh,380px)] flex-col">
						<p className="text-md-tertiary text-label-medium-emph px-4 pt-4 pb-2">
							{t("chat.presenceTitle", { count: presence.length })}
						</p>
						<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
							<PresenceList
								players={presence}
								characters={characters}
								showAvatar={false}
								rowClassName="hover:bg-md-on-surface/8"
								renderActions={(player, name) => (
									<>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											className="text-danger-soft-foreground size-7 shrink-0"
											aria-label={t("gm.console.kickAria", { name })}
											title={t("gm.console.kick")}
											onClick={() =>
												sendSessionCommand("player:kick", {
													holderKind: player.holderKind,
													holderId: player.holderId,
												})
											}
										>
											<UserX className="size-3.5" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											className="text-md-on-surface-variant size-7 shrink-0"
											aria-label={t("gm.console.banAria", { name })}
											title={t("gm.console.ban")}
											onClick={() =>
												setBanTargetKey(
													`${player.holderKind}:${player.holderId}`,
												)
											}
										>
											<ShieldBan className="size-3.5" />
										</Button>
									</>
								)}
							/>
						</div>
						{kickedPlayers.length > 0 ? (
							<div className="border-separator-secondary border-t px-2 pt-2 pb-3">
								<p className="text-label-medium-emph px-2 pb-1">
									{t("gm.console.kickedTitle", { count: kickedPlayers.length })}
								</p>
								<div className="flex max-h-32 flex-col gap-1 overflow-y-auto">
									{kickedPlayers.map((kicked) => {
										const name = kicked.displayName ?? t("common.player");
										return (
											<div
												key={`${kicked.holderKind}:${kicked.holderId}`}
												className="flex items-center gap-2 rounded-lg px-2 py-1"
											>
												<span className="min-w-0 flex-1 truncate text-label-medium">
													{name}
												</span>
												<span className="text-md-on-surface-variant text-label-small">
													{formatClock(kicked.createdAt)}
												</span>
												<Button
													type="button"
													size="xs"
													variant="accentSoft"
													className="h-7 px-2 text-label-small"
													onClick={() =>
														sendSessionCommand("player:unkick", {
															holderKind: kicked.holderKind,
															holderId: kicked.holderId,
														})
													}
												>
													{t("gm.console.unkick")}
												</Button>
											</div>
										);
									})}
								</div>
							</div>
						) : null}
					</div>
				</PopoverContent>
			</Popover>
			<BanPlayerDialog
				open={banTargetKey !== null}
				onOpenChange={(open) => {
					if (!open) {
						setBanTargetKey(null);
					}
				}}
				playerName={banName}
				roleLabel={
					banTarget?.role === "ob" ? t("common.ob") : t("common.player")
				}
				defaultFingerprintHash=""
				onBan={(input) => {
					sendSessionCommand("player:ban", {
						...(banTarget?.holderKind === "user"
							? { userId: banTarget.holderId }
							: {}),
						reason: input.reason,
						...(input.durationSeconds
							? { durationSeconds: input.durationSeconds }
							: {}),
					});
				}}
			/>
		</>
	);
}

export { GmOnlinePopover };
