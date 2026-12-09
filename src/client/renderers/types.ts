import type { Controller } from '../game/controller.ts';

export interface RenderContext { reducedMotion: boolean; highContrast: boolean; notify(text: string): void }

/** A renderer binds one GameDefinition to the DOM: draws state and turns input into actions. Never rules. */
export interface GameRenderer {
  mount(el: HTMLElement, ctl: Controller, ctx: RenderContext): () => void;
}
