import { daggerheart } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import {
	loadCharacterCatalog,
	type FindCatalogEntry,
} from "./character-creation";

export async function validateCharacterAdvancement(
	previous: daggerheart.CharacterSheet,
	submitted: daggerheart.CharacterSheet,
	findEntry: FindCatalogEntry,
) {
	const { advancementRequest, background, backgroundAnswers, connections } =
		submitted;
	const sheet = { ...previous, background, backgroundAnswers, connections };
	if (!advancementRequest) return sheet;
	try {
		const catalog =
			advancementRequest.action === "undo"
				? new Map()
				: await loadCharacterCatalog(
						[
							sheet.class,
							sheet.subclass,
							sheet.domainCards,
							advancementRequest.card,
							advancementRequest.exchange,
							advancementRequest.choices,
						],
						findEntry,
					);
		return daggerheart.CharacterSheet.parse(
			daggerheart.applyAdvancement(sheet, advancementRequest, catalog),
		);
	} catch (error) {
		throw new AppError(
			"VALIDATION_FAILED",
			error instanceof Error ? error.message : "人物升级无效",
			400,
		);
	}
}
