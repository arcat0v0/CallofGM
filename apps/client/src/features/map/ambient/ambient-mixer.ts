export interface AmbientSoundHandle {
	play(): unknown;
	volume(): number;
	fade(from: number, to: number, duration: number): unknown;
	unload(): unknown;
}

type Voice = { handle: AmbientSoundHandle; assetId: string; gain: number; timer?: ReturnType<typeof setTimeout> };

export class AmbientMixer {
	private readonly voices = new Map<string, Voice>();

	constructor(private readonly open: (assetId: string) => AmbientSoundHandle, private readonly fadeMs = 180) {}

	update(sources: readonly { id: string; assetId: string; gain: number }[], mix: number): void {
		const active = new Set<string>();
		for (const source of sources) {
			const gain = source.gain * mix;
			if (!(gain > 0)) continue;
			active.add(source.id);
			let voice = this.voices.get(source.id);
			if (voice?.assetId !== source.assetId) {
				if (voice) this.stop(voice);
				const handle = this.open(source.assetId);
				voice = { handle, assetId: source.assetId, gain: 0 };
				this.voices.set(source.id, voice);
				handle.play();
			}
			clearTimeout(voice.timer);
			voice.timer = undefined;
			if (voice.gain !== gain) {
				voice.handle.fade(voice.handle.volume(), gain, this.fadeMs);
				voice.gain = gain;
			}
		}
		for (const [id, voice] of this.voices) {
			if (active.has(id) || voice.timer !== undefined) continue;
			voice.handle.fade(voice.handle.volume(), 0, this.fadeMs);
			voice.gain = 0;
			voice.timer = setTimeout(() => {
				this.stop(voice);
				this.voices.delete(id);
			}, this.fadeMs + 20);
		}
	}

	clear(): void {
		for (const voice of this.voices.values()) this.stop(voice);
		this.voices.clear();
	}

	private stop(voice: Voice): void {
		clearTimeout(voice.timer);
		voice.handle.unload();
	}
}
