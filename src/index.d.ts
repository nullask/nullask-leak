export type Kind = "secret" | "identity" | "wallet" | "token" | "amount" | "side" | "time" | "chain" | "plan";
export interface Find { kind: Kind; value: string }
export interface Span extends Find { start: number; end: number }
export interface Report { rpc: boolean; spans: Span[]; finds: Find[]; score: number }
export interface RpcCall { method: string; params?: unknown[]; [key: string]: unknown }

export declare const kinds: Record<Kind, { name: string; points: number; code?: string }>;
/** Each piece of the text that shows something, in order. */
export declare function scan(text: string): Span[];
/** The JSON-RPC calls in the text: one object, one batch, or one object on each line of a log. */
export declare function rpcCalls(text: string): RpcCall[];
/** What one request shows. The score is 0 to 100. */
export declare function report(text: string): Report;
/** One sentence about the score. */
export declare function verdict(score: number): string;
