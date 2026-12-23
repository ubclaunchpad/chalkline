-- +goose Up
-- SHA-256 hashes of a board's edit and view keys. Both are NULL for a board
-- without keys, which anyone can edit. Existing boards start that way.
ALTER TABLE boards
    ADD COLUMN edit_key_hash bytea CHECK (octet_length(edit_key_hash) = 32),
    ADD COLUMN view_key_hash bytea CHECK (octet_length(view_key_hash) = 32),
    ADD CONSTRAINT boards_key_hashes_together
        CHECK ((edit_key_hash IS NULL) = (view_key_hash IS NULL));

-- +goose Down
-- This deletes every key, so boards that had keys become editable by anyone.
ALTER TABLE boards
    DROP CONSTRAINT boards_key_hashes_together,
    DROP COLUMN view_key_hash,
    DROP COLUMN edit_key_hash;
