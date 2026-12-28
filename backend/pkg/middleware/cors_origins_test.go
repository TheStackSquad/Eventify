// backend/pkg/middleware/cors_origins_test.go

package middleware

import (
    "reflect"
    "testing"
)

func TestAllowedOrigins(t *testing.T) {
    def := []string{"http://localhost:3000", "https://eventify-tix.vercel.app"}
    cases := []struct {
        name, env string
        want      []string
    }{
        {"unset gives the old pair", "", def},
        {"a list is used as written", "https://a.example.com,http://localhost:3000", []string{"https://a.example.com", "http://localhost:3000"}},
        {"spaces, trailing slashes and duplicates are tidied", " https://a.example.com/ , https://a.example.com ,https://b.example.com", []string{"https://a.example.com", "https://b.example.com"}},
        {"wildcards, paths and scheme-less entries are dropped", "*,https://*.example.com,https://a.example.com/app,localhost:3000,https://ok.example.com", []string{"https://ok.example.com"}},
        {"nothing usable gives the old pair", "*,nonsense", def},
    }
    for _, c := range cases {
        t.Run(c.name, func(t *testing.T) {
            t.Setenv("CORS_ALLOWED_ORIGINS", c.env)
            if got := AllowedOrigins(); !reflect.DeepEqual(got, c.want) {
                t.Fatalf("got %v, want %v", got, c.want)
            }
        })
    }
}
