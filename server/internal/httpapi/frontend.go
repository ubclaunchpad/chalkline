package httpapi

import (
	"bytes"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"time"
)

// NewFrontend serves a built SPA. An empty directory disables static serving
// for local development, where Vite owns the frontend.
func NewFrontend(dir string) (http.Handler, error) {
	if dir == "" {
		return nil, nil
	}
	assets := os.DirFS(dir)
	index, err := fs.ReadFile(assets, "index.html")
	if err != nil {
		return nil, fmt.Errorf("read frontend index: %w", err)
	}
	files := http.FileServerFS(assets)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/"), "/")
		if name != "" && !fs.ValidPath(name) {
			http.NotFound(w, r)
			return
		}
		if name != "" && name != "index.html" {
			info, err := fs.Stat(assets, name)
			if err == nil && info.Mode().IsRegular() {
				files.ServeHTTP(w, r)
				return
			}
			// Missing assets must return 404, not HTML with a successful status.
			if path.Ext(name) != "" || name == "assets" || strings.HasPrefix(name, "assets/") {
				http.NotFound(w, r)
				return
			}
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
	}), nil
}
