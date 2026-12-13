// backend/pkg/middleware/error_codes_complete_test.go
//
// Every literal error message that a handler or a middleware sends must have a code in codeMessages, unless the call sets its own
// "code". The scan reads the source files, so a new message cannot slip past the frontend voice.

package middleware

import (
    "fmt"
    "io/fs"
    "net/http"
    "os"
    "path/filepath"
    "regexp"
    "strconv"
    "strings"
    "testing"
)

var (
    ecCallRe = regexp.MustCompile(`(?:c\.JSON|AbortWithStatusJSON)\(\s*(http\.Status\w+|\d{3})\s*,`)
    ecMsgRe  = regexp.MustCompile(`"(?:message|error)"\s*:\s*"((?:[^"\\]|\\.)*)"`)
)

// ecStatusOf turns http.StatusBadRequest (or 429) into its number; names below 400 come back as 0.
func ecStatusOf(token string) int {
    if strings.HasPrefix(token, "http.Status") {
        name := strings.TrimPrefix(token, "http.Status")
        for code := 400; code <= 599; code++ {
            if strings.ReplaceAll(http.StatusText(code), " ", "") == name {
                return code
            }
        }
        return 0
    }
    n, _ := strconv.Atoi(token)
    return n
}

func TestEveryErrorMessageHasACode(t *testing.T) {
    scanned := 0
    var missing []string
    for _, root := range []string{"../handlers", "."} {
        err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
            if err != nil {
                return err
            }
            if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
                return nil
            }
            raw, err := os.ReadFile(path)
            if err != nil {
                return err
            }
            lines := strings.Split(string(raw), "\n")
            for i, line := range lines {
                m := ecCallRe.FindStringSubmatch(line)
                if m == nil || ecStatusOf(m[1]) < 400 {
                    continue
                }
                scanned++
                end := i + 8
                if end > len(lines)-1 {
                    end = len(lines) - 1
                }
                block := strings.Join(lines[i:end+1], " ")
                if cut := strings.Index(block, "})"); cut > 0 {
                    block = block[:cut]
                }
                if strings.Contains(block, `"code"`) {
                    continue
                }
                for _, mm := range ecMsgRe.FindAllStringSubmatch(block, -1) {
                    if strings.TrimSpace(mm[1]) == "" {
                        continue
                    }
                    if codeForMessage(mm[1]) == "" {
                        missing = append(missing, fmt.Sprintf("%s:%d %q", filepath.ToSlash(path), i+1, mm[1]))
                    }
                }
            }
            return nil
        })
        if err != nil {
            t.Fatalf("could not read the source files under %s: %v", root, err)
        }
    }
    if scanned < 50 {
        t.Fatalf("scanned only %d error responses: is the test running in backend/pkg/middleware?", scanned)
    }
    for _, m := range missing {
        t.Errorf("no code for %s (add it to codeMessages in error_code_table.go)", m)
    }
}
