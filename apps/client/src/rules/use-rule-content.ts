import { useEffect, useState } from "react";
import type { RuleComponent } from "./types";

export function useRuleContent(rule: RuleComponent | null | undefined) {
	const prepare = rule?.prepareContent;
	const [prepared, setPrepared] = useState<typeof prepare>(undefined);
	useEffect(() => {
		if (!prepare) return;
		let active = true;
		void prepare().then(() => {
			if (active) setPrepared(() => prepare);
		});
		return () => {
			active = false;
		};
	}, [prepare]);
	return !prepare || prepared === prepare;
}
