// backend/pkg/middleware/drop_auth_query_test.go

package middleware

import (
    "net/http"
    "net/http/httptest"
    "testing"

    "github.com/gin-gonic/gin"
)

func TestDropAuthQuery(t *testing.T) {
    gin.SetMode(gin.TestMode)
    seen := map[string]string{}
    r := gin.New()
    r.Use(DropAuthQuery())
    r.GET("/auth/x", func(c *gin.Context) { seen["auth"] = c.Request.URL.RawQuery; c.Status(200) })
    r.GET("/api/x", func(c *gin.Context) { seen["api"] = c.Request.URL.RawQuery; c.Status(200) })
    for _, u := range []string{"/auth/x?token=secret", "/api/x?page=2"} {
        r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, u, nil))
    }
    if seen["auth"] != "" {
        t.Errorf("the query of an /auth/ request must be dropped, got %q", seen["auth"])
    }
    if seen["api"] != "page=2" {
        t.Errorf("other routes must keep their query, got %q", seen["api"])
    }
}
