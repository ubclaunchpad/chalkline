// Package httpapi exposes the server's stateless HTTP routes.
package httpapi

import (
	"encoding/json"
	"net/http"

	"github.com/ubclaunchpad/chalkline/server/internal/realtime"
)

// NewHandler returns the HTTP routes served by Chalkline.
func NewHandler(hub *realtime.Hub, frontend http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handleHealthz)
	mux.HandleFunc("GET /ws", hub.HandleWebSocket)
	// Reserved server paths must never fall through to the frontend's HTML.
	for _, route := range []string{"/api", "/api/", "/ws/", "/healthz/"} {
		mux.Handle("GET "+route, http.NotFoundHandler())
	}
	if frontend != nil {
		mux.Handle("GET /", frontend)
	}
	return mux
}

func handleHealthz(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}
