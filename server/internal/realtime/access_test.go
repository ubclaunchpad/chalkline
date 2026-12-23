package realtime

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/ubclaunchpad/chalkline/server/internal/store"
)

// memoryKeys is an in-memory keyStore. A board with empty hashes has no keys.
type memoryKeys struct {
	boards map[string]store.KeyHashes
	err    error // Returned by every call when set.
}

func (m *memoryKeys) LookupKeys(_ context.Context, id string) (store.KeyHashes, error) {
	if m.err != nil {
		return store.KeyHashes{}, m.err
	}
	keys, ok := m.boards[id]
	if !ok {
		return store.KeyHashes{}, store.ErrNotFound
	}
	return keys, nil
}

func (m *memoryKeys) ClaimBoard(_ context.Context, id string, claim store.KeyHashes) (store.KeyHashes, error) {
	if m.err != nil {
		return store.KeyHashes{}, m.err
	}
	if _, ok := m.boards[id]; !ok {
		m.boards[id] = claim
	}
	return m.boards[id], nil
}

func testKey(fill byte) boardKey {
	var k boardKey
	for i := range k {
		k[i] = fill
	}
	return k
}

func TestDecideAccess(t *testing.T) {
	editKey, otherKey := testKey(1), testKey(2)
	viewKey := viewKeyFor(editKey, "keyed")
	edit, view, other := editKey.encode(), viewKey.encode(), otherKey.encode()
	const damaged = "not-a-key"

	open := grant{access: accessEdit}
	editor := grant{access: accessEdit, viewKey: view}
	viewer := grant{access: accessView}
	creator := grant{access: accessEdit, viewKey: viewKeyFor(otherKey, "new").encode()}

	tests := []struct {
		name    string
		board   string
		hello   hello
		want    grant
		refused bool
	}{
		{name: "demo, any key", board: "demo", hello: hello{key: other}, want: open},
		{name: "demo, damaged key", board: "demo", hello: hello{key: damaged}, want: open},
		{name: "demo, claim", board: "demo", hello: hello{claim: other}, want: open},

		{name: "no keys, any key", board: "unkeyed", hello: hello{key: other}, want: open},
		{name: "no keys, damaged key", board: "unkeyed", hello: hello{key: damaged}, want: open},
		{name: "no keys, claim", board: "unkeyed", hello: hello{claim: other}, want: open},
		{name: "no keys, damaged claim", board: "unkeyed", hello: hello{claim: damaged}, refused: true},

		{name: "keys, edit key", board: "keyed", hello: hello{key: edit}, want: editor},
		{name: "keys, view key", board: "keyed", hello: hello{key: view}, want: viewer},
		{name: "keys, wrong key", board: "keyed", hello: hello{key: other}, refused: true},
		{name: "keys, damaged key", board: "keyed", hello: hello{key: damaged}, refused: true},
		{name: "keys, nothing presented", board: "keyed", refused: true},
		{name: "keys, edit key as claim", board: "keyed", hello: hello{claim: edit}, want: editor},
		{name: "keys, view key as claim", board: "keyed", hello: hello{claim: view}, refused: true},
		{name: "keys, another claim", board: "keyed", hello: hello{claim: other}, refused: true},

		{name: "new, key", board: "new", hello: hello{key: other}, refused: true},
		{name: "new, nothing presented", board: "new", refused: true},
		{name: "new, claim", board: "new", hello: hello{claim: other}, want: creator},
		{name: "new, damaged claim", board: "new", hello: hello{claim: damaged}, refused: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			before := map[string]store.KeyHashes{
				"unkeyed": {},
				"keyed":   {Edit: editKey.hash(), View: viewKey.hash()},
			}
			keys := &memoryKeys{boards: before}
			got, err := decideAccess(t.Context(), keys, tt.board, tt.hello)
			if tt.refused != errors.Is(err, errAccessRefused) || (!tt.refused && err != nil) {
				t.Fatalf("error = %v, want refused = %v", err, tt.refused)
			}
			if got != tt.want {
				t.Fatalf("grant = %+v, want %+v", got, tt.want)
			}

			_, created := keys.boards[tt.board]
			wantBoard := tt.board == "unkeyed" || tt.board == "keyed" || tt.name == "new, claim"
			if created != wantBoard {
				t.Fatalf("board exists afterwards = %v, want %v", created, wantBoard)
			}
		})
	}
}

// A creator who never received the first reply sends the same claim again.
func TestRepeatedClaimKeepsEditAccess(t *testing.T) {
	keys := &memoryKeys{boards: map[string]store.KeyHashes{}}
	claim := hello{claim: testKey(1).encode()}
	first, err := decideAccess(t.Context(), keys, "new", claim)
	if err != nil {
		t.Fatal(err)
	}
	second, err := decideAccess(t.Context(), keys, "new", claim)
	if err != nil || second != first {
		t.Fatalf("second claim = %+v, %v; want %+v", second, err, first)
	}

	viewer, err := decideAccess(t.Context(), keys, "new", hello{key: first.viewKey})
	if err != nil || viewer != (grant{access: accessView}) {
		t.Fatalf("returned view key = %+v, %v; want view access", viewer, err)
	}
}

// A database failure must not look like a refusal, which stops the browser
// from retrying.
func TestStoreFailureIsNotARefusal(t *testing.T) {
	down := errors.New("database down")
	keys := &memoryKeys{err: down}
	for name, h := range map[string]hello{
		"key":   {key: testKey(1).encode()},
		"claim": {claim: testKey(1).encode()},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := decideAccess(t.Context(), keys, "keyed", h)
			if !errors.Is(err, down) || errors.Is(err, errAccessRefused) || got != (grant{}) {
				t.Fatalf("got %+v, %v; want only the database error", got, err)
			}
		})
	}
	if _, err := decideAccess(t.Context(), keys, demoBoardID, hello{}); err != nil {
		t.Fatalf("demo needs no database: %v", err)
	}
}

// The expected value was calculated separately. If this test fails, every view
// link people have already shared would stop working.
func TestViewKeyCalculationIsFixed(t *testing.T) {
	var edit boardKey
	for i := range edit {
		edit[i] = byte(i)
	}
	if got, want := edit.encode(), "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"; got != want {
		t.Fatalf("edit key = %s, want %s", got, want)
	}
	if got, want := viewKeyFor(edit, "team-design").encode(), "_7jyf5FgpHjG3YKROS3Yi_iVcUDybcIxBnIyFdtmTa4"; got != want {
		t.Fatalf("view key = %s, want %s", got, want)
	}
	if viewKeyFor(edit, "other-board") == viewKeyFor(edit, "team-design") {
		t.Fatal("two boards share a view key")
	}
}

func TestParseKey(t *testing.T) {
	good := testKey(0xfb).encode() // Contains the URL-safe characters.
	if got, ok := parseKey(good); !ok || got != testKey(0xfb) {
		t.Fatalf("parseKey(%q) = %v, %v", good, got, ok)
	}
	for name, text := range map[string]string{
		"empty":            "",
		"short":            good[:42],
		"long":             good + "A",
		"padded":           good + "=",
		"standard base64":  strings.NewReplacer("-", "+", "_", "/").Replace(good),
		"line break":       good[:42] + "\n",
		"extra line break": good + "\n",
		"second spelling":  strings.Repeat("A", 42) + "B",
		"space":            " " + good[1:],
	} {
		t.Run(name, func(t *testing.T) {
			if _, ok := parseKey(text); ok {
				t.Fatalf("parseKey accepted %q", text)
			}
		})
	}
}
