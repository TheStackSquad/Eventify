// backend/pkg/middleware/drop_auth_query.go

package middleware

import (
    "strings"

    "github.com/gin-gonic/gin"
)

// DropAuthQuery removes the query string of /auth/ requests before any logger sees it (F410). Auth endpoints take their input in
// the request body, so nothing is lost, and a secret that someone puts in a URL anyway never reaches the logs.
func DropAuthQuery() gin.HandlerFunc {
    return func(c *gin.Context) {
        if c.Request != nil && c.Request.URL != nil && strings.HasPrefix(c.Request.URL.Path, "/auth/") {
            c.Request.URL.RawQuery = ""
        }
        c.Next()
    }
}
