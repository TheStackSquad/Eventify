// backend/pkg/middleware/error_codes_test.go

package middleware

import (
    "encoding/json"
    "net/http"
    "net/http/httptest"
    "regexp"
    "strings"
    "testing"

    "github.com/gin-gonic/gin"
)

func ecRouter(setup func(r *gin.Engine)) *gin.Engine {
    gin.SetMode(gin.TestMode)
    r := gin.New()
    r.Use(ErrorCodes())
    setup(r)
    return r
}

func ecDo(r *gin.Engine, method, path string) *httptest.ResponseRecorder {
    w := httptest.NewRecorder()
    r.ServeHTTP(w, httptest.NewRequest(method, path, nil))
    return w
}

func ecBody(t *testing.T, w *httptest.ResponseRecorder) map[string]interface{} {
    t.Helper()
    var m map[string]interface{}
    if err := json.Unmarshal(w.Body.Bytes(), &m); err != nil {
        t.Fatalf("the body is not a JSON object: %q (%v)", w.Body.String(), err)
    }
    return m
}

func TestErrorCodes_AddsTheCodeOfAKnownMessage(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
        })
    })
    w := ecDo(r, http.MethodGet, "/x")
    if w.Code != http.StatusUnauthorized {
        t.Fatalf("status = %d, want 401", w.Code)
    }
    m := ecBody(t, w)
    if m["code"] != "AUTH_REQUIRED" || m["message"] != "Authentication required" {
        t.Fatalf("got %v", m)
    }
}

func TestErrorCodes_ReadsTheErrorKeyToo(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid event ID"})
        })
    })
    w := ecDo(r, http.MethodGet, "/x")
    m := ecBody(t, w)
    if w.Code != http.StatusBadRequest || m["code"] != "INVALID_ID" || m["error"] != "Invalid event ID" {
        t.Fatalf("status %d, got %v", w.Code, m)
    }
}

func TestErrorCodes_KeepsACodeTheHandlerSet(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusUnauthorized, gin.H{"code": "CUSTOM", "message": "Authentication required"})
        })
    })
    m := ecBody(t, ecDo(r, http.MethodGet, "/x"))
    if m["code"] != "CUSTOM" {
        t.Fatalf("the handler's own code must win, got %v", m["code"])
    }
}

func TestErrorCodes_LeavesSuccessAlone(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusOK, gin.H{"message": "Authentication required"})
        })
    })
    w := ecDo(r, http.MethodGet, "/x")
    if _, has := ecBody(t, w)["code"]; has || w.Code != http.StatusOK {
        t.Fatalf("a success response must not gain a code: %d %s", w.Code, w.Body.String())
    }
}

func TestErrorCodes_LeavesUnknownMessagesAlone(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusBadRequest, gin.H{"message": "Something only this handler says"})
        })
    })
    w := ecDo(r, http.MethodGet, "/x")
    if w.Code != http.StatusBadRequest || w.Body.String() != `{"message":"Something only this handler says"}` {
        t.Fatalf("an unknown message must be left as it is: %d %s", w.Code, w.Body.String())
    }
}

func TestErrorCodes_MatchesPrefixes(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusBadRequest, gin.H{"message": "Invalid request format: unexpected EOF"})
        })
    })
    if m := ecBody(t, ecDo(r, http.MethodGet, "/x")); m["code"] != "INVALID_INPUT" {
        t.Fatalf("got %v", m)
    }
}

func TestErrorCodes_WorksForAbortWithStatusJSON(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.Use(func(c *gin.Context) {
            c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"message": "Authorization failed: Insufficient permissions."})
        })
        r.GET("/admin", func(c *gin.Context) { c.Status(http.StatusOK) })
    })
    w := ecDo(r, http.MethodGet, "/admin")
    if m := ecBody(t, w); w.Code != http.StatusForbidden || m["code"] != "ADMIN_ONLY" {
        t.Fatalf("status %d, got %v", w.Code, m)
    }
}

func TestErrorCodes_LeavesNonJSONAlone(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) { c.String(http.StatusInternalServerError, "Internal server error") })
    })
    w := ecDo(r, http.MethodGet, "/x")
    if w.Code != http.StatusInternalServerError || w.Body.String() != "Internal server error" {
        t.Fatalf("plain text must be left as it is: %d %q", w.Code, w.Body.String())
    }
}

func TestErrorCodes_LeavesArraysAndEmptyObjectsAlone(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/array", func(c *gin.Context) { c.JSON(http.StatusBadRequest, []string{"Invalid request"}) })
        r.GET("/empty", func(c *gin.Context) { c.JSON(http.StatusInternalServerError, gin.H{}) })
    })
    if w := ecDo(r, http.MethodGet, "/array"); w.Body.String() != `["Invalid request"]` {
        t.Fatalf("an array must be left as it is: %s", w.Body.String())
    }
    if w := ecDo(r, http.MethodGet, "/empty"); w.Body.String() != `{}` {
        t.Fatalf("an empty object must be left as it is: %s", w.Body.String())
    }
}

func TestErrorCodes_KeepsTheFieldOrderOfStructs(t *testing.T) {
    type reply struct {
        Status  string `json:"status"`
        Message string `json:"message"`
    }
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.JSON(http.StatusUnauthorized, reply{Status: "error", Message: "Authentication required"})
        })
    })
    want := `{"code":"AUTH_REQUIRED","status":"error","message":"Authentication required"}`
    if got := ecDo(r, http.MethodGet, "/x").Body.String(); got != want {
        t.Fatalf("got %s, want %s", got, want)
    }
}

func TestErrorCodes_JoinsBodiesWrittenInPieces(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) {
            c.Header("Content-Type", "application/json; charset=utf-8")
            c.Status(http.StatusBadRequest)
            _, _ = c.Writer.WriteString(`{"message":"Invalid`)
            _, _ = c.Writer.WriteString(` request"}`)
        })
    })
    w := ecDo(r, http.MethodGet, "/x")
    if m := ecBody(t, w); w.Code != http.StatusBadRequest || m["code"] != "INVALID_INPUT" {
        t.Fatalf("status %d, got %v", w.Code, m)
    }
}

func TestErrorCodes_AnErrorWithoutABodyStaysEmpty(t *testing.T) {
    r := ecRouter(func(r *gin.Engine) {
        r.GET("/x", func(c *gin.Context) { c.Status(http.StatusNotFound) })
    })
    if w := ecDo(r, http.MethodGet, "/x"); w.Code != http.StatusNotFound || w.Body.Len() != 0 {
        t.Fatalf("got %d %q", w.Code, w.Body.String())
    }
}

func TestMessageCodeTable(t *testing.T) {
    codeRe := regexp.MustCompile(`^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$`)
    seen := map[string]string{}
    for code, msgs := range codeMessages {
        if !codeRe.MatchString(code) {
            t.Errorf("code %q must be UPPER_CASE with underscores", code)
        }
        for _, m := range msgs {
            if m != normalizeMessage(m) {
                t.Errorf("%q must be written trimmed and in lower case", m)
            }
            if other, dup := seen[m]; dup {
                t.Errorf("%q is listed under both %s and %s", m, other, code)
            }
            seen[m] = code
        }
    }
    for _, p := range messageCodePrefixes {
        if p.prefix != normalizeMessage(p.prefix) || !codeRe.MatchString(p.code) {
            t.Errorf("prefix entry %+v is not normalized", p)
        }
    }
    if len(seen) < 100 {
        t.Errorf("the table has only %d messages: was it cut short?", len(seen))
    }
    if strings.TrimSpace(codeForMessage("  INVALID EMAIL OR PASSWORD.  ")) != "INVALID_CREDENTIALS" {
        t.Errorf("lookups must ignore letter case and surrounding spaces")
    }
}
