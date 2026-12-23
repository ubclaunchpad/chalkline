package realtime

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"

	"github.com/ubclaunchpad/chalkline/server/internal/store"
)

// demoBoardID is the board people get when the address names none. Anyone can
// edit it. It is fixed here, not stored, so the first visitor to a new database
// can't claim it.
const demoBoardID = "demo"

// accessLevel is what a connection may do. The zero value is the safe one.
type accessLevel int

const (
	accessView accessLevel = iota
	accessEdit
)

// boardKey is a decoded edit or view key: 32 bytes, written in links as 43
// URL-safe base64 characters.
type boardKey [32]byte

func parseKey(text string) (boardKey, bool) {
	// The length check and Strict give each key a single spelling. Without the
	// check, the decoder would skip line breaks.
	if len(text) != base64.RawURLEncoding.EncodedLen(len(boardKey{})) {
		return boardKey{}, false
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(text)
	if err != nil {
		return boardKey{}, false
	}
	return boardKey(raw), true
}

// encode writes a key as it appears in links. It is not called String, because
// logging would then print keys automatically.
func (k boardKey) encode() string {
	return base64.RawURLEncoding.EncodeToString(k[:])
}

// hash is the only form of a key that is stored. A plain SHA-256 is enough
// because keys are random and far too long to guess.
func (k boardKey) hash() []byte {
	sum := sha256.Sum256(k[:])
	return sum[:]
}

// viewKeyFor calculates a board's view key from its edit key. It is one-way, so
// a viewer can't work out the edit key. Changing it breaks every view link.
func viewKeyFor(edit boardKey, boardID string) boardKey {
	mac := hmac.New(sha256.New, edit[:])
	mac.Write([]byte("view-v1\x00" + boardID))
	return boardKey(mac.Sum(nil))
}

// hello is what a browser presents when it connects: exactly one of the two.
type hello struct {
	key   string // From a link. Never creates a board.
	claim string // The sender's own edit key, or the one a new board will get.
}

// grant is a successful access decision.
type grant struct {
	access  accessLevel
	viewKey string // Set only for editors of a board with keys.
}

// errAccessRefused means the board can't be opened with what was presented. Any
// other error from decideAccess means the stored keys couldn't be read.
var errAccessRefused = errors.New("access refused")

type keyStore interface {
	LookupKeys(ctx context.Context, boardID string) (store.KeyHashes, error)
	ClaimBoard(ctx context.Context, boardID string, claim store.KeyHashes) (store.KeyHashes, error)
}

// decideAccess applies the board access rules. A claim creates the board if it
// doesn't exist yet.
func decideAccess(ctx context.Context, keys keyStore, boardID string, h hello) (grant, error) {
	if boardID == demoBoardID {
		return grant{access: accessEdit}, nil
	}

	presented, valid := parseKey(h.key)
	var stored store.KeyHashes
	var err error
	if h.claim != "" {
		if presented, valid = parseKey(h.claim); !valid {
			return grant{}, errAccessRefused
		}
		stored, err = keys.ClaimBoard(ctx, boardID, store.KeyHashes{
			Edit: presented.hash(),
			View: viewKeyFor(presented, boardID).hash(),
		})
	} else {
		stored, err = keys.LookupKeys(ctx, boardID)
		if errors.Is(err, store.ErrNotFound) {
			return grant{}, errAccessRefused
		}
	}
	if err != nil {
		return grant{}, err
	}

	if stored.Edit == nil && stored.View == nil {
		return grant{access: accessEdit}, nil // A board without keys.
	}
	if !valid {
		return grant{}, errAccessRefused
	}
	hash := presented.hash()
	if subtle.ConstantTimeCompare(hash, stored.Edit) == 1 {
		return grant{access: accessEdit, viewKey: viewKeyFor(presented, boardID).encode()}, nil
	}
	// A claim says "this is my edit key", so a view key doesn't count as one.
	if h.claim == "" && subtle.ConstantTimeCompare(hash, stored.View) == 1 {
		return grant{access: accessView}, nil
	}
	return grant{}, errAccessRefused
}
