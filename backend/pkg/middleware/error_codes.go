// backend/pkg/middleware/error_codes.go

package middleware

import (
    "bytes"
    "encoding/json"
    "net/http"
    "strings"

    "github.com/gin-gonic/gin"
)

// ErrorCodes adds a stable "code" to JSON error responses (status 400 and above) whose message is known but that carry no code
// yet. The frontend words its messages by code, so a handler can reword its plain-English text without changing what a person
// reads. A code that a handler sets itself always wins, and success responses are never touched.
func ErrorCodes() gin.HandlerFunc {
    return func(c *gin.Context) {
        orig := c.Writer
        w := &codeWriter{ResponseWriter: orig}
        c.Writer = w
        defer func() {
            c.Writer = orig
            w.flush()
        }()
        c.Next()
    }
}

// codeWriter holds back the body of a JSON error response until the handlers are done, then writes it with the code added.
type codeWriter struct {
    gin.ResponseWriter
    buf bytes.Buffer
}

func (w *codeWriter) holds() bool {
    return w.ResponseWriter.Status() >= http.StatusBadRequest &&
        strings.HasPrefix(w.ResponseWriter.Header().Get("Content-Type"), "application/json")
}

func (w *codeWriter) Write(b []byte) (int, error) {
    if w.holds() {
        return w.buf.Write(b)
    }
    return w.ResponseWriter.Write(b)
}

func (w *codeWriter) WriteString(s string) (int, error) {
    if w.holds() {
        return w.buf.WriteString(s)
    }
    return w.ResponseWriter.WriteString(s)
}

func (w *codeWriter) flush() {
    if w.buf.Len() == 0 {
        return
    }
    out := withCode(w.buf.Bytes())
    w.ResponseWriter.Header().Del("Content-Length")
    _, _ = w.ResponseWriter.Write(out)
    w.buf.Reset()
}

// normalizeMessage is how messages are compared: trimmed and in lower case.
func normalizeMessage(s string) string {
    return strings.ToLower(strings.TrimSpace(s))
}

// codeForMessage returns the code for a handler message, or "" when the message is not known.
func codeForMessage(msg string) string {
    n := normalizeMessage(msg)
    if n == "" {
        return ""
    }
    if code, ok := messageCodes[n]; ok {
        return code
    }
    for _, p := range messageCodePrefixes {
        if strings.HasPrefix(n, p.prefix) {
            return p.code
        }
    }
    return ""
}

// withCode returns the body with a "code" added when it is a JSON object with a known message and no code.
// Anything else (arrays, other text, a body that already has a code) comes back unchanged.
func withCode(body []byte) []byte {
    var m map[string]interface{}
    if err := json.Unmarshal(body, &m); err != nil {
        return body
    }
    if _, has := m["code"]; has {
        return body
    }
    msg, _ := m["message"].(string)
    if msg == "" {
        msg, _ = m["error"].(string)
    }
    code := codeForMessage(msg)
    if code == "" {
        return body
    }
    return insertCode(body, code)
}

// insertCode puts "code" first in the object without touching the rest of the bytes, so key order and formatting stay as written.
func insertCode(body []byte, code string) []byte {
    i := bytes.IndexByte(body, '{')
    if i < 0 || len(bytes.TrimSpace(body[:i])) != 0 {
        return body
    }
    rest := bytes.TrimLeft(body[i+1:], " \t\r\n")
    sep := ","
    if len(rest) > 0 && rest[0] == '}' {
        sep = ""
    }
    out := make([]byte, 0, len(body)+len(code)+16)
    out = append(out, body[:i+1]...)
    out = append(out, `"code":"`...)
    out = append(out, code...)
    out = append(out, '"')
    out = append(out, sep...)
    out = append(out, body[i+1:]...)
    return out
}
