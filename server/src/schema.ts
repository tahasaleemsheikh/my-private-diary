import type { Db } from './db.ts';

/**
 * Idempotent migrations. Every statement can run again safely.
 * Nothing here can hold readable diary content: items and blobs are ciphertext from the device.
 */
const MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id              text PRIMARY KEY,
    email           text NOT NULL UNIQUE,
    auth_salt       bytea NOT NULL,
    auth_hash       bytea NOT NULL,
    kdf_salt        text NOT NULL,
    kdf_iterations  integer NOT NULL,
    key_iv          text NOT NULL,
    key_ct          text NOT NULL,
    rec_salt        text NOT NULL,
    rec_iterations  integer NOT NULL,
    rec_iv          text NOT NULL,
    rec_ct          text NOT NULL,
    rec_auth_salt   bytea NOT NULL,
    rec_auth_hash   bytea NOT NULL,
    created_at      bigint NOT NULL,
    trial_ends_at   bigint,
    premium_until   bigint,
    storage_used    bigint NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id            text PRIMARY KEY,
    user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash    bytea NOT NULL UNIQUE,
    device_name   text NOT NULL,
    created_at    bigint NOT NULL,
    last_used_at  bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`,
  `CREATE SEQUENCE IF NOT EXISTS item_seq`,
  `CREATE TABLE IF NOT EXISTS items (
    user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id          text NOT NULL,
    updated_at  bigint NOT NULL,
    tomb        boolean NOT NULL DEFAULT false,
    iv          text,
    ct          text,
    size        integer NOT NULL DEFAULT 0,
    seq         bigint NOT NULL,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS items_user_seq_idx ON items(user_id, seq)`,
  `CREATE TABLE IF NOT EXISTS blobs (
    user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id          text NOT NULL,
    mime        text NOT NULL,
    data        bytea NOT NULL,
    size        integer NOT NULL,
    created_at  bigint NOT NULL,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS redeem_codes (
    code        text PRIMARY KEY,
    days        integer NOT NULL,
    created_at  bigint NOT NULL,
    used_by     text REFERENCES users(id) ON DELETE SET NULL,
    used_at     bigint
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint        text PRIMARY KEY,
    user_id         text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh          text NOT NULL,
    auth            text NOT NULL,
    remind_time     text NOT NULL,
    timezone        text NOT NULL,
    days            text NOT NULL,
    last_sent_date  text,
    created_at      bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS push_user_idx ON push_subscriptions(user_id)`,
];

export async function migrate(db: Db): Promise<void> {
  for (const sql of MIGRATIONS) await db.exec(sql);
}
