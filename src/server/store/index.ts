import "server-only";
import { config } from "../config";
import { LocalStore } from "./local";
import { SupabaseStore } from "./supabase";
import type { Store } from "./types";

let store: Store | null = null;

export function getStore(): Store {
  store ??= config.backend() === "supabase" ? new SupabaseStore() : new LocalStore();
  return store;
}

export type { Store } from "./types";
