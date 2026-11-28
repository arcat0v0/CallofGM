import { toast } from "sonner";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { getRuleComponent } from "@/rules/registry";

export function sendRuleDiceCommand(
	ruleId: string | null,
	characterId: string | undefined,
	text: string,
) {
	const parse = getRuleComponent(ruleId)?.parseDiceCommand;
	if (!parse) return undefined;
	try {
		const command = parse(text);
		if (!command) return undefined;
		if (!characterId) {
			toast.error(t("dice.commandCharacterRequired"));
			return null;
		}
		const sent =
			command.kind === "check"
				? sendSessionCommand("check:perform", {
						characterId,
						skillKey: command.skillKey,
						options: command.options,
					})
				: sendSessionCommand("rule:action", {
						characterId,
						action: command.action,
						input: command.input,
					});
		if (!sent) toast.error(t("chat.notConnected"));
		return sent || null;
	} catch {
		toast.error(t("dice.commandInvalid"));
		return null;
	}
}
