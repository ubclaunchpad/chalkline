package store

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

const keyHashSize = 32 // SHA-256

// KeyHashes holds the hashes of a board's edit and view keys. The store never
// sees the keys themselves. Both are nil for a board without keys.
type KeyHashes struct {
	Edit []byte
	View []byte
}

// LookupKeys returns a board's key hashes, or ErrNotFound if it doesn't exist.
func (p *Postgres) LookupKeys(ctx context.Context, boardID string) (KeyHashes, error) {
	var keys KeyHashes
	err := p.pool.QueryRow(ctx, `SELECT edit_key_hash, view_key_hash FROM boards WHERE id = $1`, boardID).Scan(&keys.Edit, &keys.View)
	if errors.Is(err, pgx.ErrNoRows) {
		return KeyHashes{}, ErrNotFound
	}
	if err != nil {
		return KeyHashes{}, fmt.Errorf("look up keys: %w", err)
	}
	return keys, nil
}

// ClaimBoard creates a board with the given key hashes. If the board already
// exists, it changes nothing. Either way it returns the hashes now stored, so
// the caller can tell whether its claim won.
func (p *Postgres) ClaimBoard(ctx context.Context, boardID string, claim KeyHashes) (KeyHashes, error) {
	// Without this check, empty hashes would create a board anyone can edit.
	if len(claim.Edit) != keyHashSize || len(claim.View) != keyHashSize {
		return KeyHashes{}, errors.New("claim board: both key hashes must be 32 bytes")
	}
	// When two people claim at once, the second insert waits for the first. The
	// read must be a separate statement: a combined one would use a view of the
	// table from before the wait and miss the winner's row.
	if _, err := p.pool.Exec(ctx, `INSERT INTO boards (id, edit_key_hash, view_key_hash) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, boardID, claim.Edit, claim.View); err != nil {
		return KeyHashes{}, fmt.Errorf("claim board: %w", err)
	}
	return p.LookupKeys(ctx, boardID)
}
