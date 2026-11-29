import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { showCommandError } from "@/stores/play-store";

export const toolLabel = (key: string) => t(`daggerheart.gm.${key}`);
export function sendTool(action: string, input: unknown, characterId?: string) {
	if (!sendSessionCommand("rule:action", { action, input, characterId }))
		showCommandError(t("chat.notConnected"));
}

export function SelectField({
	name,
	value,
	change,
	options,
}: {
	name: string;
	value: string;
	change(value: string): void;
	options: readonly (string | { id: string; title: string })[];
}) {
	return (
		<Select value={value} onValueChange={change}>
			<SelectTrigger aria-label={name}>
				<SelectValue placeholder={name} />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					{options.map((option) => {
						const id = typeof option === "string" ? option : option.id;
						return (
							<SelectItem key={id} value={id}>
								{typeof option === "string" ? toolLabel(option) : option.title}
							</SelectItem>
						);
					})}
				</SelectGroup>
			</SelectContent>
		</Select>
	);
}
