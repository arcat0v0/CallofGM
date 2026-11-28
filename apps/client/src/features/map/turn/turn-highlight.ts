import { Observable } from "../scene-tools/settings";

/**
 * 当前行动者的 token 高亮集合。回合追踪器（React 侧）写入，token 渲染器订阅并给对应 token 画高亮环。
 * 与引擎的「选中 / 目标」相互独立：它只反映回合顺序，不参与选择与权限。
 */
export class TurnHighlight extends Observable {
	private members: ReadonlySet<string> = new Set();

	get ids(): ReadonlySet<string> {
		return this.members;
	}

	has(id: string): boolean {
		return this.members.has(id);
	}

	/** 替换高亮集合；内容没有变化时不通知。返回是否发生了变化 */
	set(ids: Iterable<string>): boolean {
		const next = new Set(ids);
		if (
			next.size === this.members.size &&
			[...next].every((id) => this.members.has(id))
		) {
			return false;
		}
		this.members = next;
		this.changed();
		return true;
	}
}
