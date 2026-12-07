import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Photo objects stay in a private bucket; the app checks team access before serving them. */
export interface StoredObject {
  bytes: ArrayBuffer;
  contentType: string;
}

export interface ImageStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
  deleteMany(keys: string[]): Promise<void>;
}

let client: SupabaseClient | null = null;
let verifiedBucket: Promise<void> | null = null;

async function storage() {
  const url = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET;
  if (!url || !secret || !bucket) {
    throw new Error("Supabase Storage configuration is incomplete");
  }
  client ??= createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  verifiedBucket ??= client.storage.getBucket(bucket).then(({ data, error }) => {
    if (error || !data || data.public) {
      throw new Error("Photo storage bucket must exist and be private", { cause: error });
    }
  }).catch((error) => {
    verifiedBucket = null;
    throw error;
  });
  await verifiedBucket;
  return client.storage.from(bucket);
}

export async function verifyImageStorageConfiguration(): Promise<void> {
  await storage();
}

function objectMime(key: string, received: string): string {
  if (["image/jpeg", "image/png", "image/webp"].includes(received)) return received;
  if (/\.jpe?g$/i.test(key)) return "image/jpeg";
  if (/\.png$/i.test(key)) return "image/png";
  if (/\.webp$/i.test(key)) return "image/webp";
  return "application/octet-stream";
}

export const imageStorage: ImageStorage = {
  async put(key, bytes, contentType) {
    const { error } = await (await storage()).upload(key, bytes, {
      contentType,
      cacheControl: "0",
      upsert: false,
    });
    if (error) throw new Error("Private photo upload failed", { cause: error });
  },

  async get(key) {
    const { data, error } = await (await storage()).download(key);
    if (error) {
      const status = "statusCode" in error ? String(error.statusCode) : "";
      if (status === "404") return null;
      throw new Error("Private photo read failed", { cause: error });
    }
    return {
      bytes: await data.arrayBuffer(),
      contentType: objectMime(key, data.type),
    };
  },

  async delete(key) {
    const { error } = await (await storage()).remove([key]);
    if (error) throw new Error("Private photo deletion failed", { cause: error });
  },

  async deleteMany(keys) {
    if (!keys.length) return;
    const { error } = await (await storage()).remove(keys);
    if (error) throw new Error("Private photo deletion failed", { cause: error });
  },
};
