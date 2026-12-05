/** A Pi provider definition, as accepted by `ModelRuntime.registerProvider(id, config)`. */
export interface MagpieProvider {
	id: string;
	name: string;
	magpie: { base: string; account: string; label: string; multiAccount: boolean };
	[key: string]: unknown;
}

/** Optional account hooks a community plugin exposes (`auth.usage`, `auth.checkin`). */
export interface MagpieAccountFeatures {
	/** Pi provider id (`magpie-<id>` or `magpie-<id>@<slot>`). */
	providerId: string;
	name: string;
	usage: boolean;
	checkin: boolean;
}

export interface MagpieUsageWindow {
	name: string;
	/** Percent used (0–100, or >100 when overspent); `null` when the plugin did not report a share. */
	used: number | null;
	/** ISO-8601 reset timestamp, or `""` when unknown. */
	resetsAt: string;
	/** Seconds until reset when reported as a duration (`0` when absent). */
	resetSecs: number;
	/** Vendor-formatted summary such as `"120 / 500 credits"`. */
	display: string;
	amount: number;
	limit: number;
	unit: string;
	span: number;
	model: string;
	models: string[];
	notModels: string[];
	family: string;
	pool: string;
	aside: boolean;
	runsOutAt: string;
	runsOut: number;
	outlasts: number;
	credits: boolean;
	/** Remaining balance of a prepaid wallet with no limit, or `null` when absent. */
	balance: number | null;
}

export interface MagpieUsageResets {
	count: number;
	until: string;
	byWindow: boolean;
	fiveHour: number;
	weekly: number;
	team: boolean;
	each: { until: string; window: "" | "fiveHour" | "weekly" }[];
}

export interface MagpieAccountUsage {
	plan: string;
	until: string;
	renew: "" | "auto" | "off";
	balance: string;
	error: string;
	user: string;
	signIn: "" | "expired" | "kept" | "renewed";
	resets: MagpieUsageResets | null;
	windows: MagpieUsageWindow[];
}

export type MagpieCheckinOutcome = "claimed" | "done" | "ineligible" | "inactive" | "captcha" | "failed";

export interface MagpieCheckinResult {
	outcome: MagpieCheckinOutcome;
	credit: number;
	streak: number;
	message: string;
	/** ISO-8601 timestamp when the vendor's check-in day turns, or `""` when unknown. */
	until: string;
}

export interface MagpieHost {
	/** State directory in use (MAGPIE_PI_STATE or ~/.local/share/magpie-pi). */
	state: string;
	configPath: string;
	providers: MagpieProvider[];
	multiAccount: true;
	/** Re-read host accounts and models. Register returned definitions and remove stale providers. */
	listProviders(): Promise<MagpieProvider[]>;
	/** Build an extra provider (magpie-<id>@<slot>) before login; slot is [a-z0-9]{1,16}. */
	accountProvider(providerId: string): MagpieProvider;
	/** Delete this provider's host credential. Re-sync providers afterwards. */
	signOut(providerId: string): Promise<unknown>;
	/** Account capabilities (`usage`, `checkin`) of each configured plugin provider. */
	accounts(): MagpieAccountFeatures[];
	/** Read account usage for `providerId` (`magpie-<id>` or `magpie-<id>@<slot>`). Base providers require Pi auth; extras use host credentials. */
	usage(providerId: string, options?: { signal?: AbortSignal }): Promise<MagpieAccountUsage>;
	/** Run daily check-in for `providerId` (`magpie-<id>` or `magpie-<id>@<slot>`). Base providers require Pi auth; extras use host credentials. */
	checkin(providerId: string, options?: { signal?: AbortSignal }): Promise<MagpieCheckinResult>;
	/** Configuration or plugin-host problems; `providers` is empty when there are any. */
	errors: string[];
	/** Stop the plugin host. Safe to call more than once. */
	close(): Promise<void>;
}

export function untilText(iso: string, secs?: number, now?: number): string;
export function formatUsage(usage: MagpieAccountUsage, now?: number): string[];
export function formatCheckin(result: MagpieCheckinResult): string;

/** Also sets MAGPIE_PI_EMBEDDED=1: the Pi extension stays inactive in this process. */
export function startMagpie(options?: { state?: string; bun?: string; mirror?: string }): Promise<MagpieHost>;

export const MIN_SYSTEM_BUN: "1.3.14";
export function findBun(options?: {
 env?: Record<string, string | undefined>;
 platform?: NodeJS.Platform;
 home?: string;
 runner?: (file: string, args: string[], options: {timeout: number; windowsHide: boolean; maxBuffer: number}) => Promise<{stdout: string}>;
}): Promise<{path: string; version: string; compatible: boolean} | undefined>;
export const BUN_VERSION: string;
export const bunMirrors: Readonly<Record<"github" | "npmmirror" | "npmmirror-cdn", string>>;
export function bunDownloadBase(mirror?: string): string;
export function bunReady(options?: { state?: string }): Promise<boolean>;
export function prepareBun(options?: {
 state?: string;
 mirror?: string;
 onProgress?: (progress: { received: number; total?: number }) => void;
}): Promise<string>;

export function defaultState(): string;

export interface MagpiePluginEntry {
	spec?: string;
	target?: string;
	magpieManaged?: boolean;
}

export interface MagpieSearchResult {
	name: string;
	version: string;
	description?: string;
}

export class PluginManager {
	constructor(state: string, options?: { bun?: string; mirror?: string; fetcher?: typeof fetch; runner?: unknown });
	cleanup(): Promise<void>;
	search(query: string): Promise<MagpieSearchResult[]>;
	list(): Promise<MagpiePluginEntry[]>;
	/** `confirm` must resolve true for the change to happen; returns a status message. */
	mutate(action: "install" | "remove", input: string, confirm: (name: string) => Promise<boolean>): Promise<string>;
}

/** Validate a community package name with an optional exact version (aliases: cursor, workbuddy). */
export function parse(input: string): { name: string; version?: string };

export interface MagpieRemaining {
 fraction: number | null;
 balance: number | null;
 unit: string;
 onCredits: boolean;
 exhausted: boolean;
}
/** Remaining allowance in non-aside windows that count modelId. */
export function remaining(usage: MagpieAccountUsage, modelId: string): MagpieRemaining;
