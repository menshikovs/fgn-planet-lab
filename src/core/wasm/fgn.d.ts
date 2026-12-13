/* tslint:disable */
/* eslint-disable */

export class Cache {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    clone_cache(): Cache;
    coordinates(): Float64Array;
    rebuild(): void;
    reset(point: Float64Array): void;
    retained_bytes(): number;
    update(axis: number, value: number): void;
    update_many(axes: Uint32Array, values: Float64Array): void;
    value(): number;
}

export class CacheBatch {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    rebuild_all(): void;
    retained_bytes(): number;
    update(axis: number, values: Float64Array): Float64Array;
}

export class GradientBaseline {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Positive-radius vertices for the last Simplex batch.
     */
    active_counts(): Uint8Array;
    batch(points: Float64Array, dimension: number): Float64Array;
    batch_repeated(points: Float64Array, dimension: number, trials: number): Float64Array;
    constructor(algorithm: string, seed: string);
}

export function OctonionNoise(seed: string): Sampler;

export function QuaternionNoise(seed: string, rank: number): Sampler;

export class Sampler {
    free(): void;
    [Symbol.dispose](): void;
    batch(points: Float64Array, dimension: number): Float64Array;
    batch_repeated(points: Float64Array, dimension: number, trials: number): Float64Array;
    cache(point: Float64Array): Cache;
    cache_batch(points: Float64Array, dimension: number): CacheBatch;
    gradient(point: Float64Array): Float64Array;
    gradient_batch(points: Float64Array, dimension: number): Float64Array;
    constructor(model: string, seed: string, rank: number);
    sample(point: Float64Array): number;
}

export function ScalarNoise(seed: string, rank: number): Sampler;

export function copy_f64(input: Float64Array): Float64Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly OctonionNoise: (a: number, b: number) => [number, number, number];
    readonly QuaternionNoise: (a: number, b: number, c: number) => [number, number, number];
    readonly ScalarNoise: (a: number, b: number, c: number) => [number, number, number];
    readonly __wbg_cache_free: (a: number, b: number) => void;
    readonly __wbg_cachebatch_free: (a: number, b: number) => void;
    readonly __wbg_gradientbaseline_free: (a: number, b: number) => void;
    readonly __wbg_sampler_free: (a: number, b: number) => void;
    readonly cache_clone_cache: (a: number) => number;
    readonly cache_coordinates: (a: number) => [number, number];
    readonly cache_rebuild: (a: number) => void;
    readonly cache_reset: (a: number, b: number, c: number) => [number, number];
    readonly cache_retained_bytes: (a: number) => number;
    readonly cache_update: (a: number, b: number, c: number) => [number, number];
    readonly cache_update_many: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly cache_value: (a: number) => number;
    readonly cachebatch_rebuild_all: (a: number) => void;
    readonly cachebatch_retained_bytes: (a: number) => number;
    readonly cachebatch_update: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly copy_f64: (a: number, b: number) => [number, number];
    readonly gradientbaseline_active_counts: (a: number) => [number, number];
    readonly gradientbaseline_batch: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly gradientbaseline_batch_repeated: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly gradientbaseline_new: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly sampler_batch: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly sampler_batch_repeated: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly sampler_cache: (a: number, b: number, c: number) => [number, number, number];
    readonly sampler_cache_batch: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly sampler_gradient: (a: number, b: number, c: number) => [number, number, number, number];
    readonly sampler_gradient_batch: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly sampler_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly sampler_sample: (a: number, b: number, c: number) => [number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
