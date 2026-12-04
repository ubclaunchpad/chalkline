package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/ubclaunchpad/chalkline/server/internal/realtime"
)

func frontendFixture(t *testing.T) http.Handler {
	t.Helper()
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{
		"index.html":    "<!doctype html><title>Chalkline</title>",
		"assets/app.js": "console.log('chalkline')",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0644); err != nil {
			t.Fatal(err)
		}
	}
	frontend, err := NewFrontend(dir)
	if err != nil {
		t.Fatal(err)
	}
	return frontend
}

func TestFrontendRoutes(t *testing.T) {
	handler := NewHandler(realtime.NewHub(), frontendFixture(t))
	for _, tt := range []struct {
		method, path      string
		status            int
		body, contentType string
	}{
		{"GET", "/", 200, "<!doctype html>", "text/html"},
		{"GET", "/?board=demo", 200, "<!doctype html>", "text/html"},
		{"GET", "/boards/demo", 200, "<!doctype html>", "text/html"},
		{"GET", "/boards/demo/", 200, "<!doctype html>", "text/html"},
		{"GET", "/index.html", 200, "<!doctype html>", "text/html"},
		{"HEAD", "/boards/demo", 200, "", "text/html"},
		{"GET", "/assets/app.js", 200, "console.log", "javascript"},
		{"GET", "/assets/missing.js", 404, "", ""},
		{"GET", "/assets", 404, "", ""},
		{"GET", "/assets/", 404, "", ""},
		{"GET", "/api", 404, "", ""},
		{"GET", "/api/unknown", 404, "", ""},
		{"GET", "/ws/unknown", 404, "", ""},
		{"GET", "/healthz/unknown", 404, "", ""},
		{"GET", "/healthz", 200, `{"status":"ok"}`, "application/json"},
		{"GET", "/ws", 400, "", ""},
		{"POST", "/", 405, "", ""},
		{"POST", "/ws", 405, "", ""},
	} {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, httptest.NewRequest(tt.method, tt.path, nil))
			if rec.Code != tt.status || !strings.Contains(rec.Body.String(), tt.body) || !strings.Contains(rec.Header().Get("Content-Type"), tt.contentType) {
				t.Fatalf("response: status=%d type=%q body=%q", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
			}
			if tt.method == "HEAD" && rec.Body.Len() != 0 {
				t.Fatal("HEAD returned a response body")
			}
			if tt.contentType == "text/html" && rec.Header().Get("Cache-Control") != "no-cache" {
				t.Fatal("frontend entrypoint must revalidate after deployment")
			}
		})
	}
}

func TestFrontendConfiguration(t *testing.T) {
	if handler, err := NewFrontend(""); handler != nil || err != nil {
		t.Fatalf("unset frontend: handler=%v err=%v", handler, err)
	}
	if _, err := NewFrontend(t.TempDir()); err == nil {
		t.Fatal("missing index.html must fail startup")
	}
}

func TestFrontendPreservesWebSocket(t *testing.T) {
	hub := realtime.NewHub()
	server := httptest.NewServer(NewHandler(hub, frontendFixture(t)))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	defer func() { _ = hub.Shutdown(ctx) }()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http")+"/ws?board=demo", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	for _, want := range []string{"welcome", "snapshot", "participants"} {
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var message struct {
			Type string `json:"type"`
		}
		if err := json.Unmarshal(data, &message); err != nil || message.Type != want {
			t.Fatalf("expected %s, got %s (err=%v)", want, data, err)
		}
	}
}
