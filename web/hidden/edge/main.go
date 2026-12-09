package main

import (
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"

	"golang.org/x/net/http2"
	"golang.org/x/net/http2/h2c"
)

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func upstreamURL() string {
	if raw := os.Getenv("UPSTREAM_URL"); raw != "" {
		return raw
	}
	host := env("POD_IP", "127.0.0.1")
	return "http://" + net.JoinHostPort(host, env("UPSTREAM_PORT", "8081"))
}

func main() {
	upstreamRaw := upstreamURL()
	upstream, err := url.Parse(upstreamRaw)
	if err != nil {
		log.Fatalf("[edge] invalid UPSTREAM_URL: %v", err)
	}

	proxy := httputil.NewSingleHostReverseProxy(upstream)
	proxy.ErrorLog = log.Default()
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		log.Printf("[edge] upstream error: %v", err)
		http.Error(w, "bad gateway", http.StatusBadGateway)
	}

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Traefik is an L4 TCP-SSL router: it terminates TLS but does not
		// add X-Forwarded-For. Keep the player's header exactly as sent
		// and do not append this proxy hop. The notes vhost deliberately
		// trusts X-Forwarded-For for the php.localhost access check.
		r.RemoteAddr = ""
		proxy.ServeHTTP(w, r)
	})

	listen := env("LISTEN_ADDR", "0.0.0.0:8080")
	log.Printf("[edge] listening on %s, upstream %s", listen, upstreamRaw)
	server := &http.Server{
		Addr:    listen,
		Handler: h2c.NewHandler(handler, &http2.Server{}),
	}
	log.Fatal(server.ListenAndServe())
}
