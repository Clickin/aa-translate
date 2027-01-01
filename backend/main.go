package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

//go:embed client
var assets embed.FS

func main() {
	host := os.Getenv("AA_TRANSLATOR_HOST")
	if host == "" {
		host = "127.0.0.1"
	}
	if host != "127.0.0.1" && host != "localhost" {
		log.Fatal("Go 실행 파일은 로컬 접속만 지원합니다.")
	}
	port := os.Getenv("AA_TRANSLATOR_PORT")
	if port == "" {
		port = os.Getenv("PORT")
	}
	if port == "" {
		port = "3000"
	}
	listener, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", port))
	if err != nil {
		log.Fatal(err)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		log.Fatal(err)
	}
	data := os.Getenv("AA_TRANSLATOR_DATA_DIR")
	if data == "" {
		data = "data"
	}
	addr := net.JoinHostPort(host, fmt.Sprint(listener.Addr().(*net.TCPAddr).Port))
	handler := newServer(addr, data, filepath.Join(home, ".aa-translator"))
	url := "http://" + addr + "/"
	out, err := os.Stdout.Stat()
	terminal := err == nil && out.Mode()&os.ModeCharDevice != 0 && os.Getenv("TERM") != "dumb"
	fmt.Println("AA Translator Go")
	fmt.Println(startupLink(url, terminal && (runtime.GOOS != "windows" || os.Getenv("WT_SESSION") != "")))
	if os.Getenv("AA_TRANSLATOR_OPEN_BROWSER") != "0" {
		go openBrowser(url)
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: time.Minute}
	log.Fatal(server.Serve(listener))
}

func startupLink(url string, hyperlink bool) string {
	if !hyperlink {
		return url
	}
	// OSC 8 keeps the URL visible even when the terminal ignores hyperlinks.
	return "\x1b]8;;" + url + "\x1b\\" + url + "\x1b]8;;\x1b\\"
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if cmd.Run() != nil {
		log.Println("브라우저에서 직접 접속하세요:", url)
	}
}

func newServer(addr, data, sessions string) http.Handler {
	mux := http.NewServeMux()
	s := &server{profiles: newProfileStore(data), jobs: make(map[string]job)}
	if host, _, _ := net.SplitHostPort(addr); host == "127.0.0.1" {
		s.chat = newChatGPT(sessions)
		mux.HandleFunc("POST /api/chatgpt/{id}/{action}", s.account)
		mux.HandleFunc("GET /auth/callback", s.callback)
		if os.Getenv("AA_TRANSLATOR_UPDATES") != "0" {
			registerUpdates(mux)
		}
	}
	s.routes(mux)
	registerHDTrans(mux)
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")
	_ = mime.AddExtensionType(".wasm", "application/wasm")
	_ = mime.AddExtensionType(".js", "text/javascript; charset=utf-8")
	client, _ := fs.Sub(assets, "client")
	mux.Handle("GET /", http.FileServerFS(client))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		origin := r.Header.Get("Origin")
		// OAuth returns by top-level navigation, not a same-origin API request.
		if r.Host != addr || (origin != "" && origin != "http://"+addr) || (r.Header.Get("Sec-Fetch-Site") == "cross-site" && r.URL.Path != "/auth/callback" && r.URL.Path != "/") {
			http.Error(w, "로컬 앱에서만 접근 가능합니다.", http.StatusForbidden)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 32<<20)
		mux.ServeHTTP(w, r)
	})
}

func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if status != 204 {
		_ = json.NewEncoder(w).Encode(value)
	}
}
