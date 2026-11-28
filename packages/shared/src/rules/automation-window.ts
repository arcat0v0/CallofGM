import { z } from "zod";

export const AutomationWindowPrompt = z.object({
	id: z.string().min(1),
	characterId: z.string().min(1),
	label: z.string().min(1),
	expiresAt: z.number().int().nonnegative(),
});
export type AutomationWindowPrompt = z.infer<typeof AutomationWindowPrompt>;

export const AutomationWindow = AutomationWindowPrompt.extend({
	kind: z.string().min(1),
	data: z.json(),
});
export type AutomationWindow = z.infer<typeof AutomationWindow>;

export const AutomationWindowResponse = z.object({ id: z.string().min(1), accept: z.boolean() });
export const AUTOMATION_RESPONSE_ACTION = "automation-window-respond";
export const AUTOMATION_PROMPT_MS = 10_000;
