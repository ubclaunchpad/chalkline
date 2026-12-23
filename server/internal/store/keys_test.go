package store

import (
	"bytes"
	"crypto/rand"
	"errors"
	"reflect"
	"sync"
	"testing"
)

// newKeyHashes returns random hashes, so every claim in a test is different.
func newKeyHashes() KeyHashes {
	keys := KeyHashes{Edit: make([]byte, keyHashSize), View: make([]byte, keyHashSize)}
	_, _ = rand.Read(keys.Edit) // Never fails.
	_, _ = rand.Read(keys.View)
	return keys
}

func TestClaimBoardKeepsKeysAcrossRestart(t *testing.T) {
	board, claim := newBoardID(t), newKeyHashes()
	got, err := newTestStore(t).ClaimBoard(t.Context(), board, claim)
	if err != nil || !reflect.DeepEqual(got, claim) {
		t.Fatalf("claim = %v, %v; want the claimed hashes", got, err)
	}

	// A new pool shares nothing with the first one, like a restarted server.
	got, err = newTestStore(t).LookupKeys(t.Context(), board)
	if err != nil || !reflect.DeepEqual(got, claim) {
		t.Fatalf("lookup after restart = %v, %v; want the claimed hashes", got, err)
	}
}

func TestClaimBoardHasOneWinner(t *testing.T) {
	s, board := newTestStore(t), newBoardID(t)
	const claimants = 20
	claims, results := make([]KeyHashes, claimants), make([]KeyHashes, claimants)
	errs := make([]error, claimants)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range claimants {
		claims[i] = newKeyHashes()
		wg.Go(func() {
			<-start
			results[i], errs[i] = s.ClaimBoard(t.Context(), board, claims[i])
		})
	}
	close(start)
	wg.Wait()

	winners := 0
	for i := range claimants {
		if errs[i] != nil {
			t.Fatalf("claim %d: %v", i, errs[i])
		}
		if !reflect.DeepEqual(results[i], results[0]) {
			t.Fatalf("claims %d and 0 saw different keys", i)
		}
		if bytes.Equal(results[i].Edit, claims[i].Edit) {
			winners++
		}
	}
	if winners != 1 {
		t.Fatalf("winners = %d, want 1", winners)
	}
}

func TestClaimBoardLeavesExistingBoardsAlone(t *testing.T) {
	s := newTestStore(t)

	t.Run("with keys", func(t *testing.T) {
		board, first := newBoardID(t), newKeyHashes()
		if _, err := s.ClaimBoard(t.Context(), board, first); err != nil {
			t.Fatal(err)
		}
		got, err := s.ClaimBoard(t.Context(), board, newKeyHashes())
		if err != nil || !reflect.DeepEqual(got, first) {
			t.Fatalf("second claim = %v, %v; want the first claim's hashes", got, err)
		}
	})

	t.Run("without keys", func(t *testing.T) {
		board := newBoardID(t)
		if _, err := appendOne(s, t.Context(), board, 0, revision); err != nil {
			t.Fatal(err)
		}
		got, err := s.ClaimBoard(t.Context(), board, newKeyHashes())
		if err != nil || got.Edit != nil || got.View != nil {
			t.Fatalf("claim = %v, %v; want no keys", got, err)
		}
	})
}

func TestSavingEditsKeepsKeys(t *testing.T) {
	s, board, claim := newTestStore(t), newBoardID(t), newKeyHashes()
	if _, err := s.ClaimBoard(t.Context(), board, claim); err != nil {
		t.Fatal(err)
	}
	if _, err := appendOne(s, t.Context(), board, 0, revision); err != nil {
		t.Fatalf("first save on a claimed board: %v", err)
	}
	if _, err := s.Checkpoint(t.Context(), board); err != nil {
		t.Fatal(err)
	}
	got, err := s.LookupKeys(t.Context(), board)
	if err != nil || !reflect.DeepEqual(got, claim) {
		t.Fatalf("keys after saving = %v, %v; want them unchanged", got, err)
	}
}

func TestLookupKeysUnknownBoard(t *testing.T) {
	_, err := newTestStore(t).LookupKeys(t.Context(), newBoardID(t))
	if !errors.Is(err, ErrNotFound) {
		t.Fatalf("error = %v, want ErrNotFound", err)
	}
}

func TestIncompleteKeysAreRejected(t *testing.T) {
	s, full := newTestStore(t), newKeyHashes()
	for name, keys := range map[string]KeyHashes{
		"none":       {},
		"edit only":  {Edit: full.Edit},
		"view only":  {View: full.View},
		"short edit": {Edit: full.Edit[:31], View: full.View},
		"short view": {Edit: full.Edit, View: full.View[:31]},
	} {
		t.Run(name, func(t *testing.T) {
			board := newBoardID(t)
			if _, err := s.ClaimBoard(t.Context(), board, keys); err == nil {
				t.Error("ClaimBoard accepted incomplete keys")
			}
			if name == "none" {
				return // The database allows this: it is a board without keys.
			}
			_, err := s.pool.Exec(t.Context(), `INSERT INTO boards (id, edit_key_hash, view_key_hash) VALUES ($1, $2, $3)`, board, keys.Edit, keys.View)
			if err == nil {
				t.Error("the database accepted incomplete keys")
			}
		})
	}
}
