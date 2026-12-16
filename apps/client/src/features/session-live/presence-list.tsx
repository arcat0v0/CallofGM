import type { OnlinePlayerDto, SnapshotCharacter } from "@cogm/shared";
import type { ReactNode } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

function PresenceList({
	players,
	characters,
	showAvatar = true,
	renderActions,
	className,
	rowClassName,
	emptyLabel,
}: {
	players: OnlinePlayerDto[];
	characters: SnapshotCharacter[];
	showAvatar?: boolean;
	renderActions?: (player: OnlinePlayerDto, name: string) => ReactNode;
	className?: string;
	rowClassName?: string;
	emptyLabel?: string;
}) {
	if (players.length === 0) {
		return (
			<p
				className={cn(
					"text-md-on-surface-variant px-2 py-1 text-label-small",
					className,
				)}
			>
				{emptyLabel ?? t("chat.noPresence")}
			</p>
		);
	}

	return (
		<div className={cn("flex flex-col", className)}>
			{players.map((player) => {
				const character = characters.find(
					(item) => item.characterId === player.characterId,
				);
				const name =
					player.displayName ??
					character?.name ??
					t(player.role === "ob" ? "common.spectator" : "common.player");
				return (
					<div
						key={`${player.holderKind}:${player.holderId}`}
						className={cn(
							"flex items-center gap-2 rounded-lg px-2 py-1.5",
							rowClassName,
						)}
					>
						{showAvatar ? (
							<Avatar size="sm" className="bg-default size-7 shrink-0">
								<AvatarFallback className="text-foreground text-label-small">
									{initialsOf(name)}
								</AvatarFallback>
							</Avatar>
						) : null}
						<div className="min-w-0 flex-1">
							<p className="truncate text-label-medium">{name}</p>
							{character && character.name !== name ? (
								<p className="truncate text-label-small text-md-on-surface-variant">
									{character.name}
								</p>
							) : null}
						</div>
						<Badge
							variant="soft"
							size="sm"
							className="bg-md-tertiary-container text-md-on-tertiary-container shrink-0"
						>
							{player.role === "ob" ? t("common.ob") : t("common.pc")}
						</Badge>
						{renderActions?.(player, name)}
					</div>
				);
			})}
		</div>
	);
}

export { PresenceList };
